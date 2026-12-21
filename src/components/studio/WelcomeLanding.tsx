import { useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  ChevronDown,
  Code2,
  Database,
  FileSpreadsheet,
  FileUp,
  GitCompareArrows,
  Loader2,
  Merge,
  ShieldCheck,
  Table2,
  Terminal,
  Trash2,
} from 'lucide-react';

import { APP_CONFIG } from '../../engine/appConfig.ts';
import { resolveClientRouteSeo } from '../../seo/clientRouteSeo.ts';

export type StudioTab = 'welcome' | 'explore' | 'visuals' | 'diff' | 'mix' | 'query';

interface WelcomeLandingProps {
  hasLoadedData: boolean;
  loadedSourceName?: string;
  loadedTableCount?: number;
  canRunQueries: boolean;
  loadingFile: boolean;
  onFilesSelected: (files: File[]) => void;
  onApplyDdl: (rawDdl: string) => void;
  onLoadSamplePack: () => void;
  onNavigateTab: (tab: StudioTab) => void;
  onClearData: () => void;
}

const SAMPLE_SQL_DDL = `CREATE TABLE customers (
  cust_id VARCHAR(16) PRIMARY KEY,
  company_name VARCHAR(120),
  segment VARCHAR(32),
  region VARCHAR(32)
);

CREATE TABLE orders (
  order_id VARCHAR(16) PRIMARY KEY,
  customer_code VARCHAR(16) REFERENCES customers(cust_id),
  region VARCHAR(32),
  order_date DATE,
  gross_revenue DECIMAL(12, 2),
  discount_pct DECIMAL(5, 2)
);`;

const WORKFLOW_ITEMS: ReadonlyArray<{
  index: string;
  title: string;
  href: string;
  cta: string;
  problem: string;
  outcome: string;
  output: string;
  icon: typeof Table2;
}> = [
  {
    index: '01.',
    title: 'Profile, Clean & Pivot Raw Exports',
    href: '/clean-csv',
    cta: 'Open Data Cleaner',
    problem:
      'Open messy CSVs, multi-sheet Excel workbooks, Parquet, or SQLite files and inspect column histograms, null rates, and types immediately.',
    outcome:
      'Clean inside Source-Locked working copies with audited Smart Fill, SQL recipes, formula columns, and Excel-style pivot tables.',
    output: 'Clean CSV & Excel (.xlsx)',
    icon: Table2,
  },
  {
    index: '02.',
    title: 'Catch Financial & Schema Drifts (Diff)',
    href: '/data-diff',
    cta: 'Open Data Diff',
    problem:
      'Compare monthly reports, vendor drops, or database snapshots side-by-side without fragile spreadsheet formulas.',
    outcome:
      'Pinpoints every added, removed, and modified record with cell-level old → new numeric deltas and variance summaries.',
    output: 'Audit Diff Report (.csv / .xlsx)',
    icon: GitCompareArrows,
  },
  {
    index: '03.',
    title: 'Merge & Lookup Tables Without Broken Formulas',
    href: '/vlookup-online',
    cta: 'Open Merge & VLOOKUP',
    problem:
      'Combine spreadsheets or tables across one or more columns—even when headers differ—using exact, range, or partial text matching.',
    outcome:
      'Warns before duplicate keys multiply rows and double-count totals, lets you keep First or Last match (like VLOOKUP/XLOOKUP), and handles missing values cleanly.',
    output: 'Live Queryable Table & Excel Formula',
    icon: Merge,
  },
  {
    index: '04.',
    title: 'Cross-Filtering Charts & Executive Exports',
    href: '/csv-dashboard',
    cta: 'Open Dashboard Builder',
    problem:
      'Turn any loaded or blended table into a resizable dashboard with global filters and instant click-to-cross-filter bars.',
    outcome:
      'Add bar, horizontal bar, line, area, donut, or scatter visuals, reorder or resize cards, and keep layouts saved locally.',
    output: '2× PNG, Vector SVG, HTML & PDF',
    icon: BarChart3,
  },
  {
    index: '05.',
    title: 'Relationship Map & Portable SQL Lab',
    href: '/text-to-sql',
    cta: 'Open SQL Lab',
    problem:
      'Understand unfamiliar schemas by mapping table links, history shadow tables, and many-to-many duplicate-key join traps visually.',
    outcome:
      'Build queries visually or write DuckDB SQL directly with read-only safety validation, dialect formatting, snippets, and execution timers.',
    output: 'Validated SQL & Reusable Snippets',
    icon: Terminal,
  },
];

const FAQ_ITEMS: ReadonlyArray<{ question: string; answer: string }> = [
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

export function WelcomeLanding({
  hasLoadedData,
  loadedSourceName,
  loadedTableCount = 0,
  canRunQueries,
  loadingFile,
  onFilesSelected,
  onApplyDdl,
  onLoadSamplePack,
  onNavigateTab,
  onClearData,
}: WelcomeLandingProps) {
  const location = useLocation();
  const routeSeo = resolveClientRouteSeo(location.pathname);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [inputMode, setInputMode] = useState<'files' | 'sql'>(
    location.pathname.startsWith('/ddl-visualizer') ? 'sql' : 'files',
  );
  const [dragActive, setDragActive] = useState(false);
  const [draftSql, setDraftSql] = useState('');

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length > 0) onFilesSelected(files);
  };

  return (
    <div className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10 lg:py-12 space-y-14 sm:space-y-18">
      {/* Resume Active Workspace Strip (visible when navigating home with data already loaded) */}
      {hasLoadedData && (
        <div className="panel-enter border border-[var(--accent)]/35 bg-[var(--surface)] rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0 space-y-0.5">
            <div className="text-[14.5px] font-semibold text-[var(--fg)] truncate">
              Active workspace: {loadedSourceName}
            </div>
            <div className="text-[12.5px] text-[var(--muted)] font-mono tabular-nums">
              {loadedTableCount} table{loadedTableCount === 1 ? '' : 's'} loaded locally in
              DuckDB-Wasm
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canRunQueries && (
              <button
                type="button"
                onClick={() => onNavigateTab('explore')}
                className="cursor-pointer min-h-[42px] sm:min-h-[38px] px-4 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[13px] font-medium hover:brightness-105 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Table2 className="w-4 h-4" />
                <span>Open Explore</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            {canRunQueries && loadedTableCount >= 2 && (
              <button
                type="button"
                onClick={() => onNavigateTab('diff')}
                className="cursor-pointer min-h-[42px] sm:min-h-[38px] px-3.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[var(--fg)] text-[13px] font-medium hover:border-[var(--accent)] inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <GitCompareArrows className="w-4 h-4 text-[var(--accent-text)]" />
                <span>Diff</span>
              </button>
            )}
            {loadedTableCount >= 2 && (
              <button
                type="button"
                onClick={() => onNavigateTab('mix')}
                className="cursor-pointer min-h-[42px] sm:min-h-[38px] px-3.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[var(--fg)] text-[13px] font-medium hover:border-[var(--accent)] inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Merge className="w-4 h-4 text-[var(--accent-text)]" />
                <span>Merge &amp; Lookup</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClearData}
              className="cursor-pointer min-h-[42px] sm:min-h-[38px] px-3 rounded-lg text-[12.5px] text-[var(--muted)] hover:text-rose-600 dark:hover:text-rose-400 inline-flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          </div>
        </div>
      )}

      {/* Section 1: Split Precision Hero */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
        {/* Left Editorial Value Narrative */}
        <div className="lg:col-span-5 flex flex-col justify-between gap-6 py-1">
          <div className="space-y-4">
            <div className="text-[12.5px] font-medium text-[var(--muted)] flex flex-wrap items-center gap-2">
              <span className="text-[var(--accent-text)] font-semibold">SchemaBrief</span>
              <span aria-hidden="true">·</span>
              <span>Browser-local DuckDB-Wasm</span>
              <span aria-hidden="true">·</span>
              <span>Zero uploads</span>
            </div>
            <h1 className="text-[32px] sm:text-[40px] lg:text-[44px] font-bold leading-[1.1] tracking-[-0.03em] text-[var(--fg)] text-balance">
              {routeSeo.h1}
            </h1>
            <p className="text-[15px] sm:text-[16px] leading-[1.65] text-[var(--muted)] max-w-[54ch]">
              {routeSeo.subtitle}
            </p>
          </div>

          {/* Grounded Architectural Spec Grid */}
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 pt-6 border-t border-[var(--border)]">
            <div>
              <dt className="text-[12px] text-[var(--muted)]">Data privacy</dt>
              <dd className="mt-0.5 text-[14px] font-semibold text-[var(--fg)] font-mono tabular-nums">
                0 bytes uploaded
              </dd>
            </div>
            <div>
              <dt className="text-[12px] text-[var(--muted)]">Query runtime</dt>
              <dd className="mt-0.5 text-[14px] font-semibold text-[var(--fg)] font-mono">
                DuckDB-Wasm
              </dd>
            </div>
            <div>
              <dt className="text-[12px] text-[var(--muted)]">Input formats</dt>
              <dd className="mt-0.5 text-[13.5px] font-medium text-[var(--fg)]">
                CSV, Excel, Parquet, SQLite, DuckDB
              </dd>
            </div>
            <div>
              <dt className="text-[12px] text-[var(--muted)]">Export targets</dt>
              <dd className="mt-0.5 text-[13.5px] font-medium text-[var(--fg)]">
                2× PNG, SVG, PDF, .xlsx, CSV, SQL
              </dd>
            </div>
          </dl>
        </div>

        {/* Right Interactive Drop & Start Workbench */}
        <div className="lg:col-span-7 h-full border border-[var(--border-strong)] bg-[var(--surface)] rounded-2xl overflow-hidden flex flex-col">
          {/* Mode Tabs */}
          <div className="px-4 sm:px-6 pt-2.5 border-b border-[var(--border)] flex items-center gap-6 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setInputMode('files')}
              className={`cursor-pointer relative min-h-[44px] pb-2.5 text-[13.5px] font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 ${
                inputMode === 'files'
                  ? 'text-[var(--fg)]'
                  : 'text-[var(--muted)] hover:text-[var(--fg)]'
              }`}
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Drop Files or Databases</span>
              {inputMode === 'files' && (
                <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-[var(--accent)]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setInputMode('sql')}
              className={`cursor-pointer relative min-h-[44px] pb-2.5 text-[13.5px] font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 ${
                inputMode === 'sql'
                  ? 'text-[var(--fg)]'
                  : 'text-[var(--muted)] hover:text-[var(--fg)]'
              }`}
            >
              <Code2 className="w-4 h-4" />
              <span>Paste SQL Schema (DDL)</span>
              {inputMode === 'sql' && (
                <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-[var(--accent)]" />
              )}
            </button>
          </div>

          <div className="p-4 sm:p-6 flex-1 min-h-[348px] flex flex-col justify-between gap-5">
            {inputMode === 'files' ? (
              <div key="mode-files" className="panel-enter flex-1 flex flex-col">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".csv,.tsv,.xlsx,.xls,.parquet,.duckdb,.db,.sqlite,.sqlite3,.sql,.ddl,.json"
                  className="hidden"
                  onChange={(e) => {
                    const files = Array.from(e.target.files || []);
                    if (files.length > 0) onFilesSelected(files);
                    e.target.value = '';
                  }}
                />
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={handleDrop}
                  onClick={() => !loadingFile && fileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && !loadingFile) {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  className={`cursor-pointer flex-1 min-h-[214px] rounded-xl border-2 border-dashed px-5 py-8 flex flex-col items-center justify-center text-center transition-colors duration-150 ${
                    dragActive
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                      : 'border-[var(--border-strong)] bg-[var(--bg)]/70 hover:border-[var(--accent)] hover:bg-[var(--bg)]'
                  }`}
                >
                  {loadingFile ? (
                    <div className="flex flex-col items-center gap-3 text-[var(--fg)]">
                      <Loader2 className="w-7 h-7 animate-spin text-[var(--accent)]" />
                      <div className="space-y-1">
                        <div className="text-[14.5px] font-semibold">
                          Initializing local DuckDB-Wasm engine…
                        </div>
                        <div className="text-[12.5px] text-[var(--muted)]">
                          Detecting headers, date formats, and column profiles on your device
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3.5 max-w-md">
                      <div className="mx-auto w-12 h-12 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center">
                        <FileUp className="w-5 h-5" />
                      </div>
                      <div className="space-y-1">
                        <div className="text-[15.5px] font-semibold text-[var(--fg)]">
                          Drop one or multiple files here
                        </div>
                        <p className="text-[13px] text-[var(--muted)] leading-relaxed">
                          Select CSVs, multi-sheet Excel workbooks, Parquet, SQLite, or DuckDB
                          databases to explore, diff, or join locally.
                        </p>
                      </div>
                      <div className="pt-1">
                        <span className="inline-flex items-center justify-center min-h-[42px] px-5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[13.5px] font-semibold hover:brightness-105">
                          Choose Files from Device
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div key="mode-sql" className="panel-enter space-y-3 flex-1 flex flex-col">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="welcome-ddl-input"
                    className="text-[13px] font-medium text-[var(--fg)]"
                  >
                    Paste <span className="font-mono">CREATE TABLE</span> SQL or catalog JSON
                  </label>
                  <button
                    type="button"
                    onClick={() => setDraftSql(SAMPLE_SQL_DDL)}
                    className="cursor-pointer min-h-[36px] text-[12.5px] font-medium text-[var(--accent-text)] hover:underline"
                  >
                    Insert example SQL
                  </button>
                </div>

                <textarea
                  id="welcome-ddl-input"
                  rows={7}
                  value={draftSql}
                  onChange={(e) => setDraftSql(e.target.value)}
                  placeholder="CREATE TABLE orders (order_id VARCHAR PRIMARY KEY, ...);"
                  spellCheck={false}
                  className="w-full flex-1 p-3.5 border border-[var(--border-strong)] bg-[var(--code-bg)] rounded-xl font-mono text-[12.5px] leading-relaxed text-[var(--fg)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none resize-y"
                />

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={!draftSql.trim()}
                    onClick={() => onApplyDdl(draftSql)}
                    className="cursor-pointer w-full sm:w-auto min-h-[42px] px-5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[13.5px] font-semibold hover:brightness-105 disabled:opacity-45 inline-flex items-center justify-center gap-2"
                  >
                    <span>Map SQL Relationships</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Explicit Opt-In Sample Loader */}
            <div className="pt-4 border-t border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-[13px] font-semibold text-[var(--fg)]">
                  Explore with a realistic 3-table dataset
                </div>
                <div className="text-[12px] text-[var(--muted)]">
                  Loads <span className="font-mono">Q1_ORDERS</span>,{' '}
                  <span className="font-mono">Q2_ORDERS</span> &amp;{' '}
                  <span className="font-mono">CUSTOMERS</span> for instant Diff, Lookup &amp;
                  Visuals
                </div>
              </div>

              <button
                type="button"
                disabled={loadingFile}
                onClick={onLoadSamplePack}
                className="cursor-pointer min-h-[42px] sm:min-h-[38px] px-4 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[var(--fg)] text-[13px] font-semibold hover:border-[var(--accent)] hover:text-[var(--accent-text)] inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Database className="w-4 h-4 text-[var(--accent-text)]" />
                <span>Load 3-File Sample</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Route-Specific Tool Guide & Capabilities (visible on tool landing routes to match HowTo JSON-LD) */}
      {routeSeo.path !== '/' && routeSeo.howToSteps && routeSeo.howToSteps.length > 0 && (
        <section
          aria-labelledby="route-howto-heading"
          className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 pt-10 border-t border-[var(--border)]"
        >
          <div className="lg:col-span-5 space-y-3">
            <h2
              id="route-howto-heading"
              className="text-[20px] sm:text-[24px] font-bold tracking-[-0.02em] text-[var(--fg)] text-balance"
            >
              How {routeSeo.label} works locally
            </h2>
            <p className="text-[13.5px] text-[var(--muted)] leading-relaxed">
              Every step runs client-side inside DuckDB-Wasm—no server uploads, sign-up, or manual
              setup required.
            </p>
            <ul className="pt-2 space-y-2 text-[13px] text-[var(--fg)]">
              {routeSeo.features.map((feat) => (
                <li key={feat} className="flex items-start gap-2">
                  <span
                    aria-hidden="true"
                    className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[var(--accent)] shrink-0"
                  />
                  <span>{feat}</span>
                </li>
              ))}
            </ul>
          </div>

          <ol className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-4">
            {routeSeo.howToSteps.map((step, idx) => (
              <li
                key={step.name}
                className="border border-[var(--border)] bg-[var(--surface)] rounded-xl p-4 flex flex-col gap-2"
              >
                <span className="font-mono text-[12px] font-semibold text-[var(--accent-text)] tabular-nums">
                  0{idx + 1}.
                </span>
                <h3 className="text-[14.5px] font-semibold text-[var(--fg)] leading-snug">
                  {step.name}
                </h3>
                <p className="text-[13px] text-[var(--muted)] leading-relaxed">{step.text}</p>
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* Section 2: Real-World Workflows (Mechanism -> Outcome) */}
      <section className="space-y-6 pt-10 border-t border-[var(--border)]">
        <div className="max-w-2xl space-y-1.5">
          <h2 className="text-[22px] sm:text-[26px] font-bold tracking-[-0.02em] text-[var(--fg)] text-balance">
            Five focused workspaces built for everyday data work
          </h2>
          <p className="text-[14.5px] text-[var(--muted)] leading-relaxed">
            Drop a single spreadsheet to unlock Explore, Visuals, and Query Lab. Add a second file
            or Excel sheet and Diff and Lookup &amp; Mix unlock automatically.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {WORKFLOW_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <article
                key={item.index}
                className="interactive-card border border-[var(--border)] bg-[var(--surface)] rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-mono text-[12px] font-semibold text-[var(--muted)] tabular-nums">
                      {item.index}
                    </span>
                    <Icon className="w-4 h-4 text-[var(--accent-text)]" />
                  </div>
                  <h3 className="text-[15.5px] font-semibold text-[var(--fg)] leading-snug">
                    {item.title}
                  </h3>
                  <p className="text-[13.5px] text-[var(--muted)] leading-relaxed">
                    {item.problem} {item.outcome}
                  </p>
                </div>

                <div className="pt-3 border-t border-[var(--border)] flex items-center justify-between gap-2 text-[12px]">
                  <Link
                    to={item.href}
                    className="font-medium text-[var(--accent-text)] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <span>{item.cta}</span>
                    <ArrowRight className="w-3 h-3" />
                  </Link>
                  <span className="font-mono font-medium text-[var(--muted)] truncate">
                    {item.output}
                  </span>
                </div>
              </article>
            );
          })}

          {/* 6th Architectural Guarantee Tile to complete clean 3x2 grid balance */}
          <article className="border border-[var(--border)] bg-[var(--bg)] rounded-xl p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <span className="font-mono text-[12px] font-semibold text-[var(--accent-text)] tabular-nums">
                  06.
                </span>
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <h3 className="text-[15.5px] font-semibold text-[var(--fg)] leading-snug">
                Safe for Sensitive Workbooks
              </h3>
              <p className="text-[13.5px] text-[var(--muted)] leading-relaxed">
                Payroll sheets, customer exports, and production DDL never touch an external server.
                Auto-save and named snapshots live strictly inside your local IndexedDB storage with
                1-click wipe.
              </p>
            </div>

            <div className="pt-3 border-t border-[var(--border)] flex items-center justify-between gap-2 text-[12px]">
              <Link
                to="/csv-profiler"
                className="font-medium text-[var(--accent-text)] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
              >
                <span>Open Profiler</span>
                <ArrowRight className="w-3 h-3" />
              </Link>
              <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                0 bytes
              </span>
            </div>
          </article>
        </div>

        {/* Clean Direct Links Row for High-Intent Search Workflows */}
        <nav
          aria-label="Direct data workbench tools"
          className="pt-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-[12.5px] text-[var(--muted)]"
        >
          <span className="font-semibold text-[var(--fg)]">Direct tools:</span>
          <Link to="/clean-csv" className="hover:text-[var(--accent-text)] transition-colors">
            Clean CSV &amp; Excel
          </Link>
          <Link to="/csv-profiler" className="hover:text-[var(--accent-text)] transition-colors">
            CSV Viewer &amp; Pivot
          </Link>
          <Link to="/excel-to-sql" className="hover:text-[var(--accent-text)] transition-colors">
            Excel &amp; CSV to SQL
          </Link>
          <Link to="/ddl-visualizer" className="hover:text-[var(--accent-text)] transition-colors">
            SQL DDL Visualizer
          </Link>
          <Link to="/data-diff" className="hover:text-[var(--accent-text)] transition-colors">
            Table Diff
          </Link>
          <Link to="/vlookup-online" className="hover:text-[var(--accent-text)] transition-colors">
            Visual VLOOKUP
          </Link>
        </nav>
      </section>

      {/* Section 3: Technical Architecture & Frequently Asked Questions (Matches FAQPage JSON-LD) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 pt-10 border-t border-[var(--border)]">
        <div className="lg:col-span-4 space-y-2.5">
          <h2 className="text-[20px] sm:text-[24px] font-bold tracking-[-0.02em] text-[var(--fg)] text-balance">
            How it works &amp; common questions
          </h2>
          <p className="text-[14px] text-[var(--muted)] leading-relaxed">
            SchemaBrief runs a real columnar SQL engine directly inside your browser tab via
            WebAssembly—so sensitive spreadsheets stay private while queries stay fast.
          </p>
          <div className="pt-2 space-y-1.5 text-[12.5px] text-[var(--muted)]">
            <div className="font-semibold text-[var(--fg)]">Architecture &amp; Source</div>
            <ul className="space-y-1">
              {APP_CONFIG.writeUps.map((post) => (
                <li key={post.url}>
                  <a
                    href={post.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[var(--accent-text)] hover:underline"
                  >
                    {post.title}
                  </a>
                </li>
              ))}
              <li>
                <a
                  href={APP_CONFIG.repoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--accent-text)] hover:underline"
                >
                  Source Code on GitHub (SchemaBrief-dev)
                </a>
                <span aria-hidden="true"> · </span>
                <a
                  href={APP_CONFIG.creator.portfolioUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--accent-text)] hover:underline"
                >
                  {APP_CONFIG.creator.name}
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="lg:col-span-8 divide-y divide-[var(--border)] border-t border-b border-[var(--border)]">
          {[...(routeSeo.faqItems || []), ...FAQ_ITEMS].map((item, idx) => (
            <details
              key={item.question}
              open={routeSeo.path !== '/' && idx < (routeSeo.faqItems?.length ?? 0)}
              className="group py-4"
            >
              <summary className="cursor-pointer list-none flex items-center justify-between gap-4 text-[14.5px] font-semibold text-[var(--fg)] hover:text-[var(--accent-text)] transition-colors [&::-webkit-details-marker]:hidden">
                <span>{item.question}</span>
                <ChevronDown className="faq-chevron w-4 h-4 text-[var(--muted)] shrink-0" />
              </summary>
              <p className="mt-2.5 pr-6 text-[13.5px] text-[var(--muted)] leading-relaxed">
                {item.answer}
              </p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
