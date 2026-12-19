export interface ClientRouteSeo {
  path: string;
  label: string;
  title: string;
  description: string;
  keywords: string;
  h1: string;
  subtitle: string;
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
  },
];

export function resolveClientRouteSeo(pathname: string): ClientRouteSeo {
  const clean = (pathname || '/').split('?')[0].split('#')[0].replace(/\/+$/, '') || '/';
  return CLIENT_SEO_ROUTES.find((r) => r.path === clean) || CLIENT_SEO_ROUTES[0];
}
