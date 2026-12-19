# SchemaBrief

**Private, browser-local data workbench and SQL studio powered by DuckDB-Wasm.**

Status: **`v0.1.0` (Pre-1.0, active open-source development)**  
Live app: [schemabrief.pages.dev](https://schemabrief.pages.dev/) · Author: [Pushkaraj Chaudhari](https://pushkaraj-writes.ai.studio/) · License: [MIT](./LICENSE)

SchemaBrief lets you drop CSV, TSV, Excel (`.xlsx`/`.xls`), Parquet, DuckDB, SQLite, or SQL DDL files straight into your browser to profile columns, clean values with reversible audit trails, compare diffs, merge tables without VLOOKUP bugs, build interactive charts, and run DuckDB SQL—without uploading your files to any server.

## Studios

- **Explore** — Column histograms, search/filter/sort grid, pivot tables, source-locked cleaning steps, formula columns, and grouped Transform/Export actions.
- **Visuals** — Cross-filtering charts, live KPI strip, drag-to-resize layout, and 2× PNG, SVG, HTML, and PDF exports.
- **Diff** — Row- and schema-level comparison between two loaded tables with numeric deltas and exportable discrepancies.
- **Merge & Lookup** — VLOOKUP/XLOOKUP-style table merging with duplicate-key protection, plus an interactive Relationship Map.
- **Query Lab** — DuckDB-Wasm SQL IDE with Schema explorer, Visual Query Builder, Saved Snippets, optional BYOK AI prompt helper, read-only safety validation, chart preview, and execution history.

## Privacy & Architecture

```text
Browser Sandbox (DuckDB-Wasm Worker + IndexedDB)
  ├── Pre-flight file guards (extension, magic bytes, 50 MB warn / 250 MB cap)
  ├── Smart tabular parser + source-locked working copy & SQL audit log
  ├── Formula-injection neutralization on CSV / Excel exports
  └── Worker timeout (30s) & crash reset recovery

Static / SEO Node Server (Express)
  ├── No database, no authentication, no file-upload endpoints
  ├── Iframe-safe Content Security Policy & security headers
  ├── /api/health, HTTP 301 legacy redirects, robots.txt, sitemap.xml, llms.txt
  └── Structured JSON request logs (never logs queries or row payloads)
```

Read the full disclosures in [PRIVACY.md](./PRIVACY.md) and [SECURITY.md](./SECURITY.md).

## Local Development

**Requirements:** Node.js 20+

```bash
npm install
npm run dev      # Starts dev server on http://localhost:3000
npm run lint     # TypeScript typecheck (tsc --noEmit)
npm test         # Runs Vitest unit, security & audit tests
npm run build    # Production Vite build
```

Optional environment variables are documented in [`.env.example`](./.env.example).

## Branching Workflow

- **`main`** — Tagged releases (currently **`v0.1.0`**) kept stable and build-green.
- **`develop`** — Active integration branch for day-to-day features, UX improvements, and fixes.

See [CONTRIBUTING.md](./CONTRIBUTING.md) for commit and PR conventions.

## Roadmap (Toward `v1.0.0`)

- [ ] Split larger studio view files into smaller focused components
- [ ] Add end-to-end Playwright smoke tests for upload, diff, merge, and export flows
- [ ] Improve large-file streaming performance and keyboard navigation shortcuts
- [ ] Add community-reported parser presets and format edge-case fixtures

## Support & Links

- Bug reports & feature requests: [GitHub Issues](https://github.com/pushkaraj007/schemabrief/issues)
- Security vulnerabilities: [SECURITY.md](./SECURITY.md)
- Release history: [CHANGELOG.md](./CHANGELOG.md)
- Engineering write-ups: [`docs/`](./docs/)

## License

Released under the [MIT License](./LICENSE).
