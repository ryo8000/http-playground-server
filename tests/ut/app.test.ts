import http from 'node:http';
import request from 'supertest';
import { app } from '../../src/app.js';
import { environment } from '../../src/env.js';
import { log } from '../../src/logger.js';

describe('App', () => {
  describe('GET /', () => {
    it('should return 200 OK', async () => {
      const response = await request(app).get('/');
      expect(response.status).toBe(200);
    });
  });

  describe('GET /mirror', () => {
    it('should return 200 OK', async () => {
      const response = await request(app).get('/mirror');
      expect(response.status).toBe(200);
    });
  });

  describe('GET /request', () => {
    it('should return 200 OK', async () => {
      const response = await request(app).get('/request');
      expect(response.status).toBe(200);
    });
  });

  describe('/proxy', () => {
    it('should return 403 when the proxy is not enabled', async () => {
      const response = await request(app).get('/proxy');
      expect(response.status).toBe(403);
    });

    it('should not answer CORS preflights for /proxy with the CORS middleware', async () => {
      const response = await request(app)
        .options('/proxy')
        .set('Origin', 'https://example.com')
        .set('Access-Control-Request-Method', 'PUT');
      expect(response.status).toBe(403);
      expect(response.headers['access-control-allow-methods']).toBeUndefined();
    });

    it('should not open an upstream request when the client disconnects during the delay', async () => {
      environment.proxyTarget = 'http://127.0.0.1:1';
      const upstreamRequest = jest.spyOn(http, 'request');
      try {
        await request(app)
          .post('/proxy/delayed?delay=200')
          .send('hello')
          .timeout(50)
          .catch(() => undefined);
        await new Promise((resolve) => setTimeout(resolve, 300));
        expect(upstreamRequest).not.toHaveBeenCalledWith(
          expect.anything(),
          expect.objectContaining({ path: '/delayed' }),
        );
      } finally {
        environment.proxyTarget = '';
      }
    });
  });

  describe('POST /shutdown', () => {
    it('should return 403 when shutdown is not enabled', async () => {
      const response = await request(app).post('/shutdown');
      expect(response.status).toBe(403);
    });
  });

  describe('GET /status', () => {
    it('should return 200 OK', async () => {
      const response = await request(app).get('/status/200');
      expect(response.status).toBe(200);
    });
  });

  describe('Error Handling', () => {
    it('should return 404 for non-existent routes', async () => {
      const response = await request(app).get('/non-existent-route');
      expect(response.status).toBe(404);
      expect(response.body).toEqual({
        error: {
          message: 'Resource not found',
        },
      });
    });

    it('should return 500 for server errors', async () => {
      const errorSpy = jest.spyOn(log, 'error');
      const response = await request(app).get('/exception');
      expect(response.status).toBe(500);
      expect(response.body).toEqual({
        error: {
          message: 'An unexpected error has occurred.',
        },
      });
      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(errorSpy).toHaveBeenCalledWith(
        { err: expect.objectContaining({ message: 'Intentional error' }) },
        'Unhandled error occurred',
      );
    });
  });
});
