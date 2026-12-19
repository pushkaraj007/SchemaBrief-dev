import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { ROOT_DIR, loadServerConfig } from './server/config.ts';
import { createErrorHandler } from './server/errorHandler.ts';
import {
  applySecurityHeaders,
  attachRequestId,
  sendCompressedText,
  structuredRequestLogger,
} from './server/middleware.ts';
import {
  buildHtmlDiscoveryHeaders,
  registerCoreRoutes,
  resolveRequestOrigin,
} from './server/routes.ts';
import { injectRouteSeoMeta } from './server/seoMeta.ts';

async function startServer() {
  const config = loadServerConfig();
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Core middleware pipeline (zero user data logged, iframe-safe CSP)
  app.use(attachRequestId());
  app.use(applySecurityHeaders(config.isProduction));
  app.use(structuredRequestLogger(config.isProduction));

  // Redirects, crawler discovery endpoints, manifest, and /api/health
  registerCoreRoutes(app, config);

  // SPA serving with per-route SSR SEO meta + semantic <noscript> injection
  if (!config.isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'custom',
    });

    app.use(vite.middlewares);

    app.use('*', async (req, res, next) => {
      try {
        const origin = resolveRequestOrigin(req, config);
        const rawTemplate = await fs.readFile(path.join(ROOT_DIR, 'index.html'), 'utf-8');
        const withSeo = injectRouteSeoMeta(
          rawTemplate,
          req.originalUrl,
          origin,
          config.googleSiteVerification,
        );
        const transformed = await vite.transformIndexHtml(req.originalUrl, withSeo);
        sendCompressedText(
          req,
          res,
          transformed,
          'text/html; charset=utf-8',
          'public, max-age=60',
          buildHtmlDiscoveryHeaders(req.originalUrl, origin),
        );
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });
  } else {
    const distDir = path.join(ROOT_DIR, 'dist');
    const prodTemplate = await fs.readFile(path.join(distDir, 'index.html'), 'utf-8');
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        immutable: true,
        maxAge: '1y',
      }),
    );
    app.use(express.static(distDir, { index: false, maxAge: '1h' }));
    app.get('*', (req, res) => {
      const origin = resolveRequestOrigin(req, config);
      const html = injectRouteSeoMeta(
        prodTemplate,
        req.originalUrl,
        origin,
        config.googleSiteVerification,
      );
      sendCompressedText(
        req,
        res,
        html,
        'text/html; charset=utf-8',
        'public, max-age=300, stale-while-revalidate=600',
        buildHtmlDiscoveryHeaders(req.originalUrl, origin),
      );
    });
  }

  // Centralized error handler (registered last)
  app.use(createErrorHandler(config.isProduction));

  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(
      JSON.stringify({
        level: 'info',
        service: 'schemabrief',
        version: config.appVersion,
        env: config.nodeEnv,
        message: `SchemaBrief server listening on http://localhost:${config.port}`,
      }),
    );
  });

  // Graceful shutdown for clean container/process restarts
  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(JSON.stringify({ level: 'info', message: `Received ${signal}, shutting down...` }));
    const forceTimer = setTimeout(() => process.exit(1), 8_000);
    forceTimer.unref();
    server.close((err) => {
      if (err) {
        console.error(JSON.stringify({ level: 'error', message: err.message }));
        process.exit(1);
      }
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error(
    JSON.stringify({
      level: 'fatal',
      message: err instanceof Error ? err.message : String(err),
    }),
  );
  process.exit(1);
});
