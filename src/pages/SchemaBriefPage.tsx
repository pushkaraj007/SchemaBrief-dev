import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  BarChart3,
  GitCompareArrows,
  Loader2,
  Merge,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Table2,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import { AppFooter } from '../components/AppFooter.tsx';
import { StudioErrorBoundary } from '../components/StudioErrorBoundary.tsx';
import { TrustCenterModal, type TrustTabId } from '../components/TrustCenterModal.tsx';
import { WorkspaceMenu } from '../components/WorkspaceMenu.tsx';
import { SchemaBriefLogo } from '../components/studio/SchemaBriefLogo.tsx';
import { WelcomeLanding, type StudioTab } from '../components/studio/WelcomeLanding.tsx';
import { useToast } from '../components/Toast.tsx';
import { parseSchemaInput } from '../engine/ddlParser.ts';
import { validateIngestFile } from '../engine/fileGuards.ts';

const LazyLoadDataModal = lazy(() =>
  import('../components/schemabrief/LoadDataModal.tsx').then((m) => ({
    default: m.LoadDataModal,
  })),
);
const LazySettingsDrawer = lazy(() =>
  import('../components/schemabrief/SettingsDrawer.tsx').then((m) => ({
    default: m.SettingsDrawer,
  })),
);
const LazyLocalSnapshotsPopover = lazy(() =>
  import('../components/studio/LocalSnapshotsPopover.tsx').then((m) => ({
    default: m.LocalSnapshotsPopover,
  })),
);
const LazyDataCatalogSidebar = lazy(() =>
  import('../components/studio/DataCatalogSidebar.tsx').then((m) => ({
    default: m.DataCatalogSidebar,
  })),
);
const LazyExploreView = lazy(() =>
  import('../components/studio/ExploreView.tsx').then((m) => ({ default: m.ExploreView })),
);
const LazyVisualsStudioView = lazy(() =>
  import('../components/studio/VisualsStudioView.tsx').then((m) => ({
    default: m.VisualsStudioView,
  })),
);
const LazyCompareDiffView = lazy(() =>
  import('../components/studio/CompareDiffView.tsx').then((m) => ({
    default: m.CompareDiffView,
  })),
);
const LazyMixMatchView = lazy(() =>
  import('../components/studio/MixMatchView.tsx').then((m) => ({ default: m.MixMatchView })),
);
const LazyQueryLabView = lazy(() =>
  import('../components/studio/QueryLabView.tsx').then((m) => ({ default: m.QueryLabView })),
);
import {
  detectValueOverlapJoins,
  dropDuckDbTables,
  exportDuckDbTableCsv,
  getDuckDbConnection,
  inspectExcelWorkbook,
  loadExcelSheetsIntoDuckDb,
  loadLocalFileIntoDuckDb,
  quoteIdent,
  resetDuckDbRuntime,
  restoreDuckDbTableFromCsv,
} from '../engine/duckdbSandbox.ts';
import {
  clearActiveWorkspaceOnly,
  createNamedSnapshot,
  deleteNamedSnapshot,
  listNamedSnapshots,
  loadActiveWorkspace,
  loadNamedSnapshot,
  renameNamedSnapshot,
  saveActiveWorkspace,
  wipeAllLocalSchemaBriefData,
  type PersistedDiffState,
  type PersistedMixState,
  type PersistedQueryLabState,
  type PersistedTableExploreState,
  type PersistedTableVisualState,
  type PersistedWorkspacePayload,
  type StudioTabId,
  type WorkspaceSnapshotMeta,
} from '../engine/localWorkspaceStore.ts';
import { loadCommerceSamplePackIntoDuckDb } from '../engine/sampleCommercePack.ts';
import { analyzeSchema } from '../engine/schemaAnalyzer.ts';
import {
  loadByokConfig,
  loadUserNicknames,
  saveByokConfig,
  saveUserNicknames,
} from '../engine/storage.ts';
import {
  clearOriginalBaselines,
  pickDefaultDashboardTable,
} from '../engine/workbenchEngine.ts';
import type {
  ByokConfig,
  ExcelWorkbookInspect,
  ParsedSchema,
  ParsedTable,
  SqlDialect,
  UserNicknames,
} from '../engine/types.ts';
import { resolveClientRouteSeo } from '../seo/clientRouteSeo.ts';
import { useEditorialTheme } from '../utils/theme.ts';

function mergeParsedSchemas(base: ParsedSchema, incoming: ParsedSchema): ParsedSchema {
  const map = new Map<string, ParsedTable>();
  for (const t of base.tables) map.set(t.name.toUpperCase(), t);
  for (const t of incoming.tables) map.set(t.name.toUpperCase(), t);
  const tables = Array.from(map.values());
  return {
    sourceName: `${base.sourceName} + ${incoming.sourceName}`,
    sourceKind:
      base.sourceKind === 'file-upload' || incoming.sourceKind === 'file-upload'
        ? 'file-upload'
        : incoming.sourceKind,
    rawText: [base.rawText, incoming.rawText].filter(Boolean).join('\n\n'),
    tables,
    parseWarnings: [...base.parseWarnings, ...incoming.parseWarnings],
  };
}

interface NavTabDef {
  id: StudioTab;
  label: string;
  mobileLabel: string;
  icon: typeof Table2;
}

function mapStudioTabToId(tab: StudioTab): StudioTabId {
  if (tab === 'query') return 'sql';
  if (tab === 'explore' || tab === 'visuals' || tab === 'diff' || tab === 'mix') return tab;
  return 'explore';
}

function mapIdToStudioTab(id: StudioTabId): StudioTab {
  return id === 'sql' ? 'query' : id;
}

export function SchemaBriefPage({ initialTab = 'welcome' }: { initialTab?: StudioTab }) {
  const { dark, preference: themePreference, setThemePreference } = useEditorialTheme();
  const { toast } = useToast();
  const location = useLocation();

  const [activeTab, setActiveTab] = useState<StudioTab>(initialTab);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loadModalOpen, setLoadModalOpen] = useState(false);
  const [loadModalAppendMode, setLoadModalAppendMode] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [snapshotsOpen, setSnapshotsOpen] = useState(false);
  const [trustModal, setTrustModal] = useState<{ open: boolean; tab: TrustTabId }>({
    open: false,
    tab: 'privacy',
  });
  const openTrust = useCallback((tab: TrustTabId) => {
    setTrustModal({ open: true, tab });
  }, []);

  // Core workspace data
  const [ddlText, setDdlText] = useState('');
  const [parsedSchema, setParsedSchema] = useState<ParsedSchema | null>(null);
  const [nicknames, setNicknames] = useState<UserNicknames>(() => loadUserNicknames());
  const [dialect, setDialect] = useState<SqlDialect>('DuckDB');
  const [byok, setByok] = useState<ByokConfig>(() => loadByokConfig());

  const [loadingFile, setLoadingFile] = useState(false);
  const [hydratingWorkspace, setHydratingWorkspace] = useState(true);
  const [pendingExcel, setPendingExcel] = useState<ExcelWorkbookInspect | null>(null);
  const [activeTable, setActiveTable] = useState('');
  const [injectedSql, setInjectedSql] = useState<{ sql: string; nonce: number } | null>(null);
  const [quickChartRequest, setQuickChartRequest] = useState<{
    table: string;
    column: string;
    nonce: number;
  } | null>(null);

  // Per-tab persistent states (survive both tab switching AND page refresh via IndexedDB)
  const [visualsByTable, setVisualsByTable] = useState<Record<string, PersistedTableVisualState>>(
    {},
  );
  const [exploreByTable, setExploreByTable] = useState<Record<string, PersistedTableExploreState>>(
    {},
  );
  const [diffState, setDiffState] = useState<PersistedDiffState | null>(null);
  const [mixState, setMixState] = useState<PersistedMixState | null>(null);
  const [queryLabState, setQueryLabState] = useState<PersistedQueryLabState | null>(null);

  // Local IndexedDB storage & snapshots metadata
  const tableCsvsRef = useRef<Record<string, string>>({});
  const [csvVersion, setCsvVersion] = useState(0);
  const [autoSaveBytes, setAutoSaveBytes] = useState(0);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [savingWorkspace, setSavingWorkspace] = useState(false);
  const [snapshots, setSnapshots] = useState<WorkspaceSnapshotMeta[]>([]);

  // Track hydration completion so auto-save never overwrites stored data before initial load finishes
  const hydrationReadyRef = useRef(false);

  // Snapshot CSV exporter helper: exports current DuckDB tables into tableCsvsRef for IndexedDB
  const syncTablesToCsvCache = useCallback(async (tables: ParsedTable[], isQueryable: boolean) => {
    if (!isQueryable || tables.length === 0) {
      tableCsvsRef.current = {};
      setCsvVersion((v) => v + 1);
      return;
    }
    const nextCache: Record<string, string> = {};
    for (const t of tables) {
      try {
        const csv = await exportDuckDbTableCsv(t.name);
        if (csv) {
          nextCache[t.name] = csv;
        } else if (tableCsvsRef.current[t.name]) {
          nextCache[t.name] = tableCsvsRef.current[t.name];
        }
      } catch {
        // Keep existing cached CSV if export temporarily fails
        if (tableCsvsRef.current[t.name]) {
          nextCache[t.name] = tableCsvsRef.current[t.name];
        }
      }
    }
    tableCsvsRef.current = nextCache;
    setCsvVersion((v) => v + 1);
  }, []);

  // Hydrate an entire PersistedWorkspacePayload into DuckDB-Wasm + React state
  const hydratePayload = useCallback(async (payload: PersistedWorkspacePayload) => {
    const existingNames = Object.keys(tableCsvsRef.current);
    if (existingNames.length > 0) {
      await dropDuckDbTables(existingNames);
    }

    const csvEntries = Object.entries(payload.tableCsvs || {});
    const tablesByName = new Map(
      (payload.parsedSchema?.tables || []).map((t) => [t.name, t.columns]),
    );
    if (csvEntries.length > 0) {
      for (const [tableName, csv] of csvEntries) {
        if (!csv) continue;
        try {
          await restoreDuckDbTableFromCsv(tableName, csv, tablesByName.get(tableName) || []);
        } catch {
          // Non-fatal: table schema remains readable
        }
      }
    }

    tableCsvsRef.current = { ...(payload.tableCsvs || {}) };
    setParsedSchema(payload.parsedSchema);
    setDdlText(payload.parsedSchema?.rawText ?? '');
    setActiveTable(payload.activeTable || payload.parsedSchema?.tables[0]?.name || '');
    setDialect(payload.dialect || 'DuckDB');
    setVisualsByTable(payload.visualsByTable || {});
    setExploreByTable(payload.exploreByTable || {});
    setDiffState(payload.diffState ?? null);
    setMixState(payload.mixState ?? null);
    setQueryLabState(payload.queryLabState ?? null);

    if (payload.parsedSchema && payload.parsedSchema.tables.length > 0) {
      setActiveTab(mapIdToStudioTab(payload.activeTab));
    } else {
      setActiveTab('welcome');
    }
    setLastSavedAt(payload.updatedAt || Date.now());
    setCsvVersion((v) => v + 1);
  }, []);

  // Initial mount: restore auto-saved workspace + load snapshots list from IndexedDB
  useEffect(() => {
    let cancelled = false;
    async function initLocalWorkspace() {
      try {
        const [saved, snapList] = await Promise.all([
          loadActiveWorkspace(),
          listNamedSnapshots(),
        ]);
        if (cancelled) return;
        setSnapshots(snapList);
        if (saved && saved.parsedSchema && saved.parsedSchema.tables.length > 0) {
          await hydratePayload(saved);
        }
      } catch {
        // Safe fallback to fresh workspace
      } finally {
        if (!cancelled) {
          hydrationReadyRef.current = true;
          setHydratingWorkspace(false);
        }
      }
    }
    void initLocalWorkspace();
    return () => {
      cancelled = true;
    };
  }, [hydratePayload]);

  const buildCurrentWorkspacePayload = useCallback((): PersistedWorkspacePayload => {
    return {
      version: 1,
      updatedAt: Date.now(),
      parsedSchema,
      tableCsvs: { ...tableCsvsRef.current },
      activeTable,
      activeTab: mapStudioTabToId(activeTab),
      dialect,
      visualsByTable,
      exploreByTable,
      diffState,
      mixState,
      queryLabState,
    };
  }, [
    parsedSchema,
    activeTable,
    activeTab,
    dialect,
    visualsByTable,
    exploreByTable,
    diffState,
    mixState,
    queryLabState,
  ]);

  // Debounced auto-save to IndexedDB whenever workspace data or any tab state changes
  useEffect(() => {
    if (!hydrationReadyRef.current) return;
    if (!parsedSchema || parsedSchema.tables.length === 0) return;

    const timer = window.setTimeout(() => {
      setSavingWorkspace(true);
      const payload = buildCurrentWorkspacePayload();
      void saveActiveWorkspace(payload)
        .then((bytes) => {
          setAutoSaveBytes(bytes);
          setLastSavedAt(Date.now());
        })
        .catch(() => {
          // Ignore quota errors silently (no console data leak)
        })
        .finally(() => {
          setSavingWorkspace(false);
        });
    }, 600);

    return () => window.clearTimeout(timer);
  }, [buildCurrentWorkspacePayload, parsedSchema, csvVersion]);

  const analyzedSchema = useMemo(
    () => (parsedSchema ? analyzeSchema(parsedSchema, nicknames) : null),
    [parsedSchema, nicknames],
  );

  // Keep activeTable valid whenever tables change
  useEffect(() => {
    if (!analyzedSchema || analyzedSchema.tables.length === 0) {
      setActiveTable('');
      return;
    }
    if (!analyzedSchema.tables.some((t) => t.name === activeTable)) {
      setActiveTable(pickDefaultDashboardTable(analyzedSchema));
    }
  }, [analyzedSchema, activeTable]);

  const canRunQueries =
    parsedSchema?.sourceKind === 'file-upload' || parsedSchema?.sourceKind === 'demo';
  const hasLoadedData = Boolean(parsedSchema && analyzedSchema && analyzedSchema.tables.length > 0);
  const tableCount = analyzedSchema?.tables.length || 0;

  const visibleTabs = useMemo<NavTabDef[]>(() => {
    if (!hasLoadedData) return [];
    if (!canRunQueries) {
      return [
        { id: 'mix', label: 'Schema Map', mobileLabel: 'Map', icon: Merge },
        { id: 'query', label: 'Query Lab', mobileLabel: 'SQL', icon: Terminal },
      ];
    }
    if (tableCount >= 2) {
      return [
        { id: 'explore', label: 'Explore', mobileLabel: 'Explore', icon: Table2 },
        { id: 'visuals', label: 'Visuals', mobileLabel: 'Charts', icon: BarChart3 },
        { id: 'diff', label: 'Diff', mobileLabel: 'Diff', icon: GitCompareArrows },
        { id: 'mix', label: 'Merge & Lookup', mobileLabel: 'Merge', icon: Merge },
        { id: 'query', label: 'Query Lab', mobileLabel: 'SQL', icon: Terminal },
      ];
    }
    return [
      { id: 'explore', label: 'Explore', mobileLabel: 'Explore', icon: Table2 },
      { id: 'visuals', label: 'Visuals', mobileLabel: 'Charts', icon: BarChart3 },
      { id: 'query', label: 'Query Lab', mobileLabel: 'SQL', icon: Terminal },
    ];
  }, [hasLoadedData, canRunQueries, tableCount]);

  useEffect(() => {
    if (!hasLoadedData) return;
    if (activeTab === 'welcome') return;
    if (!visibleTabs.some((t) => t.id === activeTab) && visibleTabs[0]) {
      setActiveTab(visibleTabs[0].id);
    }
  }, [hasLoadedData, activeTab, visibleTabs]);

  const handleTabSwitch = useCallback((tab: StudioTab) => {
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Client-side SEO head synchronization (matches server/seoMeta.ts for SPA navigations)
  useEffect(() => {
    const cleanPath = location.pathname.replace(/\/+$/, '') || '/';
    const meta = resolveClientRouteSeo(cleanPath);
    document.title = meta.title;

    const host = window.location.hostname.toLowerCase();
    const publicOrigin =
      host.includes('autoblogger-writes') ||
      host.includes('ais-dev-') ||
      host.endsWith('.run.app') ||
      host.endsWith('.schemabrief.pages.dev')
        ? 'https://schemabrief.pages.dev'
        : window.location.origin;
    const canonicalUrl = `${publicOrigin}${meta.path === '/' ? '/' : meta.path}`;
    const ogImageUrl = `${publicOrigin}/og-card.png`;
    const setMeta = (selector: string, attr: string, value: string) => {
      const el = document.querySelector(selector);
      if (el) el.setAttribute(attr, value);
    };
    setMeta('meta[name="description"]', 'content', meta.description);
    setMeta('meta[name="keywords"]', 'content', meta.keywords);
    setMeta('meta[property="og:site_name"]', 'content', 'SchemaBrief');
    setMeta('meta[property="og:title"]', 'content', meta.title);
    setMeta('meta[property="og:description"]', 'content', meta.description);
    setMeta('meta[property="og:url"]', 'content', canonicalUrl);
    setMeta('meta[property="og:image"]', 'content', ogImageUrl);
    setMeta('meta[name="twitter:title"]', 'content', meta.title);
    setMeta('meta[name="twitter:description"]', 'content', meta.description);
    setMeta('meta[name="twitter:image"]', 'content', ogImageUrl);
    setMeta('meta[name="twitter:image:alt"]', 'content', meta.title);
    setMeta('link[rel="canonical"]', 'href', canonicalUrl);
    setMeta('link[rel="alternate"][hreflang="en"]', 'href', canonicalUrl);
    setMeta('link[rel="alternate"][hreflang="x-default"]', 'href', canonicalUrl);
    setMeta('link[rel="alternate"][type="text/plain"]', 'href', `${publicOrigin}/llms.txt`);
  }, [location.pathname]);

  // Keyboard ergonomics: Escape closes overlays, Alt+1..5 switches visible workspace tabs
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (settingsOpen) {
          setSettingsOpen(false);
          return;
        }
        if (snapshotsOpen) {
          setSnapshotsOpen(false);
          return;
        }
        if (loadModalOpen) {
          setLoadModalOpen(false);
          setPendingExcel(null);
          return;
        }
        if (sidebarOpen) {
          setSidebarOpen(false);
        }
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey && visibleTabs.length > 0) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        const idx = Number(e.key) - 1;
        if (idx >= 0 && idx < visibleTabs.length) {
          e.preventDefault();
          handleTabSwitch(visibleTabs[idx].id);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settingsOpen, snapshotsOpen, loadModalOpen, sidebarOpen, visibleTabs, handleTabSwitch]);

  const openLoadModal = useCallback((append = false) => {
    setLoadModalAppendMode(append);
    setLoadModalOpen(true);
  }, []);

  const applyMultiTableJoinDetection = useCallback(async (schemaObj: ParsedSchema) => {
    if (schemaObj.tables.length < 2) return schemaObj;
    try {
      const { inferredFks } = await detectValueOverlapJoins(schemaObj.tables);
      if (inferredFks.size === 0) return schemaObj;
      const updatedTables = schemaObj.tables.map((t) => {
        const extra = inferredFks.get(t.name);
        if (!extra || extra.length === 0) return t;
        const mergedFks = [...t.foreignKeys];
        for (const fk of extra) {
          if (
            !mergedFks.some(
              (x) =>
                x.column.toLowerCase() === fk.column.toLowerCase() &&
                x.refTable.toLowerCase() === fk.refTable.toLowerCase(),
            )
          ) {
            mergedFks.push(fk);
          }
        }
        return { ...t, foreignKeys: mergedFks };
      });
      return { ...schemaObj, tables: updatedTables };
    } catch {
      return schemaObj;
    }
  }, []);

  // Opt-in 3-file sample pack loader
  const handleLoadSamplePack = useCallback(async () => {
    setLoadingFile(true);
    try {
      let loaded = await loadCommerceSamplePackIntoDuckDb();
      loaded = await applyMultiTableJoinDetection(loaded);
      await syncTablesToCsvCache(loaded.tables, true);
      setDdlText(loaded.rawText);
      setParsedSchema(loaded);
      setVisualsByTable({});
      setExploreByTable({});
      setDiffState(null);
      setMixState(null);
      setActiveTable('Q1_ORDERS');
      setLoadModalOpen(false);
      setActiveTab('explore');
      toast(
        'Loaded 3-file sample (Q1_ORDERS, Q2_ORDERS, CUSTOMERS) — auto-saved locally.',
        'success',
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load sample pack.', 'error');
    } finally {
      setLoadingFile(false);
    }
  }, [applyMultiTableJoinDetection, syncTablesToCsvCache, toast]);

  const handleApplyDdl = useCallback(
    (raw: string) => {
      const parsed = parseSchemaInput(raw, 'SQL Schema', 'ddl');
      if (parsed.tables.length === 0) {
        toast(parsed.parseWarnings[0] || 'No CREATE TABLE definitions detected.', 'error');
        return;
      }
      tableCsvsRef.current = {};
      setCsvVersion((v) => v + 1);
      setDdlText(raw);
      setParsedSchema(parsed);
      setActiveTable(parsed.tables[0].name);
      setLoadModalOpen(false);
      setActiveTab('mix');
      toast(`Parsed ${parsed.tables.length} tables locally in your browser.`, 'success');
    },
    [toast],
  );

  const handleFilesSelected = useCallback(
    async (files: File[], append: boolean) => {
      if (files.length === 0) return;

      // Pre-flight size, extension, and binary header validation guards
      const validatedFiles: File[] = [];
      for (const file of files) {
        const check = await validateIngestFile(file);
        if (!check.ok) {
          toast(
            check.suggestion ? `${check.message} ${check.suggestion}` : check.message,
            'error',
          );
          continue;
        }
        if (check.severity === 'warn') {
          toast(check.message, 'info');
        }
        validatedFiles.push(file);
      }
      if (validatedFiles.length === 0) return;

      if (validatedFiles.length === 1 && /\.(xlsx|xls)$/i.test(validatedFiles[0].name)) {
        try {
          const info = await inspectExcelWorkbook(validatedFiles[0]);
          if (info.sheetNames.length > 1) {
            setLoadModalAppendMode(append);
            setPendingExcel(info);
            setLoadModalOpen(true);
            return;
          }
        } catch (err) {
          toast(err instanceof Error ? err.message : 'Unable to read Excel workbook.', 'error');
          return;
        }
      }

      setLoadingFile(true);
      try {
        let workingSchema: ParsedSchema | null = append && parsedSchema ? parsedSchema : null;
        let lastWasDdlOnly = false;

        for (const file of validatedFiles) {
          const lower = file.name.toLowerCase();
          if (lower.endsWith('.sql') || lower.endsWith('.ddl') || lower.endsWith('.json')) {
            const text = await file.text();
            const parsed = parseSchemaInput(
              text,
              file.name,
              lower.endsWith('.json') ? 'catalog-json' : 'ddl',
            );
            if (parsed.tables.length > 0) {
              workingSchema = workingSchema ? mergeParsedSchemas(workingSchema, parsed) : parsed;
              lastWasDdlOnly = true;
            }
          } else {
            const loaded = await loadLocalFileIntoDuckDb(file);
            if (loaded.tables.length > 0) {
              workingSchema = workingSchema ? mergeParsedSchemas(workingSchema, loaded) : loaded;
              lastWasDdlOnly = false;
            }
          }
        }

        if (!workingSchema || workingSchema.tables.length === 0) {
          toast('No tables detected in the selected file(s).', 'error');
          return;
        }

        const isQueryable = workingSchema.sourceKind === 'file-upload';
        if (isQueryable) {
          workingSchema = await applyMultiTableJoinDetection(workingSchema);
          await syncTablesToCsvCache(workingSchema.tables, true);
        }

        setDdlText(workingSchema.rawText);
        setParsedSchema(workingSchema);
        if (!append) {
          setVisualsByTable({});
          setExploreByTable({});
          setDiffState(null);
          setMixState(null);
        }
        setActiveTable(workingSchema.tables[workingSchema.tables.length - 1].name);
        setLoadModalOpen(false);
        setActiveTab(lastWasDdlOnly && !isQueryable ? 'mix' : 'explore');

        const count = workingSchema.tables.length;
        toast(
          count >= 2 && isQueryable
            ? `Loaded ${count} tables locally — saved in browser IndexedDB.`
            : `Loaded ${count} table${count === 1 ? '' : 's'} locally into DuckDB-Wasm.`,
          'success',
        );
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Unable to load file locally.', 'error');
      } finally {
        setLoadingFile(false);
      }
    },
    [parsedSchema, applyMultiTableJoinDetection, syncTablesToCsvCache, toast],
  );

  const handleConfirmExcelSheets = useCallback(
    async (sheets: string[], append: boolean) => {
      if (!pendingExcel) return;
      setLoadingFile(true);
      try {
        const loaded = await loadExcelSheetsIntoDuckDb(pendingExcel.file, sheets);
        let merged = append && parsedSchema ? mergeParsedSchemas(parsedSchema, loaded) : loaded;
        merged = await applyMultiTableJoinDetection(merged);
        await syncTablesToCsvCache(merged.tables, true);

        setDdlText(merged.rawText);
        setParsedSchema(merged);
        if (!append) {
          setVisualsByTable({});
          setExploreByTable({});
          setDiffState(null);
          setMixState(null);
        }
        setActiveTable(loaded.tables[0]?.name || merged.tables[0]?.name || '');
        setPendingExcel(null);
        setLoadModalOpen(false);
        setActiveTab('explore');
        toast(
          `Loaded ${loaded.tables.length} Excel sheet${loaded.tables.length === 1 ? '' : 's'} locally.`,
          'success',
        );
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Failed to load Excel sheets.', 'error');
      } finally {
        setLoadingFile(false);
      }
    },
    [pendingExcel, parsedSchema, applyMultiTableJoinDetection, syncTablesToCsvCache, toast],
  );

  // Clear active workspace only (preserves named snapshots)
  const handleClearData = useCallback(async () => {
    const names = (parsedSchema?.tables || []).map((t) => t.name);
    if (names.length > 0) {
      await dropDuckDbTables(names);
    }
    await clearOriginalBaselines();
    await clearActiveWorkspaceOnly();
    tableCsvsRef.current = {};
    setParsedSchema(null);
    setDdlText('');
    setActiveTable('');
    setVisualsByTable({});
    setExploreByTable({});
    setDiffState(null);
    setMixState(null);
    setQueryLabState(null);
    setAutoSaveBytes(0);
    setLastSavedAt(null);
    setSidebarOpen(false);
    setActiveTab('welcome');
    toast('Active workspace cleared. Saved snapshots remain available.', 'success');
  }, [parsedSchema, toast]);

  // Wipe EVERYTHING stored in local browser (active workspace, snapshots, cache, preferences)
  const handleWipeAllLocalData = useCallback(async () => {
    const names = (parsedSchema?.tables || []).map((t) => t.name);
    if (names.length > 0) {
      await dropDuckDbTables(names);
    }
    await clearOriginalBaselines();
    await wipeAllLocalSchemaBriefData();
    await resetDuckDbRuntime();
    tableCsvsRef.current = {};
    setParsedSchema(null);
    setDdlText('');
    setActiveTable('');
    setVisualsByTable({});
    setExploreByTable({});
    setDiffState(null);
    setMixState(null);
    setQueryLabState(null);
    setSnapshots([]);
    setAutoSaveBytes(0);
    setLastSavedAt(null);
    setSidebarOpen(false);
    setActiveTab('welcome');
    toast('All local files, workspaces, and snapshots wiped from browser.', 'success');
  }, [parsedSchema, toast]);

  const handleRemoveTable = useCallback(
    async (tableName: string) => {
      if (!parsedSchema) return;
      try {
        if (canRunQueries) {
          await dropDuckDbTables([tableName]);
        }
        await clearOriginalBaselines(tableName);
      } catch {
        // Non-fatal
      }

      delete tableCsvsRef.current[tableName];
      setCsvVersion((v) => v + 1);

      const remaining = parsedSchema.tables.filter((t) => t.name !== tableName);
      if (remaining.length === 0) {
        await handleClearData();
        return;
      }

      setParsedSchema({ ...parsedSchema, tables: remaining });
      if (activeTable === tableName) {
        setActiveTable(remaining[0].name);
      }
      toast(`Removed ${tableName}.`, 'info');
    },
    [parsedSchema, canRunQueries, activeTable, handleClearData, toast],
  );

  // Immediately re-export mutated table (inline clean, undo, or formula column) into IndexedDB CSV cache
  const handleTableMutated = useCallback((updatedTable: ParsedTable, ddl: string) => {
    setParsedSchema((prev) => {
      if (!prev) return prev;
      const exists = prev.tables.some((t) => t.name === updatedTable.name);
      const nextTables = exists
        ? prev.tables.map((t) => (t.name === updatedTable.name ? updatedTable : t))
        : [...prev.tables, updatedTable];
      const tableBlockRegex = new RegExp(
        `CREATE\\s+TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?["\`]?${updatedTable.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["\`]?\\s*\\([\\s\\S]*?\\);`,
        'i',
      );
      const nextRawText = ddl
        ? tableBlockRegex.test(prev.rawText)
          ? prev.rawText.replace(tableBlockRegex, ddl)
          : `${prev.rawText}\n\n${ddl}`.trim()
        : prev.rawText;
      return {
        ...prev,
        tables: nextTables,
        rawText: nextRawText,
      };
    });
    void exportDuckDbTableCsv(updatedTable.name)
      .then((csv) => {
        if (csv) {
          tableCsvsRef.current[updatedTable.name] = csv;
          setCsvVersion((v) => v + 1);
        }
      })
      .catch(() => {
        // Non-fatal
      });
  }, []);

  // Immediately export saved VLOOKUP Live Table into IndexedDB CSV cache so it survives reloads!
  const handleBlendedTableCreated = useCallback((table: ParsedTable, ddl: string) => {
    setParsedSchema((prev) => {
      if (!prev) return prev;
      const filtered = prev.tables.filter(
        (t) => t.name.toUpperCase() !== table.name.toUpperCase(),
      );
      return {
        ...prev,
        tables: [...filtered, table],
        rawText: `${prev.rawText}\n\n${ddl}`.trim(),
      };
    });
    setActiveTable(table.name);
    void exportDuckDbTableCsv(table.name)
      .then((csv) => {
        if (csv) {
          tableCsvsRef.current[table.name] = csv;
          setCsvVersion((v) => v + 1);
        }
      })
      .catch(() => {
        // Non-fatal
      });
  }, []);

  const handleDerivedTableCreated = useCallback(
    (
      table: ParsedTable,
      ddl: string,
      opts?: { switchToTable?: boolean; unlockSandbox?: boolean; openDiffAgainst?: string },
    ) => {
      setParsedSchema((prev) => {
        if (!prev) return prev;
        const filtered = prev.tables.filter(
          (t) => t.name.toUpperCase() !== table.name.toUpperCase(),
        );
        return {
          ...prev,
          tables: [...filtered, table],
          rawText: `${prev.rawText}\n\n${ddl}`.trim(),
        };
      });

      if (opts?.unlockSandbox) {
        setExploreByTable((prev) => ({
          ...prev,
          [table.name]: {
            ...(prev[table.name] || {
              mode: 'grid',
              search: '',
              filters: [],
              sortDir: 'ASC',
              pageSize: 50,
              pivotRowDim: '',
              pivotColDim: '',
              pivotValCol: '',
              pivotAgg: 'SUM',
              pivotShowPct: false,
            }),
            sandboxUnlocked: true,
          },
        }));
      }

      if (opts?.switchToTable) {
        setActiveTable(table.name);
      }

      if (opts?.openDiffAgainst) {
        setDiffState({
          tableAName: table.name,
          tableBName: opts.openDiffAgainst,
          keyColA: table.primaryKeys[0] || '',
          keyColB: table.primaryKeys[0] || '',
          normalizeKey: true,
          statusFilter: 'discrepancies',
        });
        handleTabSwitch('diff');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }

      void exportDuckDbTableCsv(table.name)
        .then((csv) => {
          if (csv) {
            tableCsvsRef.current[table.name] = csv;
            setCsvVersion((v) => v + 1);
          }
        })
        .catch(() => {
          // Non-fatal
        });
    },
    [handleTabSwitch],
  );

  // Named Local Snapshots handlers
  const handleCreateSnapshot = useCallback(
    async (name: string) => {
      if (!parsedSchema || parsedSchema.tables.length === 0) return;
      const payload = buildCurrentWorkspacePayload();
      await createNamedSnapshot(name, payload);
      const updated = await listNamedSnapshots();
      setSnapshots(updated);
      toast(`Saved local snapshot "${name}".`, 'success');
    },
    [parsedSchema, buildCurrentWorkspacePayload, toast],
  );

  const handleRestoreSnapshot = useCallback(
    async (id: string) => {
      const record = await loadNamedSnapshot(id);
      if (!record) {
        toast('Snapshot not found.', 'error');
        return;
      }
      await hydratePayload(record.payload);
      toast(`Restored snapshot "${record.name}".`, 'success');
    },
    [hydratePayload, toast],
  );

  const handleRenameSnapshot = useCallback(
    async (id: string, nextName: string) => {
      await renameNamedSnapshot(id, nextName);
      const updated = await listNamedSnapshots();
      setSnapshots(updated);
      toast('Renamed snapshot.', 'info');
    },
    [toast],
  );

  const handleDeleteSnapshot = useCallback(
    async (id: string) => {
      await deleteNamedSnapshot(id);
      const updated = await listNamedSnapshots();
      setSnapshots(updated);
      toast('Deleted snapshot.', 'info');
    },
    [toast],
  );

  const handleQuickChartColumn = useCallback((tableName: string, colName: string) => {
    setActiveTable(tableName);
    setQuickChartRequest({ table: tableName, column: colName, nonce: Date.now() });
    setActiveTab('visuals');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleOpenSqlInLab = useCallback((sql: string) => {
    setInjectedSql({ sql, nonce: Date.now() });
    setActiveTab('query');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleByokChange = useCallback((patch: Partial<ByokConfig>) => {
    setByok((prev) => {
      const next = { ...prev, ...patch };
      saveByokConfig(next);
      return next;
    });
  }, []);

  const handleResetNicknames = useCallback(() => {
    const empty: UserNicknames = { tables: {}, columns: {} };
    saveUserNicknames(empty);
    setNicknames(empty);
    toast('Reset column labels.', 'success');
  }, [toast]);

  const handleRestoreTabGuides = useCallback(() => {
    toast('Workspace guides are minimized to keep the data canvas focused.', 'info');
  }, [toast]);

  const handlePersistExploreTable = useCallback(
    (tableName: string, state: PersistedTableExploreState) => {
      setExploreByTable((prev) => {
        if (JSON.stringify(prev[tableName]) === JSON.stringify(state)) return prev;
        return { ...prev, [tableName]: state };
      });
    },
    [],
  );

  const handlePersistVisualsTable = useCallback(
    (tableName: string, state: PersistedTableVisualState) => {
      setVisualsByTable((prev) => {
        if (JSON.stringify(prev[tableName]) === JSON.stringify(state)) return prev;
        return { ...prev, [tableName]: state };
      });
    },
    [],
  );

  const handlePersistDiffState = useCallback((state: PersistedDiffState) => {
    setDiffState((prev) => (JSON.stringify(prev) === JSON.stringify(state) ? prev : state));
  }, []);

  const handlePersistMixState = useCallback((state: PersistedMixState) => {
    setMixState((prev) => (JSON.stringify(prev) === JSON.stringify(state) ? prev : state));
  }, []);

  const handlePersistQueryLabState = useCallback((state: PersistedQueryLabState) => {
    setQueryLabState((prev) => (JSON.stringify(prev) === JSON.stringify(state) ? prev : state));
  }, []);

  const showWorkspace = hasLoadedData && activeTab !== 'welcome';

  return (
    <div
      className={`overflow-x-clip bg-[var(--bg)] text-[var(--fg)] flex flex-col ${
        showWorkspace ? 'min-h-dvh lg:h-dvh lg:overflow-hidden' : 'min-h-screen'
      }`}
    >
      {/* LEAN SINGLE-ROW 3-ZONE TOPBAR — Brand | Studio Tabs | Workspace Menu + Primary CTA */}
      <header className="sticky top-0 z-30 shrink-0 h-[52px] border-b border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-xs">
        <div className="h-full w-full px-3 sm:px-6 grid grid-cols-[auto_1fr_auto] items-center gap-3 sm:gap-6">
          {/* Left Zone: Brand Wordmark */}
          <div className="flex items-center min-w-0">
            <button
              type="button"
              onClick={() => handleTabSwitch('welcome')}
              className="cursor-pointer inline-flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <SchemaBriefLogo size={24} />
              <span className="text-[15px] font-bold tracking-tight text-[var(--fg)]">
                SchemaBrief
              </span>
            </button>
          </div>

          {/* Center Zone: Anchored Desktop Studio Switcher */}
          <div className="h-full flex items-center justify-center min-w-0">
            {hasLoadedData && (
              <nav
                aria-label="Workspace modes"
                className="hidden md:flex items-center h-full gap-5 lg:gap-6 overflow-x-auto no-scrollbar"
              >
                {visibleTabs.map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => handleTabSwitch(tab.id)}
                      className={`cursor-pointer relative h-full inline-flex items-center gap-1.5 text-[13px] whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? 'text-[var(--fg)] font-semibold'
                          : 'text-[var(--muted)] hover:text-[var(--fg)]'
                      }`}
                    >
                      <Icon className={`w-3.5 h-3.5 ${active ? 'text-[var(--accent-text)]' : ''}`} />
                      <span>{tab.label}</span>
                      {active && (
                        <span className="tab-indicator absolute left-0 right-0 bottom-0 h-[2px] bg-[var(--accent)]" />
                      )}
                    </button>
                  );
                })}
              </nav>
            )}
          </div>

          {/* Right Zone: Unified Workspace Menu + Single Primary CTA */}
          <div className="flex items-center justify-end gap-2 shrink-0">
            <WorkspaceMenu
              savingWorkspace={savingWorkspace}
              snapshotsCount={snapshots.length}
              themePreference={themePreference}
              onSetThemePreference={setThemePreference}
              onOpenSnapshots={() => setSnapshotsOpen(true)}
              onOpenSettings={() => setSettingsOpen(true)}
              onOpenTrust={openTrust}
            />

            <button
              type="button"
              onClick={() => openLoadModal(hasLoadedData)}
              className="cursor-pointer h-9 px-3 sm:px-3.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[12.5px] font-semibold hover:brightness-105 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {hasLoadedData ? <Plus className="w-3.5 h-3.5" /> : <Upload className="w-3.5 h-3.5" />}
              <span className="sm:hidden">{hasLoadedData ? 'Add' : 'Open'}</span>
              <span className="hidden sm:inline">
                {hasLoadedData ? 'Add File' : 'Open File'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      {hydratingWorkspace ? (
        <main className="flex-1 w-full flex items-center justify-center p-12">
          <div className="inline-flex items-center gap-2.5 text-[13.5px] text-[var(--muted)]">
            <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
            <span>Restoring local workspace from browser storage…</span>
          </div>
        </main>
      ) : !showWorkspace || !analyzedSchema ? (
        <main className="flex-1 w-full page-fade">
          <WelcomeLanding
            hasLoadedData={hasLoadedData}
            loadedSourceName={parsedSchema?.sourceName}
            loadedTableCount={tableCount}
            canRunQueries={canRunQueries}
            loadingFile={loadingFile}
            onFilesSelected={(files) => void handleFilesSelected(files, false)}
            onApplyDdl={handleApplyDdl}
            onLoadSamplePack={() => void handleLoadSamplePack()}
            onNavigateTab={handleTabSwitch}
            onClearData={() => void handleClearData()}
          />
        </main>
      ) : (
        <div className="flex-1 flex w-full min-h-0 lg:overflow-hidden relative">
          {/* Desktop Collapsible Data Catalog Rail (hidden on Query Lab which already has a Schema rail) */}
          {sidebarOpen && activeTab !== 'query' && (
            <div className="drawer-in-left hidden lg:block h-full shrink-0 overflow-hidden">
              <Suspense fallback={<div className="w-[248px] h-full border-r border-[var(--border)] bg-[var(--surface)]" />}>
                <LazyDataCatalogSidebar
                  schema={analyzedSchema}
                  activeTable={activeTable}
                  onSelectTable={(tn) => setActiveTable(tn)}
                  onAddFile={() => openLoadModal(true)}
                  onRemoveTable={(tn) => void handleRemoveTable(tn)}
                  onClose={() => setSidebarOpen(false)}
                />
              </Suspense>
            </div>
          )}

          {/* Mobile/Tablet Slide-Over Data Catalog Drawer */}
          {sidebarOpen && activeTab !== 'query' && (
            <div className="lg:hidden fixed inset-0 z-[100] flex">
              <div
                className="modal-backdrop fixed inset-0 bg-black/50 backdrop-blur-[1px]"
                onClick={() => setSidebarOpen(false)}
                aria-hidden="true"
              />
              <div className="drawer-in-left relative z-10 h-full max-w-[85vw] bg-[var(--surface)] shadow-xl flex flex-col">
                <Suspense fallback={<div className="w-[248px] h-full bg-[var(--surface)]" />}>
                  <LazyDataCatalogSidebar
                    schema={analyzedSchema}
                    activeTable={activeTable}
                    onSelectTable={(tn) => {
                      setActiveTable(tn);
                      setSidebarOpen(false);
                    }}
                    onAddFile={() => {
                      setSidebarOpen(false);
                      openLoadModal(true);
                    }}
                    onRemoveTable={(tn) => void handleRemoveTable(tn)}
                    onClose={() => setSidebarOpen(false)}
                  />
                </Suspense>
              </div>
            </div>
          )}

          {/* Full-Width Viewport-Locked Studio Canvas */}
          <main className="flex-1 min-w-0 min-h-0 w-full flex flex-col lg:overflow-hidden px-3 sm:px-5 lg:px-6 pt-2.5 pb-2.5 gap-2 page-fade">
            {/* Compact Single-Row Workspace Context Strip (hidden on Query Lab to avoid double rails) */}
            {activeTab !== 'query' && (
              <div className="shrink-0 pb-2 border-b border-[var(--border)] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSidebarOpen((v) => !v)}
                    className={`cursor-pointer inline-flex h-8 items-center gap-1.5 px-2.5 rounded-lg border text-[12px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                      sidebarOpen
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                        : 'border-[var(--border-strong)] bg-[var(--surface)] text-[var(--fg)] hover:border-[var(--accent)]'
                    }`}
                  >
                    {sidebarOpen ? (
                      <PanelLeftClose className="w-3.5 h-3.5" />
                    ) : (
                      <PanelLeftOpen className="w-3.5 h-3.5" />
                    )}
                    <span>Catalog ({tableCount})</span>
                  </button>

                  <div className="text-[12.5px] text-[var(--muted)] truncate">
                    <span className="font-medium text-[var(--fg)]">{parsedSchema?.sourceName}</span>
                    {canRunQueries && tableCount === 1 && (
                      <button
                        type="button"
                        onClick={() => openLoadModal(true)}
                        className="cursor-pointer hidden sm:inline ml-2.5 text-[12px] text-[var(--accent-text)] hover:underline"
                      >
                        + Add 2nd file for Diff &amp; Merge
                      </button>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleClearData()}
                  aria-label="Clear active workspace"
                  className="cursor-pointer inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[12px] font-medium text-[var(--muted)] hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/5 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Clear workspace</span>
                </button>
              </div>
            )}

            {/* Active Studio Workspace View (code-split per tab, fills remaining viewport height) */}
            <div key={activeTab} className="panel-enter flex-1 min-h-0 flex flex-col lg:overflow-hidden">
              <Suspense
                fallback={
                  <div className="flex-1 min-h-[300px] flex items-center justify-center">
                    <div className="inline-flex items-center gap-2 text-[13px] text-[var(--muted)]">
                      <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
                      <span>Loading studio module…</span>
                    </div>
                  </div>
                }
              >
                {activeTab === 'explore' && canRunQueries && (
                  <StudioErrorBoundary studioName="Explore Studio" resetKey={activeTable}>
                    <LazyExploreView
                      schema={analyzedSchema}
                      activeTable={activeTable}
                      persistedByTable={exploreByTable}
                      onPersistTableState={handlePersistExploreTable}
                      onSelectTable={setActiveTable}
                      onTableMutated={handleTableMutated}
                      onDerivedTableCreated={handleDerivedTableCreated}
                      onQuickChartColumn={handleQuickChartColumn}
                      onToast={toast}
                    />
                  </StudioErrorBoundary>
                )}

                {activeTab === 'visuals' && canRunQueries && (
                  <StudioErrorBoundary studioName="Visuals Studio" resetKey={activeTable}>
                    <LazyVisualsStudioView
                      schema={analyzedSchema}
                      activeTable={activeTable}
                      persistedByTable={visualsByTable}
                      onPersistTableState={handlePersistVisualsTable}
                      onSelectTable={setActiveTable}
                      quickChartRequest={quickChartRequest}
                      onToast={toast}
                    />
                  </StudioErrorBoundary>
                )}

                {activeTab === 'diff' && canRunQueries && (
                  <StudioErrorBoundary studioName="Compare Diff Studio" resetKey={activeTab}>
                    <LazyCompareDiffView
                      schema={analyzedSchema}
                      persistedState={diffState}
                      onPersistState={handlePersistDiffState}
                      onAddFile={() => openLoadModal(true)}
                      onToast={toast}
                    />
                  </StudioErrorBoundary>
                )}

                {activeTab === 'mix' && (
                  <StudioErrorBoundary studioName="Mix & Match Studio" resetKey={activeTab}>
                    <LazyMixMatchView
                      schema={analyzedSchema}
                      dark={dark}
                      canRunQueries={canRunQueries}
                      persistedState={mixState}
                      onPersistState={handlePersistMixState}
                      onAddFile={() => openLoadModal(true)}
                      onBlendedTableCreated={handleBlendedTableCreated}
                      onOpenSqlInLab={handleOpenSqlInLab}
                      onExploreTable={(tableName) => {
                        setActiveTable(tableName);
                        handleTabSwitch('explore');
                      }}
                      onChartTable={(tableName) => {
                        setActiveTable(tableName);
                        handleTabSwitch('visuals');
                      }}
                      onDiffTable={(tableName) => {
                        setActiveTable(tableName);
                        handleTabSwitch('diff');
                      }}
                      onToast={toast}
                    />
                  </StudioErrorBoundary>
                )}

                {activeTab === 'query' && (
                  <StudioErrorBoundary studioName="Query Lab Studio" resetKey={activeTable}>
                    <LazyQueryLabView
                      schema={analyzedSchema}
                      activeTable={activeTable}
                      dialect={dialect}
                      canRunQueries={canRunQueries}
                      byok={byok}
                      injectedSql={injectedSql}
                      persistedState={queryLabState}
                      onPersistState={handlePersistQueryLabState}
                      onDialectChange={setDialect}
                      onOpenSettings={() => setSettingsOpen(true)}
                      onToast={toast}
                    />
                  </StudioErrorBoundary>
                )}
              </Suspense>
            </div>
          </main>
        </div>
      )}

      {/* Restrained Editorial Footer (full trust links on landing; slim status strip in workspace) */}
      <AppFooter
        compactMode={showWorkspace}
        tableCount={tableCount}
        activeTableName={activeTable || parsedSchema?.sourceName}
        onOpenTrust={openTrust}
      />

      {/* Mobile Bottom Navigation (<768px) */}
      {hasLoadedData && visibleTabs.length > 0 && (
        <nav
          aria-label="Mobile workspace navigation"
          className="md:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-md pb-safe"
        >
          <div
            className="grid h-[58px]"
            style={{ gridTemplateColumns: `repeat(${visibleTabs.length}, minmax(0, 1fr))` }}
          >
            {visibleTabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleTabSwitch(tab.id)}
                  className={`cursor-pointer flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors ${
                    active ? 'text-[var(--accent-text)] font-semibold' : 'text-[var(--muted)]'
                  }`}
                >
                  <Icon className="w-[18px] h-[18px]" />
                  <span className="text-[10.5px] leading-none tracking-tight">
                    {tab.mobileLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Multi-File / Excel Sheet Picker / DDL Modal */}
      {loadModalOpen && (
        <Suspense fallback={null}>
          <LazyLoadDataModal
            open={loadModalOpen}
            onClose={() => {
              setLoadModalOpen(false);
              setPendingExcel(null);
            }}
            ddlText={ddlText}
            dialect={dialect}
            loadingFile={loadingFile}
            initialAppendMode={loadModalAppendMode}
            hasExistingTables={hasLoadedData}
            pendingExcel={pendingExcel}
            onConfirmExcelSheets={(sheets, append) => void handleConfirmExcelSheets(sheets, append)}
            onCancelExcel={() => setPendingExcel(null)}
            onFilesSelected={(files, append) => void handleFilesSelected(files, append)}
            onApplyDdl={handleApplyDdl}
            onLoadDemo={() => void handleLoadSamplePack()}
          />
        </Suspense>
      )}

      {/* Local Auto-Save, Named Snapshots & Wipe Cache Modal */}
      {snapshotsOpen && (
        <Suspense fallback={null}>
          <LazyLocalSnapshotsPopover
            open={snapshotsOpen}
            onClose={() => setSnapshotsOpen(false)}
            hasWorkspace={hasLoadedData}
            autoSaveBytes={autoSaveBytes}
            lastSavedAt={lastSavedAt}
            saving={savingWorkspace}
            snapshots={snapshots}
            onCreateSnapshot={handleCreateSnapshot}
            onRestoreSnapshot={handleRestoreSnapshot}
            onRenameSnapshot={handleRenameSnapshot}
            onDeleteSnapshot={handleDeleteSnapshot}
            onWipeAllLocalData={handleWipeAllLocalData}
          />
        </Suspense>
      )}

      {/* Settings Slide-Over Drawer */}
      {settingsOpen && (
        <Suspense fallback={null}>
          <LazySettingsDrawer
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            dialect={dialect}
            onDialectChange={setDialect}
            byok={byok}
            onByokChange={handleByokChange}
            ddlText={ddlText}
            onResetNicknames={handleResetNicknames}
            onRestoreTabGuides={handleRestoreTabGuides}
            onOpenSnapshots={() => setSnapshotsOpen(true)}
          />
        </Suspense>
      )}
      {/* Trust, Privacy, Analytics Opt-Out, Docs, Changelog & Support Modal */}
      <TrustCenterModal
        open={trustModal.open}
        initialTab={trustModal.tab}
        onClose={() => setTrustModal((prev) => ({ ...prev, open: false }))}
        onToast={toast}
      />
    </div>
  );
}
