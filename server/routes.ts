import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ServerConfig } from './config.ts';
import { ROOT_DIR } from './config.ts';
import { createApiRateLimiter, sendCompressedText } from './middleware.ts';
import {
  LEGACY_REDIRECT_MAP,
  buildAiCatalogJson,
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildRobotsTxt,
  buildSecurityTxt,
  buildSitemapXml,
  getIndexNowKey,
  isKnownPublicRoute,
  normalizePathname,
  resolveCanonicalOrigin,
  resolveRouteSeoSpec,
} from './seoMeta.ts';

export function resolveRequestOrigin(req: express.Request, config: ServerConfig): string {
  return resolveCanonicalOrigin({
    explicitPublicUrl: config.explicitPublicUrl,
    envAppUrl: config.envAppUrl,
    forwardedProto: req.headers['x-forwarded-proto'] as string | undefined,
    forwardedHost: req.headers['x-forwarded-host'] as string | undefined,
    host: req.get('host'),
    protocol: req.protocol,
    nodeEnv: config.nodeEnv,
    port: config.port,
  });
}

export function buildHtmlDiscoveryHeaders(
  pathname: string,
  origin: string,
): Record<string, string> {
  const known = isKnownPublicRoute(pathname);
  const spec = resolveRouteSeoSpec(pathname);
  const safeOrigin = origin.replace(/\/+$/, '');
  const canonicalUrl = `${safeOrigin}${spec.path === '/' ? '/' : spec.path}`;
  return {
    'X-Robots-Tag': known ? spec.robots : 'noindex, follow',
    Link: `<${canonicalUrl}>; rel="canonical", <${safeOrigin}/llms.txt>; rel="alternate"; type="text/plain"`,
  };
}

export function registerCoreRoutes(app: express.Express, config: ServerConfig): void {
  // Real HTTP 301 permanent redirects for legacy & synonym SEO URLs
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const clean = normalizePathname(req.path);
    const target = LEGACY_REDIRECT_MAP[clean];
    if (target) {
      const qs = req.originalUrl.includes('?')
        ? req.originalUrl.slice(req.originalUrl.indexOf('?'))
        : '';
      res.redirect(301, `${target}${qs}`);
      return;
    }
    next();
  });

  // Search engine & AI crawler discovery endpoints
  app.get('/robots.txt', (req, res) => {
    const origin = resolveRequestOrigin(req, config);
    sendCompressedText(
      req,
      res,
      buildRobotsTxt(origin),
      'text/plain; charset=utf-8',
      'public, max-age=3600',
    );
  });

  app.get('/sitemap.xml', (req, res) => {
    const origin = resolveRequestOrigin(req, config);
    sendCompressedText(
      req,
      res,
      buildSitemapXml(origin),
      'application/xml; charset=utf-8',
      'public, max-age=3600',
    );
  });

  app.get('/llms.txt', (req, res) => {
    const origin = resolveRequestOrigin(req, config);
    sendCompressedText(
      req,
      res,
      buildLlmsTxt(origin),
      'text/plain; charset=utf-8',
      'public, max-age=3600',
      { 'X-Robots-Tag': 'index, follow' },
    );
  });

  app.get('/llms-full.txt', (req, res) => {
    const origin = resolveRequestOrigin(req, config);
    sendCompressedText(
      req,
      res,
      buildLlmsFullTxt(origin),
      'text/plain; charset=utf-8',
      'public, max-age=3600',
      { 'X-Robots-Tag': 'index, follow' },
    );
  });

  app.get('/.well-known/security.txt', (req, res) => {
    const origin = resolveRequestOrigin(req, config);
    sendCompressedText(
      req,
      res,
      buildSecurityTxt(origin),
      'text/plain; charset=utf-8',
      'public, max-age=86400',
    );
  });

  app.get('/.well-known/ai-catalog.json', (req, res) => {
    const origin = resolveRequestOrigin(req, config);
    sendCompressedText(
      req,
      res,
      JSON.stringify(buildAiCatalogJson(origin), null, 2),
      'application/json; charset=utf-8',
      'public, max-age=3600',
      { 'X-Robots-Tag': 'index, follow' },
    );
  });

  app.get('/:keyFile([a-f0-9]{32}\\.txt)', (req, res, next) => {
    const origin = resolveRequestOrigin(req, config);
    const expected = getIndexNowKey(origin, process.env.INDEXNOW_KEY);
    if (req.params.keyFile !== `${expected}.txt`) return next();
    sendCompressedText(req, res, expected, 'text/plain; charset=utf-8', 'public, max-age=3600');
  });

  app.get('/manifest.webmanifest', async (req, res, next) => {
    try {
      const filePath = path.join(
        ROOT_DIR,
        config.isProduction ? 'dist/manifest.webmanifest' : 'public/manifest.webmanifest',
      );
      const raw = await fs.readFile(filePath, 'utf-8');
      sendCompressedText(
        req,
        res,
        raw,
        'application/manifest+json; charset=utf-8',
        'public, max-age=86400',
      );
    } catch (err) {
      next(err);
    }
  });

  // Rate-limited API router
  const apiRouter = express.Router();
  apiRouter.use(createApiRateLimiter(config.apiRateLimitPerMin));

  apiRouter.get('/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'schemabrief',
      version: config.appVersion,
      mode: 'browser-local',
      uptimeSec: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  apiRouter.use((_req, res) => {
    res.status(404).json({
      ok: false,
      error: 'API endpoint not found. SchemaBrief processes all user data locally in the browser.',
    });
  });

  app.use('/api', apiRouter);
}
