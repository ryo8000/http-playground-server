import {
  resolveProxy,
  resolveResponseHeaders,
  upstreamError,
} from '../../../src/services/proxy.js';

const PROXY_ID = 'proxy-id';
const ORIGIN = 'https://example.com';
const ERROR_HEADERS = {
  'X-Proxy-Error': 'true',
  'Access-Control-Allow-Origin': ORIGIN,
  'Access-Control-Expose-Headers': 'X-Proxy-Error',
};

describe('resolveProxy', () => {
  it.each([
    ['http://upstream.test', '/users?id=1', 'http://upstream.test/users?id=1'],
    ['http://upstream.test/api/', '/users', 'http://upstream.test/api/users'],
    ['http://upstream.test/api', '?id=1', 'http://upstream.test/api?id=1'],
    ['http://upstream.test/api', '/', 'http://upstream.test/api/'],
    ['http://upstream.test/api', '//foo/bar', 'http://upstream.test/api//foo/bar'],
    ['http://upstream.test/api', '/../%2e%2e/users', 'http://upstream.test/api/users'],
    ['http://upstream.test/api', '/a/b/..', 'http://upstream.test/api/a/'],
    ['http://upstream.test/api', '/a\\b|c^', 'http://upstream.test/api/a\\b|c^'],
    ['http://upstream.test/api', '/..\\..%2F..%5cadmin', 'http://upstream.test/api/%5cadmin'],
    [
      'https://upstream.test/api?key=k',
      "/users?id=1&delay=500&del%61y=500&q='a%20b'",
      "https://upstream.test/api/users?key=k&id=1&q='a%20b'",
    ],
  ])('should resolve %s with %s to %s', (proxyTarget, url, expected) => {
    const result = resolveProxy(proxyTarget, url, {}, PROXY_ID, ORIGIN);
    expect(result.ok && `${result.url.origin}${result.path}`).toBe(expected);
  });

  it.each([
    [undefined, `1.1 ${PROXY_ID}`],
    ['1.1 other', `1.1 other, 1.1 ${PROXY_ID}`],
  ])(
    'should forward headers without Host or hop-by-hop headers when Via is %j',
    (via, expectedVia) => {
      expect(
        resolveProxy(
          'http://upstream.test',
          '/',
          {
            host: 'localhost:8000',
            connection: 'keep-alive, X-Custom',
            'keep-alive': 'timeout=5',
            'transfer-encoding': 'chunked',
            'x-custom': 'dropped',
            accept: '*/*',
            via,
          },
          PROXY_ID,
          ORIGIN,
        ),
      ).toEqual({
        ok: true,
        url: new URL('http://upstream.test/'),
        path: '/',
        headers: { accept: '*/*', via: expectedVia },
      });
    },
  );

  it('should return 403 when the proxy is not enabled', () => {
    expect(resolveProxy('', '/', {}, PROXY_ID, ORIGIN)).toEqual({
      ok: false,
      status: 403,
      headers: ERROR_HEADERS,
      body: { error: { message: 'Proxy is not enabled' } },
    });
  });

  it('should return 508 when the request already passed through this proxy', () => {
    expect(
      resolveProxy('http://upstream.test', '/', { via: `1.1 ${PROXY_ID}` }, PROXY_ID, ORIGIN),
    ).toEqual({
      ok: false,
      status: 508,
      headers: ERROR_HEADERS,
      body: { error: { message: 'Proxy loop detected' } },
    });
  });
});

describe('resolveResponseHeaders', () => {
  it.each([
    [undefined, undefined, `1.1 ${PROXY_ID}`, undefined],
    [
      '1.1 other',
      'http://upstream.test/api/login?x=1',
      `1.1 other, 1.1 ${PROXY_ID}`,
      '/proxy/login?x=1',
    ],
    [undefined, '/api', `1.1 ${PROXY_ID}`, '/proxy'],
    [undefined, '/apiv2/login', `1.1 ${PROXY_ID}`, '/apiv2/login'],
    [undefined, 'http://other.test/api/login', `1.1 ${PROXY_ID}`, 'http://other.test/api/login'],
    [undefined, '//upstream.test/api/login', `1.1 ${PROXY_ID}`, '//upstream.test/api/login'],
  ])(
    'should resolve Via %j and Location %j to %j and %j',
    (via, location, expectedVia, expectedLocation) => {
      expect(
        resolveResponseHeaders(
          {
            connection: 'close',
            'content-type': 'text/plain',
            'set-cookie': ['a=1', 'b=2'],
            via,
            location,
          },
          'http://upstream.test/api/',
          PROXY_ID,
          '/proxy',
        ),
      ).toEqual({
        'content-type': 'text/plain',
        'set-cookie': ['a=1', 'b=2'],
        via: expectedVia,
        ...(expectedLocation !== undefined && { location: expectedLocation }),
      });
    },
  );
});

describe('upstreamError', () => {
  it.each([
    [true, 504, 'Upstream request timed out'],
    [false, 502, 'Upstream connection failed'],
  ])('should return %s → %d', (timedOut, status, message) => {
    expect(upstreamError(timedOut, ORIGIN)).toEqual({
      ok: false,
      status,
      headers: ERROR_HEADERS,
      body: { error: { message } },
    });
  });
});
