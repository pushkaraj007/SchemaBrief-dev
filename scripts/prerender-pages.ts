import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DEFAULT_GOOGLE_SITE_VERIFICATION,
  PRIMARY_PUBLIC_ORIGIN,
  PUBLIC_SEO_ROUTES,
  buildAiCatalogJson,
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildRobotsTxt,
  buildSecurityTxt,
  buildSitemapXml,
  getIndexNowKey,
  injectRouteSeoMeta,
} from '../server/seoMeta.ts';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

function resolveBuildOrigin(): string {
  const explicit = (process.env.PUBLIC_APP_URL || process.env.CANONICAL_URL || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\//i.test(explicit)) return explicit;
  return PRIMARY_PUBLIC_ORIGIN;
}

async function prerender(): Promise<void> {
  const origin = resolveBuildOrigin();
  const verification =
    (process.env.GOOGLE_SITE_VERIFICATION || '').trim() || DEFAULT_GOOGLE_SITE_VERIFICATION;

  const baseHtmlPath = path.join(DIST_DIR, 'index.html');
  const templateHtml = await fs.readFile(baseHtmlPath, 'utf-8');

  // 1. Pre-render every public SEO route with route-specific meta, JSON-LD, and <noscript>
  for (const route of PUBLIC_SEO_ROUTES) {
    const rendered = injectRouteSeoMeta(templateHtml, route.path, origin, verification);
    const outFile =
      route.path === '/'
        ? baseHtmlPath
        : path.join(DIST_DIR, `${route.path.replace(/^\/+/, '')}.html`);
    await fs.writeFile(outFile, rendered, 'utf-8');
  }

  // 2. Pre-render 404.html with noindex, follow so Cloudflare Pages returns HTTP 404 without soft-404 bloat
  const notFoundHtml = injectRouteSeoMeta(templateHtml, '/404', origin, verification);
  await fs.writeFile(path.join(DIST_DIR, '404.html'), notFoundHtml, 'utf-8');

  // 3. Emit fresh crawler discovery files into dist/
  await fs.writeFile(path.join(DIST_DIR, 'robots.txt'), buildRobotsTxt(origin), 'utf-8');
  await fs.writeFile(path.join(DIST_DIR, 'sitemap.xml'), buildSitemapXml(origin), 'utf-8');
  await fs.writeFile(path.join(DIST_DIR, 'llms.txt'), buildLlmsTxt(origin), 'utf-8');
  await fs.writeFile(path.join(DIST_DIR, 'llms-full.txt'), buildLlmsFullTxt(origin), 'utf-8');
  await fs.mkdir(path.join(DIST_DIR, '.well-known'), { recursive: true });
  await fs.writeFile(
    path.join(DIST_DIR, '.well-known', 'security.txt'),
    buildSecurityTxt(origin),
    'utf-8',
  );
  await fs.writeFile(
    path.join(DIST_DIR, '.well-known', 'ai-catalog.json'),
    JSON.stringify(buildAiCatalogJson(origin), null, 2),
    'utf-8',
  );

  // 4. Emit deterministic IndexNow verification key file for Bing / DuckDuckGo / Copilot
  const indexNowKey = getIndexNowKey(origin, process.env.INDEXNOW_KEY);
  await fs.writeFile(path.join(DIST_DIR, `${indexNowKey}.txt`), indexNowKey, 'utf-8');

  console.log(
    `[prerender] Generated ${PUBLIC_SEO_ROUTES.length} SEO routes, 404.html, robots.txt, sitemap.xml, llms.txt, ai-catalog.json, security.txt, and ${indexNowKey}.txt for ${origin}`,
  );
}

prerender().catch((err) => {
  console.error('[prerender] Failed:', err);
  process.exit(1);
});
