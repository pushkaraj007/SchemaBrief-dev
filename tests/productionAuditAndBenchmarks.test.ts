import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AI_CRAWLER_AGENTS,
  LEGACY_REDIRECT_MAP,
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
  resolveCanonicalOrigin,
} from '../server/seoMeta.ts';
import { CLIENT_SEO_ROUTES } from '../src/seo/clientRouteSeo.ts';
import { parseSchemaInput } from '../src/engine/ddlParser.ts';
import { analyzeSchema } from '../src/engine/schemaAnalyzer.ts';
import { parseSmartCsvText } from '../src/engine/smartTabularParser.ts';
import { validateSqlAgainstSchema } from '../src/engine/sqlValidator.ts';

function walkCodeFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      out.push(...walkCodeFiles(full));
    } else if (/\.(ts|tsx|js|jsx|html)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('SchemaBrief Production Audits, Security & Benchmarks', () => {
  it('benchmarks 10,000-row messy CSV parsing throughput and type inference', () => {
    const regions = ['North America', 'EMEA', 'APAC', 'LATAM'];
    const lines = [
      'Quarterly Commerce Export — Finance Dept',
      'order_id,customer_code,order_date,region,gross_revenue,discount_pct,notes',
    ];
    for (let i = 1; i <= 10_000; i++) {
      const region = regions[i % regions.length];
      const day = String((i % 28) + 1).padStart(2, '0');
      const month = String((i % 12) + 1).padStart(2, '0');
      const rev = `$${(1200 + (i % 950) * 17.5).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
      const disc = `${((i % 15) * 0.5).toFixed(1)}%`;
      lines.push(
        `ORD-${10000 + i},C-${100 + (i % 500)},2025-${month}-${day},${region},"${rev}",${disc},"Batch, ok #${i}"`,
      );
    }
    const csv = lines.join('\n');

    const start = performance.now();
    const parsed = parseSmartCsvText(csv, 'orders_10k.csv');
    const elapsedMs = performance.now() - start;

    expect(parsed.rowCount).toBe(10_000);
    expect(parsed.cleanedRows.length).toBe(10_000);
    expect(parsed.columns.length).toBe(7);
    expect(parsed.columns.find((c) => c.name === 'gross_revenue')?.inferredUnit).toBe('currency');
    expect(parsed.columns.find((c) => c.name === 'discount_pct')?.inferredUnit).toBe('percent');
    expect(parsed.columns.find((c) => c.name === 'order_date')?.sqlType).toBe('DATE');
    // Must stay fast enough for responsive browser-local usage (< 1500ms for 10k rows)
    expect(elapsedMs).toBeLessThan(1500);
    console.log(
      `[BENCHMARK] Smart CSV Parser: 10,000 rows parsed & typed in ${elapsedMs.toFixed(1)}ms (${Math.round(10_000 / (elapsedMs / 1000)).toLocaleString()} rows/sec)`,
    );
  });

  it('benchmarks 50-table SQL DDL parsing, FK inference, shadow detection & join-trap analysis', () => {
    const chunks: string[] = [
      `CREATE TABLE CUSTOMERS (cust_id INT PRIMARY KEY, company_name VARCHAR(120), region VARCHAR(24), status VARCHAR(16));`,
      `CREATE TABLE CUSTOMERS_HIST (hist_id INT PRIMARY KEY, cust_id INT, company_name VARCHAR(120), region VARCHAR(24), dt_eff DATE);`,
    ];
    for (let i = 1; i <= 48; i++) {
      chunks.push(
        `CREATE TABLE FACT_BATCH_${i} (id INT PRIMARY KEY, cust_id INT REFERENCES CUSTOMERS(cust_id), region VARCHAR(24), status VARCHAR(16), amount_usd DECIMAL(14,2), order_date DATE);`,
      );
    }
    const ddl = chunks.join('\n\n');

    const start = performance.now();
    const parsed = parseSchemaInput(ddl, 'enterprise_50.sql', 'ddl');
    const analyzed = analyzeSchema(parsed, { tables: {}, columns: {} });
    const elapsedMs = performance.now() - start;

    expect(analyzed.tables.length).toBe(50);
    expect(analyzed.tables.find((t) => t.name === 'CUSTOMERS_HIST')?.role).toBe('shadow');
    expect(analyzed.edges.some((e) => e.kind === 'declared' || e.kind === 'inferred')).toBe(
      true,
    );
    expect(analyzed.edges.some((e) => e.kind === 'trap')).toBe(true);
    expect(elapsedMs).toBeLessThan(250);
    console.log(
      `[BENCHMARK] DDL + Schema Analyzer: 50 tables & ${analyzed.edges.length} edges analyzed in ${elapsedMs.toFixed(1)}ms`,
    );
  });

  it('validates read-only SQL security, adversarial injections, CTEs, and validation latency', () => {
    const ddl = `
      CREATE TABLE CUSTOMERS (cust_id VARCHAR PRIMARY KEY, company_name VARCHAR, region VARCHAR);
      CREATE TABLE CUSTOMERS_HIST (hist_id INT PRIMARY KEY, cust_id VARCHAR, company_name VARCHAR);
      CREATE TABLE ORDERS (order_id VARCHAR PRIMARY KEY, cust_id VARCHAR REFERENCES CUSTOMERS(cust_id), region VARCHAR, gross_revenue DOUBLE);
    `;
    const analyzed = analyzeSchema(parseSchemaInput(ddl, 'test.sql', 'ddl'), {
      tables: {},
      columns: {},
    });

    // Safe complex CTE + string literal containing "DELETE"
    const cteOk = validateSqlAgainstSchema(
      `WITH paid AS (SELECT o.cust_id, o.gross_revenue FROM ORDERS o WHERE o.order_id != 'DELETE_TEST')
       SELECT c.company_name, SUM(p.gross_revenue) AS total_rev
       FROM paid p JOIN CUSTOMERS c ON p.cust_id = c.cust_id
       GROUP BY 1 ORDER BY 2 DESC LIMIT 10;`,
      analyzed,
      'DuckDB',
    );
    expect(cteOk.valid).toBe(true);
    expect(cteOk.readOnlySafe).toBe(true);

    // DuckDB native SUMMARIZE statement allowed
    const summarizeOk = validateSqlAgainstSchema('SUMMARIZE SELECT * FROM ORDERS;', analyzed, 'DuckDB');
    expect(summarizeOk.valid).toBe(true);

    // Block all destructive write / injection vectors
    const attacks = [
      'DROP TABLE ORDERS;',
      'DELETE FROM ORDERS WHERE 1=1;',
      'UPDATE ORDERS SET gross_revenue = 0;',
      'INSERT INTO ORDERS VALUES (1, 1, \'NA\', 0);',
      'SELECT * FROM ORDERS; DROP TABLE CUSTOMERS;',
      'COPY ORDERS TO \'leak.csv\';',
      'ATTACH \'other.db\' AS ext;',
    ];
    for (const q of attacks) {
      const res = validateSqlAgainstSchema(q, analyzed, 'DuckDB');
      expect(res.valid, `Expected attack to be blocked: ${q}`).toBe(false);
      expect(res.readOnlySafe, `Expected readOnlySafe=false: ${q}`).toBe(false);
    }

    // Shadow table warning + unknown column error + syntax balance check
    const shadowRes = validateSqlAgainstSchema('SELECT * FROM CUSTOMERS_HIST;', analyzed, 'DuckDB');
    expect(shadowRes.issues.some((i) => i.code === 'SHADOW_TABLE')).toBe(true);

    const unclosedRes = validateSqlAgainstSchema(
      'SELECT SUM(gross_revenue FROM ORDERS;',
      analyzed,
      'DuckDB',
    );
    expect(unclosedRes.valid).toBe(false);
    expect(unclosedRes.issues.some((i) => i.code === 'SYNTAX_ERROR')).toBe(true);

    // Benchmark 500 validations
    const start = performance.now();
    for (let i = 0; i < 500; i++) {
      validateSqlAgainstSchema(
        'SELECT c.company_name, SUM(o.gross_revenue) FROM ORDERS o JOIN CUSTOMERS c ON o.cust_id = c.cust_id GROUP BY 1;',
        analyzed,
        'DuckDB',
      );
    }
    const elapsedMs = performance.now() - start;
    expect(elapsedMs / 500).toBeLessThan(2);
    console.log(
      `[BENCHMARK] SQL Safety Validator: 500 queries in ${elapsedMs.toFixed(1)}ms (${(elapsedMs / 500).toFixed(3)}ms/query)`,
    );
  });

  it('enforces strict SEO meta, AI crawler discovery (llms.txt/robots.txt), JSON-LD, sitemap, manifest, and redirects', () => {
    const origin = 'https://schemabrief.example.run.app';
    const baseHtml = fs.readFileSync(path.resolve('index.html'), 'utf-8');

    expect(PUBLIC_SEO_ROUTES.length).toBeGreaterThanOrEqual(9);

    for (const route of PUBLIC_SEO_ROUTES) {
      expect(route.title.length, `Title length for ${route.path}`).toBeGreaterThanOrEqual(30);
      expect(route.title.length, `Title length for ${route.path}`).toBeLessThanOrEqual(60);
      expect(route.title, `Brand name in title for ${route.path}`).toContain('SchemaBrief');
      expect(route.description.length, `Description length for ${route.path}`).toBeGreaterThanOrEqual(
        120,
      );
      expect(route.description.length, `Description length for ${route.path}`).toBeLessThanOrEqual(
        160,
      );

      const rendered = injectRouteSeoMeta(baseHtml, route.path, origin, 'test-gsc-token');
      const expectedCanonical = `${origin}${route.path === '/' ? '/' : route.path}`;
      expect(rendered).toContain(`<link rel="canonical" href="${expectedCanonical}" />`);
      expect(rendered).toContain(`<link rel="alternate" hreflang="en" href="${expectedCanonical}" />`);
      expect(rendered).toContain(
        `<link rel="alternate" hreflang="x-default" href="${expectedCanonical}" />`,
      );
      expect(rendered).toContain(
        `<link rel="alternate" type="text/plain" title="SchemaBrief LLM Summary" href="${origin}/llms.txt" />`,
      );
      expect(rendered).toContain(
        `<link rel="sitemap" type="application/xml" title="Sitemap" href="${origin}/sitemap.xml" />`,
      );
      expect(rendered).toContain(
        `<link rel="ai-catalog" type="application/json" href="${origin}/.well-known/ai-catalog.json" />`,
      );
      expect(rendered).toContain('max-image-preview:large');
      expect(rendered).toContain(`<meta name="google-site-verification" content="test-gsc-token" />`);
      expect(rendered).toContain(`property="og:site_name" content="SchemaBrief"`);
      expect(rendered).toContain(`property="og:locale" content="en_US"`);
      expect(rendered).toContain(`property="og:title"`);
      expect(rendered).toContain(`property="og:url" content="${expectedCanonical}"`);
      expect(rendered).toContain(`property="og:image" content="${origin}/og-card.png"`);
      expect(rendered).toContain(`name="twitter:card" content="summary_large_image"`);
      expect(rendered).toContain(`name="twitter:image" content="${origin}/og-card.png"`);
      // Route-specific semantic HTML inside #root (outside <noscript>) for static SEO/GEO & AI crawlers
      expect(route.h1.length, `H1 length for ${route.path}`).toBeLessThanOrEqual(150);
      expect(rendered).toMatch(new RegExp(`<h1[^>]*>${route.h1.replace(/&/g, '&amp;').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</h1>`));
      expect(rendered.split('<noscript>')[0]).toContain('<h1');
      expect(rendered).toContain('application/ld+json');

      const ldMatches = [
        ...rendered.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g),
      ];
      expect(ldMatches.length).toBeGreaterThanOrEqual(route.path === '/' ? 4 : 2);
      const types = new Set<string>();
      for (const m of ldMatches) {
        const parsed = JSON.parse(m[1]) as { '@context'?: string; '@type'?: string };
        expect(parsed['@context']).toBe('https://schema.org');
        expect(parsed['@type']).toBeTruthy();
        if (parsed['@type']) types.add(parsed['@type']);
      }
      expect(types.has('WebApplication')).toBe(true);
      if (route.path !== '/') {
        expect(types.has('BreadcrumbList')).toBe(true);
      }
    }

    // Unknown paths must render noindex, follow to prevent soft-404 index bloat
    const unknownHtml = injectRouteSeoMeta(baseHtml, '/nonexistent-typo-path', origin);
    expect(unknownHtml).toContain('<meta name="robots" content="noindex, follow" />');

    // Root route must include Organization, WebSite, WebApplication, FAQPage & GSC tag
    const homeHtml = injectRouteSeoMeta(baseHtml, '/', origin);
    expect(homeHtml).toContain(
      '<meta name="google-site-verification" content="ohbQYhGt_6k80gTKkxb_7GI4sLrIylqDg7_oeadQHf8" />',
    );
    expect(homeHtml).toContain(
      '<meta name="msvalidate.01" content="42EAA914A5C5E1A15F79F905BFF129F7" />',
    );
    expect(homeHtml).toContain('"@type":"Organization"');
    expect(homeHtml).toContain('"@type":"WebSite"');
    expect(homeHtml).toContain('"@type":"WebApplication"');
    expect(homeHtml).toContain('"@type":"FAQPage"');

    // Image-enhanced XML Sitemap lists every public route cleanly
    const sitemap = buildSitemapXml(origin);
    expect(sitemap).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"');
    expect(sitemap).toContain('xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"');
    for (const route of PUBLIC_SEO_ROUTES) {
      const expectedLoc = `${origin}${route.path === '/' ? '/' : route.path}`;
      expect(sitemap).toContain(`<loc>${expectedLoc}</loc>`);
    }

    // robots.txt explicitly allows major search & AI crawlers and references sitemap + llms.txt
    const robotsTxt = buildRobotsTxt(origin);
    for (const bot of AI_CRAWLER_AGENTS) {
      expect(robotsTxt).toContain(`User-agent: ${bot}`);
    }
    expect(robotsTxt).toContain(`Sitemap: ${origin}/sitemap.xml`);
    expect(robotsTxt).toContain(`${origin}/llms.txt`);

    // llms.txt & llms-full.txt expose all public routes cleanly for AI search/assistants
    const llms = buildLlmsTxt(origin);
    const llmsFull = buildLlmsFullTxt(origin);
    for (const route of PUBLIC_SEO_ROUTES) {
      const url = `${origin}${route.path === '/' ? '/' : route.path}`;
      if (route.path !== '/') expect(llms).toContain(url);
      expect(llmsFull).toContain(url);
    }

    // security.txt, ai-catalog.json, IndexNow key, and manifest.webmanifest are valid
    expect(buildSecurityTxt(origin)).toContain(`Canonical: ${origin}/.well-known/security.txt`);
    const aiCatalog = buildAiCatalogJson(origin) as { tools: Array<{ url: string }> };
    expect(aiCatalog.tools.length).toBe(PUBLIC_SEO_ROUTES.length);
    expect(getIndexNowKey(origin)).toMatch(/^[a-f0-9]{32}$/);
    expect(CLIENT_SEO_ROUTES.length).toBe(PUBLIC_SEO_ROUTES.length);
    for (const r of CLIENT_SEO_ROUTES) {
      if (r.path !== '/') {
        expect(r.howToSteps?.length, `Client HowTo steps for ${r.path}`).toBeGreaterThanOrEqual(3);
        expect(r.faqItems?.length, `Client FAQs for ${r.path}`).toBeGreaterThanOrEqual(1);
      }
    }
    const manifest = JSON.parse(
      fs.readFileSync(path.resolve('public/manifest.webmanifest'), 'utf-8'),
    ) as { name: string; shortcuts: Array<{ url: string }> };
    expect(manifest.name).toContain('SchemaBrief');
    expect(manifest.shortcuts.length).toBeGreaterThanOrEqual(4);

    // Every legacy redirect points to a real public route and is mirrored in public/_redirects
    const publicPaths = new Set(PUBLIC_SEO_ROUTES.map((r) => r.path));
    const cfRedirects = fs.readFileSync(path.resolve('public/_redirects'), 'utf-8');
    for (const [source, target] of Object.entries(LEGACY_REDIRECT_MAP)) {
      expect(publicPaths.has(target), `Invalid redirect target: ${target}`).toBe(true);
      expect(cfRedirects, `Missing Cloudflare Pages redirect for ${source}`).toContain(
        `${source} ${target} 301`,
      );
    }

    // Production/proxy origin resolver must never leak legacy autoblogger-writes or raw Cloud Run URLs
    expect(
      resolveCanonicalOrigin({
        envAppUrl: 'https://autoblogger-writes-415043246197.asia-southeast1.run.app',
        host: 'autoblogger-writes-415043246197.asia-southeast1.run.app',
        nodeEnv: 'production',
      }),
    ).toBe(PRIMARY_PUBLIC_ORIGIN);
    expect(
      resolveCanonicalOrigin({
        envAppUrl: 'https://autoblogger-writes-415043246197.asia-southeast1.run.app',
        forwardedHost: 'schemabrief.ai.studio',
        forwardedProto: 'https',
        nodeEnv: 'production',
      }),
    ).toBe('https://schemabrief.ai.studio');
  });

  it('passes zero-leak, zero-bloat, and no-unsafe-sink static production checks', () => {
    // 1. Public folder contains zero leftover app images/PDFs (allow official brand icons & chat attachments)
    const ALLOWED_BRAND_ICONS = new Set([
      'favicon-48x48.png',
      'favicon-96x96.png',
      'apple-touch-icon.png',
      'icon-192.png',
      'icon-512.png',
      'og-card.png',
    ]);
    const publicEntries = (fs.readdirSync(path.resolve('public'), { recursive: true }) as string[]).filter(
      (f) => !f.replace(/\\/g, '/').startsWith('assets/aistudio'),
    );
    const disallowedAssets = publicEntries.filter(
      (f) => /\.(png|jpe?g|webp|gif|pdf|mp4|mov)$/i.test(f) && !ALLOWED_BRAND_ICONS.has(f),
    );
    expect(disallowedAssets).toEqual([]);
    expect(publicEntries).toContain('favicon.svg');
    expect(publicEntries).toContain('favicon-48x48.png');
    expect(publicEntries).toContain('icon-512.png');
    // Verify favicon.ico is a genuine ICO resource (not a disguised oversized JPEG)
    const icoBuf = fs.readFileSync(path.resolve('public/favicon.ico'));
    expect(icoBuf.length).toBeLessThan(10_000);
    expect([icoBuf[0], icoBuf[1], icoBuf[2], icoBuf[3]]).toEqual([0, 0, 1, 0]);

    // 2. Scan src/ and server/ for forbidden sinks, leaks, or legacy autopilot/firebase remnants
    const codeFiles = [
      ...walkCodeFiles(path.resolve('src')),
      ...walkCodeFiles(path.resolve('server')),
      path.resolve('server.ts'),
    ];
    for (const file of codeFiles) {
      const content = fs.readFileSync(file, 'utf-8');
      expect(content, `Forbidden dangerouslySetInnerHTML in ${file}`).not.toContain(
        'dangerouslySetInnerHTML',
      );
      expect(content, `Forbidden window.alert in ${file}`).not.toMatch(/\bwindow\.alert\s*\(/);
      expect(content, `Forbidden window.open in ${file}`).not.toMatch(/\bwindow\.open\s*\(/);
      expect(content, `Forbidden eval() in ${file}`).not.toMatch(/\beval\s*\(/);
      expect(content, `Leftover firebase reference in ${file}`).not.toMatch(/\bfirebase\b/i);
      expect(content, `Leftover autopilot reference in ${file}`).not.toMatch(/\bautopilot\b/i);
    }

    // 3. index.html includes only the authorized Google tag and no unauthorized third-party trackers
    const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf-8');
    expect(indexHtml).toContain('https://www.googletagmanager.com/gtm.js?id=GTM-MCB2R32R');
    expect(indexHtml).not.toMatch(/mixpanel|segment|hotjar|facebook\.net|clarity\.ms/i);
  });
});
