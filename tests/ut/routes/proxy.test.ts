import http from 'node:http';
import net, { type AddressInfo } from 'node:net';
import express from 'express';
import request from 'supertest';

const HTTP_METHODS = ['get', 'post', 'put', 'delete', 'patch', 'head', 'options'] as const;

describe('proxyRouter', () => {
  // The router imports the logger, which also reads logLevel from the mocked environment.
  const mockEnvironment = {
    logLevel: 'silent',
    origin: '*',
    proxyTarget: '',
    proxyTimeout: 0,
  };

  let upstream: http.Server;
  let upstreamUrl: string;
  let proxy: http.Server;
  let proxyUrl: string;
  let onSlowRequest: (req: http.IncomingMessage) => void = () => {};

  /**
   * Starts a server on an ephemeral port.
   *
   * @param server - The server to start.
   * @returns The server's base URL.
   */
  const listen = (server: http.Server): Promise<string> =>
    new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
      });
    });

  /**
   * Waits for the next response status line on a raw client socket.
   *
   * @param socket - The client socket.
   * @returns The status code, or a rejection if the socket closes first.
   */
  const nextStatus = (socket: net.Socket): Promise<string> =>
    new Promise((resolve, reject) => {
      let data = '';
      /**
       * Collects data until a status line arrives.
       *
       * @param chunk - The received data.
       */
      const onData = (chunk: Buffer): void => {
        data += chunk;
        const status = /^HTTP\/1\.1 (\d{3})/m.exec(data)?.[1];
        if (status !== undefined) {
          socket.off('data', onData).off('close', reject);
          resolve(status);
        }
      };
      socket.on('data', onData).on('close', reject);
    });

  beforeAll(async () => {
    upstream = http.createServer((req, res) => {
      if (req.url === '/slow') {
        onSlowRequest(req);
        return;
      }
      if (req.url === '/redirect') {
        res.writeHead(302, { Location: `${upstreamUrl}/login` });
        res.end();
        return;
      }
      if (req.url === '/port') {
        res.end(String(req.socket.remotePort));
        return;
      }
      if (req.url === '/cut') {
        res.writeHead(200, { 'Content-Length': '100' });
        res.write('a'.repeat(10), () => req.socket.destroy());
        return;
      }

      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        res.writeHead(201, {
          'Content-Type': 'application/json',
          'Set-Cookie': ['a=1', 'b=2'],
        });
        res.end(JSON.stringify({ method: req.method, url: req.url, via: req.headers.via, body }));
      });
    });
    upstreamUrl = await listen(upstream);

    jest.resetModules();
    jest.doMock('../../../src/env.js', () => ({ environment: mockEnvironment }));
    const { proxyRouter } = await import('../../../src/routes/proxy.js');
    const app = express();
    app.use('/proxy', proxyRouter);
    proxy = http.createServer(app);
    proxyUrl = await listen(proxy);
  });

  afterAll(() => {
    upstream.closeAllConnections();
    upstream.close();
    proxy.closeAllConnections();
    proxy.close();
  });

  beforeEach(() => {
    mockEnvironment.proxyTarget = upstreamUrl;
    mockEnvironment.proxyTimeout = 0;
  });

  it.each(HTTP_METHODS)(
    'should forward the request and return the upstream response via %s',
    async (method) => {
      const proxyRequest = request(proxy)[method]('/proxy/echo?id=1');
      // superagent sends a HEAD body after `Connection: close`, which Node's parser rejects with 400.
      const response = await (method === 'head' ? proxyRequest : proxyRequest.send('hello'));
      expect(response.status).toBe(201);
      expect(response.headers['set-cookie']).toEqual(['a=1', 'b=2']);
      expect(response.headers['via']).toMatch(/^1\.1 /);
      if (method !== 'head') {
        expect(response.body).toEqual({
          method: method.toUpperCase(),
          url: '/echo?id=1',
          via: expect.stringMatching(/^1\.1 /),
          body: 'hello',
        });
      }
    },
  );

  it('should forward a request to the proxy root without adding a trailing slash', async () => {
    mockEnvironment.proxyTarget = `${upstreamUrl}/api`;
    const response = await request(proxy).get('/proxy?id=1');
    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      method: 'GET',
      url: '/api?id=1',
      via: expect.stringMatching(/^1\.1 /),
      body: '',
    });
  });

  it('should forward a path with malformed percent-encoding unchanged', async () => {
    const response = await request(proxy).get('/proxy/%zz');
    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      method: 'GET',
      url: '/%zz',
      via: expect.stringMatching(/^1\.1 /),
      body: '',
    });
  });

  it('should forward an absolute-form request by its path', async () => {
    mockEnvironment.proxyTarget = `${upstreamUrl}/api`;
    const body = await new Promise<string>((resolve, reject) => {
      http
        .get(`${proxyUrl}/`, { path: 'http://localhost:8000/proxy/users?id=1' }, (res) => {
          let data = '';
          res.on('data', (chunk) => (data += chunk));
          res.on('end', () => resolve(data));
        })
        .on('error', reject);
    });
    expect(JSON.parse(body)).toEqual({
      method: 'GET',
      url: '/api/users?id=1',
      via: expect.stringMatching(/^1\.1 /),
      body: '',
    });
  });

  it('should map an upstream redirect onto the proxy path', async () => {
    const response = await request(proxy).get('/proxy/redirect');
    expect(response.status).toBe(302);
    expect(response.headers['location']).toBe('/proxy/login');
  });

  it('should open a new upstream connection for each request', async () => {
    const first = await request(proxy).get('/proxy/port');
    const second = await request(proxy).get('/proxy/port');
    expect(second.text).not.toBe(first.text);
  });

  it('should keep the client connection usable after a timeout during an upload', async () => {
    mockEnvironment.proxyTimeout = 100;
    const socket = net.connect(Number(new URL(proxyUrl).port), '127.0.0.1');
    try {
      const size = 16 * 1024 * 1024;
      socket.write(
        `POST /proxy/slow HTTP/1.1\r\nHost: localhost\r\nContent-Length: ${size}\r\n\r\n${'a'.repeat(size)}`,
      );
      await expect(nextStatus(socket)).resolves.toBe('504');
      socket.write('GET /proxy/echo HTTP/1.1\r\nHost: localhost\r\n\r\n');
      await expect(nextStatus(socket)).resolves.toBe('201');
    } finally {
      socket.destroy();
    }
  });

  it('should cut the client connection when the upstream fails mid-response', async () => {
    const response = await request(proxy)
      .get('/proxy/cut')
      .catch((err) => err);
    expect(response.message).toMatch(/aborted|socket hang up|ECONNRESET/);
  });

  it('should abort the upstream request when the client disconnects', async () => {
    const slowRequest = new Promise<http.IncomingMessage>((resolve) => {
      onSlowRequest = resolve;
    });
    const clientRequest = http.get(`${proxyUrl}/proxy/slow`).on('error', () => undefined);
    const upstreamRequest = await slowRequest;
    const upstreamClosed = new Promise((resolve) => upstreamRequest.on('close', resolve));
    clientRequest.destroy();
    await expect(upstreamClosed).resolves.toBeUndefined();
  });

  it.each<[number, string, string, () => Promise<void> | void]>([
    [
      403,
      '/proxy',
      'Proxy is not enabled',
      () => {
        mockEnvironment.proxyTarget = '';
      },
    ],
    [
      502,
      '/proxy',
      'Upstream connection failed',
      async () => {
        const closed = http.createServer();
        mockEnvironment.proxyTarget = await listen(closed);
        closed.close();
      },
    ],
    [
      504,
      '/proxy/slow',
      'Upstream request timed out',
      () => {
        mockEnvironment.proxyTimeout = 100;
      },
    ],
    [
      508,
      '/proxy',
      'Proxy loop detected',
      () => {
        mockEnvironment.proxyTarget = `${proxyUrl}/proxy`;
      },
    ],
  ])('should return %d for %s when %s', async (status, path, message, setup) => {
    await setup();
    const response = await request(proxy).get(path);
    expect(response.status).toBe(status);
    expect(response.headers['x-proxy-error']).toBe('true');
    expect(response.headers['access-control-allow-origin']).toBe('*');
    expect(response.body).toEqual({ error: { message } });
  });
});
