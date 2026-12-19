---
title: "Inside SchemaBrief: DuckDB-Wasm, Context Pruning, and Engineering a Real SQL Engine in the Browser"
date: "2026-12-06"
series: "Building SchemaBrief (Part 2 of 2)"
summary: "A technical deep dive into the decisions behind SchemaBrief—why DuckDB-Wasm beat SQLite and JS arrays, how cross-studio state and IndexedDB stay in sync, how the deterministic context compiler slashes LLM tokens without sending raw rows, and the subtle database bugs we hit along the way."
tags: ["DuckDB-Wasm", "System Design", "Apache Arrow", "IndexedDB", "SQL", "TypeScript"]
live_url: "https://schemabrief.ai.studio"
---

# Inside SchemaBrief: DuckDB-Wasm, Context Pruning, and Engineering a Real SQL Engine in the Browser

*This is Part 2 of the SchemaBrief write-up. [Part 1](./schemabrief-blog.md) covered what SchemaBrief is and why I built it to run 100% locally. This post goes under the hood: the architecture trade-offs, how the SQL engine and five studios wire together, how context compilation works without leaking row data, and the real bugs we ran into building an analytical database inside a browser tab.*

---

## 1. Why DuckDB-Wasm Instead of JavaScript Arrays or SQLite-Wasm?

When you build a browser-side CSV/Excel workbench, you realistically have three options for the compute layer:

1. **Plain JavaScript objects (`rows.filter()`, `rows.reduce()`):** Fast to prototype, terrible at scale. Every row is a heap-allocated JS object with repeated string keys. Group-bys, multi-key joins, and table diffs lock up the main thread and cause garbage-collection spikes once you cross ~20k–50k rows.
2. **SQLite-Wasm:** Battle-tested and tiny, but SQLite is a **row-oriented OLTP** engine. It shines at point lookups (`WHERE id = 42`), not scanning 200,000 rows to compute `GROUP BY region, month` or running multi-table analytical joins and pivot aggregations.
3. **DuckDB-Wasm:** A **columnar, vectorized OLAP** engine compiled to WebAssembly.

Choosing DuckDB-Wasm changed the entire product surface. Instead of writing custom JavaScript engines for filtering, sorting, pivots, joins, table diffs, and SQL execution—and keeping all six implementations behaviorally consistent—**every studio compiles user intent into DuckDB SQL and delegates execution to one engine.**

### How the Engine Actually Boots and Talks to React

We deliberately keep DuckDB-Wasm completely off the UI thread. On first load (lazy-initialized as a singleton connection):

1. SchemaBrief selects the optimal WebAssembly bundle for the browser's capabilities (SIMD / threading support).
2. It spawns a dedicated **Web Worker** using a lightweight Blob bootstrapper (`importScripts(...)`), initializes `AsyncDuckDB`, and opens a persistent connection.
3. Uploaded files aren't blindly passed to `read_csv_auto`. First, our TypeScript ingestion pipeline (`smartTabularParser`) cleans report banners, strips `Grand Total` rows, converts `#DIV/0!` / `#N/A` into blanks, and infers strict column types (`DATE`, `BIGINT`, `DOUBLE`, `VARCHAR`) plus semantic units (`currency`, `percent`, `id`).
4. Only then do we register the cleaned CSV buffer in DuckDB's virtual filesystem and materialize a real table with **explicit column types** (`columns={...}`), falling back to `read_csv_auto` only if a malformed file fails strict typing.

```mermaid
flowchart TB
    subgraph MainThread["Browser Main Thread (React UI)"]
        File["CSV / XLSX Upload"] --> SmartParse["Smart Tabular Parser<br/>(Header detection, currency/date/ID typing)"]
        Studios["5 Studios<br/>(Explore, Visuals, Diff, Mix, SQL)"]
        Norm["Arrow Normalization Layer<br/>(Epoch days, us/ns timestamps, BigInt)"]
    end

    subgraph WorkerThread["Dedicated Web Worker (DuckDB-Wasm)"]
        VFS["Virtual Filesystem<br/>(registerFileText)"]
        Engine["DuckDB Columnar Engine<br/>(Vectorized Execution)"]
        Catalog["In-Memory Tables +<br/>__sb_orig_* Baseline Snapshots"]
        VFS --> Engine
        Engine <--> Catalog
    end

    SmartParse -->|"Cleaned CSV + Explicit Column Struct"| VFS
    Studios -->|"Parameterized / Validated SQL"| Engine
    Engine -->|"Apache Arrow Result Batches"| Norm
    Norm -->|"Typed JS Rows"| Studios
```

### The Apache Arrow Normalization Lesson
One detail people don't expect until they ship DuckDB-Wasm in production: **results come back as Apache Arrow vectors, not clean JSON.**
- `DATE32` columns often arrive as integer **epoch days** (e.g., `20093` instead of `2025-01-05`).
- `TIMESTAMP` columns can arrive in milliseconds, microseconds, or nanoseconds depending on how the table was constructed.
- `COUNT(*)` and `BIGINT` sums come back as native JavaScript `BigInt`, which throws `TypeError: Do not know how to serialize a BigInt` the moment it touches charting libraries or JSON serialization.

Putting a single normalization boundary right at the DuckDB return edge—inspecting Arrow field metadata and converting epoch days, sub-millisecond timestamps, and `BigInt` values into predictable formats—saved us from hunting date/number bugs across five separate UI views.

---

## 2. Connecting Five Studios Around One Source of Truth

A common mistake in multi-tab analytics apps is letting each tab maintain its own copy of the data. You clean a column in Tab 1, switch to Tab 2, and the chart still shows the dirty values.

In SchemaBrief, **DuckDB is the single runtime source of truth for rows, and `ParsedSchema` + `AnalyzedSchema` is the single metadata graph.**

Here is how a change flows across the app:
- **Derived Tables Are First-Class Citizens:** When you blend two tables in **Mix & Match** (VLOOKUP/Join), isolate incomplete rows into an `_exceptions` table, or duplicate a working copy in **Explore**, the engine materializes a real DuckDB table, extracts its fresh column profile and DDL, merges it into the workspace schema, and broadcasts it to all five studios immediately. You can merge two files in Mix & Match and chart or diff the output two seconds later.
- **Lazy Code Splitting:** Heavy visualization dependencies (`@xyflow/react`, `@dagrejs/dagre`, `recharts`, and each studio view) are lazy-loaded via `React.lazy`. Opening the landing page or Explore grid doesn't force the browser to parse the entire graph-layout library upfront.
- **Per-Table Persisted State:** Switching from Table A to Table B—or refreshing the page—shouldn't reset your filters, dashboard card grid, or cleaning step log. Every studio writes its lightweight UI state (grid filters, sort order, 12-column dashboard card spans, applied cleaning steps, SQL snippets, query history) into a structured workspace state map keyed by table name.

### Why IndexedDB Instead of `localStorage`?
`localStorage` caps out around 5–10 MB, is synchronous (blocking the main thread on writes), and only stores UTF-16 strings. A single 20,000-row workspace with two tables would instantly hit `QuotaExceededError`.

SchemaBrief uses **IndexedDB** (`schemabrief_local_v1`) with two clean object stores:
1. **Active Workspace:** Auto-saves the current schema, compressed/exported CSV snapshots of live DuckDB tables, and all per-tab UI state asynchronously in the background.
2. **Named Snapshots:** Lets users checkpoint an entire multi-table session under a custom name, inspect its table/row/byte footprint, restore it later offline, or wipe every local byte on demand.

When the page reloads, SchemaBrief rehydrates the IndexedDB payload and quietly replays `restoreDuckDbTableFromCsv(...)` into the fresh DuckDB worker using the saved explicit column types—preserving exact schemas across browser restarts without touching a server.

---

## 3. Getting Context Right: Static Schema Analysis & Token-Pruned Briefs

One of the most interesting engineering parts of SchemaBrief is how it understands *structure*—both for deterministic features (Relationship Map, Join Trap detection, Query Lab autocomplete) and for the optional BYOK / Ollama Text-to-SQL assistant.

Most Text-to-SQL tools do something lazy and fragile: they dump the entire raw `CREATE TABLE` DDL (or worse, sample rows) into an LLM prompt and hope for the best. On a 50-table enterprise schema, that burns thousands of tokens, confuses the model with archival "shadow" tables (`ORDERS_HIST`, `USERS_BAK`), and causes silent **many-to-many join fan-outs** that inflate `SUM()` totals.

SchemaBrief solves this **deterministically before an LLM is ever called**, through a three-stage pipeline:

```mermaid
flowchart LR
    Input["DDL Text or Loaded Tables"] --> Analyzer["1. Static Schema Analyzer<br/>• Decodes abbreviations (INV_MST -> Investor Master)<br/>• Classifies roles (Fact / Dim / Shadow / Bridge)<br/>• Finds Value-Overlap FKs & Fan-Out Traps"]
    Analyzer --> Planner["2. Graph Query Planner<br/>• Tokenizes & synonym-expands user question<br/>• Scores tables & prunes unused columns<br/>• Runs BFS shortest safe-join path (skips traps)"]
    Planner --> Compiler["3. Brief Compiler<br/>• Emits compact dialect-specific SCHEMA PLAN<br/>• Lists SAFE JOINS & TRAPS TO AVOID<br/>• Typically cuts prompt size by 60–85%"]
    Compiler --> LLM["Optional BYOK / Local Ollama"]
    LLM --> Guard["4. Deterministic SQL Validator<br/>• Strips comments/strings lexically<br/>• Blocks writes/DDL, resolves CTEs & aliases<br/>• Flags unknown cols, shadow tables & fan-out ONs"]
    Guard --> Duck["DuckDB-Wasm Execution"]
```

### Stage 1: Static Schema Analyzer (Zero LLM)
When you load SQL DDL or CSV/Excel tables, the analyzer builds a typed schema graph:
- **Identifier Decoding & Value Enrichment:** Cryptic legacy names like `FND_NAV_AMT` or `DT_MAJ` are decoded using an enterprise abbreviation dictionary (`Fund Net Asset Value Amount`, `Last Modified Date`). When real rows exist in DuckDB, it enriches column meanings with actual value ranges (`Currency ($12.40 – $48.2K)` or `5 values (EMEA, APAC, NA)`), without ever exposing raw row dumps.
- **Table Role Classification:** Distinguishes active master/dimension tables from fact tables and archival **shadow tables** (like `*_HIST` or `*_BACKUP`), so downstream queries don't accidentally mix current records with historical snapshots.
- **Value-Overlap Join Discovery:** CSVs and Excel sheets don't have `FOREIGN KEY` constraints. When multiple files are loaded, DuckDB runs fast set-overlap checks across candidate columns to discover hidden join keys and compute their exact cardinality (`1:1`, `1:N`, or dangerous `M:N`).
- **Trap Detection:** Explicitly flags low-cardinality shared columns (`REGION`, `STATUS`, `CURRENCY`, `UPDATED_AT`) as **crimson fan-out traps** and flags `YYYYMMDD` `VARCHAR` columns as **text-date traps** so queries don't break on date math.

### Stage 2: Graph-Based Query Planner (Pruning Context by Relevance)
When a user asks a question like *"Show monthly gross revenue by region for top clients"*, the query planner doesn't hand all 50 tables to a model:
1. **Intent & Synonym Expansion:** Classifies intent (`trend`, `ranking`, `comparison`, `summary`, `lookup`) and expands domain synonyms (`clients` → `investor`, `customer`, `account`; `gross` → `grs`, `amt`).
2. **Table & Column Scoring:** Scores every table against question tokens, user-defined nicknames, and table roles (penalizing shadow tables unless history is explicitly requested), and prunes irrelevant columns while always keeping primary keys, foreign keys, and relevant date/metric columns.
3. **Shortest Safe-Join Path (BFS):** Builds an adjacency graph containing **only safe edges** (strictly excluding `M:N` trap edges) and runs Breadth-First Search to connect the top-scoring tables through minimal, safe intermediate bridge tables.

### Stage 3: The Compiled Schema Plan
The `briefCompiler` serializes that pruned subgraph into a dense, structured `SCHEMA PLAN` containing:
- Only the selected tables and kept columns (with `PK`, `FK`, `YYYYMMDD_TEXT`, and known enum values inline).
- Explicit `SAFE JOINS` with exact column pairs and cardinalities.
- Explicit `TRAPS TO AVOID` (naming shadow tables to skip and non-unique columns never to join on).
- Target dialect rules (`PostgreSQL`, `MySQL`, `SQL Server`, `Oracle`, `DuckDB`, `Snowflake`—e.g. `TOP N` vs `FETCH FIRST` vs `LIMIT`, and dialect-specific `YYYYMMDD` date parsing).

On a large schema, this cuts prompt tokens by **60–85%** while making even small local **Ollama** models (`qwen2.5-coder:7b`) produce accurate, join-safe SQL—with **zero raw rows** ever leaving the browser.

---

## 4. Defending Execution: A Zero-Dependency Lexical SQL Validator

Even though DuckDB runs locally in the user's browser, executing untrusted or LLM-generated SQL blindly is sloppy engineering. A hallucinated `DROP TABLE`, a typoed column alias, or a subtle join on a trap key shouldn't fail mysteriously at runtime or mutate loaded data.

Rather than pulling in a multi-megabyte SQL AST parser bundle, I wrote a fast, zero-dependency **deterministic SQL validator** (benchmarked at ~0.02ms per query):

1. **Lexical Comment & Literal Stripping:** A single-pass character scanner strips `--` line comments, `/* ... */` block comments, and single-quoted string literals first—while tracking unbalanced parentheses and unclosed quotes. This prevents false positives (e.g., `WHERE note = 'DROP TABLE foo'` is valid, while `; DROP TABLE foo` is immediately blocked).
2. **Read-Only Gate:** Rejects any statement starting with or chaining (`;`) write/DDL commands (`DROP`, `DELETE`, `UPDATE`, `INSERT`, `ALTER`, `TRUNCATE`, `CREATE`, `COPY`, `ATTACH`, `PRAGMA`, etc.), allowing only read-only `SELECT`, `WITH`, `EXPLAIN`, `DESCRIBE`, `SHOW`, and `SUMMARIZE`.
3. **CTE & Alias Resolution:** Extracts `WITH cte_name AS (...)` names first so CTEs are never misflagged as unknown tables, then builds an `alias → table` map across `FROM` and `JOIN` clauses.
4. **Schema-Aware Static Checks:** Verifies every referenced table exists, checks qualified `alias.column` references against that table's columns, warns if a shadow table is queried, and throws an error if a `JOIN ... ON` clause joins on a known `M:N` fan-out trap column.

---

## 5. Solving Data Integrity & Subtle Engine Edge Cases

Two of the most instructive engineering problems in SchemaBrief weren't theoretical—they came directly from real-world usage and testing.

### Problem A: Immutable Baselines & DuckDB's `Table vs. View` Catalog Collision
To support Power Query–style governance (**Source Locked** by default, **Undo**, **Applied Steps**, **Compare vs. Original**, and **Reset to Original**), the engine needs to snapshot a table before its first mutation and swap table versions cleanly during transformations.

Early on, we hit a nasty DuckDB error:
```text
Catalog Error: Existing object "SALES" is of type Table / View
```
In DuckDB, `DROP TABLE IF EXISTS foo` throws a catalog error if `foo` currently exists as a `VIEW`—and `DROP VIEW IF EXISTS foo` throws if `foo` is a `TABLE`. Mixing materialized working tables, cleaned tables, and views caused intermittent catalog collisions.

The fix was simple and strict:
- Funnel every object teardown through a single `dropRelationIfExists(conn, name)` helper that safely handles both object types before recreating a relation.
- Before any mutation runs (`trim`, `fill_nulls`, formula column, cell edit, add/delete row), snapshot the untouched source into an isolated baseline table (`__sb_orig_<tableName>`).
- Every mutation records a structured `CleaningStepRecord` containing the human description, affected count, timestamp, and exact reproducible DuckDB SQL snippet.
- Clicking **Compare vs. Original** materializes the baseline snapshot as a temporary comparison table and opens **Table Diff** pre-wired to `Original` vs. `Cleaned`—giving cell-level audit visibility in one click.

### Problem B: Context-Aware Imputation Without Fabricating Financial Facts
When building Smart Fill for missing values, we noticed that naive `fill_nulls` (fill everything with column mean or forward-fill) actively corrupts business tables.

Our `smartImputer` engine evaluates missing cells in a strict priority order while tagging every proposed patch with `isEstimated: boolean` and a human-readable `reason`:

1. **Deterministic Peer Column Lookup (`smart_lookup` — Verified):** Scans other columns in the same row to see if a peer value maps to the target column with **≥95% consistency** (e.g., `city = "Berlin"` → `country = "Germany"`). Zero statistical guessing.
2. **Sequential / Local Context (`smart` / `interpolate` — Estimated):** For numeric or date time-series, checks the immediate valid neighbors *before and after* the gap (within the same group if a grouping column exists) and linearly interpolates along the local slope.
3. **Statistical Fallbacks (`mean`, `median`, `mode` — Estimated):** Only used when explicitly requested or when no deterministic/local neighbor rule fits.

Layered on top is an **Audit Guardrail**: columns matching transactional or identifier patterns (`amount`, `price`, `revenue`, `tax`, `order_id`, `sku`) default to deterministic matching only, warn the user before applying statistical estimates, offer one-click **Isolate Incomplete Rows (`_exceptions`)**, and can automatically append a `<column>_is_estimated` boolean column so estimated values are never silently mixed with observed truth.

---

## 6. Performance & Reliability: Measuring Instead of Guessing

Because everything runs inside the user's browser, performance regressions show up immediately as UI jank. A few architectural benchmarks we keep in our automated Vitest suite guard the core engine paths:

- **Smart CSV Parsing & Type Inference:** 10,000 messy rows (currency symbols, mixed dates, error tokens, summary rows) parsed and typed in ~325ms (~30,000+ rows/sec).
- **Static DDL + Schema Analysis:** 50 tables and 55 relationships analyzed (FK inference, shadow detection, join-trap scanning) in ~15ms.
- **Deterministic SQL Safety Validator:** 500 queries (including adversarial multi-statement injection attempts, nested CTEs, and quoted comments) validated in ~11ms (~0.02ms/query).

---

## Closing Thought: Constraints Make Better Architecture

Refusing to add a backend database forced better decisions everywhere else:
- Because we couldn't throw raw rows at an API, we built a **real static schema analyzer and graph-pruned brief compiler**.
- Because we couldn't rely on a server to store versions, we built **in-DuckDB immutable baselines, reproducible SQL recipes, and IndexedDB snapshots**.
- Because we couldn't hide slow JS loops behind a loading spinner, we moved compute into **DuckDB-Wasm inside a Web Worker**.

The result is a tool that respects user privacy by architecture—not just by a line in a privacy policy—while still feeling fast enough for daily data work.

*Explore the live workbench at [schemabrief.ai.studio](https://schemabrief.ai.studio).*
