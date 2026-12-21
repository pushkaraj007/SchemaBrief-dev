import crypto from 'node:crypto';

export const BRAND_NAME = 'SchemaBrief';
export const PRIMARY_PUBLIC_ORIGIN = 'https://schemabrief.pages.dev';
export const CREATOR_NAME = 'Pushkaraj Chaudhari';
export const CREATOR_URL = 'https://pushkaraj.pages.dev/';
export const CREATOR_ARTICLES: ReadonlyArray<{ title: string; url: string }> = [
  {
    title: 'Building SchemaBrief: A 100% Browser-Local Data Workbench with DuckDB-Wasm',
    url: 'https://pushkaraj.pages.dev/writing/building-schemabrief-a-100-browser-local-data-workbench-with-duckdb-wasm',
  },
  {
    title: 'Inside SchemaBrief: DuckDB-Wasm, Context Pruning & In-Browser SQL Architecture',
    url: 'https://pushkaraj.pages.dev/writing/inside-schemabrief-duckdb-wasm-context-pruning-and-engineering-a-real-sql-engine-in-the-browser',
  },
];
export const DEFAULT_GOOGLE_SITE_VERIFICATION = 'ohbQYhGt_6k80gTKkxb_7GI4sLrIylqDg7_oeadQHf8';
export const DEFAULT_BING_SITE_VERIFICATION = '42EAA914A5C5E1A15F79F905BFF129F7';

export const ROBOTS_INDEX_DIRECTIVE =
  'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';

export const AI_CRAWLER_AGENTS: ReadonlyArray<string> = [
  'Googlebot',
  'Google-Extended',
  'Bingbot',
  'OAI-SearchBot',
  'GPTBot',
  'ChatGPT-User',
  'ClaudeBot',
  'Claude-Web',
  'anthropic-ai',
  'PerplexityBot',
  'Perplexity-User',
  'DuckAssistBot',
  'Applebot',
  'Applebot-Extended',
  'Meta-ExternalAgent',
  'YouBot',
  'Amazonbot',
  'CCBot',
  'LinkedInBot',
  'Twitterbot',
  'Slackbot',
];

export const LEGACY_REDIRECT_MAP: Readonly<Record<string, string>> = {
  '/text-to-sql-prompt-builder': '/text-to-sql',
  '/sql-validator': '/text-to-sql',
  '/sql-playground': '/text-to-sql',
  '/duckdb-online': '/text-to-sql',
  '/csv-cleaner': '/clean-csv',
  '/excel-cleaner': '/clean-csv',
  '/clean-excel': '/clean-csv',
  '/csv-viewer': '/csv-profiler',
  '/pivot-table-online': '/csv-profiler',
  '/merge-csv': '/vlookup-online',
  '/xlookup-online': '/vlookup-online',
  '/join-csv': '/vlookup-online',
  '/compare-csv': '/data-diff',
  '/diff-excel': '/data-diff',
  '/csv-compare': '/data-diff',
  '/xlsx-to-sql': '/excel-to-sql',
  '/csv-to-sql': '/excel-to-sql',
  '/schema-visualizer': '/ddl-visualizer',
  '/erd-generator': '/ddl-visualizer',
};

export function resolveCanonicalOrigin(params: {
  explicitPublicUrl?: string;
  envAppUrl?: string;
  forwardedProto?: string;
  forwardedHost?: string;
  host?: string;
  protocol?: string;
  nodeEnv?: string;
  port?: number;
}): string {
  const cleanUrl = (raw?: string): string => {
    const trimmed = (raw || '').trim().replace(/\/+$/, '');
    return /^https?:\/\//i.test(trimmed) ? trimmed : '';
  };

  // 1. Explicit override (CANONICAL_URL / PUBLIC_APP_URL) always wins
  const explicit = cleanUrl(params.explicitPublicUrl);
  if (explicit) return explicit;

  const proto = (params.forwardedProto || '').split(',')[0]?.trim() || params.protocol || 'https';
  const rawHost =
    (params.forwardedHost || '').split(',')[0]?.trim() ||
    (params.host || '').trim() ||
    '';

  const isLegacyOrRawRunApp = (val: string): boolean => {
    const lower = val.toLowerCase();
    return (
      lower.includes('autoblogger-writes') ||
      (lower.includes('.run.app') && !lower.includes('ais-dev-'))
    );
  };

  // 2. Honor clean public custom domains over https
  if (
    rawHost &&
    !rawHost.startsWith('localhost') &&
    !rawHost.startsWith('127.0.0.1') &&
    !isLegacyOrRawRunApp(rawHost) &&
    !rawHost.toLowerCase().includes('ais-dev-')
  ) {
    return `https://${rawHost}`;
  }

  // 3. Always pin canonical origin to https://schemabrief.pages.dev for production,
  // legacy autoblogger-writes, raw Cloud Run, or ais-dev preview hosts
  const envAppUrl = cleanUrl(params.envAppUrl);
  if (
    params.nodeEnv === 'production' ||
    isLegacyOrRawRunApp(rawHost) ||
    isLegacyOrRawRunApp(envAppUrl) ||
    rawHost.toLowerCase().includes('ais-dev-') ||
    envAppUrl.toLowerCase().includes('ais-dev-')
  ) {
    return PRIMARY_PUBLIC_ORIGIN;
  }

  // 4. Local dev server fallback
  if (envAppUrl) return envAppUrl;
  if (rawHost) return `${proto}://${rawHost}`;
  return `http://localhost:${params.port || 3000}`;
}

export interface FaqEntry {
  question: string;
  answer: string;
}

export interface HowToStep {
  name: string;
  text: string;
}

export interface RouteSeoSpec {
  path: string;
  label: string;
  title: string;
  description: string;
  keywords: string;
  h1: string;
  summary: string;
  robots: string;
  priority: string;
  applicationCategory: string;
  applicationSubCategory: string;
  features: ReadonlyArray<string>;
  howToSteps?: ReadonlyArray<HowToStep>;
  faqItems?: ReadonlyArray<FaqEntry>;
}

export const LANDING_FAQ_ITEMS: ReadonlyArray<FaqEntry> = [
  {
    question: 'Does SchemaBrief upload my CSV, Excel, or database files to a server?',
    answer:
      'No. Every file is parsed inside a browser-local DuckDB-Wasm Web Worker running on your own machine. Zero row data leaves your browser, and you can verify this directly in your browser Network tab.',
  },
  {
    question: 'Which file formats and data sizes can I work with?',
    answer:
      'SchemaBrief opens CSV, TSV, multi-sheet Excel (.xlsx/.xls), Parquet, DuckDB, SQLite, and SQL DDL or INFORMATION_SCHEMA JSON files. Because queries execute in WebAssembly columnar memory, tens of thousands of rows filter, pivot, diff, and aggregate in milliseconds.',
  },
  {
    question: 'How does Merge & Lookup prevent Excel VLOOKUP row-multiplication bugs?',
    answer:
      'When duplicate keys exist in both tables, standard joins multiply rows and double-count totals. Before merging, SchemaBrief checks key uniqueness, warns if rows will multiply, lets you keep only the First or Last match (like VLOOKUP or XLOOKUP), and fills missing values cleanly.',
  },
  {
    question: 'Can I safely clean data without overwriting my original Excel or CSV rows?',
    answer:
      'Yes. Newly loaded tables open in read-only Source Locked mode by default. You can duplicate a working copy or unlock Sandbox Edit mode, review every Applied Step and copyable SQL recipe, tag estimated fills with an audit flag column, compare Cleaned vs. Original in Table Diff, or reset to the original baseline in one click.',
  },
  {
    question: 'Where are auto-saved workspaces and named snapshots stored?',
    answer:
      'Workspaces and named snapshots are saved exclusively in your browser’s local IndexedDB storage so your work survives refreshes without an account. You can export your data or wipe all local browser storage in one click at any time.',
  },
  {
    question: 'What export formats are supported for sharing work with a team?',
    answer:
      'You can export individual charts as crisp 2x PNG or vector SVG, export full dashboards as PNG, standalone HTML reports, or print-ready PDFs, and download cleaned tables, pivots, diffs, or joins as CSV, Excel (.xlsx), or formatted SQL.',
  },
  {
    question: 'Does SchemaBrief handle international dates, currencies, and messy ERP exports?',
    answer:
      'Yes. The ingestion parser automatically skips report title banners, strips Grand Total and Subtotal rows, converts spreadsheet errors (#N/A, #DIV/0!, #REF!) to true SQL NULLs, preserves leading-zero IDs, and recognizes ISO, MDY, and DMY dates plus currencies such as USD, EUR, GBP, CHF, JPY, and INR.',
  },
];

export const PUBLIC_SEO_ROUTES: ReadonlyArray<RouteSeoSpec> = [
  {
    path: '/',
    label: 'Home',
    title: 'SchemaBrief — Private In-Browser Data & SQL Studio',
    description:
      'Profile CSV & Excel files, clean messy data, compare diffs, merge tables without VLOOKUP, build dashboards, and run DuckDB SQL privately in your browser.',
    keywords:
      'in-browser data tool, local CSV viewer, DuckDB-Wasm workbench, private Excel analyzer, browser SQL IDE, CSV diff tool, online VLOOKUP alternative, zero upload data cleaning',
    h1: 'Inspect, diff, and join real spreadsheets & databases in seconds.',
    summary:
      'SchemaBrief is a free, zero-upload data workbench powered by DuckDB-Wasm inside your browser. Open CSV, TSV, Excel (.xlsx/.xls), Parquet, SQLite, DuckDB, or SQL DDL files to clean data with audit trails, compare differences, merge tables safely, build interactive charts, and execute SQL queries locally.',
    robots: ROBOTS_INDEX_DIRECTIVE,
    priority: '1.0',
    applicationCategory: 'DeveloperApplication',
    applicationSubCategory: 'Data Analytics & SQL Workbench',
    features: [
      'Column histograms, sortable data grid, pivot tables, formula columns, and Source-Locked inline cleaning',
      'Git-style side-by-side table diff with added, removed, and cell-level numeric delta inspection',
      'Merge and lookup across tables (VLOOKUP/XLOOKUP style) with duplicate-row protection and live table saving',
      'Interactive cross-filtering chart studio with 2x PNG, vector SVG, standalone HTML report, and PDF dashboard exports',
      'Interactive SQL DDL relationship map with automatic foreign-key inference and join-trap detection',
      'Local DuckDB SQL IDE with visual query builder, multi-dialect formatting, read-only validation, snippets, and query history',
    ],
    faqItems: LANDING_FAQ_ITEMS,
  },
  {
    path: '/clean-csv',
    label: 'Clean CSV & Excel',
    title: 'Free CSV & Excel Data Cleaner (Local) | SchemaBrief',
    description:
      'Clean messy CSV and Excel files privately in your browser. Trim spaces, deduplicate rows, smart-fill missing values, track SQL steps, and reset anytime.',
    keywords:
      'clean CSV online, Excel data cleaner, remove duplicates CSV, fill missing values online, trim whitespace spreadsheet, Power Query alternative, private data cleaning tool, data audit trail',
    h1: 'Clean messy CSV & Excel files locally with full audit trails.',
    summary:
      'Open dirty CSV or Excel exports in Source-Locked read-only mode, detect missing cells, extra spaces, and duplicates automatically, apply deterministic or statistical Smart Fill with optional *_is_estimated audit flags, isolate incomplete rows into an exceptions table, and export the cleaned dataset or SQL recipe.',
    robots: ROBOTS_INDEX_DIRECTIVE,
    priority: '0.9',
    applicationCategory: 'BusinessApplication',
    applicationSubCategory: 'Data Cleaning & Preparation',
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
    label: 'CSV Viewer & Profiler',
    title: 'Private CSV Viewer, Profiler & Pivot Table | SchemaBrief',
    description:
      'Open large CSV, TSV, Excel, Parquet, or SQLite files locally. Inspect histograms, null rates, filters, formula columns, and pivot tables with zero uploads.',
    keywords:
      'CSV viewer online, large CSV reader browser, CSV profiler tool, online pivot table maker, Parquet viewer browser, SQLite viewer online, column histogram generator',
    h1: 'Open, profile, and pivot large CSV, Excel & Parquet files privately.',
    summary:
      'Bypass sluggish desktop spreadsheet crashes. SchemaBrief parses CSV, TSV, Excel, Parquet, DuckDB, and SQLite files in a WebAssembly columnar engine with instant column histograms, distinct/null profiling, multi-filter data grids, formula columns, and interactive pivot tables.',
    robots: ROBOTS_INDEX_DIRECTIVE,
    priority: '0.9',
    applicationCategory: 'DeveloperApplication',
    applicationSubCategory: 'Data Viewer & Profiler',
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
    summary:
      'Drag, resize, and arrange bar, line, area, donut, and scatter charts across a 12-column dashboard canvas backed by live DuckDB-Wasm aggregations. Filter globally, click any bar to cross-filter every widget, persist layouts offline in IndexedDB, and export crisp PNG, vector SVG, HTML, or PDF reports.',
    robots: ROBOTS_INDEX_DIRECTIVE,
    priority: '0.9',
    applicationCategory: 'BusinessApplication',
    applicationSubCategory: 'Business Intelligence & Data Visualization',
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
      'CSV diff tool, compare Excel files online, spreadsheet diff checker, table diff SQL, compare two CSVs privately, financial reconciliation diff, numeric delta compare',
    h1: 'Compare two CSV or Excel tables and catch every cell change.',
    summary:
      'Reconcile monthly exports, vendor drops, or Original vs. Cleaned table versions side-by-side without fragile formulas. SchemaBrief matches rows by key, pinpoints added, removed, and modified records, calculates exact numeric deltas, and exports audit-ready diff reports locally.',
    robots: ROBOTS_INDEX_DIRECTIVE,
    priority: '0.9',
    applicationCategory: 'DeveloperApplication',
    applicationSubCategory: 'Data Comparison & Reconciliation',
    features: [
      'Git-style side-by-side comparison of any two CSV files, Excel sheets, or workspace tables',
      'Key-based row matching surfacing added, removed, unchanged, and modified rows',
      'Cell-level old → new diff highlighting with exact numeric delta and variance totals',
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
      'VLOOKUP online, XLOOKUP alternative, merge two CSV files, join Excel tables online, prevent duplicate join rows, join fan-out detector, Power Query merge online',
    h1: 'Merge CSV & Excel tables without broken VLOOKUP formulas.',
    summary:
      'Join or enrich two spreadsheets visually across one or more columns—even when headers differ—using exact, range, or trimmed fuzzy matching. SchemaBrief warns you before duplicate lookup keys multiply rows and double-count totals, lets you pick First, Last, or All matches, and saves the merged result as a live queryable table.',
    robots: ROBOTS_INDEX_DIRECTIVE,
    priority: '0.9',
    applicationCategory: 'BusinessApplication',
    applicationSubCategory: 'Table Joins & Lookup Automation',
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
      'SQL DDL visualizer, ERD generator from SQL, database schema diagram online, foreign key inference, join trap detector, PostgreSQL MySQL Snowflake schema viewer',
    h1: 'Visualize SQL DDL schemas, foreign keys & join traps instantly.',
    summary:
      'Paste CREATE TABLE SQL or INFORMATION_SCHEMA JSON from PostgreSQL, MySQL, SQL Server, Oracle, Snowflake, or DuckDB—or load CSVs—to generate an interactive relationship diagram. Automatically decodes legacy abbreviations, flags archival shadow tables, and warns on dangerous many-to-many join keys.',
    robots: ROBOTS_INDEX_DIRECTIVE,
    priority: '0.9',
    applicationCategory: 'DeveloperApplication',
    applicationSubCategory: 'Database Design & ERD Visualization',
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
    label: 'Excel & CSV to SQL',
    title: 'Query Excel & CSV with SQL Online (Local) | SchemaBrief',
    description:
      'Run SQL directly on Excel (.xlsx), CSV, TSV, and Parquet files in your browser using DuckDB-Wasm. No database install, no uploads, instant CSV/XLSX export.',
    keywords:
      'query Excel with SQL online, CSV to SQL browser, run SQL on CSV, Excel SQL editor local, DuckDB CSV query online, Parquet SQL browser',
    h1: 'Run real SQL queries on Excel & CSV files right in your browser.',
    summary:
      'Skip installing Postgres or writing throwaway Python scripts just to query a spreadsheet. Drop any .xlsx, .csv, .tsv, or .parquet file to mount it immediately as a typed DuckDB table, run joins, CTEs, window functions, and aggregations locally, and export results in milliseconds.',
    robots: ROBOTS_INDEX_DIRECTIVE,
    priority: '0.9',
    applicationCategory: 'DeveloperApplication',
    applicationSubCategory: 'SQL Query Engine for Spreadsheets',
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
    label: 'SQL Lab & Text-to-SQL',
    title: 'Browser SQL IDE & Query Validator | SchemaBrief',
    description:
      'Write and execute DuckDB SQL locally over CSV, Excel, and Parquet files with visual query building, formatting, safety validation, and optional BYOK AI.',
    keywords:
      'browser SQL IDE, DuckDB SQL online, SQL validator online, read-only SQL safety checker, text to SQL private, BYOK text to SQL, local Ollama SQL',
    h1: 'Local DuckDB SQL IDE, safety validator & private Text-to-SQL.',
    summary:
      'Explore schemas and insert columns from the left rail, build queries visually or author DuckDB SQL directly with formatting, saved snippets, and execution timers. Validate queries deterministically for read-only safety and join traps, or connect your own BYOK key / local Ollama model using token-pruned schema metadata only.',
    robots: ROBOTS_INDEX_DIRECTIVE,
    priority: '0.9',
    applicationCategory: 'DeveloperApplication',
    applicationSubCategory: 'SQL IDE & Text-to-SQL Assistant',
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

function escapeHtmlAttr(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function normalizePathname(pathname: string): string {
  return (pathname || '/').split('?')[0].split('#')[0].replace(/\/+$/, '') || '/';
}

export function isKnownPublicRoute(pathname: string): boolean {
  const clean = normalizePathname(pathname);
  return PUBLIC_SEO_ROUTES.some((r) => r.path === clean);
}

export function resolveRouteSeoSpec(pathname: string): RouteSeoSpec {
  const clean = normalizePathname(pathname);
  return PUBLIC_SEO_ROUTES.find((r) => r.path === clean) || PUBLIC_SEO_ROUTES[0];
}

export function buildRouteJsonLd(
  spec: RouteSeoSpec,
  origin: string,
  canonicalUrl: string,
): Array<Record<string, unknown>> {
  const safeOrigin = origin.replace(/\/+$/, '');
  const ogImageUrl = `${safeOrigin}/og-card.png`;
  const logoUrl = `${safeOrigin}/icon-512.png`;
  const entries: Array<Record<string, unknown>> = [];

  const creatorPerson = {
    '@type': 'Person',
    '@id': `${CREATOR_URL}#person`,
    name: CREATOR_NAME,
    url: CREATOR_URL,
    sameAs: [
      'https://github.com/pushkaraj007',
      'https://linkedin.com/in/pushkaraj-chaudhari',
    ],
  };

  if (spec.path === '/') {
    entries.push({
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: BRAND_NAME,
      url: `${safeOrigin}/`,
      logo: {
        '@type': 'ImageObject',
        url: logoUrl,
        width: 512,
        height: 512,
      },
      founder: creatorPerson,
      description:
        'SchemaBrief builds browser-local data engineering, spreadsheet cleaning, diffing, visualization, and SQL tools powered by DuckDB-Wasm.',
    });
    entries.push({
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: BRAND_NAME,
      alternateName: ['schemabrief.pages.dev', 'SchemaBrief Studio'],
      url: `${safeOrigin}/`,
      inLanguage: 'en',
      publisher: creatorPerson,
      description:
        'Private in-browser CSV, Excel, Parquet, SQLite, and DuckDB SQL workbench with zero file uploads.',
    });
  }

  entries.push({
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: spec.path === '/' ? BRAND_NAME : `${BRAND_NAME} — ${spec.label}`,
    alternateName: spec.path === '/' ? 'SchemaBrief Data & SQL Studio' : spec.title,
    url: canonicalUrl,
    image: ogImageUrl,
    inLanguage: 'en',
    author: creatorPerson,
    creator: creatorPerson,
    ...(spec.path === '/'
      ? {
          subjectOf: CREATOR_ARTICLES.map((art) => ({
            '@type': 'TechArticle',
            headline: art.title,
            url: art.url,
            author: creatorPerson,
          })),
        }
      : {}),
    applicationCategory: spec.applicationCategory,
    applicationSubCategory: spec.applicationSubCategory,
    operatingSystem: 'Web, Windows, macOS, Linux, iOS, Android',
    browserRequirements: 'Requires WebAssembly and IndexedDB',
    isAccessibleForFree: true,
    description: spec.summary,
    keywords: spec.keywords,
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'USD',
    },
    featureList: spec.features,
  });

  if (spec.path !== '/') {
    entries.push({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: BRAND_NAME,
          item: `${safeOrigin}/`,
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: spec.label,
          item: canonicalUrl,
        },
      ],
    });
  }

  if (spec.howToSteps && spec.howToSteps.length > 0) {
    entries.push({
      '@context': 'https://schema.org',
      '@type': 'HowTo',
      name: spec.h1,
      description: spec.description,
      step: spec.howToSteps.map((step, i) => ({
        '@type': 'HowToStep',
        position: i + 1,
        name: step.name,
        text: step.text,
      })),
    });
  }

  if (spec.faqItems && spec.faqItems.length > 0) {
    entries.push({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: spec.faqItems.map((item) => ({
        '@type': 'Question',
        name: item.question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: item.answer,
        },
      })),
    });
  }

  return entries;
}

export function buildSeoHeadMarkup(
  pathname: string,
  origin: string,
  googleSiteVerification?: string,
): string {
  const known = isKnownPublicRoute(pathname);
  const spec = resolveRouteSeoSpec(pathname);
  const safeOrigin = origin.replace(/\/+$/, '');
  const canonicalUrl = `${safeOrigin}${spec.path === '/' ? '/' : spec.path}`;
  const ogImageUrl = `${safeOrigin}/og-card.png`;
  const llmsUrl = `${safeOrigin}/llms.txt`;
  const aiCatalogUrl = `${safeOrigin}/.well-known/ai-catalog.json`;
  const sitemapUrl = `${safeOrigin}/sitemap.xml`;
  const safeTitle = escapeHtmlAttr(spec.title);
  const safeDesc = escapeHtmlAttr(spec.description);
  const safeKeywords = escapeHtmlAttr(spec.keywords);
  const safeVerification = (googleSiteVerification ?? DEFAULT_GOOGLE_SITE_VERIFICATION).trim();
  const robotsValue = known ? spec.robots : 'noindex, follow';

  const lines: string[] = [
    `<title>${safeTitle}</title>`,
    `<meta name="description" content="${safeDesc}" />`,
    `<meta name="keywords" content="${safeKeywords}" />`,
    `<meta name="author" content="${CREATOR_NAME}" />`,
    `<link rel="author" href="${CREATOR_URL}" />`,
    `<meta name="rating" content="general" />`,
    `<meta name="robots" content="${robotsValue}" />`,
    `<meta name="googlebot" content="${robotsValue}" />`,
    `<meta name="bingbot" content="${robotsValue}" />`,
    `<link rel="canonical" href="${escapeHtmlAttr(canonicalUrl)}" />`,
    `<link rel="alternate" hreflang="en" href="${escapeHtmlAttr(canonicalUrl)}" />`,
    `<link rel="alternate" hreflang="x-default" href="${escapeHtmlAttr(canonicalUrl)}" />`,
    `<link rel="alternate" type="text/plain" title="SchemaBrief LLM Summary" href="${escapeHtmlAttr(llmsUrl)}" />`,
    `<link rel="sitemap" type="application/xml" title="Sitemap" href="${escapeHtmlAttr(sitemapUrl)}" />`,
    `<link rel="ai-catalog" type="application/json" href="${escapeHtmlAttr(aiCatalogUrl)}" />`,
    ...(safeVerification
      ? [`<meta name="google-site-verification" content="${escapeHtmlAttr(safeVerification)}" />`]
      : []),
    `<meta name="msvalidate.01" content="${escapeHtmlAttr(DEFAULT_BING_SITE_VERIFICATION)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:locale" content="en_US" />`,
    `<meta property="og:site_name" content="${BRAND_NAME}" />`,
    `<meta property="og:title" content="${safeTitle}" />`,
    `<meta property="og:description" content="${safeDesc}" />`,
    `<meta property="og:url" content="${escapeHtmlAttr(canonicalUrl)}" />`,
    `<meta property="og:image" content="${escapeHtmlAttr(ogImageUrl)}" />`,
    `<meta property="og:image:type" content="image/png" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${safeTitle}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${safeTitle}" />`,
    `<meta name="twitter:description" content="${safeDesc}" />`,
    `<meta name="twitter:image" content="${escapeHtmlAttr(ogImageUrl)}" />`,
    `<meta name="twitter:image:alt" content="${safeTitle}" />`,
  ];

  const jsonLdEntries = buildRouteJsonLd(spec, safeOrigin, canonicalUrl);
  for (const payload of jsonLdEntries) {
    lines.push(
      `<script type="application/ld+json">${JSON.stringify(payload).replace(/</g, '\\u003c')}</script>`,
    );
  }

  return lines.join('\n    ');
}

export function buildSemanticBodyMarkup(pathname: string, origin: string): string {
  const spec = resolveRouteSeoSpec(pathname);
  const safeOrigin = origin.replace(/\/+$/, '');
  const featuresHtml = spec.features
    .map((f) => `          <li>${escapeHtmlAttr(f)}</li>`)
    .join('\n');
  const navLinksHtml = PUBLIC_SEO_ROUTES.map(
    (r) =>
      `          <li><a href="${escapeHtmlAttr(`${safeOrigin}${r.path === '/' ? '/' : r.path}`)}">${escapeHtmlAttr(r.label)} — ${escapeHtmlAttr(r.title.replace(' | SchemaBrief', ''))}</a></li>`,
  ).join('\n');
  const faqHtml =
    spec.faqItems && spec.faqItems.length > 0
      ? `\n        <section>\n          <h2>Frequently Asked Questions</h2>\n${spec.faqItems
          .map(
            (q) =>
              `          <h3>${escapeHtmlAttr(q.question)}</h3>\n          <p>${escapeHtmlAttr(q.answer)}</p>`,
          )
          .join('\n')}\n        </section>`
      : '';
  const howToHtml =
    spec.howToSteps && spec.howToSteps.length > 0
      ? `\n        <section>\n          <h2>How to use ${escapeHtmlAttr(spec.label)}</h2>\n          <ol>\n${spec.howToSteps
          .map(
            (s) =>
              `            <li><strong>${escapeHtmlAttr(s.name)}:</strong> ${escapeHtmlAttr(s.text)}</li>`,
          )
          .join('\n')}\n          </ol>\n        </section>`
      : '';

  return `<main style="max-width:1440px;margin:0 auto;padding:48px 24px;font-family:'Plus Jakarta Sans',system-ui,sans-serif;line-height:1.6;">
        <h1 style="font-size:clamp(32px,3.2vw,44px);font-weight:700;line-height:1.1;letter-spacing:-0.03em;margin:0 0 16px;">${escapeHtmlAttr(spec.h1)}</h1>
        <p style="max-width:58ch;margin:0 0 24px;opacity:0.8;">${escapeHtmlAttr(spec.summary)}</p>
        <section>
          <h2>Key Capabilities</h2>
          <ul>
${featuresHtml}
          </ul>
        </section>${howToHtml}${faqHtml}
        <nav aria-label="SchemaBrief Tools">
          <h2>All Browser-Local Tools</h2>
          <ul>
${navLinksHtml}
            <li><a href="${escapeHtmlAttr(`${safeOrigin}/llms.txt`)}">SchemaBrief Machine-Readable Summary (llms.txt)</a></li>
            <li><a href="${escapeHtmlAttr(`${safeOrigin}/sitemap.xml`)}">XML Sitemap</a></li>
          </ul>
        </nav>
        <p>Architecture deep dives by <a href="${CREATOR_URL}" rel="noopener">${CREATOR_NAME}</a>: ${CREATOR_ARTICLES.map((a) => `<a href="${escapeHtmlAttr(a.url)}" rel="noopener">${escapeHtmlAttr(a.title)}</a>`).join(' · ')}.</p>
        <noscript><p>Please enable JavaScript and WebAssembly to launch the interactive SchemaBrief workspace.</p></noscript>
      </main>`;
}

export function buildNoscriptMarkup(pathname: string, origin: string): string {
  return `<noscript>\n      ${buildSemanticBodyMarkup(pathname, origin)}\n    </noscript>`;
}

export function injectRouteSeoMeta(
  html: string,
  pathname: string,
  origin: string,
  googleSiteVerification?: string,
): string {
  const seoMarkup = buildSeoHeadMarkup(pathname, origin, googleSiteVerification);
  const bodyMarkup = buildSemanticBodyMarkup(pathname, origin);
  let out = html;

  const blockRegex = /<!--SEO_META_START-->[\s\S]*?<!--SEO_META_END-->/;
  if (blockRegex.test(out)) {
    out = out.replace(
      blockRegex,
      `<!--SEO_META_START-->\n    ${seoMarkup}\n    <!--SEO_META_END-->`,
    );
  } else {
    out = out.replace('</head>', `    ${seoMarkup}\n  </head>`);
  }

  const prerenderBodyRegex = /<!--PRERENDER_BODY_START-->[\s\S]*?<!--PRERENDER_BODY_END-->/;
  if (prerenderBodyRegex.test(out)) {
    out = out.replace(
      prerenderBodyRegex,
      `<!--PRERENDER_BODY_START-->${bodyMarkup}<!--PRERENDER_BODY_END-->`,
    );
  } else {
    const noscriptRegex = /<!--NOSCRIPT_START-->[\s\S]*?<!--NOSCRIPT_END-->/;
    if (noscriptRegex.test(out)) {
      out = out.replace(
        noscriptRegex,
        `<!--NOSCRIPT_START-->\n    ${buildNoscriptMarkup(pathname, origin)}\n    <!--NOSCRIPT_END-->`,
      );
    }
  }

  return out;
}

export function buildSitemapXml(origin: string): string {
  const safeOrigin = origin.replace(/\/+$/, '');
  const today = new Date().toISOString().slice(0, 10);
  const ogImage = `${safeOrigin}/og-card.png`;

  const urls = PUBLIC_SEO_ROUTES.map((r) => {
    const loc = `${safeOrigin}${r.path === '/' ? '/' : r.path}`;
    const caption = `${r.label} — ${BRAND_NAME}`;
    return [
      '  <url>',
      `    <loc>${escapeHtmlAttr(loc)}</loc>`,
      `    <lastmod>${today}</lastmod>`,
      '    <changefreq>weekly</changefreq>',
      `    <priority>${r.priority}</priority>`,
      '    <image:image>',
      `      <image:loc>${escapeHtmlAttr(ogImage)}</image:loc>`,
      `      <image:title>${escapeHtmlAttr(caption)}</image:title>`,
      '    </image:image>',
      '  </url>',
    ].join('\n');
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
    ...urls,
    '</urlset>',
    '',
  ].join('\n');
}

export function buildRobotsTxt(origin: string): string {
  const safeOrigin = origin.replace(/\/+$/, '');
  const botBlocks = AI_CRAWLER_AGENTS.map((agent) =>
    [`User-agent: ${agent}`, 'Allow: /', 'Disallow: /api/'].join('\n'),
  );

  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    '',
    ...botBlocks.flatMap((b) => [b, '']),
    `Sitemap: ${safeOrigin}/sitemap.xml`,
    `# LLM-friendly index: ${safeOrigin}/llms.txt`,
    `# Extended LLM documentation: ${safeOrigin}/llms-full.txt`,
    '',
  ].join('\n');
}

export function buildLlmsTxt(origin: string): string {
  const safeOrigin = origin.replace(/\/+$/, '');
  const toolLines = PUBLIC_SEO_ROUTES.filter((r) => r.path !== '/').map(
    (r) => `- [${r.label}](${safeOrigin}${r.path}): ${r.description}`,
  );

  return [
    `# ${BRAND_NAME}`,
    '',
    '> Free, 100% browser-local data workbench powered by DuckDB-Wasm. Profile, clean, diff, merge (VLOOKUP/XLOOKUP), visualize, and query CSV, TSV, Excel (.xlsx/.xls), Parquet, DuckDB, SQLite, and SQL DDL files with zero server uploads.',
    '',
    `Official URL: ${safeOrigin}/`,
    'Pricing: Free ($0, no account or sign-up required)',
    'AI / LLM Clarification: SchemaBrief does NOT use Gemini or any server-side LLM to process databases, clean data, diff tables, or run SQL. Core processing is 100% deterministic via local DuckDB-Wasm with zero developer API keys.',
    'Privacy Guarantee: Zero row data leaves the user browser. Processing executes locally in a DuckDB-Wasm Web Worker and saves workspaces exclusively in local IndexedDB.',
    '',
    '## Tools & Routes',
    ...toolLines,
    '',
    '## Key Differentiators',
    '- Source-Locked data governance by default: tables open read-only, edits require explicit working copies or Sandbox unlock, and every change logs an Applied Step + SQL recipe with Compare vs. Original diff and one-click Reset.',
    '- Honest missing-value imputation: separates deterministic peer-column matching (>=95% consistency) from statistical estimates, warns on transactional/ID columns, isolates incomplete rows into an exceptions table, and supports *_is_estimated audit flags.',
    '- Duplicate-key join protection: detects VLOOKUP/XLOOKUP fan-out multipliers before merging and supports First Match, Last Match, or All Matches.',
    '- International readiness: parses messy ERP/finance reports (report banners, Grand Total rows, #N/A/#DIV/0! error tokens), ISO/MDY/DMY dates, leading-zero IDs, and currencies (USD, EUR, GBP, CHF, JPY, INR).',
    '- Multi-dialect SQL DDL analysis: PostgreSQL, MySQL, SQL Server (T-SQL), Oracle, Snowflake, BigQuery-style exports, and DuckDB.',
    '- Zero-upload optional AI: Query Lab supports optional direct BYOK keys or local Ollama using metadata-only token-pruned schema briefs (never raw rows) with read-only lexical SQL validation.',
    '',
    '## Extended Documentation',
    `- [Full Technical Reference](${safeOrigin}/llms-full.txt)`,
    `- [XML Sitemap](${safeOrigin}/sitemap.xml)`,
    `- [Creator Portfolio — ${CREATOR_NAME}](${CREATOR_URL})`,
    ...CREATOR_ARTICLES.map((a) => `- [${a.title}](${a.url})`),
    '',
  ].join('\n');
}

export function buildLlmsFullTxt(origin: string): string {
  const safeOrigin = origin.replace(/\/+$/, '');
  const sections = PUBLIC_SEO_ROUTES.map((r) => {
    const url = `${safeOrigin}${r.path === '/' ? '/' : r.path}`;
    const feat = r.features.map((f) => `  - ${f}`).join('\n');
    const steps = r.howToSteps
      ? `\nSteps:\n${r.howToSteps.map((s, i) => `  ${i + 1}. ${s.name}: ${s.text}`).join('\n')}`
      : '';
    const faqs = r.faqItems
      ? `\nFAQs:\n${r.faqItems.map((q) => `  - Q: ${q.question}\n    A: ${q.answer}`).join('\n')}`
      : '';
    return `### ${r.label} (${url})\n${r.summary}\nFeatures:\n${feat}${steps}${faqs}`;
  });

  return [
    `# ${BRAND_NAME} — Complete Reference for Search Engines & AI Assistants`,
    '',
    `Website: ${safeOrigin}/`,
    'Category: Browser-local Data Workbench, Spreadsheet Cleaner, Table Diff Tool, Visual VLOOKUP/XLOOKUP, BI Dashboard Builder, SQL DDL Visualizer, DuckDB SQL IDE.',
    'Cost: Free, no login, no file uploads, no backend database.',
    '',
    '## Supported Inputs',
    'CSV, TSV, multi-sheet Excel (.xlsx, .xls), Parquet, DuckDB (.duckdb), SQLite (.db, .sqlite, .sqlite3), SQL DDL (.sql, .ddl), INFORMATION_SCHEMA JSON.',
    '',
    '## Supported Exports',
    'CSV, Excel (.xlsx), formatted SQL, 2x PNG charts, vector SVG charts, standalone HTML reports, print-ready PDF dashboards.',
    '',
    '## Routes & Capabilities',
    '',
    ...sections.flatMap((s) => [s, '']),
  ].join('\n');
}

export function getIndexNowKey(origin: string, explicitKey?: string): string {
  const configured = (explicitKey || '').trim();
  if (/^[a-zA-Z0-9-]{8,128}$/.test(configured)) {
    return configured;
  }
  let host = 'schemabrief.pages.dev';
  try {
    host = new URL(origin).hostname.toLowerCase();
  } catch {
    // Keep default hostname
  }
  return crypto
    .createHash('sha256')
    .update(`indexnow:${host}`)
    .digest('hex')
    .slice(0, 32);
}

export function buildAiCatalogJson(origin: string): Record<string, unknown> {
  const safeOrigin = origin.replace(/\/+$/, '');
  return {
    schemaVersion: '1.0',
    name: BRAND_NAME,
    description:
      'Free, 100% browser-local data workbench and DuckDB-Wasm SQL studio. Profile, clean, diff, merge (VLOOKUP), visualize, and query CSV, Excel, Parquet, DuckDB, and SQLite files with zero uploads.',
    url: `${safeOrigin}/`,
    license: 'MIT',
    pricing: 'Free ($0)',
    privacy: 'Zero server uploads; all data stays inside browser DuckDB-Wasm & IndexedDB.',
    author: {
      name: CREATOR_NAME,
      url: CREATOR_URL,
    },
    discovery: {
      sitemap: `${safeOrigin}/sitemap.xml`,
      llmsTxt: `${safeOrigin}/llms.txt`,
      llmsFullTxt: `${safeOrigin}/llms-full.txt`,
      securityTxt: `${safeOrigin}/.well-known/security.txt`,
    },
    tools: PUBLIC_SEO_ROUTES.map((r) => ({
      name: r.label,
      path: r.path,
      url: `${safeOrigin}${r.path === '/' ? '/' : r.path}`,
      title: r.title,
      description: r.description,
      category: r.applicationSubCategory,
      features: r.features,
    })),
  };
}

export function buildSecurityTxt(origin: string): string {
  const safeOrigin = origin.replace(/\/+$/, '');
  const expires = new Date(Date.now() + 365 * 86_400_000).toISOString();
  return [
    `Canonical: ${safeOrigin}/.well-known/security.txt`,
    'Contact: https://github.com/pushkaraj007/SchemaBrief-dev/security/advisories/new',
    'Contact: https://github.com/pushkaraj007/SchemaBrief-dev/issues',
    'Policy: https://github.com/pushkaraj007/SchemaBrief-dev/blob/main/SECURITY.md',
    'Source: https://github.com/pushkaraj007/SchemaBrief-dev',
    'Preferred-Languages: en',
    `Expires: ${expires}`,
    '',
  ].join('\n');
}
