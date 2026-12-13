import { randomUUID } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import { pipeline } from 'node:stream';
import { Router } from 'express';
import { environment } from '../env.js';
import { log } from '../logger.js';
import { resolveProxy, resolveResponseHeaders, upstreamError } from '../services/proxy.js';

const proxyRouter = Router();

const PROXY_ID = randomUUID();

// A path pattern would make Express decode the path and reject malformed percent-encoding.
proxyRouter.use((req, res) => {
  // The client may have left during the delay middleware, after 'close' already fired.
  if (res.destroyed) {
    return;
  }

  // An absolute-form target (GET http://host/proxy/x) keeps its scheme and host in originalUrl.
  const originalPath = req.originalUrl.replace(/^[a-z][a-z\d+.-]*:\/\/[^/?#]*/i, '');
  const result = resolveProxy(
    environment.proxyTarget,
    // req.url turns /proxy?x into /?x.
    originalPath.slice(req.baseUrl.length),
    req.headers,
    PROXY_ID,
    environment.origin,
  );

  if (!result.ok) {
    res.set(result.headers);
    res.status(result.status).json(result.body);
    return;
  }

  const client = result.url.protocol === 'https:' ? https : http;
  const upstreamReq = client.request(result.url, {
    method: req.method,
    path: result.path,
    headers: result.headers,
    // A pooled socket the upstream just closed would fail with ECONNRESET, which Node does not retry.
    agent: false,
    timeout: environment.proxyTimeout,
  });

  let timedOut = false;
  upstreamReq.on('timeout', () => {
    timedOut = true;
    upstreamReq.destroy();
  });

  let responded = false;
  upstreamReq.on('error', (err) => {
    // Drain the body left paused on the destroyed request so the client connection stays usable.
    req.unpipe(upstreamReq);
    req.resume();
    // After a response, pipeline already ends or cuts res.
    if (responded || res.destroyed) {
      return;
    }

    log.error({ err }, 'Upstream request failed');
    const error = upstreamError(timedOut, environment.origin);
    res.set(error.headers);
    res.status(error.status).json(error.body);
  });

  upstreamReq.on('response', (upstreamRes) => {
    responded = true;
    const headers = resolveResponseHeaders(
      upstreamRes.headers,
      environment.proxyTarget,
      PROXY_ID,
      req.baseUrl,
    );
    // Set headers on the raw response; res.set() would append a charset to Content-Type.
    res.setHeaders(new Map(Object.entries(headers)));
    res.statusCode = upstreamRes.statusCode as number;
    // pipeline cuts res on a mid-stream upstream failure.
    pipeline(upstreamRes, res, () => {});
  });

  res.on('close', () => {
    if (!res.writableFinished) {
      upstreamReq.destroy();
    }
  });

  req.pipe(upstreamReq);
});

export { proxyRouter };
