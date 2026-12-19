import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  ChevronDown,
  ClipboardCopy,
  Code2,
  Copy,
  Download,
  Expand,
  FileCode2,
  FileSpreadsheet,
  Filter,
  GripHorizontal,
  GripVertical,
  Image as ImageIcon,
  Loader2,
  MoreHorizontal,
  Plus,
  Printer,
  RotateCcw,
  SlidersHorizontal,
  Table2,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import type {
  PersistedGlobalFilter,
  PersistedTableVisualState,
  PersistedVisualCardSpec,
} from '../../engine/localWorkspaceStore.ts';
import type { AggOp, AnalyzedSchema, ChartKind, ChartPayload } from '../../engine/types.ts';
import {
  copyVisualCardPngToClipboard,
  exportVisualCardPng,
  exportVisualCardSvg,
  exportWholeDashboardHtml,
  exportWholeDashboardPng,
  printWholeDashboardReport,
  type DashboardExportItem,
  type DashboardExportKpi,
} from '../../engine/visualExportEngine.ts';
import {
  computeFilteredKpis,
  exportRowsToCsvFile,
  exportRowsToXlsxFile,
  fetchDistinctColumnValues,
  formatCompactMetric,
  profileTableExact,
  runCrossFilteredChart,
  type CrossFilterPredicate,
  type ExactColumnProfile,
  type ExactTableProfile,
} from '../../engine/workbenchEngine.ts';
import { AddVisualModal } from './AddVisualModal.tsx';
import { StudioChartCard } from './StudioChartCard.tsx';

interface VisualsStudioViewProps {
  schema: AnalyzedSchema;
  activeTable: string;
  persistedByTable?: Record<string, PersistedTableVisualState>;
  onPersistTableState?: (tableName: string, state: PersistedTableVisualState) => void;
  onSelectTable: (tableName: string) => void;
  quickChartRequest: { table: string; column: string; nonce: number } | null;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

interface KpiSummary {
  totalRows: number;
  filteredRows: number;
  primaryColName: string;
  primaryLabel: string;
  primaryTotal: number | null;
  primaryAvg: number | null;
  primaryMin: number | null;
  primaryMax: number | null;
  isCurrency: boolean;
  isPercent: boolean;
}

interface CardUiFlags {
  viewMode: 'chart' | 'table';
  showAvgLine: boolean;
  showSql: boolean;
  expanded: boolean;
}

const DEFAULT_CARD_UI: CardUiFlags = {
  viewMode: 'chart',
  showAvgLine: false,
  showSql: false,
  expanded: false,
};

const CHART_KINDS: ReadonlyArray<{ id: ChartKind; label: string }> = [
  { id: 'bar', label: 'Bar' },
  { id: 'horizontal-bar', label: 'H-Bar' },
  { id: 'line', label: 'Line' },
  { id: 'area', label: 'Area' },
  { id: 'pie', label: 'Donut' },
  { id: 'scatter', label: 'Scatter' },
];

const AGG_OPS: ReadonlyArray<{ id: AggOp; label: string }> = [
  { id: 'SUM', label: 'Sum' },
  { id: 'AVG', label: 'Average' },
  { id: 'COUNT', label: 'Count' },
  { id: 'MAX', label: 'Max' },
  { id: 'MIN', label: 'Min' },
];

const SCOPE_PRESETS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0, label: 'All' },
  { value: 10, label: 'Top 10' },
  { value: 25, label: 'Top 25' },
  { value: 50, label: 'Top 50' },
];

const SPAN_STEPS: ReadonlyArray<4 | 6 | 8 | 12> = [4, 6, 8, 12];

function isGoodCategoricalDim(c: ExactColumnProfile, rowCount: number): boolean {
  if (c.isNumeric || c.isDate || c.unit === 'id') return false;
  if (/(?:^|_)(id|code|uuid|sku|email)(?:$|_)/i.test(c.name)) return false;
  return (
    c.distinctCount >= 2 &&
    c.distinctCount <= Math.min(30, Math.max(8, Math.floor(rowCount * 0.65)))
  );
}

function buildSmartInitialSpecs(profile: ExactTableProfile): PersistedVisualCardSpec[] {
  const numCols = profile.columns.filter((c) => c.isNumeric && c.unit !== 'id');
  const goodDims = profile.columns.filter((c) => isGoodCategoricalDim(c, profile.rowCount));
  const fallbackDims = profile.columns.filter((c) => !c.isNumeric && !c.isDate);
  const dims = goodDims.length > 0 ? goodDims : fallbackDims;

  const pm = profile.primaryMeasure || numCols[0];
  const pd = profile.primaryDate;
  const d1 =
    (profile.primaryDimension && isGoodCategoricalDim(profile.primaryDimension, profile.rowCount)
      ? profile.primaryDimension
      : dims[0]) || profile.columns[0];
  const d2 = dims.find((d) => d.name !== d1?.name);
  const d3 = dims.find((d) => d.name !== d1?.name && d.name !== d2?.name);

  const defaultAgg: AggOp = pm ? (pm.isPercent ? 'AVG' : 'SUM') : 'COUNT';
  const yCol = pm?.name || '';
  const specs: PersistedVisualCardSpec[] = [];

  if (d1) {
    specs.push({
      id: `v-${profile.tableName}-1`,
      chartKind: d1.distinctCount > 8 ? 'horizontal-bar' : 'bar',
      xColumn: d1.name,
      yColumn: yCol,
      agg: defaultAgg,
      groupByColumn: '',
      sortBy: 'value-desc',
      limit: d1.distinctCount <= 25 ? 0 : 25,
      colSpan: 6,
      heightPx: 300,
    });
  }

  if (pd) {
    specs.push({
      id: `v-${profile.tableName}-2`,
      chartKind: 'area',
      xColumn: pd.name,
      yColumn: yCol,
      agg: defaultAgg,
      groupByColumn: '',
      sortBy: 'label-asc',
      limit: 0,
      colSpan: 6,
      heightPx: 300,
    });
  } else if (d2) {
    specs.push({
      id: `v-${profile.tableName}-2`,
      chartKind: d2.distinctCount <= 7 ? 'pie' : 'bar',
      xColumn: d2.name,
      yColumn: yCol,
      agg: defaultAgg,
      groupByColumn: '',
      sortBy: 'value-desc',
      limit: d2.distinctCount <= 25 ? 0 : 25,
      colSpan: 6,
      heightPx: 300,
    });
  }

  if (pd && d2 && d2.distinctCount <= 8) {
    specs.push({
      id: `v-${profile.tableName}-3`,
      chartKind: 'pie',
      xColumn: d2.name,
      yColumn: yCol,
      agg: defaultAgg,
      groupByColumn: '',
      sortBy: 'value-desc',
      limit: 0,
      colSpan: d3 ? 6 : 12,
      heightPx: 300,
    });
  }

  if (d3) {
    specs.push({
      id: `v-${profile.tableName}-4`,
      chartKind: 'horizontal-bar',
      xColumn: d3.name,
      yColumn: yCol,
      agg: defaultAgg,
      groupByColumn: '',
      sortBy: 'value-desc',
      limit: d3.distinctCount <= 25 ? 0 : 25,
      colSpan: 6,
      heightPx: 300,
    });
  }

  return specs;
}

function colSpanClass(span: 4 | 6 | 8 | 12 | undefined): string {
  switch (span) {
    case 4:
      return 'lg:col-span-4';
    case 8:
      return 'lg:col-span-8';
    case 12:
      return 'lg:col-span-12';
    default:
      return 'lg:col-span-6';
  }
}

export function VisualsStudioView({
  schema,
  activeTable,
  persistedByTable,
  onPersistTableState,
  onSelectTable,
  quickChartRequest,
  onToast,
}: VisualsStudioViewProps) {
  const [profile, setProfile] = useState<ExactTableProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);

  // Per-table persisted dashboard specs, global filters, cross-filters & KPI measure
  const [cardsByTable, setCardsByTable] = useState<Record<string, PersistedVisualCardSpec[]>>(() => {
    const init: Record<string, PersistedVisualCardSpec[]> = {};
    if (persistedByTable) {
      for (const [tbl, st] of Object.entries(persistedByTable)) {
        if (st.cards && st.cards.length > 0) init[tbl] = st.cards;
      }
    }
    return init;
  });
  const [globalFiltersByTable, setGlobalFiltersByTable] = useState<
    Record<string, PersistedGlobalFilter[]>
  >(() => {
    const init: Record<string, PersistedGlobalFilter[]> = {};
    if (persistedByTable) {
      for (const [tbl, st] of Object.entries(persistedByTable)) {
        init[tbl] = st.globalFilters || [];
      }
    }
    return init;
  });
  const [crossFiltersByTable, setCrossFiltersByTable] = useState<
    Record<string, CrossFilterPredicate[]>
  >(() => {
    const init: Record<string, CrossFilterPredicate[]> = {};
    if (persistedByTable) {
      for (const [tbl, st] of Object.entries(persistedByTable)) {
        init[tbl] = st.crossFilters || [];
      }
    }
    return init;
  });
  const [kpiMeasureByTable, setKpiMeasureByTable] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    if (persistedByTable) {
      for (const [tbl, st] of Object.entries(persistedByTable)) {
        if (st.kpiMeasureCol) init[tbl] = st.kpiMeasureCol;
      }
    }
    return init;
  });

  // Live computed chart payloads + KPIs
  const [chartsById, setChartsById] = useState<Record<string, ChartPayload>>({});
  const [loadingIds, setLoadingIds] = useState<Record<string, boolean>>({});
  const [kpi, setKpi] = useState<KpiSummary | null>(null);

  // Per-card transient UI flags (chart/table toggle, avg line, SQL drawer, fullscreen)
  const [cardUiById, setCardUiById] = useState<Record<string, CardUiFlags>>({});
  const cardChartBoxRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Global filter dropdown cache
  const [distinctValuesCache, setDistinctValuesCache] = useState<Record<string, string[]>>({});
  const [addFilterCol, setAddFilterCol] = useState('');
  const [addFilterVal, setAddFilterVal] = useState('');

  // UI state: create visual modal, dashboard export menu, card editor drawer, overflow menu, drag-and-drop & resize
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportingDashboard, setExportingDashboard] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [resizingBadge, setResizingBadge] = useState<{ id: string; text: string } | null>(null);

  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const lastQuickNonceRef = useRef<number>(0);
  const lastPersistedVisualsRef = useRef<string>('');

  const getCardUi = (id: string): CardUiFlags => cardUiById[id] || DEFAULT_CARD_UI;
  const patchCardUi = (id: string, patch: Partial<CardUiFlags>) => {
    setCardUiById((prev) => ({
      ...prev,
      [id]: { ...(prev[id] || DEFAULT_CARD_UI), ...patch },
    }));
  };

  // Close overflow menus on outside click
  useEffect(() => {
    if (!menuId && !exportMenuOpen) return;
    const handleDocClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (menuId && !target?.closest('[data-visual-menu-root]')) {
        setMenuId(null);
      }
      if (exportMenuOpen && !target?.closest('[data-dashboard-export-root]')) {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleDocClick);
    return () => document.removeEventListener('mousedown', handleDocClick);
  }, [menuId, exportMenuOpen]);

  const currentAnalyzedTable = useMemo(
    () => schema.tables.find((t) => t.name === activeTable),
    [schema.tables, activeTable],
  );

  // Sync if a snapshot restore replaces persistedByTable externally
  useEffect(() => {
    if (!persistedByTable) return;
    const saved = persistedByTable[activeTable];
    if (!saved) return;
    setCardsByTable((prev) =>
      prev[activeTable] && prev[activeTable].length > 0 ? prev : { ...prev, [activeTable]: saved.cards },
    );
    setGlobalFiltersByTable((prev) =>
      prev[activeTable] ? prev : { ...prev, [activeTable]: saved.globalFilters || [] },
    );
    setCrossFiltersByTable((prev) =>
      prev[activeTable] ? prev : { ...prev, [activeTable]: saved.crossFilters || [] },
    );
    if (saved.kpiMeasureCol) {
      setKpiMeasureByTable((prev) =>
        prev[activeTable] ? prev : { ...prev, [activeTable]: saved.kpiMeasureCol },
      );
    }
  }, [persistedByTable, activeTable]);

  // 1. Load exact DuckDB table profile & seed smart default cards only if none exist yet
  useEffect(() => {
    if (!activeTable) return;
    let cancelled = false;
    setLoadingProfile(true);
    setEditingId(null);
    setMenuId(null);

    void profileTableExact(activeTable, currentAnalyzedTable)
      .then((p) => {
        if (cancelled) return;
        setProfile(p);

        const colSet = new Set(p.columns.map((c) => c.name));
        setCardsByTable((prev) => {
          const existing = prev[activeTable];
          if (existing && existing.length > 0) {
            const valid = existing.filter((s) => colSet.has(s.xColumn));
            if (valid.length > 0) return prev;
          }
          return { ...prev, [activeTable]: buildSmartInitialSpecs(p) };
        });

        setKpiMeasureByTable((prev) => {
          if (prev[activeTable] && colSet.has(prev[activeTable])) return prev;
          return { ...prev, [activeTable]: p.primaryMeasure?.name || '' };
        });

        const firstDim =
          p.columns.find((c) => isGoodCategoricalDim(c, p.rowCount)) ||
          p.columns.find((c) => !c.isNumeric && !c.isDate) ||
          p.columns[0];
        if (firstDim) {
          setAddFilterCol(firstDim.name);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          onToast(err instanceof Error ? err.message : 'Unable to profile table.', 'error');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingProfile(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeTable, currentAnalyzedTable, onToast]);

  const activeSpecs = useMemo(() => cardsByTable[activeTable] || [], [cardsByTable, activeTable]);
  const activeGlobalFilters = useMemo(
    () => globalFiltersByTable[activeTable] || [],
    [globalFiltersByTable, activeTable],
  );
  const activeCrossFilters = useMemo(
    () => crossFiltersByTable[activeTable] || [],
    [crossFiltersByTable, activeTable],
  );
  const kpiMeasureCol = kpiMeasureByTable[activeTable] || '';

  // Combined filter predicates (Global Filter Bar + Click Cross-Filters)
  const combinedFilters = useMemo<CrossFilterPredicate[]>(() => {
    const map = new Map<string, CrossFilterPredicate>();
    for (const gf of activeGlobalFilters) {
      if (gf.column && gf.value) {
        map.set(`${gf.column}::${gf.value}`, { column: gf.column, value: gf.value });
      }
    }
    for (const cf of activeCrossFilters) {
      map.set(`${cf.column}::${cf.value}`, cf);
    }
    return Array.from(map.values());
  }, [activeGlobalFilters, activeCrossFilters]);

  // Persist visual state up to workspace store whenever user mutates layout, charts, or filters
  useEffect(() => {
    if (!activeTable || !onPersistTableState || activeSpecs.length === 0) return;
    const nextState: PersistedTableVisualState = {
      cards: activeSpecs,
      globalFilters: activeGlobalFilters,
      crossFilters: activeCrossFilters,
      kpiMeasureCol,
    };
    const serialized = JSON.stringify({ activeTable, nextState });
    if (serialized === lastPersistedVisualsRef.current) return;
    lastPersistedVisualsRef.current = serialized;
    onPersistTableState(activeTable, nextState);
  }, [
    activeTable,
    activeSpecs,
    activeGlobalFilters,
    activeCrossFilters,
    kpiMeasureCol,
    onPersistTableState,
  ]);

  // Fetch distinct values for selected global filter column
  useEffect(() => {
    if (!activeTable || !addFilterCol) return;
    const cacheKey = `${activeTable}::${addFilterCol}`;
    if (distinctValuesCache[cacheKey]) return;
    let cancelled = false;
    void fetchDistinctColumnValues(activeTable, addFilterCol, 100).then((vals) => {
      if (!cancelled) {
        setDistinctValuesCache((prev) => ({ ...prev, [cacheKey]: vals }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeTable, addFilterCol, distinctValuesCache]);

  const updateSpecsForActiveTable = useCallback(
    (updater: (prev: PersistedVisualCardSpec[]) => PersistedVisualCardSpec[]) => {
      setCardsByTable((prev) => ({
        ...prev,
        [activeTable]: updater(prev[activeTable] || []),
      }));
    },
    [activeTable],
  );

  // Handle "Chart this column" shortcut from Explore histograms
  useEffect(() => {
    if (
      !quickChartRequest ||
      !profile ||
      quickChartRequest.table !== profile.tableName ||
      quickChartRequest.nonce === lastQuickNonceRef.current
    ) {
      return;
    }
    lastQuickNonceRef.current = quickChartRequest.nonce;

    const targetCol = profile.columns.find((c) => c.name === quickChartRequest.column);
    if (!targetCol) return;

    const id = `v-quick-${Date.now()}`;
    const newSpec: PersistedVisualCardSpec = targetCol.isNumeric
      ? {
          id,
          chartKind: 'bar',
          xColumn: profile.primaryDimension?.name || profile.columns[0].name,
          yColumn: targetCol.name,
          agg: targetCol.isPercent ? 'AVG' : 'SUM',
          groupByColumn: '',
          sortBy: 'value-desc',
          limit: 0,
          colSpan: 6,
          heightPx: 300,
        }
      : {
          id,
          chartKind: targetCol.isDate ? 'area' : targetCol.distinctCount <= 6 ? 'pie' : 'bar',
          xColumn: targetCol.name,
          yColumn: profile.primaryMeasure?.name || '',
          agg: profile.primaryMeasure ? (profile.primaryMeasure.isPercent ? 'AVG' : 'SUM') : 'COUNT',
          groupByColumn: '',
          sortBy: targetCol.isDate ? 'label-asc' : 'value-desc',
          limit: targetCol.distinctCount <= 25 ? 0 : 25,
          colSpan: 6,
          heightPx: 300,
        };

    updateSpecsForActiveTable((prev) => [newSpec, ...prev]);
    setEditingId(id);
  }, [quickChartRequest, profile, updateSpecsForActiveTable]);

  // 2. Recompute KPIs whenever profile, measure, or combined filters change
  useEffect(() => {
    if (!profile) return;
    let cancelled = false;
    void computeFilteredKpis(profile, combinedFilters, kpiMeasureCol || undefined)
      .then((res) => {
        if (!cancelled) setKpi(res);
      })
      .catch(() => {
        // Ignore transient query errors
      });
    return () => {
      cancelled = true;
    };
  }, [profile, combinedFilters, kpiMeasureCol]);

  // 3. Recompute all active charts in parallel via DuckDB-Wasm
  useEffect(() => {
    if (!profile || activeSpecs.length === 0) return;
    let cancelled = false;

    const loadingMap: Record<string, boolean> = {};
    for (const s of activeSpecs) loadingMap[s.id] = true;
    setLoadingIds((prev) => ({ ...prev, ...loadingMap }));

    void Promise.all(
      activeSpecs.map(async (spec) => {
        try {
          const payload = await runCrossFilteredChart({
            profile,
            chartKind: spec.chartKind,
            xColumn: spec.xColumn,
            yColumn: spec.yColumn,
            agg: spec.agg,
            groupByColumn: spec.groupByColumn || undefined,
            sortBy: spec.sortBy,
            limit: spec.limit,
            title: spec.title,
            crossFilters: combinedFilters,
          });
          return { id: spec.id, payload };
        } catch {
          return { id: spec.id, payload: null };
        }
      }),
    ).then((results) => {
      if (cancelled) return;
      setChartsById((prev) => {
        const next = { ...prev };
        for (const r of results) {
          if (r.payload) next[r.id] = r.payload;
        }
        return next;
      });
      setLoadingIds((prev) => {
        const next = { ...prev };
        for (const s of activeSpecs) next[s.id] = false;
        return next;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [profile, activeSpecs, combinedFilters]);

  const toggleCrossFilter = (column: string, value: string) => {
    setCrossFiltersByTable((prev) => {
      const list = prev[activeTable] || [];
      const exists = list.some((f) => f.column === column && f.value === value);
      const next = exists
        ? list.filter((f) => !(f.column === column && f.value === value))
        : [...list.filter((f) => f.column !== column), { column, value }];
      return { ...prev, [activeTable]: next };
    });
  };

  const handleAddGlobalFilter = (column: string, value: string) => {
    if (!column || !value) return;
    setGlobalFiltersByTable((prev) => {
      const list = prev[activeTable] || [];
      const filtered = list.filter((f) => f.column !== column);
      return {
        ...prev,
        [activeTable]: [...filtered, { id: `gf-${Date.now()}`, column, value }],
      };
    });
    setAddFilterVal('');
  };

  const handleRemoveGlobalFilter = (id: string) => {
    setGlobalFiltersByTable((prev) => ({
      ...prev,
      [activeTable]: (prev[activeTable] || []).filter((f) => f.id !== id),
    }));
  };

  const handleClearAllFilters = () => {
    setGlobalFiltersByTable((prev) => ({ ...prev, [activeTable]: [] }));
    setCrossFiltersByTable((prev) => ({ ...prev, [activeTable]: [] }));
  };

  const updateSpec = (id: string, patch: Partial<PersistedVisualCardSpec>) => {
    updateSpecsForActiveTable((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const duplicateSpec = (spec: PersistedVisualCardSpec) => {
    const copyId = `v-copy-${Date.now()}`;
    const copy: PersistedVisualCardSpec = {
      ...spec,
      id: copyId,
      title: spec.title ? `${spec.title} (Copy)` : undefined,
    };
    updateSpecsForActiveTable((prev) => {
      const idx = prev.findIndex((s) => s.id === spec.id);
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
    setMenuId(null);
    onToast('Duplicated visual card.', 'success');
  };

  const removeSpec = (id: string) => {
    updateSpecsForActiveTable((prev) => prev.filter((s) => s.id !== id));
    if (editingId === id) setEditingId(null);
    setMenuId(null);
  };

  // Add configured visual from the Create Visual popup
  const handleConfirmAddVisual = (spec: PersistedVisualCardSpec) => {
    updateSpecsForActiveTable((prev) => [spec, ...prev]);
    onToast('Added visual to dashboard.', 'success');
  };

  const activeFilterSummary = useMemo(() => {
    if (combinedFilters.length === 0) return '';
    return combinedFilters.map((f) => `${f.column} = ${f.value}`).join(', ');
  }, [combinedFilters]);

  const buildDashboardExportPayload = (): {
    tableName: string;
    filterSummary?: string;
    kpis: DashboardExportKpi[];
    items: DashboardExportItem[];
  } => {
    const exportKpis: DashboardExportKpi[] = kpi
      ? [
          {
            label: combinedFilters.length > 0 ? 'Filtered Rows' : 'Total Rows',
            value: kpi.filteredRows.toLocaleString(),
            sublabel:
              combinedFilters.length > 0
                ? `${Math.round((kpi.filteredRows / Math.max(1, kpi.totalRows)) * 100)}% of ${kpi.totalRows.toLocaleString()} rows`
                : `${profile?.columns.length || 0} columns · ${activeTable}`,
          },
          {
            label: kpi.isPercent ? `Average ${kpi.primaryLabel}` : `Total ${kpi.primaryLabel}`,
            value: formatCompactMetric(kpi.isPercent ? kpi.primaryAvg : kpi.primaryTotal, {
              isCurrency: kpi.isCurrency,
              isPercent: kpi.isPercent,
            }),
            sublabel: kpi.primaryColName || 'row_count',
          },
          {
            label: `Average ${kpi.primaryLabel}`,
            value: formatCompactMetric(kpi.primaryAvg, {
              isCurrency: kpi.isCurrency,
              isPercent: kpi.isPercent,
            }),
            sublabel: 'per row average',
          },
          {
            label: 'Min – Max Range',
            value:
              kpi.primaryMin !== null && kpi.primaryMax !== null
                ? `${formatCompactMetric(kpi.primaryMin, { isCurrency: kpi.isCurrency, isPercent: kpi.isPercent })} – ${formatCompactMetric(kpi.primaryMax, { isCurrency: kpi.isCurrency, isPercent: kpi.isPercent })}`
                : '—',
            sublabel: kpi.primaryColName ? `${kpi.primaryColName} spread` : 'No numeric measure',
          },
        ]
      : [];

    const exportItems: DashboardExportItem[] = activeSpecs
      .map((spec) => {
        const payload = chartsById[spec.id];
        if (!payload) return null;
        return {
          id: spec.id,
          title: payload.title,
          subtitle: payload.subtitle,
          colSpan: spec.colSpan || 6,
          containerEl: cardChartBoxRefs.current[spec.id] || null,
          payload,
        };
      })
      .filter((x): x is DashboardExportItem => Boolean(x));

    return {
      tableName: activeTable,
      filterSummary: activeFilterSummary || undefined,
      kpis: exportKpis,
      items: exportItems,
    };
  };

  const handleExportDashboardPng = async () => {
    setExportMenuOpen(false);
    setExportingDashboard(true);
    try {
      const ok = await exportWholeDashboardPng(buildDashboardExportPayload());
      if (ok) onToast('Exported full dashboard as Hi-DPI PNG.', 'success');
      else onToast('Unable to export dashboard PNG.', 'error');
    } catch {
      onToast('Unable to export dashboard PNG.', 'error');
    } finally {
      setExportingDashboard(false);
    }
  };

  const handleExportDashboardHtml = () => {
    setExportMenuOpen(false);
    exportWholeDashboardHtml(buildDashboardExportPayload());
    onToast('Exported standalone presentation HTML report.', 'success');
  };

  const handlePrintDashboardPdf = () => {
    setExportMenuOpen(false);
    const ok = printWholeDashboardReport(buildDashboardExportPayload());
    if (!ok) onToast('Unable to open print preview.', 'error');
  };

  // Drag-and-drop card reordering
  const handleDropOnCard = (targetId: string) => {
    if (!draggedId || draggedId === targetId) {
      setDraggedId(null);
      setDragOverId(null);
      return;
    }
    updateSpecsForActiveTable((prev) => {
      const fromIdx = prev.findIndex((s) => s.id === draggedId);
      const toIdx = prev.findIndex((s) => s.id === targetId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
    setDraggedId(null);
    setDragOverId(null);
  };

  // Smooth interactive right-edge width resize (snaps cleanly to 4 / 6 / 8 / 12 columns)
  const startWidthResize = (e: React.PointerEvent, spec: PersistedVisualCardSpec) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startSpan: 4 | 6 | 8 | 12 = spec.colSpan || 6;
    const gridW = gridContainerRef.current?.clientWidth || 1200;
    const startPx = (startSpan / 12) * gridW;

    const onMove = (ev: PointerEvent) => {
      const targetPx = Math.max(260, startPx + (ev.clientX - startX));
      const rawCols = (targetPx / gridW) * 12;
      let nearest: 4 | 6 | 8 | 12 = 6;
      let bestDist = Infinity;
      for (const candidate of SPAN_STEPS) {
        const d = Math.abs(candidate - rawCols);
        if (d < bestDist) {
          bestDist = d;
          nearest = candidate;
        }
      }
      updateSpec(spec.id, { colSpan: nearest });
      const label =
        nearest === 4
          ? '1/3 width'
          : nearest === 6
            ? '1/2 width'
            : nearest === 8
              ? '2/3 width'
              : 'Full width';
      setResizingBadge({ id: spec.id, text: label });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setResizingBadge(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Smooth interactive bottom-edge height resize (240px – 640px)
  const startHeightResize = (e: React.PointerEvent, spec: PersistedVisualCardSpec) => {
    e.preventDefault();
    e.stopPropagation();
    const startY = e.clientY;
    const startH = spec.heightPx || 300;

    const onMove = (ev: PointerEvent) => {
      const nextH = Math.round(Math.max(240, Math.min(640, startH + (ev.clientY - startY))) / 10) * 10;
      updateSpec(spec.id, { heightPx: nextH });
      setResizingBadge({ id: spec.id, text: `${nextH}px height` });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setResizingBadge(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const numericCols = useMemo(
    () => (profile?.columns || []).filter((c) => c.isNumeric && c.unit !== 'id'),
    [profile],
  );
  const filterableCols = useMemo(
    () =>
      (profile?.columns || []).filter(
        (c) => !c.isNumeric && c.distinctCount >= 2 && c.distinctCount <= 100,
      ),
    [profile],
  );
  const groupableCols = useMemo(
    () =>
      (profile?.columns || []).filter(
        (c) => !c.isNumeric && !c.isDate && c.unit !== 'id' && c.distinctCount >= 2 && c.distinctCount <= 15,
      ),
    [profile],
  );

  const filterColValues = distinctValuesCache[`${activeTable}::${addFilterCol}`] || [];

  return (
    <div className="lg:h-full lg:min-h-0 flex flex-col gap-3 lg:overflow-hidden">
      {/* Unified Docked Toolbar + Filter Strip */}
      <div className="shrink-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          {(schema.tables.length > 1 || numericCols.length > 1) && (
            <div className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-2 w-full sm:w-auto">
            {schema.tables.length > 1 && (
              <select
                aria-label="Active table for visuals"
                value={activeTable}
                onChange={(e) => onSelectTable(e.target.value)}
                className="w-full sm:w-auto min-w-0 h-9 px-2.5 sm:px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] text-[12.5px] sm:text-[13px] font-mono font-semibold text-[var(--fg)] focus:border-[var(--accent)] focus:outline-none truncate"
              >
                {schema.tables.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name} ({(t.rowCountHint ?? 0).toLocaleString()} rows)
                  </option>
                ))}
              </select>
            )}

            {numericCols.length > 1 && (
              <div className="flex items-center gap-1.5 text-[12px] text-[var(--muted)] min-w-0">
                <span className="hidden sm:inline shrink-0">KPI metric</span>
                <select
                  aria-label="KPI metric column"
                  value={kpiMeasureCol}
                  onChange={(e) =>
                    setKpiMeasureByTable((prev) => ({ ...prev, [activeTable]: e.target.value }))
                  }
                  className="w-full sm:w-auto min-w-0 h-9 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[12.5px] font-medium text-[var(--fg)] focus:border-[var(--accent)] focus:outline-none truncate"
                >
                  {numericCols.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.displayLabel}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
          {/* Primary Add Visual Button (left & prominent on mobile, right on desktop) */}
          <button
            type="button"
            disabled={!profile}
            onClick={() => setAddModalOpen(true)}
            className="order-1 sm:order-3 flex-1 sm:flex-none justify-center cursor-pointer h-9 px-3.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[12.5px] font-semibold hover:brightness-105 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap shadow-xs"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>Add Visual</span>
          </button>

          {/* Export Whole Dashboard Menu */}
          {profile && activeSpecs.length > 0 && (
            <div className="order-2 sm:order-1 relative shrink-0" data-dashboard-export-root>
              <button
                type="button"
                disabled={exportingDashboard}
                onClick={() => setExportMenuOpen((v) => !v)}
                className="cursor-pointer h-9 px-2.5 sm:px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] text-[12.5px] font-medium text-[var(--fg)] hover:border-[var(--accent)] inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
              >
                {exportingDashboard ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />
                ) : (
                  <Download className="w-3.5 h-3.5 text-[var(--muted)]" />
                )}
                <span className="sm:hidden">Export</span>
                <span className="hidden sm:inline">Export Dashboard</span>
                <ChevronDown className="w-3.5 h-3.5 text-[var(--muted)]" />
              </button>

              {exportMenuOpen && (
                <>
                  <div
                    className="modal-backdrop sm:hidden fixed inset-0 bg-black/40 backdrop-blur-[1px] z-[55]"
                    onClick={() => setExportMenuOpen(false)}
                    aria-hidden="true"
                  />
                  <div className="responsive-menu fixed inset-x-3 bottom-[70px] z-[60] rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] shadow-2xl py-2 sm:inset-auto sm:absolute sm:right-0 sm:top-full sm:mt-1.5 sm:w-64 sm:rounded-xl sm:py-1.5 sm:z-40">
                    <div className="px-3.5 sm:px-3 py-1.5 sm:py-1 flex items-center justify-between border-b border-[var(--border)] sm:border-b-0 mb-1 sm:mb-0">
                      <span className="text-[11.5px] sm:text-[11px] font-semibold sm:font-medium text-[var(--muted)]">
                        Presentable Dashboard Formats
                      </span>
                      <button
                        type="button"
                        onClick={() => setExportMenuOpen(false)}
                        aria-label="Close export menu"
                        className="sm:hidden cursor-pointer h-7 w-7 inline-flex items-center justify-center rounded-md text-[var(--muted)] hover:text-[var(--fg)]"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleExportDashboardPng()}
                      className="cursor-pointer w-full px-3.5 sm:px-3 py-2.5 sm:py-2 text-left hover:bg-[var(--surface-alt)] flex items-start gap-2.5"
                    >
                      <ImageIcon className="w-4 h-4 text-[var(--accent-text)] mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[13px] sm:text-[12.5px] font-medium text-[var(--fg)]">
                          Dashboard Image (PNG 2×)
                        </div>
                        <div className="text-[11.5px] sm:text-[11px] text-[var(--muted)]">
                          High-res KPIs + all charts for slides
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportDashboardHtml}
                      className="cursor-pointer w-full px-3.5 sm:px-3 py-2.5 sm:py-2 text-left hover:bg-[var(--surface-alt)] flex items-start gap-2.5"
                    >
                      <FileCode2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[13px] sm:text-[12.5px] font-medium text-[var(--fg)]">
                          Presentation Report (HTML)
                        </div>
                        <div className="text-[11.5px] sm:text-[11px] text-[var(--muted)]">
                          Standalone vector SVGs + summary tables
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={handlePrintDashboardPdf}
                      className="cursor-pointer w-full px-3.5 sm:px-3 py-2.5 sm:py-2 text-left hover:bg-[var(--surface-alt)] flex items-start gap-2.5"
                    >
                      <Printer className="w-4 h-4 text-[var(--muted)] mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[13px] sm:text-[12.5px] font-medium text-[var(--fg)]">
                          Print / Save as PDF
                        </div>
                        <div className="text-[11.5px] sm:text-[11px] text-[var(--muted)]">
                          Clean page-break-safe executive layout
                        </div>
                      </div>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {profile && (
            <button
              type="button"
              onClick={() => {
                updateSpecsForActiveTable(() => buildSmartInitialSpecs(profile));
                setEditingId(null);
                onToast('Reset dashboard visuals to smart defaults.', 'info');
              }}
              title="Reset dashboard layout to defaults"
              aria-label="Reset dashboard layout to defaults"
              className="order-3 sm:order-2 cursor-pointer h-9 w-9 sm:w-auto sm:px-3 justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[12.5px] font-medium text-[var(--muted)] hover:text-[var(--fg)] hover:border-[var(--border-strong)] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Reset</span>
            </button>
          )}
        </div>
        </div>

        {/* Integrated Compact Filter Row */}
        {profile && (
          <div className="pt-2 border-t border-[var(--border)] flex flex-col lg:flex-row lg:items-center justify-between gap-2">
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--fg)] shrink-0">
                  <Filter className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                  <span>Filter</span>
                </span>
              {combinedFilters.length > 0 ? (
                <button
                  type="button"
                  onClick={handleClearAllFilters}
                  className="sm:hidden cursor-pointer text-[11.5px] font-medium text-[var(--accent-text)] hover:underline"
                >
                  Clear ({combinedFilters.length})
                </button>
              ) : (
                <span className="sm:hidden text-[11px] text-[var(--muted)]">
                  Tap any bar to cross-filter
                </span>
              )}
            </div>

            {filterableCols.length > 0 && (
              <div className="grid grid-cols-2 sm:inline-flex items-center gap-1.5 w-full sm:w-auto">
                <select
                  aria-label="Global filter column"
                  value={addFilterCol}
                  onChange={(e) => {
                    setAddFilterCol(e.target.value);
                    setAddFilterVal('');
                  }}
                  className="w-full sm:w-auto min-w-0 h-8 px-2 sm:px-2.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg)] text-[12px] font-medium text-[var(--fg)] truncate"
                >
                  {filterableCols.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.displayLabel}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Global filter value"
                  value={addFilterVal}
                  onChange={(e) => {
                    const val = e.target.value;
                    setAddFilterVal(val);
                    if (val) handleAddGlobalFilter(addFilterCol, val);
                  }}
                  className="w-full sm:w-auto min-w-0 sm:min-w-[140px] h-8 px-2 sm:px-2.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg)] text-[12px] text-[var(--fg)] truncate"
                >
                  <option value="">All values…</option>
                  {filterColValues.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {(activeGlobalFilters.length > 0 || activeCrossFilters.length > 0) && (
              <div className="flex flex-wrap items-center gap-1.5">
                {activeGlobalFilters.map((gf) => (
                  <button
                    key={gf.id}
                    type="button"
                    onClick={() => handleRemoveGlobalFilter(gf.id)}
                    className="cursor-pointer inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md bg-[var(--accent-soft)] border border-[var(--accent)]/35 text-[var(--accent-text)] text-[12px] font-medium max-w-full"
                  >
                    <span className="font-mono text-[11px] opacity-75 shrink-0">{gf.column}:</span>
                    <span className="truncate">{gf.value}</span>
                    <X className="w-3 h-3 shrink-0" />
                  </button>
                ))}

                {activeCrossFilters.map((cf) => (
                  <button
                    key={`${cf.column}-${cf.value}`}
                    type="button"
                    onClick={() => toggleCrossFilter(cf.column, cf.value)}
                    className="cursor-pointer inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md bg-emerald-500/10 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-[12px] font-medium max-w-full"
                  >
                    <span className="font-mono text-[11px] opacity-75 shrink-0">{cf.column}:</span>
                    <span className="truncate">{cf.value}</span>
                    <X className="w-3 h-3 shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="hidden sm:flex items-center gap-3 text-[11.5px] text-[var(--muted)] shrink-0">
            {combinedFilters.length > 0 ? (
              <button
                type="button"
                onClick={handleClearAllFilters}
                className="cursor-pointer font-medium text-[var(--accent-text)] hover:underline"
              >
                Clear filters ({combinedFilters.length})
              </button>
            ) : (
              <span>
                Click any bar or slice to cross-filter
                <span className="hidden lg:inline"> · Drag card edges to resize</span>
              </span>
            )}
            </div>
          </div>
        )}
      </div>

      {/* Internally Scrolling KPI + Visuals Canvas */}
      <div className="flex-1 min-h-0 overflow-y-auto sidebar-scroll space-y-3 pr-0.5 pb-2">
      {/* LIVE KPI SUMMARY STRIP */}
      {loadingProfile ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-[82px] sm:h-[88px] rounded-xl skeleton-shimmer" />
          ))}
        </div>
      ) : kpi ? (
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-3 sm:px-4 sm:py-3.5 min-w-0">
            <div className="text-[11px] sm:text-[11.5px] font-medium text-[var(--muted)] truncate">
              {combinedFilters.length > 0 ? 'Filtered Rows' : 'Total Rows'}
            </div>
            <div className="mt-1 text-[20px] sm:text-[24px] font-bold font-mono tabular-nums text-[var(--fg)] leading-tight truncate">
              {kpi.filteredRows.toLocaleString()}
            </div>
            <div className="mt-0.5 text-[10.5px] sm:text-[11px] font-mono text-[var(--muted)] truncate">
              {combinedFilters.length > 0
                ? `${Math.round((kpi.filteredRows / Math.max(1, kpi.totalRows)) * 100)}% of ${kpi.totalRows.toLocaleString()} rows`
                : `${profile?.columns.length || 0} cols · ${activeTable}`}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-3 sm:px-4 sm:py-3.5 min-w-0">
            <div className="text-[11px] sm:text-[11.5px] font-medium text-[var(--muted)] truncate">
              {kpi.isPercent ? `Average ${kpi.primaryLabel}` : `Total ${kpi.primaryLabel}`}
            </div>
            <div className="mt-1 text-[20px] sm:text-[24px] font-bold font-mono tabular-nums text-[var(--fg)] leading-tight truncate">
              {formatCompactMetric(kpi.isPercent ? kpi.primaryAvg : kpi.primaryTotal, {
                isCurrency: kpi.isCurrency,
                isPercent: kpi.isPercent,
              })}
            </div>
            <div className="mt-0.5 text-[10.5px] sm:text-[11px] font-mono text-[var(--muted)] truncate">
              {kpi.primaryColName || 'row_count'}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-3 sm:px-4 sm:py-3.5 min-w-0">
            <div className="text-[11px] sm:text-[11.5px] font-medium text-[var(--muted)] truncate">
              Average {kpi.primaryLabel}
            </div>
            <div className="mt-1 text-[20px] sm:text-[24px] font-bold font-mono tabular-nums text-[var(--fg)] leading-tight truncate">
              {formatCompactMetric(kpi.primaryAvg, {
                isCurrency: kpi.isCurrency,
                isPercent: kpi.isPercent,
              })}
            </div>
            <div className="mt-0.5 text-[10.5px] sm:text-[11px] font-mono text-[var(--muted)] truncate">
              per row average
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-3 sm:px-4 sm:py-3.5 min-w-0">
            <div className="text-[11px] sm:text-[11.5px] font-medium text-[var(--muted)] truncate">
              Min – Max Range
            </div>
            <div className="mt-1 text-[16px] sm:text-[20px] font-bold font-mono tabular-nums text-[var(--fg)] leading-tight truncate">
              {kpi.primaryMin !== null && kpi.primaryMax !== null
                ? `${formatCompactMetric(kpi.primaryMin, { isCurrency: kpi.isCurrency, isPercent: kpi.isPercent })} – ${formatCompactMetric(kpi.primaryMax, { isCurrency: kpi.isCurrency, isPercent: kpi.isPercent })}`
                : '—'}
            </div>
            <div className="mt-0.5 text-[10.5px] sm:text-[11px] font-mono text-[var(--muted)] truncate">
              {kpi.primaryColName ? `${kpi.primaryColName} spread` : 'No numeric measure'}
            </div>
          </div>
        </section>
      ) : null}

      {/* EMPTY STATE IF USER REMOVED ALL CARDS */}
      {!loadingProfile && profile && activeSpecs.length === 0 && (
        <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface)] p-10 text-center space-y-3">
          <div className="text-[15px] font-semibold text-[var(--fg)]">No visuals on this canvas yet</div>
          <p className="text-[13px] text-[var(--muted)] max-w-md mx-auto">
            Click Add Visual to create any chart type—bar, line, area, donut, or scatter—and arrange cards freely.
          </p>
          <button
            type="button"
            onClick={() => setAddModalOpen(true)}
            className="cursor-pointer h-9 px-4 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[13px] font-semibold inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Add Visual</span>
          </button>
        </div>
      )}

      {/* DRAG-DROP & EDGE-RESIZABLE 12-COLUMN VISUALS GRID */}
      <div
        ref={gridContainerRef}
        className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch"
      >
        {activeSpecs.map((spec) => {
          const payload = chartsById[spec.id];
          const isLoading = loadingIds[spec.id];
          const isEditing = editingId === spec.id;
          const isMenuOpen = menuId === spec.id;
          const isDragOver = dragOverId === spec.id && draggedId !== spec.id;
          const activeFilterVal = combinedFilters.find((f) => f.column === spec.xColumn)?.value;
          const xMeta = profile?.columns.find((c) => c.name === spec.xColumn);
          const canCrossFilter = Boolean(xMeta && !xMeta.isDate && spec.chartKind !== 'scatter');
          const chartHeight = spec.heightPx || 300;
          const span = spec.colSpan || 6;
          const ui = getCardUi(spec.id);
          const supportsAvgLine =
            spec.chartKind !== 'pie' &&
            spec.chartKind !== 'scatter' &&
            !spec.groupByColumn;

          return (
            <article
              key={spec.id}
              draggable={!resizingBadge}
              onDragStart={(e) => {
                setDraggedId(spec.id);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', spec.id);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                if (draggedId && draggedId !== spec.id) setDragOverId(spec.id);
              }}
              onDragLeave={() => {
                if (dragOverId === spec.id) setDragOverId(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                handleDropOnCard(spec.id);
              }}
              onDragEnd={() => {
                setDraggedId(null);
                setDragOverId(null);
              }}
              className={`relative group border bg-[var(--surface)] rounded-xl flex flex-col transition-colors ${colSpanClass(
                span,
              )} ${
                isDragOver
                  ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/30'
                  : draggedId === spec.id
                    ? 'opacity-65 border-dashed border-[var(--accent)]'
                    : 'border-[var(--border)] hover:border-[var(--border-strong)]'
              }`}
            >
              {/* SINGLE UNIFIED CLEAN CARD HEADER (Zero repeated title lines) */}
              <div className="px-3 sm:px-4 py-3 border-b border-[var(--border)] flex items-center justify-between gap-2 sm:gap-3">
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  <div
                    title="Drag to reorder visual"
                    className="hidden lg:flex mt-0.5 p-1 -ml-1.5 rounded text-[var(--muted)] opacity-50 group-hover:opacity-100 hover:text-[var(--fg)] hover:bg-[var(--surface-alt)] cursor-grab active:cursor-grabbing shrink-0 transition-opacity"
                  >
                    <GripVertical className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-[13.5px] sm:text-[14px] font-semibold text-[var(--fg)] leading-snug truncate">
                      {payload?.title || `${spec.agg} of ${spec.yColumn || 'Rows'} by ${spec.xColumn}`}
                    </h3>
                    <div className="mt-0.5 text-[11px] sm:text-[11.5px] text-[var(--muted)] flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      <span className="font-mono truncate">{payload?.subtitle || activeTable}</span>
                      {activeFilterVal && (
                        <>
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={() => toggleCrossFilter(spec.xColumn, activeFilterVal)}
                            className="cursor-pointer inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-text)] hover:underline"
                          >
                            <span>Filtered: {activeFilterVal}</span>
                            <X className="w-3 h-3" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Clean, Uncluttered Universal Action Controls */}
                <div className="flex items-center gap-1 sm:gap-1.5 shrink-0" data-visual-menu-root>
                  {/* Universal Chart Type Dropdown (compact, supports ALL 6 visual types) */}
                  <select
                    aria-label="Chart type"
                    value={spec.chartKind}
                    onChange={(e) =>
                      updateSpec(spec.id, { chartKind: e.target.value as ChartKind })
                    }
                    className="hidden sm:block cursor-pointer h-8 px-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[11.5px] font-medium text-[var(--fg)] hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none"
                  >
                    {CHART_KINDS.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.label}
                      </option>
                    ))}
                  </select>

                  {/* Chart / Table Toggle (desktop/tablet; also inside mobile menu) */}
                  <div className="hidden sm:inline-flex items-center p-0.5 rounded-lg bg-[var(--surface-alt)] border border-[var(--border)]">
                    <button
                      type="button"
                      onClick={() => patchCardUi(spec.id, { viewMode: 'chart' })}
                      title="Chart view"
                      aria-label="Chart view"
                      className={`cursor-pointer h-7 w-7 inline-flex items-center justify-center rounded-md transition-colors ${
                        ui.viewMode === 'chart'
                          ? 'bg-[var(--surface)] text-[var(--fg)] shadow-2xs'
                          : 'text-[var(--muted)] hover:text-[var(--fg)]'
                      }`}
                    >
                      <BarChart3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => patchCardUi(spec.id, { viewMode: 'table' })}
                      title="Data table view"
                      aria-label="Data table view"
                      className={`cursor-pointer h-7 w-7 inline-flex items-center justify-center rounded-md transition-colors ${
                        ui.viewMode === 'table'
                          ? 'bg-[var(--surface)] text-[var(--fg)] shadow-2xs'
                          : 'text-[var(--muted)] hover:text-[var(--fg)]'
                      }`}
                    >
                      <Table2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Universal Edit Config Button */}
                  <button
                    type="button"
                    onClick={() => setEditingId(isEditing ? null : spec.id)}
                    aria-label="Edit visual"
                    className={`cursor-pointer h-8 px-2 sm:px-2.5 rounded-lg border text-[12px] font-medium inline-flex items-center gap-1 whitespace-nowrap ${
                      isEditing
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                        : 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] hover:border-[var(--accent)]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Edit</span>
                  </button>

                  {/* Fullscreen Expand Button (desktop/tablet; also inside mobile menu) */}
                  {payload && (
                    <button
                      type="button"
                      onClick={() => patchCardUi(spec.id, { expanded: true })}
                      title="Expand fullscreen"
                      aria-label="Expand fullscreen"
                      className="hidden sm:inline-flex cursor-pointer h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--fg)] hover:border-[var(--border-strong)]"
                    >
                      <Expand className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {/* Single Unified Overflow Menu (Bottom sheet on mobile, anchored popover on sm+) */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setMenuId(isMenuOpen ? null : spec.id)}
                      aria-label="Visual options"
                      className="cursor-pointer h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--fg)] hover:border-[var(--border-strong)]"
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </button>
                    {isMenuOpen && (
                      <>
                        <div
                          className="modal-backdrop sm:hidden fixed inset-0 bg-black/40 backdrop-blur-[1px] z-[55]"
                          onClick={() => setMenuId(null)}
                          aria-hidden="true"
                        />
                        <div className="responsive-menu fixed inset-x-3 bottom-[70px] z-[60] max-h-[72dvh] overflow-y-auto rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] shadow-2xl py-2 sm:inset-auto sm:absolute sm:right-0 sm:top-full sm:mt-1.5 sm:w-56 sm:max-h-[72vh] sm:rounded-xl sm:py-1.5 sm:z-30">
                          <div className="sm:hidden px-3.5 pb-1.5 mb-1 border-b border-[var(--border)] flex items-center justify-between gap-2">
                            <span className="text-[12px] font-semibold text-[var(--fg)] truncate">
                              {payload?.title || 'Visual Options'}
                            </span>
                            <button
                              type="button"
                              onClick={() => setMenuId(null)}
                              aria-label="Close options"
                              className="cursor-pointer h-7 w-7 inline-flex items-center justify-center rounded-md text-[var(--muted)]"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>

                          {/* Mobile-only quick View Mode + Fullscreen actions */}
                          <div className="sm:hidden px-3 pb-2 grid grid-cols-2 gap-1.5 border-b border-[var(--border)] mb-1">
                            <button
                              type="button"
                              onClick={() => {
                                patchCardUi(spec.id, {
                                  viewMode: ui.viewMode === 'chart' ? 'table' : 'chart',
                                });
                                setMenuId(null);
                              }}
                              className="cursor-pointer h-9 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[12px] font-medium text-[var(--fg)] inline-flex items-center justify-center gap-1.5"
                            >
                              {ui.viewMode === 'chart' ? (
                                <>
                                  <Table2 className="w-3.5 h-3.5" />
                                  <span>View Table</span>
                                </>
                              ) : (
                                <>
                                  <BarChart3 className="w-3.5 h-3.5" />
                                  <span>View Chart</span>
                                </>
                              )}
                            </button>
                            {payload && (
                              <button
                                type="button"
                                onClick={() => {
                                  patchCardUi(spec.id, { expanded: true });
                                  setMenuId(null);
                                }}
                                className="cursor-pointer h-9 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[12px] font-medium text-[var(--fg)] inline-flex items-center justify-center gap-1.5"
                              >
                                <Expand className="w-3.5 h-3.5" />
                                <span>Fullscreen</span>
                              </button>
                            )}
                          </div>

                          <div className="hidden lg:block px-3 py-1 text-[11px] font-medium text-[var(--muted)]">
                            Card Width
                          </div>
                          <div className="hidden lg:grid px-2.5 pb-1.5 grid-cols-4 gap-1">
                            {SPAN_STEPS.map((st) => (
                              <button
                                key={st}
                                type="button"
                                onClick={() => {
                                  updateSpec(spec.id, { colSpan: st });
                                  setMenuId(null);
                                }}
                                className={`cursor-pointer py-1 rounded-md text-[11px] font-mono font-medium ${
                                  span === st
                                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                                    : 'bg-[var(--surface-alt)] text-[var(--fg)] hover:bg-[var(--accent-soft)]'
                                }`}
                              >
                                {st === 4 ? '1/3' : st === 6 ? '1/2' : st === 8 ? '2/3' : 'Full'}
                              </button>
                            ))}
                          </div>

                          <div className="px-3 py-1 text-[11px] font-medium text-[var(--muted)] lg:border-t lg:border-[var(--border)] lg:mt-1 lg:pt-1.5">
                            Row Scope
                          </div>
                        <div className="px-2.5 pb-1.5 grid grid-cols-3 gap-1">
                          {[
                            { v: 0, lbl: 'All' },
                            { v: 10, lbl: 'Top 10' },
                            { v: 25, lbl: 'Top 25' },
                          ].map((opt) => (
                            <button
                              key={opt.v}
                              type="button"
                              onClick={() => {
                                updateSpec(spec.id, { limit: opt.v });
                                setMenuId(null);
                              }}
                              className={`cursor-pointer py-1 rounded-md text-[11px] font-medium ${
                                spec.limit === opt.v
                                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                                  : 'bg-[var(--surface-alt)] text-[var(--fg)] hover:bg-[var(--accent-soft)]'
                              }`}
                            >
                              {opt.lbl}
                            </button>
                          ))}
                        </div>

                        <div className="border-t border-[var(--border)] my-1" />

                        {supportsAvgLine && (
                          <button
                            type="button"
                            onClick={() => {
                              patchCardUi(spec.id, { showAvgLine: !ui.showAvgLine });
                              setMenuId(null);
                            }}
                            className="cursor-pointer w-full px-3 py-1.5 text-left text-[12.5px] text-[var(--fg)] hover:bg-[var(--surface-alt)] flex items-center gap-2"
                          >
                            <TrendingUp className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                            <span>{ui.showAvgLine ? 'Hide Average Line' : 'Show Average Line'}</span>
                          </button>
                        )}

                        {payload && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                patchCardUi(spec.id, { showSql: !ui.showSql });
                                setMenuId(null);
                              }}
                              className="cursor-pointer w-full px-3 py-1.5 text-left text-[12.5px] text-[var(--fg)] hover:bg-[var(--surface-alt)] flex items-center gap-2"
                            >
                              <Code2 className="w-3.5 h-3.5 text-[var(--muted)]" />
                              <span>{ui.showSql ? 'Hide SQL' : 'Inspect SQL'}</span>
                            </button>

                            {ui.viewMode === 'chart' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    void exportVisualCardPng(
                                      cardChartBoxRefs.current[spec.id] || null,
                                      payload.title,
                                      payload.subtitle,
                                      activeFilterSummary || undefined,
                                    ).then((ok) => {
                                      if (ok) onToast('Downloaded visual as Hi-DPI PNG.', 'success');
                                    });
                                    setMenuId(null);
                                  }}
                                  className="cursor-pointer w-full px-3 py-1.5 text-left text-[12.5px] text-[var(--fg)] hover:bg-[var(--surface-alt)] flex items-center gap-2"
                                >
                                  <ImageIcon className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                                  <span>Download PNG (2×)</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    const ok = exportVisualCardSvg(
                                      cardChartBoxRefs.current[spec.id] || null,
                                      payload.title,
                                      payload.subtitle,
                                      activeFilterSummary || undefined,
                                    );
                                    if (ok) onToast('Downloaded framed vector SVG.', 'success');
                                    setMenuId(null);
                                  }}
                                  className="cursor-pointer w-full px-3 py-1.5 text-left text-[12.5px] text-[var(--fg)] hover:bg-[var(--surface-alt)] flex items-center gap-2"
                                >
                                  <ImageIcon className="w-3.5 h-3.5 text-[var(--muted)]" />
                                  <span>Download SVG</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    void copyVisualCardPngToClipboard(
                                      cardChartBoxRefs.current[spec.id] || null,
                                      payload.title,
                                      payload.subtitle,
                                      activeFilterSummary || undefined,
                                    )
                                      .then((ok) => {
                                        if (ok) onToast('Copied visual PNG to clipboard.', 'success');
                                        else onToast('Clipboard image copy not supported in this browser.', 'info');
                                      })
                                      .catch(() => {
                                        onToast('Clipboard image copy blocked; use Download PNG.', 'info');
                                      });
                                    setMenuId(null);
                                  }}
                                  className="cursor-pointer w-full px-3 py-1.5 text-left text-[12.5px] text-[var(--fg)] hover:bg-[var(--surface-alt)] flex items-center gap-2"
                                >
                                  <ClipboardCopy className="w-3.5 h-3.5 text-[var(--muted)]" />
                                  <span>Copy Image</span>
                                </button>
                              </>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                exportRowsToCsvFile(
                                  payload.title,
                                  payload.result.columns,
                                  payload.result.rows,
                                );
                                setMenuId(null);
                              }}
                              className="cursor-pointer w-full px-3 py-1.5 text-left text-[12.5px] text-[var(--fg)] hover:bg-[var(--surface-alt)] flex items-center gap-2"
                            >
                              <Download className="w-3.5 h-3.5 text-[var(--muted)]" />
                              <span>Export CSV</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                exportRowsToXlsxFile(
                                  payload.title,
                                  'ChartData',
                                  payload.result.columns,
                                  payload.result.rows,
                                );
                                setMenuId(null);
                              }}
                              className="cursor-pointer w-full px-3 py-1.5 text-left text-[12.5px] text-[var(--fg)] hover:bg-[var(--surface-alt)] flex items-center gap-2"
                            >
                              <FileSpreadsheet className="w-3.5 h-3.5 text-[var(--muted)]" />
                              <span>Export Excel</span>
                            </button>
                          </>
                        )}

                        <div className="border-t border-[var(--border)] my-1" />

                        <button
                          type="button"
                          onClick={() => duplicateSpec(spec)}
                          className="cursor-pointer w-full px-3 py-1.5 text-left text-[12.5px] text-[var(--fg)] hover:bg-[var(--surface-alt)] flex items-center gap-2"
                        >
                          <Copy className="w-3.5 h-3.5 text-[var(--muted)]" />
                          <span>Duplicate</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => removeSpec(spec.id)}
                          className="cursor-pointer w-full px-3 py-1.5 text-left text-[12.5px] text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-2"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>

              {/* Universal Inline Chart Configuration Drawer */}
              {isEditing && profile && (
                <div className="px-4 py-3.5 border-b border-[var(--border)] bg-[var(--bg)] space-y-3">
                  {/* Universal Visual Type Segmented Selector */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex flex-wrap items-center p-0.5 rounded-lg bg-[var(--surface-alt)] border border-[var(--border)]">
                      {CHART_KINDS.map((k) => (
                        <button
                          key={k.id}
                          type="button"
                          onClick={() => updateSpec(spec.id, { chartKind: k.id })}
                          className={`cursor-pointer h-7 px-2.5 rounded-md text-[11.5px] font-medium transition-colors ${
                            spec.chartKind === k.id
                              ? 'bg-[var(--surface)] text-[var(--fg)] shadow-2xs'
                              : 'text-[var(--muted)] hover:text-[var(--fg)]'
                          }`}
                        >
                          {k.label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="cursor-pointer h-8 px-3 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[12px] font-semibold"
                    >
                      Done
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-[var(--muted)]">
                        {spec.chartKind === 'pie' ? 'Category Slice' : 'X-Axis / Group'}
                      </label>
                      <select
                        value={spec.xColumn}
                        onChange={(e) => updateSpec(spec.id, { xColumn: e.target.value })}
                        className="w-full h-9 px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] font-mono text-[12px] text-[var(--fg)]"
                      >
                        {profile.columns.map((c) => (
                          <option key={c.name} value={c.name}>
                            {c.displayLabel}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-[var(--muted)]">Metric (Y-Axis)</label>
                      <select
                        value={spec.yColumn}
                        onChange={(e) => {
                          const col = e.target.value;
                          const meta = profile.columns.find((c) => c.name === col);
                          updateSpec(spec.id, {
                            yColumn: col,
                            agg: !col
                              ? 'COUNT'
                              : meta?.isPercent
                                ? 'AVG'
                                : spec.agg === 'COUNT'
                                  ? 'SUM'
                                  : spec.agg,
                          });
                        }}
                        className="w-full h-9 px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] font-mono text-[12px] text-[var(--fg)]"
                      >
                        <option value="">Row Count (*)</option>
                        {numericCols.map((c) => (
                          <option key={c.name} value={c.name}>
                            {c.displayLabel}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-[var(--muted)]">Aggregation</label>
                      <select
                        value={spec.agg}
                        disabled={!spec.yColumn || spec.chartKind === 'scatter'}
                        onChange={(e) => updateSpec(spec.id, { agg: e.target.value as AggOp })}
                        className="w-full h-9 px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] text-[12px] text-[var(--fg)] disabled:opacity-50"
                      >
                        {AGG_OPS.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-[var(--muted)]">
                        Split Series
                      </label>
                      <select
                        value={spec.groupByColumn}
                        disabled={spec.chartKind === 'pie' || spec.chartKind === 'scatter'}
                        onChange={(e) => updateSpec(spec.id, { groupByColumn: e.target.value })}
                        className="w-full h-9 px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] font-mono text-[12px] text-[var(--fg)] disabled:opacity-50"
                      >
                        <option value="">Single Series</option>
                        {groupableCols
                          .filter((c) => c.name !== spec.xColumn)
                          .map((c) => (
                            <option key={c.name} value={c.name}>
                              {c.displayLabel}
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 items-end">
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-[var(--muted)]">Sort Order</label>
                      <select
                        value={spec.sortBy}
                        onChange={(e) =>
                          updateSpec(spec.id, {
                            sortBy: e.target.value as 'value-desc' | 'value-asc' | 'label-asc',
                          })
                        }
                        className="w-full h-9 px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] text-[12px] text-[var(--fg)]"
                      >
                        <option value="value-desc">Highest First</option>
                        <option value="value-asc">Lowest First</option>
                        <option value="label-asc">A → Z / Chronological</option>
                      </select>
                    </div>

                    <div className="space-y-1 lg:col-span-2">
                      <label className="text-[11px] font-medium text-[var(--muted)]">
                        Display Scope (Groups Shown)
                      </label>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <div className="inline-flex p-0.5 rounded-lg bg-[var(--surface-alt)] border border-[var(--border)]">
                          {SCOPE_PRESETS.map((p) => (
                            <button
                              key={p.value}
                              type="button"
                              onClick={() => updateSpec(spec.id, { limit: p.value })}
                              className={`cursor-pointer h-8 px-2 sm:px-2.5 rounded-md text-[11.5px] font-medium whitespace-nowrap ${
                                spec.limit === p.value
                                  ? 'bg-[var(--surface)] text-[var(--accent-text)] shadow-2xs'
                                  : 'text-[var(--muted)] hover:text-[var(--fg)]'
                              }`}
                            >
                              {p.label}
                            </button>
                          ))}
                        </div>
                        <input
                          type="number"
                          min={0}
                          max={500}
                          value={spec.limit}
                          onChange={(e) =>
                            updateSpec(spec.id, {
                              limit: Math.max(0, Math.min(500, Number(e.target.value) || 0)),
                            })
                          }
                          title="0 = Show all groups, or enter custom Top N"
                          aria-label="Custom group limit (0 for all)"
                          className="w-16 h-9 px-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] font-mono text-[12px] text-[var(--fg)]"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-[var(--muted)]">Custom Title</label>
                      <input
                        type="text"
                        value={spec.title || ''}
                        onChange={(e) => updateSpec(spec.id, { title: e.target.value })}
                        placeholder="Auto title…"
                        className="w-full h-9 px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] text-[12px] text-[var(--fg)]"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Chart Canvas (Zero duplicate inner header) */}
              <div
                ref={(el) => {
                  cardChartBoxRefs.current[spec.id] = el;
                }}
                className="px-3.5 pt-3 pb-2 flex-1 min-w-0 relative"
              >
                {resizingBadge?.id === spec.id && (
                  <div className="absolute top-2.5 right-3 z-20 px-2.5 py-1 rounded-md bg-[var(--accent)] text-[var(--accent-fg)] font-mono text-[11px] font-semibold shadow-sm pointer-events-none">
                    {resizingBadge.text}
                  </div>
                )}

                {isLoading && !payload ? (
                  <div
                    style={{ height: chartHeight }}
                    className="flex items-center justify-center gap-2 text-[12.5px] text-[var(--muted)]"
                  >
                    <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
                    <span>Computing visual…</span>
                  </div>
                ) : payload ? (
                  <StudioChartCard
                    chart={payload}
                    height={chartHeight}
                    bare
                    viewMode={ui.viewMode}
                    onViewModeChange={(m) => patchCardUi(spec.id, { viewMode: m })}
                    showAvgLine={ui.showAvgLine}
                    onShowAvgLineChange={(v) => patchCardUi(spec.id, { showAvgLine: v })}
                    showSql={ui.showSql}
                    onShowSqlChange={(v) => patchCardUi(spec.id, { showSql: v })}
                    expanded={ui.expanded}
                    onExpandedChange={(v) => patchCardUi(spec.id, { expanded: v })}
                    activeFilterValue={activeFilterVal}
                    onSelectCategory={
                      canCrossFilter
                        ? (val: string) => toggleCrossFilter(spec.xColumn, val)
                        : undefined
                    }
                  />
                ) : (
                  <div
                    style={{ height: chartHeight }}
                    className="flex items-center justify-center text-[12.5px] text-[var(--muted)]"
                  >
                    Unable to render chart for this column combination. Click Edit to adjust axes.
                  </div>
                )}
              </div>

              {/* Interactive Right-Edge Width Resize Grip (Desktop) */}
              <div
                role="separator"
                aria-orientation="vertical"
                title="Drag horizontally to resize card width (1/3, 1/2, 2/3, Full)"
                onPointerDown={(e) => startWidthResize(e, spec)}
                className="hidden lg:flex absolute top-12 bottom-6 -right-1.5 w-3 cursor-col-resize items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity z-20"
              >
                <span className="w-1 h-12 rounded-full bg-[var(--border-strong)] hover:bg-[var(--accent)] transition-colors" />
              </div>

              {/* Interactive Bottom-Edge Height Resize Grip */}
              <div
                role="separator"
                aria-orientation="horizontal"
                title="Drag vertically to resize chart height"
                onPointerDown={(e) => startHeightResize(e, spec)}
                className="h-3.5 w-full cursor-row-resize flex items-center justify-center text-[var(--border-strong)] hover:text-[var(--accent)] transition-colors rounded-b-xl"
              >
                <GripHorizontal className="w-4 h-3.5 opacity-35 group-hover:opacity-100" />
              </div>
            </article>
          );
        })}
      </div>
      </div>

      {/* Create Visual Modal Popup */}
      {profile && (
        <AddVisualModal
          open={addModalOpen}
          profile={profile}
          existingSpecs={activeSpecs}
          activeFilters={combinedFilters}
          onClose={() => setAddModalOpen(false)}
          onAdd={handleConfirmAddVisual}
        />
      )}
    </div>
  );
}
