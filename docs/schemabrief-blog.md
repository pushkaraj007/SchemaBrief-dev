---
title: "Building SchemaBrief: A 100% Browser-Local Data Workbench with DuckDB-Wasm"
date: "2026-12-06"
summary: "Why I built a zero-backend data cleaning, diffing, VLOOKUP/join, dashboard, and SQL workbench that runs entirely inside your browser tab—and the data-integrity traps I had to solve along the way."
tags: ["DuckDB-Wasm", "Local-First", "TypeScript", "React", "Data Engineering"]
live_url: "https://schemabrief.pages.dev"
---

# Building SchemaBrief: A 100% Browser-Local Data Workbench with DuckDB-Wasm

If you work with spreadsheets, CSV exports, or SQL schemas, you probably know this annoying loop:

Someone sends you a messy Excel export or two CSVs that "don't quite match." You don't want to spin up Postgres or write a throwaway Python notebook just to check what changed. You open Excel, wait for it to stop choking, accidentally overwrite a cell, or run a `VLOOKUP` that quietly duplicates rows because the lookup column wasn't unique. And you definitely can't upload company financial or customer data to some random online converter or AI chat window.

That gap—too big and risky for quick spreadsheet hacks, too small to justify setting up a whole database stack—is why I built **[SchemaBrief](https://schemabrief.pages.dev)**.

SchemaBrief is a **100% browser-local data workbench**. You drop in CSVs, multi-sheet Excel files, or SQL `CREATE TABLE` schemas, and everything—parsing, profiling, cleaning, diffing, `VLOOKUP`/joins, charts, and SQL queries—runs inside your browser tab using **DuckDB-Wasm**. Zero file uploads, zero backend database, zero login wall.

---

## What It Actually Does (In Plain English)

Instead of making five separate micro-tools, I organized SchemaBrief into five connected studios that all share the same in-browser tables:

1. **Explore & Clean:** Inspect column types and value histograms, see missing/duplicate health issues immediately, edit or add rows in a controlled sandbox, run Smart Fill or cleanup rules, create formula columns, and build pivot tables.
2. **Visuals Studio:** Build interactive dashboards with draggable, resizable chart cards, global filters, and click-to-cross-filter bars—all backed by live DuckDB aggregations and exportable as PNG/SVG/CSV/XLSX.
3. **Table Diff:** Put any two files or table versions side by side (including *Original vs. Cleaned*) to see exact added rows, removed rows, changed cells, and numeric deltas.
4. **Mix & Match (`VLOOKUP` / `XLOOKUP` + Relationship Map):** Join or enrich two tables using familiar spreadsheet lookup language, get warned *before* duplicate keys multiply your totals, or browse an interactive schema graph.
5. **Query Lab:** A SQL IDE with a visual no-code query builder, auto-formatting, saved snippets, execution timing, and optional BYOK / local Ollama Text-to-SQL.

---

## How It Stays 100% Local Under the Hood

The biggest technical trap in browser data apps is trying to crunch 50,000 rows with plain JavaScript arrays (`Array.filter`, `Array.reduce`) on the UI thread. The moment you sort or group a medium-sized export, scrolling freezes and the tab lags.

To make it feel like a desktop tool without needing a backend server, everything runs across a Web Worker + WebAssembly + IndexedDB pipeline:

```mermaid
flowchart LR
    Files["CSV / Multi-Sheet XLSX / SQL DDL"] --> Parser["Smart Tabular & DDL Parser<br/>(Strips banners, Grand Totals, #N/A)"]
    Parser --> Worker["DuckDB-Wasm<br/>(Isolated Web Worker)"]
    Worker <--> Arrow["Apache Arrow Buffers"]
    Arrow --> UI["5 React Studios<br/>(Explore, Visuals, Diff, Mix, SQL)"]
    UI <--> IDB["IndexedDB<br/>(Auto-Saved Workspace + Named Snapshots)"]

    UI -. "Optional: Schema Metadata Only<br/>(Never Raw Rows)" .-> LLM["BYOK API or Local Ollama"]
    LLM -. "Generated SQL" .-> Validator["Read-Only SQL Validator<br/>(SELECT / WITH only)"]
    Validator -.-> Worker
```

### Why This Setup Works Well
- **DuckDB in a Web Worker:** Heavy joins, pivots, diffs, and aggregations run inside compiled WebAssembly columnar memory off the main thread. Typing in a filter box or dragging a chart never stalls.
- **IndexedDB Workspace + Snapshots:** Refreshing a browser tab shouldn't wipe an hour of cleaning and chart layout work. SchemaBrief saves the active workspace and named snapshots locally in IndexedDB so you can close the tab, reopen it offline, and pick up right where you left off—or wipe everything cleanly with one button.

---

## Real-World Exports Are Ugly (Why Naive Parsers Break)

Most sample apps assume row 1 is always clean headers. Real exports from finance, HR, or ERP tools almost never look like that. They usually look more like this:

```text
Row 1:  "Q4 Regional Sales Summary - Confidential"
Row 2:  ""
Row 3:  Order ID | Order Date | Revenue    | Margin
Row 4:  ORD-101  | 03/14/2026 | $1,240.50  | 18.5%
Row 5:  ORD-102  | 03/15/2026 | #DIV/0!    | —
Row 6:  Grand Total |         | $1,240.50  |
```

If you load that raw into a standard parser:
- Row 1 becomes your column names.
- `$1,240.50` and `18.5%` get treated as text, so `SUM()` fails.
- `#DIV/0!` crashes numeric casting.
- `Grand Total` gets imported as a normal row and **doubles your revenue**.

SchemaBrief's ingestion layer handles this before DuckDB even creates the table:
- It scans down to locate the real header row and preserves the report title as metadata.
- It strips trailing `Grand Total`, `Subtotal`, and footnote rows automatically.
- It converts spreadsheet error tokens (`#N/A`, `#DIV/0!`, `#REF!`, `—`) into proper SQL `NULL`s.
- It tells IDs apart from numbers (so zip codes, SKUs, or account codes don't lose leading zeros) while parsing currency strings and mixed `MDY`/`DMY`/`ISO` dates cleanly.

---

## The Hardest Design Question: "Should Users Even Edit Raw Rows?"

Halfway through building the Data Cleaning Studio, I ran into a real-world data integrity question:

> *If an analyst opens an exported report to check numbers, should clicking a cell immediately edit the underlying source data?*

**No.** That's the exact mistake spreadsheets make. One stray keystroke silently mutates a raw financial figure, and two weeks later nobody knows whether the file itself was wrong or someone fat-fingered a cell.

Tools like Power Query and OpenRefine solved this years ago: **keep the original source immutable, record every transformation as a step, and make edits explicit.**

So I built SchemaBrief around that exact governance model:

```mermaid
flowchart TD
    Upload["Upload CSV / Excel"] --> Locked["Source Locked (Read-Only by Default)"]
    Locked -->|"Click any cell"| Inspector["Cell Inspector"]
    Inspector -->|"Safe path"| Copy["Duplicate Working Copy"]
    Inspector -->|"Intentional testing"| Unlock["Unlock Sandbox Edit"]

    Copy --> Mutate["Clean / Formula / Cell Edit"]
    Unlock --> Mutate

    Mutate --> Baseline["1st Mutation Snapshots Untouched Original"]
    Mutate --> Steps["Logs Applied Step + Reproducible SQL Recipe"]
    Baseline --> Compare["Compare vs. Original in Table Diff"]
    Baseline --> Reset["One-Click Reset to Original"]
```

In practice, this gives you the best of both worlds:
- By default, you can inspect, filter, chart, and diff safely with zero risk of corrupting the original data.
- If you *do* want to clean or patch data, you can duplicate a working copy or unlock Sandbox Mode, and every change is logged in **Applied Steps** with a copyable **SQL Recipe**.
- At any moment, one click opens **Table Diff** comparing your cleaned table directly against the untouched original baseline—or resets everything back to row zero.

---

## Honest Imputation: Guessing a Price Is Not the Same as Matching a Country

"Fill missing values" sounds simple until you look at real datasets.

Suppose a table has missing values in two columns:
1. `region` is blank, but every single row with `country = "Germany"` has `region = "EMEA"`.
2. `invoice_amount` is blank on three rows.

Those are completely different situations. Inferring `region` from `country` when the mapping is 100% consistent is a **deterministic lookup**. Guessing a missing `invoice_amount` using an average or trend line is a **statistical estimate**—and in accounting or ops, guessing a dollar figure without flagging it is a fast way to fail an audit.

SchemaBrief separates these explicitly:
- **Deterministic Rules** (like Peer Column Matching at ≥95% consistency, Forward/Backward Fill, or Custom Constants) are labeled **Verified**.
- **Statistical / Time-Series Methods** (Smart Trend, Linear Interpolation, Mean, Median, Mode) are labeled **Estimated**.
- If you try to statistically fill a sensitive transactional or ID column (`amount`, `price`, `order_id`, `sku`), an **Audit Guardrail** steps in and gives you two safer options:
  1. **Isolate Incomplete Rows** into a dedicated `_exceptions` table so someone can fix them upstream.
  2. Keep the fill, but automatically add a `*_is_estimated` boolean column next to it so downstream reports never confuse observed facts with filled estimates.

---

## Catching Silent `VLOOKUP` / Join Fan-Outs Before They Happen

If you've ever merged two spreadsheets and suddenly saw your total revenue triple, you've hit a **join fan-out** (a one-to-many trap).

```mermaid
flowchart LR
    subgraph Orders["Orders Table (Source)"]
        O1["cust_id: 42 | amount: $100"]
    end

    subgraph Contacts["CRM Contacts (Lookup Table)"]
        C1["cust_id: 42 | email: a@co.com"]
        C2["cust_id: 42 | email: b@co.com"]
    end

    Orders -->|"Naive Join / Lookup"| Bad["2 rows returned -> $100 becomes $200!"]
    Orders -->|"SchemaBrief Guardrail<br/>(Flags 2.0x multiplier)"| Good["Pick 'First Match' or 'Last Match'<br/>1 row returned -> $100 stays $100"]
```

In **Mix & Match**, SchemaBrief uses familiar spreadsheet language (`VLOOKUP` / `XLOOKUP`, left/inner/full merges, multi-key matching, fuzzy trimmed text matching) while scanning key uniqueness ahead of time:
- Before you materialize a merged table, it shows the exact **row multiplier** and warns you if duplicate keys on the lookup side will inflate your rows.
- You can inspect sample matched and unmatched rows right in the preview and switch between `First Match`, `Last Match`, or `All Matches` before saving the result as a new live table.

---

## Optional AI That Doesn't Leak Your Data

I deliberately avoided making SchemaBrief an "AI wrapper." Every profiler, cleaner, diff, chart, join, and visual query works **100% deterministically without an LLM**.

If someone *does* want natural-language **Text-to-SQL** in Query Lab:
- **Zero-Proxy BYOK or Local Ollama:** Keys stay in the user's browser and requests go straight to their chosen provider—or directly to a local **Ollama** model running on their own machine.
- **Metadata-Only Context:** SchemaBrief compiles a compact brief containing only table names, column types, join paths, and optional user nicknames. Raw rows don't get dumped into a prompt.
- **Read-Only Guardrail:** Any generated SQL goes through a validator allowing only `SELECT` and `WITH` CTEs before DuckDB runs it.

---

## Why Building Local-First Was Worth It

Building an entire analytics workbench inside the browser forced cleaner engineering choices than throwing everything onto a backend API:

1. **Zero Data Liability:** People can actually use it on real work exports—payroll, customer lists, financial reconciliations—without waiting on security reviews or cloud approvals.
2. **Instant Feedback:** No file upload progress bars, no cold starts, no spinning containers. Drop a file and start querying in milliseconds.
3. **Predictable Costs:** Client hardware runs the DuckDB engine and IndexedDB storage, so serving the app costs almost nothing even under heavy analytical workloads.
4. **Works Everywhere (Desktop & Mobile):** On wide screens you get a full SQL IDE and multi-column dashboard grid; on phones, data grids switch cleanly to touch-friendly cards without losing cleaning, editing, or diffing capabilities.

Modern browser APIs—**WebAssembly, Web Workers, Apache Arrow, and IndexedDB**—have reached a point where serious data engineering tools don't need a server just to be fast, safe, and pleasant to use.

*Try it live at [schemabrief.pages.dev](https://schemabrief.pages.dev).*
