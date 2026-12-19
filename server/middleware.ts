import crypto from 'node:crypto';
import zlib from 'node:zlib';
import type express from 'express';

/**
 * Generates an iframe-safe, WebAssembly-compatible Content Security Policy.
 * Keeps DuckDB-Wasm (jsDelivr + blob workers + wasm-unsafe-eval), Google Fonts,
 * and the authorized opt-out-aware Google Tag Manager container working cleanly.
 */
export function buildContentSecurityPolicy(isProduction: boolean): string {
  const scriptSrc = [
    "'self'",
    "'unsafe-inline'",
    "'wasm-unsafe-eval'",
    'https://www.googletagmanager.com',
    'https://cdn.jsdelivr.net',
    'https://static.cloudflareinsights.com',
    'blob:',
  ];
  const connectSrc = [
    "'self'",
    'https://cdn.jsdelivr.net',
    'https://www.googletagmanager.com',
    'https://www.google-analytics.com',
    'https://*.google-analytics.com',
    'https://analytics.google.com',
    'https://*.analytics.google.com',
    'https://cloudflareinsights.com',
    'blob:',
    'data:',
  ];
  if (!isProduction) {
    connectSrc.push('ws:', 'wss:');
  }
  return [
    "default-src 'self'",
    `script-src ${scriptSrc.join(' ')}`,
    "worker-src 'self' blob: https://cdn.jsdelivr.net",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https://www.googletagmanager.com https://www.google-analytics.com",
    `connect-src ${connectSrc.join(' ')}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

export function attachRequestId(): express.RequestHandler {
  return (_req, res, next) => {
    const id = crypto.randomBytes(6).toString('hex');
    res.locals.requestId = id;
    res.setHeader('X-Request-Id', id);
    next();
  };
}

export function applySecurityHeaders(isProduction: boolean): express.RequestHandler {
  const csp = buildContentSecurityPolicy(isProduction);
  return (_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-DNS-Prefetch-Control', 'on');
    res.setHeader('Content-Security-Policy', csp);
    if (isProduction) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
    }
    next();
  };
}

/**
 * Lightweight structured logger that records method, path, status, and duration
 * without ever inspecting or logging query payloads, headers, or user data.
 */
export function structuredRequestLogger(isProduction: boolean): express.RequestHandler {
  return (req, res, next) => {
    const started = Date.now();
    res.on('finish', () => {
      if (!isProduction && (req.path.startsWith('/src/') || req.path.startsWith('/node_modules/'))) {
        return;
      }
      if (req.path === '/api/health') return;
      const entry = {
        level: res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
        requestId: res.locals.requestId,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs: Date.now() - started,
      };
      if (res.statusCode >= 500) {
        console.error(JSON.stringify(entry));
      } else if (isProduction) {
        console.log(JSON.stringify(entry));
      }
    });
    next();
  };
}

/**
 * Simple in-memory fixed-window rate limiter for /api/* routes.
 */
export function createApiRateLimiter(maxPerMinute: number): express.RequestHandler {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  const windowMs = 60_000;

  return (req, res, next) => {
    const now = Date.now();
    if (buckets.size > 2_000) {
      for (const [k, v] of buckets) {
        if (v.resetAt <= now) buckets.delete(k);
      }
    }
    const key = req.ip || 'unknown';
    const current = buckets.get(key);
    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    current.count += 1;
    if (current.count > maxPerMinute) {
      res.setHeader('Retry-After', String(Math.ceil((current.resetAt - now) / 1000)));
      res.status(429).json({
        ok: false,
        error: 'Too many requests. Please wait a moment and try again.',
      });
      return;
    }
    next();
  };
}

export function sendCompressedText(
  req: express.Request,
  res: express.Response,
  body: string,
  contentType: string,
  cacheControl: string,
  extraHeaders?: Record<string, string>,
): void {
  res.status(200);
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('Vary', 'Accept-Encoding');
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      res.setHeader(k, v);
    }
  }

  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (body.length > 512 && acceptEncoding.includes('gzip')) {
    const compressed = zlib.gzipSync(Buffer.from(body, 'utf-8'));
    res.setHeader('Content-Encoding', 'gzip');
    res.end(compressed);
    return;
  }
  res.end(body);
}
