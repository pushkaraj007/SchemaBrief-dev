---
title: "SchemaBrief"
tagline: "100% Browser-Local Data Workbench & SQL Studio (DuckDB-Wasm)"
live_url: "https://schemabrief.pages.dev"
stack: ["React 19", "TypeScript", "DuckDB-Wasm", "Apache Arrow", "IndexedDB", "React Flow", "Recharts", "SheetJS", "Tailwind CSS", "Vitest"]
status: "Production"
---

# SchemaBrief — 100% Browser-Local Data Workbench

> Inspect, clean, diff, merge (`VLOOKUP`/`XLOOKUP`), chart, and query CSVs, multi-sheet Excel files, and SQL schemas entirely inside a browser tab—zero uploads, zero backend database, zero login wall.

**Live:** [schemabrief.pages.dev](https://schemabrief.pages.dev)

---

## Problem

Analysts and engineers constantly deal with a painful middle ground between spreadsheets and full data warehouses:

- **Privacy blocks cloud tools:** Financial exports, payroll sheets, and customer CSVs cannot be uploaded to random online converters, BI SaaS apps, or AI chatbots.
- **Spreadsheets silently corrupt work:** One stray edit overwrites raw source numbers with no audit trail, and a `VLOOKUP` against a non-unique key quietly duplicates rows and inflates `SUM()` totals.
- **Corporate exports are messy:** Real `.xlsx` and `.csv` dumps arrive wrapped in report banners, currency strings (`"$1,240.50"`), `#DIV/0!` error tokens, mixed date formats, and trailing `Grand Total` rows that double-count metrics.
- **LLM Text-to-SQL prompts waste tokens and hallucinate:** Dumping a 50-table DDL into an LLM burns context, queries archival shadow tables (`*_HIST`), and generates unsafe many-to-many joins.

---

## Constraints

| Boundary | Requirement & Limit |
| :--- | :--- |
| **Privacy & Security** | Zero row data may leave the browser. No server database, no tracking scripts, no `eval()` / `dangerouslySetInnerHTML`. Optional AI must be direct-to-provider BYOK or local Ollama using **schema metadata only**. |
| **Compute & Main-Thread Latency** | Must parse 10,000 messy rows in `< 1.5s`, analyze 50-table schemas in `< 250ms`, and validate SQL in `< 2ms/query` without blocking React UI rendering. |
| **Storage & Persistence** | `localStorage` (~5 MB, synchronous) is unusable for multi-table datasets. Workspaces and snapshots must survive page reloads offline via async **IndexedDB**. |
| **Token Budget** | Optional Text-to-SQL context must prune large schemas to relevant tables + safe join paths so small local models (e.g., 7B Ollama) stay accurate and fast. |
| **Infrastructure Budget** | **$0/mo** analytical compute and storage cost—all OLAP execution runs on client hardware. |

---

## What I Built

A unified local-first workbench connecting **five studios** (`Explore & Clean`, `Visuals`, `Table Diff`, `Mix & Match`, `Query Lab`) to a single in-browser **DuckDB-Wasm** engine running inside a dedicated Web Worker.

```mermaid
flowchart LR
    In["CSV / Multi-Sheet XLSX / SQL DDL"] --> Parse["Smart Tabular & DDL Parser<br/>(Banners, Grand Totals, Types)"]
    Parse --> Worker["DuckDB-Wasm Worker<br/>(Columnar OLAP + __sb_orig_* Baselines)"]
    Worker <--> Arrow["Arrow Normalization<br/>(Dates, BigInt, Nulls)"]
    Arrow --> Studios["5 Lazy-Loaded Studios<br/>Explore · Visuals · Diff · Mix · SQL"]
    Studios <--> IDB["IndexedDB<br/>(Workspace + Named Snapshots)"]
    Studios -. "Pruned Metadata Brief Only" .-> AI["Optional BYOK / Local Ollama"]
    AI -. "SQL" .-> Val["Read-Only Lexical Validator"]
    Val -.-> Worker
```

### Core Runtime Responsibilities
- **Smart Ingestion Pipeline:** Detects true header rows below report banners, strips `Grand Total` / footnote rows, converts `#N/A` & `#DIV/0!` to SQL `NULL`, preserves leading-zero IDs (`zip`, `sku`), and materializes explicit typed DuckDB tables.
- **Source-Locked Data Governance:** Newly loaded tables open **read-only** by default. Clicking a cell opens a safe inspector (*Copy*, *Duplicate Working Copy*, or explicit *Unlock Sandbox*). First mutation snapshots an immutable baseline (`__sb_orig_*`), logs every change as an **Applied Step + SQL Recipe**, and enables 1-click **Compare vs. Original** diff or **Reset to Original**.
- **Deterministic vs. Estimated Imputation:** Separates verified peer-column matches (`>=95%` consistency) from statistical estimates, warns on transactional/ID columns (`amount`, `price`, `order_id`), isolates incomplete rows into an `_exceptions` table, and optionally appends a `*_is_estimated` audit flag column.
- **Static Schema Analyzer & Brief Compiler:** Decodes legacy abbreviations (`INV_MST` → `Investor Master`), infers value-overlap joins across CSVs, flags `M:N` fan-out traps and shadow tables, runs BFS over safe edges only, and compiles a compact dialect-aware `SCHEMA PLAN`.
- **Zero-Dependency Lexical SQL Validator:** Strips `--` / `/* */` comments and string literals in a single pass, blocks all write/DDL statements and chained injections (`; DROP`), resolves CTEs/aliases, and catches unknown columns or fan-out `JOIN ... ON` traps before execution.

---

## What Went Wrong (And How I Fixed It)

```mermaid
flowchart TD
    B1["1. DuckDB Catalog Collision<br/>DROP TABLE failed when object was a VIEW"] --> F1["Unified dropRelationIfExists() +<br/>isolated __sb_orig_* table baselines"]
    B2["2. Arrow Date & BigInt Crashes<br/>Dates rendered as epoch days (20093);<br/>BigInt broke chart JSON serialization"] --> F2["Central Arrow normalization boundary<br/>handling DATE32, ms/us/ns & BigInt"]
    B3["3. Silent Mutation Risk<br/>Clicking cells edited raw source rows<br/>and filled financial nulls with averages"] --> F3["Read-only Source Lock default +<br/>Audit Guardrails + *_is_estimated flag"]
    B4["4. SEO / Canonical URL Leak<br/>Cloud Run proxy leaked raw legacy<br/>service URL in sitemap.xml & robots.txt"] --> F4["Canonical origin resolver locking<br/>production meta/sitemaps to custom domain"]
```

- **DuckDB `Table vs. View` Catalog Error:** Cleaning transforms failed with `Catalog Error: Existing object is of type Table/View` because DuckDB rejects `DROP TABLE` on a `VIEW` and vice versa. Fixed by routing every drop through a unified `dropRelationIfExists()` helper and standardizing working tables + isolated baseline snapshots.
- **Apache Arrow Type Leakage:** DuckDB-Wasm returned `DATE32` as integer epoch days and `COUNT(*)` as `BigInt`, breaking date editors and Recharts serialization. Fixed with a single typed normalization layer at the worker boundary.
- **Unsafe Data Mutation UX:** Early prototypes allowed direct cell edits and statistical mean fills on raw financial columns. Redesigned around Power Query–style **Source Lock**, immutable baselines, reproducible SQL steps, and transactional imputation guardrails.
- **Production Canonical Origin Leak:** Behind a Cloud Run proxy, `sitemap.xml` and `robots.txt` emitted the raw legacy `.run.app` hostname instead of `schemabrief.ai.studio`. Fixed with a deterministic canonical origin resolver covered by automated SEO tests.

---

## Result

All benchmarks and audits below are verified directly by the project's automated Vitest suite (`npm test`) and Vite production build (`npm run build`):

| Metric | Measured Result | Notes |
| :--- | :--- | :--- |
| **Messy CSV Parsing & Typing** | **276.0 ms** for 10,000 rows | **36,232 rows/sec** (headers, currency, %, dates, error tokens) |
| **50-Table Schema + Trap Analysis** | **15.5 ms** (50 tables, 55 edges) | Includes FK inference, shadow detection, and fan-out scan |
| **LLM Context Token Reduction** | **87% smaller** (`2,413 → 324` tokens) | 50-table DDL pruned to 3 relevant tables + safe join paths |
| **SQL Safety Validator Latency** | **0.025 ms/query** (500 queries in 12.7 ms) | Blocks all tested write/DDL/injection vectors; supports CTEs |
| **Core Entry Bundle Size** | **57.99 kB gzip** (`index.js`) | Heavy studios (Charts, SheetJS, Graph, SQL) lazy-loaded on demand |
| **Backend DB / Compute Cost** | **$0 / month** | 100% browser-local DuckDB-Wasm + IndexedDB persistence |
| **Automated Test & Security Suite** | **17 / 17 passing** (3 Vitest suites) | Zero forbidden sinks, zero tracking scripts, strict SEO & canonical checks |
