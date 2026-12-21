export interface ClientRouteFaq {
  question: string;
  answer: string;
}

export interface ClientRouteHowToStep {
  name: string;
  text: string;
}

export interface ClientRouteSeo {
  path: string;
  label: string;
  title: string;
  description: string;
  keywords: string;
  h1: string;
  subtitle: string;
  features: ReadonlyArray<string>;
  howToSteps?: ReadonlyArray<ClientRouteHowToStep>;
  faqItems?: ReadonlyArray<ClientRouteFaq>;
}

export const CLIENT_SEO_ROUTES: ReadonlyArray<ClientRouteSeo> = [
  {
    path: '/',
    label: 'Home',
    title: 'SchemaBrief — Private In-Browser Data & SQL Studio',
    description:
      'Profile CSV & Excel files, clean messy data, compare diffs, merge tables without VLOOKUP, build dashboards, and run DuckDB SQL privately in your browser.',
    keywords:
      'in-browser data tool, local CSV viewer, DuckDB-Wasm workbench, private Excel analyzer, browser SQL IDE, CSV diff tool, online VLOOKUP alternative, zero upload data cleaning',
    h1: 'Inspect, diff, and join real spreadsheets & databases in seconds.',
    subtitle:
      'Drop one file for column histograms, Source-Locked cleaning, pivot tables, and cross-filtering visuals—or drop multiple files to compare changes and merge tables without fragile VLOOKUP formulas or duplicate-row bugs.',
    features: [
      'Column histograms, sortable data grid, pivot tables, formula columns, and Source-Locked inline cleaning',
      'Git-style side-by-side table diff with added, removed, and cell-level numeric delta inspection',
      'Merge and lookup across tables (VLOOKUP/XLOOKUP style) with duplicate-row protection and live table saving',
      'Interactive cross-filtering chart studio with 2x PNG, vector SVG, standalone HTML report, and PDF dashboard exports',
      'Interactive SQL DDL relationship map with automatic foreign-key inference and join-trap detection',
      'Local DuckDB SQL IDE with visual query builder, multi-dialect formatting, read-only validation, snippets, and query history',
    ],
  },
  {
    path: '/clean-csv',
    label: 'Clean CSV',
    title: 'Free CSV & Excel Data Cleaner (Local) | SchemaBrief',
    description:
      'Clean messy CSV and Excel files privately in your browser. Trim spaces, deduplicate rows, smart-fill missing values, track SQL steps, and reset anytime.',
    keywords:
      'clean CSV online, Excel data cleaner, remove duplicates CSV, fill missing values online, trim whitespace spreadsheet, Power Query alternative, private data cleaning tool',
    h1: 'Clean messy CSV & Excel files locally with full audit trails.',
    subtitle:
      'Drop a spreadsheet to open it Source-Locked (read-only), spot missing values, spaces, and duplicates instantly, run audited Smart Fill or isolate exceptions, and copy the SQL recipe—100% locally.',
    features: [
      'Source Locked read-only protection by default with explicit Duplicate Working Copy and Sandbox Edit modes',
      'Live Data Health Check surfacing missing values, leading/trailing whitespace, and duplicate rows',
      'Deterministic peer-column Smart Fill vs. clearly labeled statistical estimates with *_is_estimated audit flags',
      'One-click Isolate Incomplete Rows into a dedicated exceptions table for upstream review',
      'Full Applied Steps log with copyable DuckDB SQL recipe, Compare vs. Original diff, and one-click Reset',
    ],
    howToSteps: [
      {
        name: 'Load your CSV or Excel file locally',
        text: 'Drop any CSV, TSV, or multi-sheet .xlsx workbook. SchemaBrief strips report banners and Grand Total rows inside your browser without uploading anything.',
      },
      {
        name: 'Inspect health issues and choose safe transforms',
        text: 'Duplicate a working copy or unlock Sandbox Mode, then trim spaces, remove duplicates, cast types, find-and-replace, or run audited Smart Fill.',
      },
      {
        name: 'Verify changes and export',
        text: 'Click Compare vs. Original to inspect every modified cell, copy the generated SQL recipe, or download the cleaned CSV or Excel (.xlsx) file.',
      },
    ],
    faqItems: [
      {
        question: 'Does SchemaBrief alter my original uploaded Excel or CSV file?',
        answer:
          'Never. Newly loaded tables start Source Locked (read-only), and the first mutation inside a working copy or Sandbox session snapshots an untouched baseline so you can diff or reset anytime.',
      },
      {
        question: 'How does Smart Fill avoid inventing fake financial numbers?',
        answer:
          'For transactional and ID columns such as amount, price, or order_id, SchemaBrief warns against statistical guessing, defaults to deterministic peer-column matching (>=95% consistency), lets you isolate incomplete rows into an exceptions table, and optionally adds a *_is_estimated flag column.',
      },
    ],
  },
  {
    path: '/csv-profiler',
    label: 'CSV Profiler',
    title: 'Private CSV Viewer, Profiler & Pivot Table | SchemaBrief',
    description:
      'Open large CSV, TSV, Excel, Parquet, or SQLite files locally. Inspect histograms, null rates, filters, formula columns, and pivot tables with zero uploads.',
    keywords:
      'CSV viewer online, large CSV reader browser, CSV profiler tool, online pivot table maker, Parquet viewer browser, SQLite viewer online',
    h1: 'Open, profile, and pivot large CSV, Excel & Parquet files privately.',
    subtitle:
      'Skip sluggish desktop crashes. Inspect column histograms, distinct counts, currency/date types, formula columns, and Excel-style pivot tables inside a local DuckDB-Wasm engine.',
    features: [
      'Columnar DuckDB-Wasm engine handles tens of thousands of rows smoothly off the main thread',
      'Automatic type and semantic unit detection for currency, percentages, ISO/MDY/DMY dates, and IDs',
      'Column-level histograms, min/max/distinct/null statistics, and quick search/multi-rule filters',
      'Interactive Excel-style pivot tables with row/column dimensions and live CSV/XLSX export',
      'Desktop table grid and mobile-friendly touch card layouts for reviewing data anywhere',
    ],
    howToSteps: [
      {
        name: 'Drop your data file',
        text: 'Select a CSV, TSV, .xlsx, .parquet, .sqlite, or .duckdb file directly from your device.',
      },
      {
        name: 'Review histograms and filters',
        text: 'Explore automatic column profiles, spot outliers or nulls, sort any field, and layer filter rules.',
      },
      {
        name: 'Build pivots or charts',
        text: 'Switch to Pivot Table or Visuals Studio to summarize metrics and export clean reports.',
      },
    ],
    faqItems: [
      {
        question: 'Can I open Parquet and SQLite files directly in the browser?',
        answer:
          'Yes. DuckDB-Wasm opens CSV, TSV, Excel (.xlsx/.xls), Parquet, DuckDB, and SQLite files completely client-side with zero uploads.',
      },
    ],
  },
  {
    path: '/csv-dashboard',
    label: 'CSV Dashboard',
    title: 'Private CSV & Excel Dashboard Builder | SchemaBrief',
    description:
      'Turn CSV, Excel, Parquet, or SQLite files into interactive cross-filtering charts, KPIs, and PNG/SVG/PDF reports in SchemaBrief with zero uploads.',
    keywords:
      'CSV dashboard builder, Excel to dashboard online, free BI tool browser, cross-filtering charts, private data visualization, export chart SVG PNG PDF',
    h1: 'Build interactive CSV & Excel dashboards without uploading data.',
    subtitle:
      'Turn any spreadsheet into a draggable, resizable 12-column dashboard with global slicers, click-to-cross-filter bars, and crisp PNG, vector SVG, HTML, or PDF exports.',
    features: [
      'Draggable, resizable 12-column responsive chart grid saved automatically in IndexedDB',
      'Bar, horizontal bar, line, area, donut, and scatter visuals with live SUM, AVG, COUNT, MIN, MAX aggregations',
      'Global filter slicers and instant click-to-cross-filter synchronization across cards',
      'Presentation-grade 2x PNG, vector SVG, standalone HTML report, and print-ready PDF exports',
    ],
    howToSteps: [
      {
        name: 'Import CSV, Excel, or Parquet',
        text: 'Drop your spreadsheet or pick specific Excel sheets to load into local DuckDB-Wasm memory.',
      },
      {
        name: 'Add and arrange chart cards',
        text: 'Create KPIs and charts, drag headers to reorder, resize cards across the grid, and apply global filters.',
      },
      {
        name: 'Cross-filter and export reports',
        text: 'Click bars to filter related charts and export individual visuals or complete dashboards as PNG, SVG, HTML, or PDF.',
      },
    ],
    faqItems: [
      {
        question: 'Are my dashboard layouts saved after I refresh the page?',
        answer:
          'Yes. Card positions, sizes, global filters, and dataset snapshots persist locally in IndexedDB with zero login required.',
      },
    ],
  },
  {
    path: '/data-diff',
    label: 'Data Diff',
    title: 'Browser-Local CSV & Excel Data Diff Tool | SchemaBrief',
    description:
      'Compare two spreadsheets or database tables side-by-side in SchemaBrief to spot added, removed, and modified cells with exact numeric deltas—100% locally.',
    keywords:
      'CSV diff tool, compare Excel files online, spreadsheet diff checker, table diff SQL, compare two CSVs privately, financial reconciliation diff',
    h1: 'Compare two CSV or Excel tables and catch every cell change.',
    subtitle:
      'Drop two versions—or two sheets inside one Excel workbook—to highlight added, removed, and modified rows with exact numeric variance deltas privately in your browser.',
    features: [
      'Git-style side-by-side comparison of any two CSV files, Excel sheets, or workspace tables',
      'Key-based row matching surfacing added, removed, unchanged, and modified rows',
      'Cell-level old -> new diff highlighting with exact numeric delta and variance totals',
      'One-click export of reconciled diff summaries as CSV or Excel (.xlsx)',
    ],
    howToSteps: [
      {
        name: 'Load two files or Excel sheets',
        text: 'Drop both versions (such as Q1 and Q2 exports) or click Compare vs. Original after cleaning a table.',
      },
      {
        name: 'Pick the matching key column',
        text: 'Select one or more key columns to align records accurately even when row order changed.',
      },
      {
        name: 'Review deltas and export',
        text: 'Filter to modified, added, or removed rows, check numeric variance, and download the audit diff report.',
      },
    ],
    faqItems: [
      {
        question: 'Can I compare two sheets inside the same Excel workbook?',
        answer:
          'Yes. When you drop a multi-sheet .xlsx file, pick any two sheets in the sheet selector and open Table Diff immediately.',
      },
    ],
  },
  {
    path: '/vlookup-online',
    label: 'Merge & VLOOKUP',
    title: 'Merge Tables & Visual VLOOKUP Tool | SchemaBrief',
    description:
      'Merge CSV and Excel tables in SchemaBrief without fragile VLOOKUP formulas. Match across columns, prevent duplicate row multiplication, and fill #N/A gaps.',
    keywords:
      'VLOOKUP online, XLOOKUP alternative, merge two CSV files, join Excel tables online, prevent duplicate join rows, Power Query merge online',
    h1: 'Merge CSV & Excel tables without broken VLOOKUP formulas.',
    subtitle:
      'Match columns visually across files—even when headers differ—catch duplicate lookup keys before rows multiply, pick First or Last match, and export clean merged tables.',
    features: [
      'Visual VLOOKUP / XLOOKUP builder supporting Left, Inner, Right, and Full Outer merges',
      'Automatic cross-table key discovery even when column names do not match',
      'Pre-merge duplicate-key check showing exact row-multiplication factors before saving',
      'Deterministic First Match, Last Match, or All Matches handling plus missing-value fallback',
    ],
    howToSteps: [
      {
        name: 'Drop two spreadsheets or tables',
        text: 'Load your primary table and lookup table locally into SchemaBrief.',
      },
      {
        name: 'Verify match keys and duplicate warnings',
        text: 'Select matching columns, inspect the live multiplier preview, and choose First Match or All Matches.',
      },
      {
        name: 'Save or export the merged table',
        text: 'Materialize the merged result directly into the workspace for charting/SQL or download as CSV/Excel.',
      },
    ],
    faqItems: [
      {
        question: 'Why does SchemaBrief warn about duplicate keys before merging?',
        answer:
          'When a lookup table contains multiple rows for the same ID, standard merges duplicate source rows and inflate SUM totals silently. SchemaBrief detects that fan-out multiplier beforehand and lets you pick First Match or Last Match cleanly.',
      },
    ],
  },
  {
    path: '/ddl-visualizer',
    label: 'Schema Visualizer',
    title: 'SQL DDL & Schema Relationship Visualizer | SchemaBrief',
    description:
      'Map PostgreSQL, MySQL, SQL Server, Oracle, Snowflake, and DuckDB schemas visually in SchemaBrief. Infer foreign keys, detect shadow tables, and flag traps.',
    keywords:
      'SQL DDL visualizer, ERD generator from SQL, database schema diagram online, foreign key inference, join trap detector',
    h1: 'Visualize SQL DDL schemas, foreign keys & join traps instantly.',
    subtitle:
      'Paste CREATE TABLE SQL or load multi-file datasets to map relationships, decode legacy abbreviations, detect shadow tables, and spot many-to-many join traps.',
    features: [
      'Multi-dialect DDL parser supporting PostgreSQL, MySQL, SQL Server, Oracle, Snowflake, and DuckDB',
      'Interactive React Flow + Dagre relationship diagram with auto-layout and table role badges',
      'Automatic foreign-key inference from declared constraints or real CSV/Excel value overlap',
      'Shadow table detection (*_HIST, *_BAK) and crimson many-to-many fan-out join-trap warnings',
    ],
    howToSteps: [
      {
        name: 'Paste SQL DDL or drop tables',
        text: 'Provide CREATE TABLE statements, catalog JSON, or multi-file CSV/Excel datasets.',
      },
      {
        name: 'Explore the interactive diagram',
        text: 'Inspect inferred foreign keys, decoded abbreviations, column roles, and highlighted join traps.',
      },
      {
        name: 'Generate safe SQL queries',
        text: 'Jump into Query Lab with trap-aware schema planning and token-pruned metadata briefs.',
      },
    ],
    faqItems: [
      {
        question: 'Which SQL dialects are supported for DDL parsing?',
        answer:
          'PostgreSQL, MySQL, SQL Server (T-SQL), Oracle, Snowflake, BigQuery-style exports, and DuckDB DDL are supported right in the browser.',
      },
    ],
  },
  {
    path: '/excel-to-sql',
    label: 'Excel to SQL',
    title: 'Query Excel & CSV with SQL Online (Local) | SchemaBrief',
    description:
      'Run SQL directly on Excel (.xlsx), CSV, TSV, and Parquet files in your browser using DuckDB-Wasm. No database install, no uploads, instant CSV/XLSX export.',
    keywords:
      'query Excel with SQL online, CSV to SQL browser, run SQL on CSV, Excel SQL editor local, DuckDB CSV query online, Parquet SQL browser',
    h1: 'Run real SQL queries on Excel & CSV files right in your browser.',
    subtitle:
      'Mount .xlsx sheets, CSVs, and Parquet files directly into DuckDB-Wasm with automatic type detection. Run joins, CTEs, and window functions locally—zero install required.',
    features: [
      'Mounts Excel sheets, CSVs, and Parquet files as strongly typed SQL tables automatically',
      'Supports full DuckDB SQL including JOINs, CTEs (WITH), window functions, and SUMMARIZE',
      'Visual no-code query builder generates readable SQL alongside the interactive editor',
      'Instant result visualization and export back to CSV, Excel (.xlsx), or formatted SQL',
    ],
    howToSteps: [
      {
        name: 'Drop your Excel or CSV file',
        text: 'Choose which workbook sheets to import; SchemaBrief infers dates, currency, percentages, and IDs locally.',
      },
      {
        name: 'Query visually or write SQL',
        text: 'Click columns in the schema sidebar, use the visual builder, or write custom DuckDB SQL with live validation.',
      },
      {
        name: 'Chart or export results',
        text: 'View output as a table or chart, save reusable snippets, and export results as CSV or .xlsx.',
      },
    ],
    faqItems: [
      {
        question: 'Do I need to install SQLite or Postgres to query an Excel file?',
        answer:
          'No. SchemaBrief embeds DuckDB-Wasm inside a browser Web Worker so SQL executes immediately with zero installation or server setup.',
      },
    ],
  },
  {
    path: '/text-to-sql',
    label: 'SQL Lab',
    title: 'Browser SQL IDE & Query Validator | SchemaBrief',
    description:
      'Write and execute DuckDB SQL locally over CSV, Excel, and Parquet files with visual query building, formatting, safety validation, and optional BYOK AI.',
    keywords:
      'browser SQL IDE, DuckDB SQL online, SQL validator online, read-only SQL safety checker, text to SQL private, BYOK text to SQL',
    h1: 'Local DuckDB SQL IDE, safety validator & private Text-to-SQL.',
    subtitle:
      'Build queries visually or write DuckDB SQL with formatting, read-only safety validation, saved snippets, and optional BYOK / local Ollama metadata-only Text-to-SQL.',
    features: [
      'Dual-mode visual query builder and full DuckDB SQL editor with syntax formatting',
      'Zero-dependency lexical SQL safety validator blocking writes/DDL and flagging fan-out join traps',
      'Deterministic Brief Compiler pruning large schemas by 60–87% with zero raw rows sent to LLMs',
      'Optional direct browser BYOK (Gemini, OpenAI, Anthropic) or local Ollama Text-to-SQL integration',
      'Saved SQL snippets and execution history with timing persisted offline in IndexedDB',
    ],
    howToSteps: [
      {
        name: 'Load datasets or paste SQL DDL',
        text: 'Import files for live execution or paste CREATE TABLE DDL to validate queries and compile compact schema briefs.',
      },
      {
        name: 'Build, format, and validate SQL',
        text: 'Run DuckDB SQL locally or generate read-only queries using the visual builder or your own optional AI provider.',
      },
      {
        name: 'Save snippets and export',
        text: 'Persist reusable queries offline in IndexedDB and export results to CSV, Excel, or interactive charts.',
      },
    ],
    faqItems: [
      {
        question: 'Does SchemaBrief send my table rows when using Text-to-SQL?',
        answer:
          'No. The Brief Compiler sends only pruned table names, column types, safe join paths, and optional nicknames—never raw rows—directly from your browser to your own BYOK provider or local Ollama server.',
      },
    ],
  },
];

export function resolveClientRouteSeo(pathname: string): ClientRouteSeo {
  const clean = (pathname || '/').split('?')[0].split('#')[0].replace(/\/+$/, '') || '/';
  return CLIENT_SEO_ROUTES.find((r) => r.path === clean) || CLIENT_SEO_ROUTES[0];
}
