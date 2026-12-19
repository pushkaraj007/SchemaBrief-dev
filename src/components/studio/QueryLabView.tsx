import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { format as formatSql } from 'sql-formatter';
import {
  AlertCircle,
  BarChart3,
  Bookmark,
  BookmarkPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Code2,
  Copy,
  Database,
  Download,
  FileSpreadsheet,
  Filter,
  History,
  KeyRound,
  Link2,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Table2,
  Trash2,
  Wand2,
} from 'lucide-react';
import { ActionDropdown } from '../ActionDropdown.tsx';
import { compileSchemaBrief } from '../../engine/briefCompiler.ts';
import { generateSqlViaByok } from '../../engine/byokClient.ts';
import { executeDuckDbSql } from '../../engine/duckdbSandbox.ts';
import type {
  PersistedQueryLabState,
  SavedSqlSnippet,
  SqlHistoryEntry,
} from '../../engine/localWorkspaceStore.ts';
import { planQuestion } from '../../engine/queryPlanner.ts';
import { validateSqlAgainstSchema } from '../../engine/sqlValidator.ts';
import type {
  AggOp,
  AnalyzedSchema,
  AnalyzedTable,
  ByokConfig,
  ChartPayload,
  DuckDbQueryResult,
  SqlDialect,
} from '../../engine/types.ts';
import {
  compileVisualQuerySql,
  discoverCrossTableMatches,
  exportRowsToCsvFile,
  exportRowsToXlsxFile,
  fetchDistinctColumnValues,
  formatCellValue,
  humanizeColName,
  isDateType,
  isNumericType,
  looksLikeCurrency,
  looksLikePercent,
  type DiscoveredKeyMatch,
  type FilterOperator,
  type GridFilterRule,
  type VisualQuerySpec,
} from '../../engine/workbenchEngine.ts';
import { StudioChartCard } from './StudioChartCard.tsx';

interface QueryLabViewProps {
  schema: AnalyzedSchema;
  activeTable: string;
  dialect: SqlDialect;
  canRunQueries: boolean;
  byok: ByokConfig;
  injectedSql: { sql: string; nonce: number } | null;
  persistedState?: PersistedQueryLabState | null;
  onPersistState?: (st: PersistedQueryLabState) => void;
  onDialectChange: (d: SqlDialect) => void;
  onOpenSettings: () => void;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const DIALECTS: ReadonlyArray<SqlDialect> = [
  'DuckDB',
  'PostgreSQL',
  'MySQL',
  'SQL Server',
  'Snowflake',
  'Oracle',
];

const OPERATORS: ReadonlyArray<{ id: FilterOperator; label: string }> = [
  { id: '=', label: '=' },
  { id: '!=', label: '≠' },
  { id: '>', label: '>' },
  { id: '>=', label: '≥' },
  { id: '<', label: '<' },
  { id: '<=', label: '≤' },
  { id: 'contains', label: 'contains' },
  { id: 'is_not_null', label: 'is not empty' },
  { id: 'is_null', label: 'is empty' },
];

const METRIC_AGGS: ReadonlyArray<{ id: AggOp | 'COUNT_DISTINCT'; label: string }> = [
  { id: 'COUNT', label: 'COUNT' },
  { id: 'SUM', label: 'SUM' },
  { id: 'AVG', label: 'AVG' },
  { id: 'MAX', label: 'MAX' },
  { id: 'MIN', label: 'MIN' },
  { id: 'COUNT_DISTINCT', label: 'UNIQUE' },
];

function mapFormatterLanguage(d: SqlDialect): 'postgresql' | 'mysql' | 'tsql' | 'snowflake' | 'plsql' | 'sql' {
  switch (d) {
    case 'PostgreSQL':
      return 'postgresql';
    case 'MySQL':
      return 'mysql';
    case 'SQL Server':
      return 'tsql';
    case 'Snowflake':
      return 'snowflake';
    case 'Oracle':
      return 'plsql';
    default:
      return 'postgresql';
  }
}

function formatTimeShort(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return '';
  }
}

type LeftRailTab = 'schema' | 'builder' | 'snippets';
type OutputDeckTab = 'results' | 'chart' | 'history' | 'ast';

export function QueryLabView({
  schema,
  activeTable,
  dialect,
  canRunQueries,
  byok,
  injectedSql,
  persistedState,
  onPersistState,
  onDialectChange,
  onOpenSettings,
  onToast,
}: QueryLabViewProps) {
  const editorRef = useRef<HTMLTextAreaElement | null>(null);

  const tablesByName = useMemo(
    () => new Map<string, AnalyzedTable>(schema.tables.map((t) => [t.name, t])),
    [schema.tables],
  );

  const defaultTableName = useMemo(
    () => (tablesByName.has(activeTable) ? activeTable : schema.tables[0]?.name || ''),
    [tablesByName, activeTable, schema.tables],
  );

  // Left Rail & Output Deck UI state
  const [railOpen, setRailOpen] = useState(true);
  const [leftRailTab, setLeftRailTab] = useState<LeftRailTab>(
    () => persistedState?.leftRailTab ?? 'schema',
  );
  const [outputTab, setOutputTab] = useState<OutputDeckTab>(() =>
    persistedState?.resultView === 'chart' ? 'chart' : 'results',
  );
  const [expandedTables, setExpandedTables] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    if (defaultTableName) initial[defaultTableName] = true;
    return initial;
  });
  const [schemaSearch, setSchemaSearch] = useState('');
  const [snippetSearch, setSnippetSearch] = useState('');

  // Visual Query Builder state (hydrated from persistedState)
  const [spec, setSpec] = useState<VisualQuerySpec>(() => {
    if (persistedState?.spec && tablesByName.has(persistedState.spec.table)) {
      return persistedState.spec;
    }
    return {
      table: defaultTableName,
      filters: [],
      metrics: [],
      groupBy: [],
      dateGrain: 'month',
      sortDir: 'DESC',
      limit: 100,
    };
  });

  const [joinEnabled, setJoinEnabled] = useState(() => persistedState?.joinEnabled ?? false);
  const [discoveredMatches, setDiscoveredMatches] = useState<DiscoveredKeyMatch[]>([]);
  const [distinctCache, setDistinctCache] = useState<Record<string, string[]>>({});

  // SQL Editor, Snippets, History & Execution Timer state
  const [sqlText, setSqlText] = useState(() => persistedState?.sqlText ?? '');
  const [manualSqlOverride, setManualSqlOverride] = useState(
    () => persistedState?.manualSqlOverride ?? false,
  );
  const [snippets, setSnippets] = useState<SavedSqlSnippet[]>(() => persistedState?.snippets ?? []);
  const [history, setHistory] = useState<SqlHistoryEntry[]>(() => persistedState?.history ?? []);

  const [savingSnippetOpen, setSavingSnippetOpen] = useState(false);
  const [snippetNameDraft, setSnippetNameDraft] = useState('');
  const [copiedSql, setCopiedSql] = useState(false);

  const [running, setRunning] = useState(false);
  const [liveElapsedMs, setLiveElapsedMs] = useState(0);
  const [runError, setRunError] = useState('');
  const [result, setResult] = useState<DuckDbQueryResult | null>(null);

  // Optional BYOK AI assistant
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);

  // Live running timer ticker while query is executing
  useEffect(() => {
    if (!running) return;
    const started = performance.now();
    setLiveElapsedMs(0);
    const id = window.setInterval(() => {
      setLiveElapsedMs(Math.round(performance.now() - started));
    }, 50);
    return () => window.clearInterval(id);
  }, [running]);

  const lastPersistedQueryLabRef = useRef<string>('');

  // Persist Query Lab state to IndexedDB via parent workspace store
  useEffect(() => {
    if (!onPersistState) return;
    const nextState: PersistedQueryLabState = {
      sqlText,
      manualSqlOverride,
      spec,
      joinEnabled,
      resultView: outputTab === 'chart' ? 'chart' : 'table',
      leftRailTab,
      snippets,
      history,
    };
    const serialized = JSON.stringify(nextState);
    if (serialized === lastPersistedQueryLabRef.current) return;
    lastPersistedQueryLabRef.current = serialized;
    onPersistState(nextState);
  }, [
    onPersistState,
    sqlText,
    manualSqlOverride,
    spec,
    joinEnabled,
    outputTab,
    leftRailTab,
    snippets,
    history,
  ]);

  // Keep base table synced when schema changes
  useEffect(() => {
    if (!defaultTableName) return;
    setSpec((prev) => {
      if (tablesByName.has(prev.table)) return prev;
      return {
        table: defaultTableName,
        filters: [],
        metrics: [],
        groupBy: [],
        dateGrain: 'month',
        sortDir: 'DESC',
        limit: 100,
      };
    });
  }, [defaultTableName, tablesByName]);

  // Discover cross-table join suggestions in DuckDB
  useEffect(() => {
    if (!canRunQueries || schema.tables.length < 2) {
      setDiscoveredMatches([]);
      return;
    }
    let cancelled = false;
    void discoverCrossTableMatches(schema.tables)
      .then((m) => {
        if (!cancelled) setDiscoveredMatches(m);
      })
      .catch(() => {
        // Ignore
      });
    return () => {
      cancelled = true;
    };
  }, [canRunQueries, schema.tables]);

  // Accept SQL pushed from Mix & Match ("Open in SQL Lab")
  useEffect(() => {
    if (!injectedSql?.sql) return;
    setSqlText(injectedSql.sql);
    setManualSqlOverride(true);
    setRunError('');
  }, [injectedSql]);

  // Compile deterministic Visual Builder SQL whenever spec or dialect changes (unless manually edited)
  const compiledSql = useMemo(() => {
    const effectiveSpec: VisualQuerySpec = joinEnabled
      ? spec
      : { ...spec, joinTable: undefined, joinLeftCol: undefined, joinRightCol: undefined };
    return compileVisualQuerySql(effectiveSpec, dialect, tablesByName);
  }, [spec, joinEnabled, dialect, tablesByName]);

  useEffect(() => {
    if (!manualSqlOverride) {
      setSqlText(compiledSql);
    }
  }, [compiledSql, manualSqlOverride]);

  const baseTable = tablesByName.get(spec.table) || null;
  const joinedTable = joinEnabled && spec.joinTable ? tablesByName.get(spec.joinTable) || null : null;

  const selectableColumns = useMemo(() => {
    const out: Array<{ key: string; label: string; rawType: string; tableName: string; colName: string }> = [];
    if (baseTable) {
      for (const c of baseTable.columns) {
        out.push({
          key: joinEnabled && joinedTable ? `${baseTable.name}.${c.name}` : c.name,
          label: joinEnabled && joinedTable ? `${baseTable.name}.${c.name}` : c.name,
          rawType: c.rawType,
          tableName: baseTable.name,
          colName: c.name,
        });
      }
    }
    if (joinEnabled && joinedTable) {
      for (const c of joinedTable.columns) {
        out.push({
          key: `${joinedTable.name}.${c.name}`,
          label: `${joinedTable.name}.${c.name}`,
          rawType: c.rawType,
          tableName: joinedTable.name,
          colName: c.name,
        });
      }
    }
    return out;
  }, [baseTable, joinedTable, joinEnabled]);

  const hasGroupedDate = useMemo(
    () =>
      spec.groupBy.some((g) => {
        const meta = selectableColumns.find((c) => c.key === g);
        return meta ? isDateType(meta.rawType) : false;
      }),
    [spec.groupBy, selectableColumns],
  );

  const ensureDistinctValues = useCallback(
    (colKey: string) => {
      if (!canRunQueries || !colKey || distinctCache[colKey]) return;
      const meta = selectableColumns.find((c) => c.key === colKey);
      if (!meta) return;
      void fetchDistinctColumnValues(meta.tableName, meta.colName, 80)
        .then((vals) => {
          setDistinctCache((prev) => ({ ...prev, [colKey]: vals }));
        })
        .catch(() => {
          // Ignore
        });
    },
    [canRunQueries, distinctCache, selectableColumns],
  );

  // Live AST read-only validation
  const validation = useMemo(
    () => validateSqlAgainstSchema(sqlText, schema, dialect),
    [sqlText, schema, dialect],
  );

  const pushHistory = useCallback(
    (entry: Omit<SqlHistoryEntry, 'id' | 'executedAt'>) => {
      const record: SqlHistoryEntry = {
        ...entry,
        id: `hist_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        executedAt: Date.now(),
      };
      setHistory((prev) => [record, ...prev].slice(0, 40));
    },
    [],
  );

  const handleRunSql = useCallback(
    async (overrideSql?: string) => {
      const targetSql = (overrideSql ?? sqlText).trim();
      if (!targetSql) return;
      if (!canRunQueries) {
        onToast('Upload a CSV, Excel, Parquet, or SQLite file to execute queries live.', 'info');
        return;
      }

      const check = validateSqlAgainstSchema(targetSql, schema, dialect);
      if (!check.readOnlySafe) {
        const msg = 'Blocked: Only read-only SELECT / WITH queries can run in the browser sandbox.';
        setRunError(msg);
        pushHistory({
          sql: targetSql,
          dialect,
          elapsedMs: 0,
          rowCount: 0,
          status: 'error',
          errorMessage: msg,
        });
        return;
      }

      const execSql =
        !overrideSql && !manualSqlOverride && dialect !== 'DuckDB'
          ? compileVisualQuerySql(
              joinEnabled
                ? spec
                : { ...spec, joinTable: undefined, joinLeftCol: undefined, joinRightCol: undefined },
              'DuckDB',
              tablesByName,
            )
          : targetSql;

      setRunning(true);
      setRunError('');
      const started = performance.now();
      try {
        const res = await executeDuckDbSql(execSql, 500);
        setResult(res);
        setOutputTab('results');
        pushHistory({
          sql: targetSql,
          dialect,
          elapsedMs: res.elapsedMs,
          rowCount: res.rowCount,
          status: 'ok',
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'DuckDB query execution failed.';
        setRunError(msg);
        setResult(null);
        pushHistory({
          sql: targetSql,
          dialect,
          elapsedMs: Math.round(performance.now() - started),
          rowCount: 0,
          status: 'error',
          errorMessage: msg,
        });
      } finally {
        setRunning(false);
      }
    },
    [
      sqlText,
      canRunQueries,
      schema,
      dialect,
      manualSqlOverride,
      joinEnabled,
      spec,
      tablesByName,
      onToast,
      pushHistory,
    ],
  );

  const handleFormatSql = () => {
    if (!sqlText.trim()) return;
    try {
      const formatted = formatSql(sqlText, {
        language: mapFormatterLanguage(dialect),
        tabWidth: 2,
        keywordCase: 'upper',
      });
      setSqlText(formatted);
      setManualSqlOverride(true);
    } catch {
      onToast('Could not auto-format this SQL snippet (syntax error).', 'info');
    }
  };

  const handleInsertToken = (token: string) => {
    const el = editorRef.current;
    if (!el) {
      setSqlText((prev) => `${prev}${prev.endsWith(' ') || !prev ? '' : ' '}${token}`);
      setManualSqlOverride(true);
      return;
    }
    const start = el.selectionStart ?? sqlText.length;
    const end = el.selectionEnd ?? sqlText.length;
    const next = `${sqlText.slice(0, start)}${token}${sqlText.slice(end)}`;
    setSqlText(next);
    setManualSqlOverride(true);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleSaveSnippet = () => {
    const name = snippetNameDraft.trim();
    if (!name || !sqlText.trim()) return;
    const now = Date.now();
    const record: SavedSqlSnippet = {
      id: `snip_${now}_${Math.random().toString(36).slice(2, 6)}`,
      name: name.slice(0, 80),
      sql: sqlText.trim(),
      dialect,
      createdAt: now,
      updatedAt: now,
    };
    setSnippets((prev) => [record, ...prev]);
    setSnippetNameDraft('');
    setSavingSnippetOpen(false);
    setLeftRailTab('snippets');
    onToast(`Saved SQL snippet "${record.name}" locally.`, 'success');
  };

  const handleDeleteSnippet = (id: string) => {
    setSnippets((prev) => prev.filter((s) => s.id !== id));
    onToast('Removed SQL snippet.', 'info');
  };

  // Auto-build chart payload from SQL result if 1 text/date col + >=1 numeric col
  const resultChartPayload = useMemo<ChartPayload | null>(() => {
    if (!result || result.rows.length === 0 || result.columns.length < 2) return null;
    const sample = result.rows[0];
    const numericCols = result.columns.filter((c) => {
      const v = sample[c];
      return typeof v === 'number' || (typeof v === 'string' && /^-?\d+(?:\.\d+)?$/.test(v.trim()));
    });
    const labelCol = result.columns.find((c) => !numericCols.includes(c)) || result.columns[0];
    const valueCol = numericCols.find((c) => c !== labelCol);
    if (!labelCol || !valueCol) return null;

    const cleanRows = result.rows.slice(0, 40).map((r) => ({
      ...r,
      [labelCol]: String(r[labelCol] ?? '(Blank)'),
      [valueCol]: Number(r[valueCol] || 0),
    }));

    return {
      id: 'sql-result-chart',
      title: `${humanizeColName(valueCol)} by ${humanizeColName(labelCol)}`,
      subtitle: `Query output · ${cleanRows.length} rows`,
      chartKind: cleanRows.length > 8 ? 'horizontal-bar' : 'bar',
      xKey: labelCol,
      yKey: valueCol,
      xLabel: humanizeColName(labelCol),
      yLabel: humanizeColName(valueCol),
      sql: sqlText,
      result: {
        ...result,
        rows: cleanRows,
        rowCount: cleanRows.length,
      },
      horizontal: cleanRows.length > 8,
      isCurrency: looksLikeCurrency(valueCol),
      isPercent: looksLikePercent(valueCol),
    };
  }, [result, sqlText]);

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(sqlText);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 1600);
    } catch {
      // Ignore
    }
  };

  const handleGenerateByok = async () => {
    if (!aiPrompt.trim()) return;
    setAiLoading(true);
    try {
      const plan = planQuestion(schema, aiPrompt.trim(), dialect);
      const brief = compileSchemaBrief(schema, plan);
      const out = await generateSqlViaByok(byok, brief.promptText);
      if (out.sql) {
        setSqlText(out.sql);
        setManualSqlOverride(true);
        onToast(`Generated SQL via ${out.model}.`, 'success');
        if (canRunQueries) {
          void handleRunSql(out.sql);
        }
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'BYOK request failed.', 'error');
    } finally {
      setAiLoading(false);
    }
  };

  const addFilter = () => {
    const firstCol = selectableColumns[0]?.key || '';
    if (!firstCol) return;
    ensureDistinctValues(firstCol);
    setManualSqlOverride(false);
    setSpec((prev) => ({
      ...prev,
      filters: [
        ...prev.filters,
        { id: `flt-${Date.now()}`, column: firstCol, operator: '=', value: '' },
      ],
    }));
  };

  const updateFilter = (id: string, patch: Partial<GridFilterRule>) => {
    if (patch.column) ensureDistinctValues(patch.column);
    setManualSqlOverride(false);
    setSpec((prev) => ({
      ...prev,
      filters: prev.filters.map((f) => (f.id === id ? { ...f, ...patch } : f)),
    }));
  };

  const removeFilter = (id: string) => {
    setManualSqlOverride(false);
    setSpec((prev) => ({
      ...prev,
      filters: prev.filters.filter((f) => f.id !== id),
    }));
  };

  const addMetric = () => {
    const firstNum = selectableColumns.find((c) => isNumericType(c.rawType));
    setManualSqlOverride(false);
    setSpec((prev) => ({
      ...prev,
      metrics: [
        ...prev.metrics,
        {
          id: `met-${Date.now()}`,
          column: firstNum ? firstNum.key : '*',
          agg: firstNum ? 'SUM' : 'COUNT',
        },
      ],
    }));
  };

  const toggleGroupBy = (colKey: string) => {
    setManualSqlOverride(false);
    setSpec((prev) => {
      const exists = prev.groupBy.includes(colKey);
      const nextGroup = exists
        ? prev.groupBy.filter((g) => g !== colKey)
        : [...prev.groupBy, colKey];
      const nextMetrics =
        nextGroup.length > 0 && prev.metrics.length === 0
          ? [{ id: `met-auto-${Date.now()}`, column: '*', agg: 'COUNT' as const }]
          : prev.metrics;
      return { ...prev, groupBy: nextGroup, metrics: nextMetrics };
    });
  };

  const applySuggestedJoin = (m: DiscoveredKeyMatch) => {
    setManualSqlOverride(false);
    setJoinEnabled(true);
    setSpec((prev) => ({
      ...prev,
      table: m.leftTable,
      joinTable: m.rightTable,
      joinLeftCol: m.leftCol,
      joinRightCol: m.rightCol,
      joinType: 'LEFT',
      filters: [],
      metrics: [],
      groupBy: [],
    }));
  };

  const relevantMatches = useMemo(
    () =>
      discoveredMatches.filter(
        (m) => m.leftTable === spec.table || m.rightTable === spec.table,
      ),
    [discoveredMatches, spec.table],
  );

  const filteredSchemaTables = useMemo(() => {
    const q = schemaSearch.trim().toLowerCase();
    if (!q) return schema.tables;
    return schema.tables.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.columns.some((c) => c.name.toLowerCase().includes(q)),
    );
  }, [schema.tables, schemaSearch]);

  const filteredSnippets = useMemo(() => {
    const q = snippetSearch.trim().toLowerCase();
    if (!q) return snippets;
    return snippets.filter(
      (s) => s.name.toLowerCase().includes(q) || s.sql.toLowerCase().includes(q),
    );
  }, [snippets, snippetSearch]);

  // Quick lookup for date column formatting in result grid
  const dateColNameSet = useMemo(() => {
    const s = new Set<string>();
    for (const t of schema.tables) {
      for (const c of t.columns) {
        if (isDateType(c.rawType)) s.add(c.name.toLowerCase());
      }
    }
    return s;
  }, [schema.tables]);

  return (
    <div
      className={`lg:h-full lg:min-h-0 grid grid-cols-1 gap-3 ${
        railOpen ? 'xl:grid-cols-[340px_minmax(0,1fr)]' : 'xl:grid-cols-1'
      }`}
    >
      {/* LEFT COLLAPSIBLE IDE RAIL: Schema Explorer | Visual Query Builder | Saved Snippets */}
      {railOpen && (
        <aside className="border border-[var(--border)] bg-[var(--surface)] rounded-xl overflow-hidden flex flex-col max-h-[52vh] xl:max-h-none xl:h-full xl:min-h-0">
          {/* Segmented Rail Tab Header */}
          <div className="p-2 border-b border-[var(--border)] bg-[var(--surface-alt)]/50 flex items-center gap-1">
            {(
              [
                { id: 'schema', label: 'Schema', icon: Database },
                { id: 'builder', label: 'Builder', icon: SlidersHorizontal },
                {
                  id: 'snippets',
                  label: snippets.length > 0 ? `Snippets (${snippets.length})` : 'Snippets',
                  icon: Bookmark,
                },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = leftRailTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setLeftRailTab(t.id)}
                  className={`cursor-pointer flex-1 h-8 px-2 rounded-lg text-[12px] font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[var(--surface)] text-[var(--fg)] shadow-2xs border border-[var(--border)]'
                      : 'text-[var(--muted)] hover:text-[var(--fg)]'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${active ? 'text-[var(--accent-text)]' : ''}`} />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          {/* Rail Body */}
          <div className="flex-1 overflow-y-auto sidebar-scroll p-3.5 space-y-3">
            {/* TAB 1: SCHEMA EXPLORER WITH 1-CLICK INSERT */}
            {leftRailTab === 'schema' && (
              <div className="space-y-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--muted)]" />
                  <input
                    type="text"
                    value={schemaSearch}
                    onChange={(e) => setSchemaSearch(e.target.value)}
                    placeholder="Filter tables or columns…"
                    className="h-9 w-full pl-8 pr-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[12px] text-[var(--fg)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>

                <p className="text-[11.5px] text-[var(--muted)]">
                  Click any column to insert into SQL editor, or use{' '}
                  <strong className="text-[var(--fg)] font-medium">Preview</strong> for a quick
                  SELECT.
                </p>

                <div className="space-y-2">
                  {filteredSchemaTables.map((tbl) => {
                    const isOpen = expandedTables[tbl.name] ?? schema.tables.length <= 3;
                    return (
                      <div
                        key={tbl.name}
                        className="rounded-lg border border-[var(--border)] bg-[var(--bg)]/50 overflow-hidden"
                      >
                        <div className="px-2.5 py-2 flex items-center justify-between gap-2 bg-[var(--surface-alt)]/55">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedTables((prev) => ({ ...prev, [tbl.name]: !isOpen }))
                            }
                            className="cursor-pointer flex items-center gap-1.5 min-w-0 text-left flex-1"
                          >
                            {isOpen ? (
                              <ChevronDown className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" />
                            )}
                            <span className="font-mono text-[12px] font-semibold text-[var(--fg)] truncate">
                              {tbl.name}
                            </span>
                            {typeof tbl.rowCountHint === 'number' && (
                              <span className="font-mono text-[10.5px] text-[var(--muted)] tabular-nums shrink-0">
                                ({tbl.rowCountHint.toLocaleString()})
                              </span>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              const q = `SELECT *\nFROM "${tbl.name}"\nLIMIT 100;`;
                              setSqlText(q);
                              setManualSqlOverride(true);
                              if (canRunQueries) void handleRunSql(q);
                            }}
                            title={`Run SELECT * FROM "${tbl.name}"`}
                            className="cursor-pointer h-6 px-2 rounded border border-[var(--border)] bg-[var(--surface)] text-[10.5px] font-medium text-[var(--accent-text)] hover:border-[var(--accent)] shrink-0"
                          >
                            Preview
                          </button>
                        </div>

                        {isOpen && (
                          <div className="divide-y divide-[var(--border)]/50">
                            {tbl.columns.map((col) => (
                              <button
                                key={col.name}
                                type="button"
                                onClick={() => handleInsertToken(`"${col.name}"`)}
                                title={`Insert "${col.name}" into editor`}
                                className="cursor-pointer w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--accent-soft)]/50 transition-colors"
                              >
                                <span className="inline-flex items-center gap-1.5 min-w-0">
                                  {col.isPrimaryKey || col.role === 'pk' ? (
                                    <KeyRound className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                  ) : (
                                    <span className="w-3 shrink-0" />
                                  )}
                                  <span className="font-mono text-[11.5px] text-[var(--fg)] truncate">
                                    {col.name}
                                  </span>
                                </span>
                                <span className="font-mono text-[10px] text-[var(--muted)] uppercase shrink-0">
                                  {col.rawType.replace(/\(.*\)/, '').slice(0, 10)}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* TAB 2: DETERMINISTIC VISUAL QUERY BUILDER */}
            {leftRailTab === 'builder' && (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] text-[var(--muted)]">
                    Point-and-click SQL compiler
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setManualSqlOverride(false);
                      setJoinEnabled(false);
                      setSpec({
                        table: defaultTableName,
                        filters: [],
                        metrics: [],
                        groupBy: [],
                        dateGrain: 'month',
                        sortDir: 'DESC',
                        limit: 100,
                      });
                    }}
                    className="cursor-pointer text-[11.5px] text-[var(--muted)] hover:text-[var(--fg)] inline-flex items-center gap-1"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Reset</span>
                  </button>
                </div>

                {/* 1. Source Table + Optional Join */}
                <div className="space-y-2">
                  <label className="block text-[11.5px] font-semibold text-[var(--fg)]">
                    1. Source Table
                  </label>
                  <select
                    value={spec.table}
                    onChange={(e) => {
                      setManualSqlOverride(false);
                      setJoinEnabled(false);
                      setSpec({
                        table: e.target.value,
                        filters: [],
                        metrics: [],
                        groupBy: [],
                        dateGrain: 'month',
                        sortDir: 'DESC',
                        limit: 100,
                      });
                    }}
                    className="w-full h-9 px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[12.5px] font-mono font-medium text-[var(--fg)]"
                  >
                    {schema.tables.map((t) => (
                      <option key={t.name} value={t.name}>
                        {t.name} ({t.columns.length} cols)
                      </option>
                    ))}
                  </select>

                  {schema.tables.length >= 2 && (
                    <div className="p-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--fg)]">
                          <Link2 className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                          <span>Join Table</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setManualSqlOverride(false);
                            if (!joinEnabled) {
                              const other = schema.tables.find((t) => t.name !== spec.table);
                              const match = relevantMatches[0];
                              setJoinEnabled(true);
                              if (match) {
                                const isLeft = match.leftTable === spec.table;
                                setSpec((prev) => ({
                                  ...prev,
                                  joinTable: isLeft ? match.rightTable : match.leftTable,
                                  joinLeftCol: isLeft ? match.leftCol : match.rightCol,
                                  joinRightCol: isLeft ? match.rightCol : match.leftCol,
                                  joinType: 'LEFT',
                                }));
                              } else if (other && baseTable) {
                                setSpec((prev) => ({
                                  ...prev,
                                  joinTable: other.name,
                                  joinLeftCol: baseTable.columns[0]?.name || '',
                                  joinRightCol: other.columns[0]?.name || '',
                                  joinType: 'LEFT',
                                }));
                              }
                            } else {
                              setJoinEnabled(false);
                            }
                          }}
                          className="cursor-pointer text-[11.5px] font-medium text-[var(--accent-text)] hover:underline"
                        >
                          {joinEnabled ? 'Remove' : '+ Add join'}
                        </button>
                      </div>

                      {!joinEnabled && relevantMatches.length > 0 && (
                        <div className="flex flex-col gap-1">
                          {relevantMatches.slice(0, 2).map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => applySuggestedJoin(m)}
                              className="cursor-pointer px-2 py-1 rounded border border-[var(--border)] bg-[var(--surface)] text-[11px] font-mono text-left text-[var(--fg)] hover:border-[var(--accent)] truncate"
                            >
                              {m.leftTable}.{m.leftCol} = {m.rightTable}.{m.rightCol} ({m.overlapPct}%)
                            </button>
                          ))}
                        </div>
                      )}

                      {joinEnabled && (
                        <div className="grid grid-cols-2 gap-1.5">
                          <select
                            value={spec.joinType || 'LEFT'}
                            onChange={(e) => {
                              setManualSqlOverride(false);
                              setSpec((p) => ({
                                ...p,
                                joinType: e.target.value as 'LEFT' | 'INNER',
                              }));
                            }}
                            className="h-8 px-2 rounded border border-[var(--border)] bg-[var(--surface)] text-[11.5px] text-[var(--fg)]"
                          >
                            <option value="LEFT">LEFT JOIN</option>
                            <option value="INNER">INNER JOIN</option>
                          </select>
                          <select
                            value={spec.joinTable || ''}
                            onChange={(e) => {
                              const nextTbl = tablesByName.get(e.target.value);
                              setManualSqlOverride(false);
                              setSpec((p) => ({
                                ...p,
                                joinTable: e.target.value,
                                joinRightCol: nextTbl?.columns[0]?.name || '',
                              }));
                            }}
                            className="h-8 px-2 rounded border border-[var(--border)] bg-[var(--surface)] text-[11.5px] font-mono text-[var(--fg)]"
                          >
                            {schema.tables
                              .filter((t) => t.name !== spec.table)
                              .map((t) => (
                                <option key={t.name} value={t.name}>
                                  {t.name}
                                </option>
                              ))}
                          </select>
                          <select
                            value={spec.joinLeftCol || ''}
                            onChange={(e) => {
                              setManualSqlOverride(false);
                              setSpec((p) => ({ ...p, joinLeftCol: e.target.value }));
                            }}
                            className="h-8 px-2 rounded border border-[var(--border)] bg-[var(--surface)] text-[11.5px] font-mono text-[var(--fg)]"
                          >
                            {(baseTable?.columns || []).map((c) => (
                              <option key={c.name} value={c.name}>
                                a.{c.name}
                              </option>
                            ))}
                          </select>
                          <select
                            value={spec.joinRightCol || ''}
                            onChange={(e) => {
                              setManualSqlOverride(false);
                              setSpec((p) => ({ ...p, joinRightCol: e.target.value }));
                            }}
                            className="h-8 px-2 rounded border border-[var(--border)] bg-[var(--surface)] text-[11.5px] font-mono text-[var(--fg)]"
                          >
                            {(joinedTable?.columns || []).map((c) => (
                              <option key={c.name} value={c.name}>
                                b.{c.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* 2. Filters */}
                <div className="space-y-2 pt-2 border-t border-[var(--border)]">
                  <div className="flex items-center justify-between">
                    <span className="text-[11.5px] font-semibold text-[var(--fg)] inline-flex items-center gap-1">
                      <Filter className="w-3 h-3 text-[var(--accent-text)]" />
                      <span>2. Filters (WHERE)</span>
                    </span>
                    <button
                      type="button"
                      onClick={addFilter}
                      className="cursor-pointer text-[11.5px] font-medium text-[var(--accent-text)] hover:underline inline-flex items-center gap-0.5"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add</span>
                    </button>
                  </div>

                  {spec.filters.map((f) => {
                    const suggestions = distinctCache[f.column] || [];
                    const listId = `ql-vals-${f.id}`;
                    return (
                      <div
                        key={f.id}
                        className="p-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] space-y-1.5"
                      >
                        <div className="flex items-center gap-1">
                          <select
                            value={f.column}
                            onChange={(e) => updateFilter(f.id, { column: e.target.value })}
                            className="flex-1 min-w-0 h-8 px-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[11.5px] font-mono text-[var(--fg)]"
                          >
                            {selectableColumns.map((c) => (
                              <option key={c.key} value={c.key}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                          <select
                            value={f.operator}
                            onChange={(e) =>
                              updateFilter(f.id, { operator: e.target.value as FilterOperator })
                            }
                            className="w-20 h-8 px-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[11.5px] text-[var(--fg)]"
                          >
                            {OPERATORS.map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => removeFilter(f.id)}
                            aria-label="Remove filter"
                            className="cursor-pointer h-8 w-8 inline-flex items-center justify-center rounded text-[var(--muted)] hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        {f.operator !== 'is_null' && f.operator !== 'is_not_null' && (
                          <>
                            <input
                              type="text"
                              list={listId}
                              value={f.value}
                              onFocus={() => ensureDistinctValues(f.column)}
                              onChange={(e) => updateFilter(f.id, { value: e.target.value })}
                              placeholder="Type or pick a value…"
                              className="w-full h-8 px-2 rounded border border-[var(--border)] bg-[var(--surface)] text-[12px] text-[var(--fg)]"
                            />
                            {suggestions.length > 0 && (
                              <datalist id={listId}>
                                {suggestions.map((val) => (
                                  <option key={val} value={val} />
                                ))}
                              </datalist>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* 3. Metrics */}
                <div className="space-y-2 pt-2 border-t border-[var(--border)]">
                  <div className="flex items-center justify-between">
                    <span className="text-[11.5px] font-semibold text-[var(--fg)]">
                      3. Summarize Metrics
                    </span>
                    <button
                      type="button"
                      onClick={addMetric}
                      className="cursor-pointer text-[11.5px] font-medium text-[var(--accent-text)] hover:underline inline-flex items-center gap-0.5"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add</span>
                    </button>
                  </div>

                  {spec.metrics.map((m) => (
                    <div key={m.id} className="flex items-center gap-1">
                      <select
                        value={m.agg}
                        onChange={(e) => {
                          const nextAgg = e.target.value as AggOp | 'COUNT_DISTINCT';
                          setManualSqlOverride(false);
                          setSpec((prev) => ({
                            ...prev,
                            metrics: prev.metrics.map((x) =>
                              x.id === m.id ? { ...x, agg: nextAgg } : x,
                            ),
                          }));
                        }}
                        className="w-24 h-8 px-1.5 rounded border border-[var(--border)] bg-[var(--bg)] text-[11.5px] font-medium text-[var(--fg)]"
                      >
                        {METRIC_AGGS.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.label}
                          </option>
                        ))}
                      </select>
                      <select
                        value={m.column}
                        onChange={(e) => {
                          setManualSqlOverride(false);
                          setSpec((prev) => ({
                            ...prev,
                            metrics: prev.metrics.map((x) =>
                              x.id === m.id ? { ...x, column: e.target.value } : x,
                            ),
                          }));
                        }}
                        className="flex-1 min-w-0 h-8 px-1.5 rounded border border-[var(--border)] bg-[var(--bg)] text-[11.5px] font-mono text-[var(--fg)]"
                      >
                        <option value="*">* (All Rows)</option>
                        {selectableColumns.map((c) => (
                          <option key={c.key} value={c.key}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          setManualSqlOverride(false);
                          setSpec((prev) => ({
                            ...prev,
                            metrics: prev.metrics.filter((x) => x.id !== m.id),
                          }));
                        }}
                        aria-label="Remove metric"
                        className="cursor-pointer h-8 w-8 inline-flex items-center justify-center rounded text-[var(--muted)] hover:text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                {/* 4. Group By */}
                <div className="space-y-2 pt-2 border-t border-[var(--border)]">
                  <div className="flex items-center justify-between">
                    <span className="text-[11.5px] font-semibold text-[var(--fg)]">
                      4. Group By
                    </span>
                    {hasGroupedDate && (
                      <select
                        aria-label="Date grain"
                        value={spec.dateGrain || 'month'}
                        onChange={(e) => {
                          setManualSqlOverride(false);
                          setSpec((prev) => ({
                            ...prev,
                            dateGrain: e.target.value as 'year' | 'quarter' | 'month' | 'day',
                          }));
                        }}
                        className="h-7 px-1.5 rounded border border-[var(--border)] bg-[var(--bg)] text-[11px] text-[var(--fg)]"
                      >
                        <option value="day">By Day</option>
                        <option value="month">By Month</option>
                        <option value="year">By Year</option>
                      </select>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {selectableColumns.map((c) => {
                      const active = spec.groupBy.includes(c.key);
                      return (
                        <button
                          key={c.key}
                          type="button"
                          onClick={() => toggleGroupBy(c.key)}
                          className={`cursor-pointer px-2 py-1 rounded border text-[11px] font-mono transition-colors ${
                            active
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)] font-medium'
                              : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--fg)]'
                          }`}
                        >
                          {c.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 5. Sort & Limit */}
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--border)]">
                  <div>
                    <label className="block text-[11px] font-medium text-[var(--muted)] mb-1">
                      Sort
                    </label>
                    <select
                      value={spec.sortDir}
                      onChange={(e) => {
                        setManualSqlOverride(false);
                        setSpec((p) => ({ ...p, sortDir: e.target.value as 'DESC' | 'ASC' }));
                      }}
                      className="w-full h-8 px-2 rounded border border-[var(--border)] bg-[var(--bg)] text-[11.5px] text-[var(--fg)]"
                    >
                      <option value="DESC">High → Low</option>
                      <option value="ASC">Low → High</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[var(--muted)] mb-1">
                      Row Limit
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      value={spec.limit}
                      onChange={(e) => {
                        setManualSqlOverride(false);
                        setSpec((p) => ({
                          ...p,
                          limit: Math.max(1, Math.min(1000, Number(e.target.value) || 100)),
                        }));
                      }}
                      className="w-full h-8 px-2 rounded border border-[var(--border)] bg-[var(--bg)] text-[12px] font-mono text-[var(--fg)]"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: SAVED SQL SNIPPETS */}
            {leftRailTab === 'snippets' && (
              <div className="space-y-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--muted)]" />
                  <input
                    type="text"
                    value={snippetSearch}
                    onChange={(e) => setSnippetSearch(e.target.value)}
                    placeholder="Search saved snippets…"
                    className="h-9 w-full pl-8 pr-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[12px] text-[var(--fg)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>

                {filteredSnippets.length === 0 ? (
                  <div className="p-4 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg)]/50 text-center space-y-1.5">
                    <Bookmark className="w-4 h-4 mx-auto text-[var(--muted)]" />
                    <div className="text-[12.5px] font-semibold text-[var(--fg)]">
                      {snippets.length === 0 ? 'No saved snippets yet' : 'No matching snippets'}
                    </div>
                    <p className="text-[11.5px] text-[var(--muted)]">
                      Click <strong className="text-[var(--fg)]">Save Snippet</strong> in the editor
                      toolbar to bookmark reusable SQL queries locally.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {filteredSnippets.map((snip) => (
                      <div
                        key={snip.id}
                        className="rounded-lg border border-[var(--border)] bg-[var(--bg)]/60 p-2.5 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[12.5px] font-semibold text-[var(--fg)] truncate">
                              {snip.name}
                            </div>
                            <div className="text-[10.5px] font-mono text-[var(--muted)]">
                              {snip.dialect} · {formatTimeShort(snip.updatedAt)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteSnippet(snip.id)}
                            aria-label={`Delete snippet ${snip.name}`}
                            className="cursor-pointer h-6 w-6 inline-flex items-center justify-center rounded text-[var(--muted)] hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <pre className="text-[11px] font-mono text-[var(--muted)] line-clamp-2 overflow-hidden whitespace-pre-wrap">
                          {snip.sql}
                        </pre>
                        <div className="flex items-center gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setSqlText(snip.sql);
                              setManualSqlOverride(true);
                            }}
                            className="cursor-pointer flex-1 h-7 px-2 rounded border border-[var(--border-strong)] bg-[var(--surface)] text-[11.5px] font-medium text-[var(--fg)] hover:border-[var(--accent)]"
                          >
                            Load
                          </button>
                          {canRunQueries && (
                            <button
                              type="button"
                              onClick={() => {
                                setSqlText(snip.sql);
                                setManualSqlOverride(true);
                                void handleRunSql(snip.sql);
                              }}
                              className="cursor-pointer flex-1 h-7 px-2 rounded bg-[var(--accent)] text-[var(--accent-fg)] text-[11.5px] font-medium hover:brightness-105 inline-flex items-center justify-center gap-1"
                            >
                              <Play className="w-3 h-3" />
                              <span>Run</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      )}

      {/* RIGHT MAIN WORKSTATION: SQL Editor + Tabbed Results/Chart/History/AST Deck */}
      <section className="lg:h-full lg:min-h-0 flex flex-col gap-3 min-w-0">
        {/* SQL EDITOR CARD */}
        <div className="shrink-0 border border-[var(--border)] bg-[var(--surface)] rounded-xl overflow-hidden">
          {/* Unified Crisp Single-Row IDE Toolbar */}
          <div className="px-3 sm:px-4 py-2.5 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2 bg-[var(--surface)]">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setRailOpen((v) => !v)}
                title={railOpen ? 'Hide schema & builder sidebar' : 'Show schema & builder sidebar'}
                className="cursor-pointer h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[12px] font-medium text-[var(--fg)] hover:border-[var(--accent)] inline-flex items-center gap-1.5"
              >
                {railOpen ? (
                  <PanelLeftClose className="w-3.5 h-3.5 text-[var(--muted)]" />
                ) : (
                  <PanelLeftOpen className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                )}
                <span className="hidden sm:inline">{railOpen ? 'Hide Rail' : 'Schema & Builder'}</span>
              </button>

              <select
                aria-label="SQL Dialect"
                value={dialect}
                onChange={(e) => onDialectChange(e.target.value as SqlDialect)}
                className="h-8 px-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[12px] font-medium text-[var(--fg)]"
              >
                {DIALECTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>

              {validation.readOnlySafe ? (
                <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Read-only safe</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-rose-600 dark:text-rose-400">
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>Write blocked</span>
                </span>
              )}

              {manualSqlOverride && (
                <button
                  type="button"
                  onClick={() => {
                    setManualSqlOverride(false);
                    setSqlText(compiledSql);
                  }}
                  className="cursor-pointer text-[11.5px] text-[var(--accent-text)] hover:underline"
                >
                  Sync from builder
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleFormatSql}
                title="Format SQL"
                className="cursor-pointer h-8 px-2.5 rounded-lg border border-[var(--border)] text-[12px] text-[var(--fg)] hover:border-[var(--accent)] inline-flex items-center gap-1"
              >
                <Wand2 className="w-3.5 h-3.5 text-[var(--muted)]" />
                <span className="hidden sm:inline">Format</span>
              </button>

              <button
                type="button"
                onClick={() => setSavingSnippetOpen((v) => !v)}
                title="Save SQL snippet locally"
                className={`cursor-pointer h-8 px-2.5 rounded-lg border text-[12px] inline-flex items-center gap-1 transition-colors ${
                  savingSnippetOpen
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border)] text-[var(--fg)] hover:border-[var(--accent)]'
                }`}
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Save Snippet</span>
              </button>

              <button
                type="button"
                onClick={() => setAiOpen((v) => !v)}
                className={`cursor-pointer h-8 px-2.5 rounded-lg border text-[12px] font-medium inline-flex items-center gap-1 transition-colors ${
                  aiOpen
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border)] text-[var(--muted)] hover:text-[var(--fg)]'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span className="hidden md:inline">BYOK AI</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopySql()}
                className="cursor-pointer h-8 px-2.5 rounded-lg border border-[var(--border)] text-[12px] text-[var(--muted)] hover:text-[var(--fg)] inline-flex items-center gap-1"
              >
                {copiedSql ? (
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">{copiedSql ? 'Copied' : 'Copy'}</span>
              </button>

              <button
                type="button"
                disabled={running || !canRunQueries}
                onClick={() => void handleRunSql()}
                title={
                  canRunQueries
                    ? 'Run SQL locally in DuckDB-Wasm (Ctrl/Cmd + Enter)'
                    : 'Schema-only (DDL) loaded — upload CSV/Excel rows to execute live'
                }
                className="cursor-pointer h-8 px-3.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[12.5px] font-semibold hover:brightness-105 disabled:opacity-45 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                {running ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                <span>Run</span>
                <kbd className="hidden sm:inline text-[10px] font-mono opacity-80 ml-0.5">⌘↵</kbd>
              </button>
            </div>
          </div>

          {/* Inline Save Snippet Bar */}
          {savingSnippetOpen && (
            <div className="px-4 py-2.5 border-b border-[var(--border)] bg-[var(--surface-alt)]/60 flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={snippetNameDraft}
                onChange={(e) => setSnippetNameDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveSnippet();
                  if (e.key === 'Escape') setSavingSnippetOpen(false);
                }}
                placeholder="Snippet title (e.g. Monthly revenue by product)…"
                autoFocus
                className="w-full sm:w-auto sm:flex-1 min-w-0 sm:min-w-[200px] h-8 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] text-[12.5px] text-[var(--fg)]"
              />
              <button
                type="button"
                disabled={!snippetNameDraft.trim() || !sqlText.trim()}
                onClick={handleSaveSnippet}
                className="cursor-pointer h-8 px-3 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[12px] font-semibold disabled:opacity-45"
              >
                Save Locally
              </button>
              <button
                type="button"
                onClick={() => setSavingSnippetOpen(false)}
                className="cursor-pointer h-8 px-2.5 rounded-lg text-[12px] text-[var(--muted)] hover:text-[var(--fg)]"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Optional BYOK AI Prompt Drawer */}
          {aiOpen && (
            <div className="px-4 py-3 border-b border-[var(--border)] bg-[var(--bg)] space-y-2">
              <div className="flex items-center justify-between gap-2 text-[12px]">
                <span className="text-[var(--muted)]">
                  Optional: ask your own{' '}
                  <span className="font-mono text-[var(--fg)]">{byok.provider}</span> key or local
                  Ollama (key stays in browser).
                </span>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="cursor-pointer inline-flex items-center gap-1 text-[var(--accent-text)] hover:underline shrink-0"
                >
                  <Settings className="w-3 h-3" />
                  <span>Configure</span>
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleGenerateByok();
                  }}
                  placeholder="e.g. Monthly revenue by segment for Enterprise customers"
                  className="flex-1 h-9 px-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[12.5px] text-[var(--fg)]"
                />
                <button
                  type="button"
                  disabled={aiLoading || !aiPrompt.trim()}
                  onClick={() => void handleGenerateByok()}
                  className="cursor-pointer h-9 px-3.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[12.5px] font-medium disabled:opacity-45 inline-flex items-center gap-1.5"
                >
                  {aiLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Generate</span>
                </button>
              </div>
            </div>
          )}

          {/* Monospace SQL Editor */}
          <textarea
            ref={editorRef}
            rows={7}
            value={sqlText}
            onChange={(e) => {
              setSqlText(e.target.value);
              setManualSqlOverride(true);
            }}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                void handleRunSql();
              }
            }}
            spellCheck={false}
            aria-label="SQL Query Editor"
            className="w-full min-h-[150px] max-h-[38vh] p-3.5 bg-[var(--code-bg)] font-mono text-[13px] leading-relaxed text-[var(--fg)] focus:outline-none resize-y"
          />

          {/* Live Execution Status & Timer Footer */}
          <div className="px-4 py-2 border-t border-[var(--border)] bg-[var(--surface-alt)]/55 flex flex-wrap items-center justify-between gap-2 text-[11.5px] font-mono">
            <div className="flex items-center gap-2.5 min-w-0">
              {running ? (
                <span className="inline-flex items-center gap-1.5 text-[var(--accent-text)] font-medium tabular-nums">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Executing in DuckDB-Wasm · {liveElapsedMs} ms…</span>
                </span>
              ) : runError ? (
                <span className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400 truncate">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{runError}</span>
                </span>
              ) : result ? (
                <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 tabular-nums">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {result.rowCount.toLocaleString()} row{result.rowCount === 1 ? '' : 's'} ·{' '}
                    {result.elapsedMs} ms · DuckDB-Wasm (local)
                  </span>
                </span>
              ) : (
                <span className="text-[var(--muted)]">
                  {canRunQueries
                    ? 'Ready · Press Ctrl/Cmd + Enter to execute locally'
                    : 'Schema-only (DDL) mode · Upload CSV/Excel rows to execute live'}
                </span>
              )}
            </div>

            <div className="text-[var(--muted)] tabular-nums shrink-0">
              {sqlText.split('\n').length} lines · {sqlText.length} chars
            </div>
          </div>
        </div>

        {/* BOTTOM TABBED OUTPUT DECK: Results | Chart | Query History | AST Validation */}
        <div className="flex-1 min-h-[220px] flex flex-col border border-[var(--border)] bg-[var(--surface)] rounded-xl overflow-hidden">
          <div className="shrink-0 px-3 sm:px-4 py-2 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2 bg-[var(--surface)]">
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setOutputTab('results')}
                className={`cursor-pointer h-8 px-3 rounded-lg text-[12px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${
                  outputTab === 'results'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                    : 'text-[var(--muted)] hover:text-[var(--fg)]'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" />
                <span>
                  Results Grid{result ? ` (${result.rowCount.toLocaleString()})` : ''}
                </span>
              </button>

              <button
                type="button"
                disabled={!resultChartPayload}
                onClick={() => setOutputTab('chart')}
                className={`cursor-pointer h-8 px-3 rounded-lg text-[12px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-40 ${
                  outputTab === 'chart'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                    : 'text-[var(--muted)] hover:text-[var(--fg)]'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span>Chart</span>
              </button>

              <button
                type="button"
                onClick={() => setOutputTab('history')}
                className={`cursor-pointer h-8 px-3 rounded-lg text-[12px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${
                  outputTab === 'history'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                    : 'text-[var(--muted)] hover:text-[var(--fg)]'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                <span>History ({history.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setOutputTab('ast')}
                className={`cursor-pointer h-8 px-3 rounded-lg text-[12px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${
                  outputTab === 'ast'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                    : 'text-[var(--muted)] hover:text-[var(--fg)]'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>
                  AST Validation
                  {validation.issues.length > 0 ? ` (${validation.issues.length})` : ''}
                </span>
              </button>
            </div>

            {result && outputTab === 'results' && (
              <ActionDropdown
                label="Export"
                ariaLabel="Export query results"
                icon={<Download className="w-3.5 h-3.5" />}
                size="sm"
                variant="primary"
                items={[
                  {
                    id: 'ql-csv',
                    label: 'Export as CSV (.csv)',
                    description: 'Formula-safe download of query rows',
                    icon: <Download className="w-4 h-4" />,
                    onSelect: () => {
                      exportRowsToCsvFile(`${spec.table}_query`, result.columns, result.rows);
                      onToast('Exported query results to CSV.', 'success');
                    },
                  },
                  {
                    id: 'ql-xlsx',
                    label: 'Export as Excel (.xlsx)',
                    description: 'Formatted Excel workbook sheet',
                    icon: <FileSpreadsheet className="w-4 h-4" />,
                    onSelect: () => {
                      exportRowsToXlsxFile(
                        `${spec.table}_query`,
                        'QueryResult',
                        result.columns,
                        result.rows,
                      );
                      onToast('Exported query results to Excel (.xlsx).', 'success');
                    },
                  },
                ]}
              />
            )}
          </div>

          {/* DECK CONTENT: RESULTS GRID */}
          {outputTab === 'results' && (
            <>
              {!result ? (
                <div className="p-10 text-center space-y-2">
                  <Code2 className="w-5 h-5 mx-auto text-[var(--muted)]" />
                  <div className="text-[13.5px] font-semibold text-[var(--fg)]">
                    Run a query to inspect results here
                  </div>
                  <p className="text-[12px] text-[var(--muted)] max-w-md mx-auto">
                    Use the Schema explorer or Visual Builder on the left, or write DuckDB SQL
                    directly above and press{' '}
                    <kbd className="px-1.5 py-0.5 rounded border border-[var(--border)] bg-[var(--surface-alt)] font-mono text-[11px]">
                      Ctrl/Cmd + Enter
                    </kbd>
                    .
                  </p>
                </div>
              ) : (
                <div className="flex-1 min-h-0 overflow-auto sidebar-scroll">
                  <table className="w-full text-left border-collapse text-[12.5px]">
                    <thead className="sticky top-0 z-10 bg-[var(--surface-alt)] shadow-[0_1px_0_0_var(--border)]">
                      <tr>
                        {result.columns.map((col) => (
                          <th
                            key={col}
                            className="px-3.5 py-2.5 font-mono text-[11.5px] font-semibold text-[var(--fg)] whitespace-nowrap"
                          >
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {result.rows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={Math.max(1, result.columns.length)}
                            className="px-4 py-10 text-center text-[var(--muted)]"
                          >
                            Query returned 0 rows.
                          </td>
                        </tr>
                      ) : (
                        result.rows.map((row, idx) => (
                          <tr key={idx} className="hover:bg-[var(--surface-alt)]/45">
                            {result.columns.map((col) => {
                              const val = row[col];
                              const isNum = typeof val === 'number';
                              const isDate = dateColNameSet.has(col.toLowerCase());
                              return (
                                <td
                                  key={col}
                                  className={`px-3.5 py-2 whitespace-nowrap text-[var(--fg)] max-w-[260px] truncate ${
                                    isNum
                                      ? 'font-mono tabular-nums text-right'
                                      : isDate
                                        ? 'font-mono tabular-nums'
                                        : ''
                                  }`}
                                >
                                  {formatCellValue(val, { isDate })}
                                </td>
                              );
                            })}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {/* DECK CONTENT: CHART */}
          {outputTab === 'chart' && resultChartPayload && (
            <div key="ql-chart" className="view-switch flex-1 min-h-0 overflow-y-auto sidebar-scroll p-4">
              <StudioChartCard chart={resultChartPayload} height={300} />
            </div>
          )}

          {/* DECK CONTENT: QUERY HISTORY */}
          {outputTab === 'history' && (
            <div key="ql-history" className="view-switch flex-1 min-h-0 overflow-y-auto sidebar-scroll p-4 space-y-2.5">
              {history.length === 0 ? (
                <div className="py-8 text-center text-[12.5px] text-[var(--muted)]">
                  No queries run yet in this workspace. Executed queries and timings are saved
                  locally here.
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between pb-1">
                    <span className="text-[12px] text-[var(--muted)]">
                      Last {history.length} local executions (persisted in browser)
                    </span>
                    <button
                      type="button"
                      onClick={() => setHistory([])}
                      className="cursor-pointer text-[11.5px] text-[var(--muted)] hover:text-rose-600"
                    >
                      Clear history
                    </button>
                  </div>
                  <div className="space-y-2">
                    {history.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-lg border border-[var(--border)] bg-[var(--bg)]/55 p-3 space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] font-mono">
                          <div className="flex items-center gap-2">
                            <span
                              className={
                                item.status === 'ok'
                                  ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                  : 'text-rose-600 dark:text-rose-400 font-semibold'
                              }
                            >
                              {item.status === 'ok' ? '✓ OK' : '✕ ERR'}
                            </span>
                            <span className="text-[var(--muted)] inline-flex items-center gap-1 tabular-nums">
                              <Clock className="w-3 h-3" />
                              {item.elapsedMs} ms
                            </span>
                            {item.status === 'ok' && (
                              <span className="text-[var(--muted)] tabular-nums">
                                · {item.rowCount.toLocaleString()} rows
                              </span>
                            )}
                            <span className="text-[var(--muted)]">
                              · {formatTimeShort(item.executedAt)}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setSqlText(item.sql);
                                setManualSqlOverride(true);
                              }}
                              className="cursor-pointer h-7 px-2 rounded border border-[var(--border)] bg-[var(--surface)] text-[11px] font-sans font-medium text-[var(--fg)] hover:border-[var(--accent)]"
                            >
                              Load
                            </button>
                            {canRunQueries && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSqlText(item.sql);
                                  setManualSqlOverride(true);
                                  void handleRunSql(item.sql);
                                }}
                                className="cursor-pointer h-7 px-2 rounded bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-sans font-medium hover:brightness-105"
                              >
                                Re-run
                              </button>
                            )}
                          </div>
                        </div>
                        <pre className="text-[11.5px] font-mono text-[var(--fg)] whitespace-pre-wrap line-clamp-3">
                          {item.sql}
                        </pre>
                        {item.errorMessage && (
                          <div className="text-[11.5px] text-rose-600 dark:text-rose-400">
                            {item.errorMessage}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {/* DECK CONTENT: VALIDATION & AST */}
          {outputTab === 'ast' && (
            <div key="ql-ast" className="view-switch flex-1 min-h-0 overflow-y-auto sidebar-scroll p-4 space-y-3 text-[12.5px]">
              <div className="flex flex-wrap items-center gap-3">
                <span
                  className={`inline-flex items-center gap-1.5 font-semibold ${
                    validation.readOnlySafe
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {validation.readOnlySafe ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : (
                    <AlertCircle className="w-4 h-4" />
                  )}
                  <span>
                    {validation.readOnlySafe
                      ? 'Read-only sandbox check passed'
                      : 'Write / DDL statement blocked by sandbox'}
                  </span>
                </span>
                <span className="text-[var(--muted)] font-mono text-[11.5px]">
                  Dialect: {dialect}
                </span>
              </div>

              {validation.issues.length === 0 ? (
                <div className="p-3 rounded-lg border border-[var(--border)] bg-[var(--bg)]/60 text-[var(--muted)]">
                  Zero schema or safety issues detected in the current SQL query.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {validation.issues.map((issue, i) => (
                    <div
                      key={i}
                      className={`p-3 rounded-lg border text-[12px] ${
                        issue.severity === 'error'
                          ? 'border-rose-300 dark:border-rose-800 bg-rose-50/60 dark:bg-rose-950/20 text-rose-700 dark:text-rose-300'
                          : 'border-amber-300 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-950/20 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      <span className="font-semibold uppercase text-[10.5px] mr-2">
                        {issue.severity}
                      </span>
                      <span>{issue.message}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
