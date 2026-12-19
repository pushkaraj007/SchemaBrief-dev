import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  Calculator,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileSpreadsheet,
  Filter,
  GitCompareArrows,
  History,
  Info,
  LayoutGrid,
  Loader2,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Table2,
  Trash2,
  Undo2,
  Unlock,
  Wand2,
  X,
} from 'lucide-react';
import { ActionDropdown, type ActionDropdownItem } from '../ActionDropdown.tsx';
import type { PersistedTableExploreState } from '../../engine/localWorkspaceStore.ts';
import type { AggOp, AnalyzedSchema, DuckDbQueryResult, ParsedTable } from '../../engine/types.ts';
import {
  applyTableCleaningTransform,
  deleteTableRowLocal,
  duplicateTableAsWorkingCopy,
  exportRowsToCsvFile,
  exportRowsToXlsxFile,
  formatCellValue,
  formatCompactMetric,
  hasOriginalBaseline,
  insertTableRowLocal,
  isEstimatedFillStrategy,
  isTransactionalOrIdColumn,
  isolateIncompleteRowsTable,
  materializeOriginalBaselineCopy,
  previewMissingValueImputations,
  profileTableExact,
  queryTableGrid,
  resetTableToOriginalBaseline,
  runPivotTable,
  scanTableHealthMetrics,
  undoTableCleaningTransform,
  updateTableCellLocal,
  type CleaningStepRecord,
  type ExactColumnProfile,
  type ExactTableProfile,
  type FillMissingStrategy,
  type GridFilterRule,
  type ImputationPlanResult,
  type PivotConfig,
  type PivotResult,
  type TableCleanOp,
  type TableHealthReport,
} from '../../engine/workbenchEngine.ts';
import { FormulaColumnSheet } from './FormulaColumnSheet.tsx';
import { AddRowModal, EditCellModal } from './LocalRowEditModals.tsx';

interface ExploreViewProps {
  schema: AnalyzedSchema;
  activeTable: string;
  persistedByTable?: Record<string, PersistedTableExploreState>;
  onPersistTableState?: (tableName: string, state: PersistedTableExploreState) => void;
  onSelectTable: (tableName: string) => void;
  onTableMutated: (updatedTable: ParsedTable, ddl: string) => void;
  onDerivedTableCreated?: (
    newTable: ParsedTable,
    ddl: string,
    opts?: { switchToTable?: boolean; unlockSandbox?: boolean; openDiffAgainst?: string },
  ) => void;
  onQuickChartColumn: (tableName: string, colName: string) => void;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

type ExploreMode = 'grid' | 'pivot' | 'audit';

function MiniHistogram({
  col,
  onClickValue,
}: {
  col: ExactColumnProfile;
  onClickValue?: (val: string) => void;
}) {
  if (col.bins.length === 0) {
    return (
      <div className="h-9 flex items-center text-[11px] text-[var(--muted)] font-mono">
        No distribution
      </div>
    );
  }
  const maxCnt = Math.max(...col.bins.map((b) => b.count), 1);

  return (
    <div className="h-9 flex items-end gap-[3px] pt-1">
      {col.bins.map((bin, idx) => {
        const pct = Math.max(10, Math.round((bin.count / maxCnt) * 100));
        const clickable = Boolean(bin.filterValue && onClickValue);
        return (
          <button
            key={`${bin.label}-${idx}`}
            type="button"
            disabled={!clickable}
            onClick={() => bin.filterValue && onClickValue?.(bin.filterValue)}
            title={`${bin.label}: ${bin.count.toLocaleString()} rows${clickable ? ' (click to filter)' : ''}`}
            className={`flex-1 min-w-[6px] h-full flex items-end group ${
              clickable ? 'cursor-pointer' : 'cursor-default'
            }`}
          >
            <span
              style={{ height: `${pct}%` }}
              className={`w-full rounded-t-[2px] transition-colors ${
                clickable
                  ? 'bg-[var(--accent)]/75 group-hover:bg-[var(--accent)]'
                  : 'bg-[var(--accent)]/60'
              }`}
            />
          </button>
        );
      })}
    </div>
  );
}

const CLEAN_OPS: ReadonlyArray<{ id: TableCleanOp; label: string; needsCol: boolean }> = [
  { id: 'fill_nulls', label: 'Fill Missing / NULLs (Smart Fit)', needsCol: true },
  { id: 'find_replace', label: 'Find & Replace Values', needsCol: false },
  { id: 'trim', label: 'Trim & Normalize Spaces', needsCol: false },
  { id: 'title', label: 'Title Case', needsCol: true },
  { id: 'upper', label: 'UPPERCASE', needsCol: true },
  { id: 'lower', label: 'lowercase', needsCol: true },
  { id: 'sentence', label: 'Sentence case', needsCol: true },
  { id: 'deduplicate', label: 'Remove Duplicate Rows', needsCol: false },
  { id: 'drop_null_rows', label: 'Remove Blank / Missing Rows', needsCol: false },
  { id: 'split_col', label: 'Split Column by Delimiter', needsCol: true },
  { id: 'cast_type', label: 'Convert Data Type', needsCol: true },
  { id: 'rename_col', label: 'Rename Column', needsCol: true },
  { id: 'drop_col', label: 'Drop Column', needsCol: true },
];

export function ExploreView({
  schema,
  activeTable,
  persistedByTable,
  onPersistTableState,
  onSelectTable,
  onTableMutated,
  onDerivedTableCreated,
  onQuickChartColumn,
  onToast,
}: ExploreViewProps) {
  const savedForTable = persistedByTable?.[activeTable];

  const [mode, setMode] = useState<ExploreMode>(savedForTable?.mode || 'grid');
  const [profile, setProfile] = useState<ExactTableProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);

  // Source Governance & Sandbox Editing State (Source Locked by default for audit safety)
  const [sandboxUnlocked, setSandboxUnlocked] = useState<boolean>(
    savedForTable?.sandboxUnlocked ?? false,
  );
  const [appliedSteps, setAppliedSteps] = useState<CleaningStepRecord[]>(
    savedForTable?.appliedSteps ?? [],
  );
  const [stepsDrawerOpen, setStepsDrawerOpen] = useState(false);
  const [copiedSqlRecipe, setCopiedSqlRecipe] = useState(false);

  // Grid State
  const [search, setSearch] = useState(savedForTable?.search || '');
  const [filters, setFilters] = useState<GridFilterRule[]>(savedForTable?.filters || []);
  const [sortCol, setSortCol] = useState<string | undefined>(savedForTable?.sortCol);
  const [sortDir, setSortDir] = useState<'ASC' | 'DESC'>(savedForTable?.sortDir || 'ASC');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(savedForTable?.pageSize || 50);
  const [gridData, setGridData] = useState<DuckDbQueryResult | null>(null);
  const [rowNumbers, setRowNumbers] = useState<number[]>([]);
  const [filteredCount, setFilteredCount] = useState(0);
  const [loadingGrid, setLoadingGrid] = useState(false);
  const [gridError, setGridError] = useState('');
  const [mobileLayout, setMobileLayout] = useState<'table' | 'cards'>('cards');

  // Inline Data Cleaning Studio State & Column Profile Toggle (collapsed by default to maximize data rows)
  const [showProfiles, setShowProfiles] = useState(false);
  const [cleanOpen, setCleanOpen] = useState(false);
  const [cleanOp, setCleanOp] = useState<TableCleanOp>('trim');
  const [cleanCol, setCleanCol] = useState('');
  const [fillStrategy, setFillStrategy] = useState<FillMissingStrategy>('smart_lookup');
  const [fillValue, setFillValue] = useState('');
  const [treatTokensAsMissing, setTreatTokensAsMissing] = useState(true);
  const [addEstimatedFlagCol, setAddEstimatedFlagCol] = useState(false);
  const [fillPreview, setFillPreview] = useState<ImputationPlanResult | null>(null);
  const [loadingFillPreview, setLoadingFillPreview] = useState(false);

  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [matchExactCell, setMatchExactCell] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [splitDelimiter, setSplitDelimiter] = useState(',');

  const [castTargetType, setCastTargetType] = useState<'VARCHAR' | 'DOUBLE' | 'BIGINT' | 'DATE'>('DOUBLE');
  const [renameNewName, setRenameNewName] = useState('');
  const [cleaningBusy, setCleaningBusy] = useState(false);
  const [undoStackByTable, setUndoStackByTable] = useState<Record<string, string[]>>({});
  const [healthReport, setHealthReport] = useState<TableHealthReport | null>(null);

  // Local Cell Edit & Add Row Modals
  const [editingCell, setEditingCell] = useState<{
    rowNumber: number;
    column: ExactColumnProfile;
    value: unknown;
  } | null>(null);
  const [addRowOpen, setAddRowOpen] = useState(false);
  const [formulaOpen, setFormulaOpen] = useState(false);

  // Pivot Table State
  const [pivotRowDim, setPivotRowDim] = useState(savedForTable?.pivotRowDim || '');
  const [pivotColDim, setPivotColDim] = useState(savedForTable?.pivotColDim || '');
  const [pivotValCol, setPivotValCol] = useState(savedForTable?.pivotValCol || '');
  const [pivotAgg, setPivotAgg] = useState<AggOp>(savedForTable?.pivotAgg || 'SUM');
  const [pivotShowPct, setPivotShowPct] = useState(savedForTable?.pivotShowPct || false);
  const [pivotResult, setPivotResult] = useState<PivotResult | null>(null);
  const [loadingPivot, setLoadingPivot] = useState(false);

  const hydratedTableRef = useRef<string>('');
  const persistedByTableRef = useRef(persistedByTable);
  persistedByTableRef.current = persistedByTable;
  const lastPersistedJsonRef = useRef<string>('');

  const currentAnalyzedTable = useMemo(
    () => schema.tables.find((t) => t.name === activeTable),
    [schema.tables, activeTable],
  );

  // Load exact DuckDB column profile + histograms when activeTable changes
  const refreshProfile = useCallback(
    async (preserveUiState = false) => {
      if (!activeTable) return;
      setLoadingProfile(true);
      setGridError('');
      try {
        const p = await profileTableExact(activeTable, currentAnalyzedTable);
        setProfile(p);

        const colSet = new Set(p.columns.map((c) => c.name));
        const saved = persistedByTableRef.current?.[activeTable];

        if (!preserveUiState && hydratedTableRef.current !== activeTable) {
          hydratedTableRef.current = activeTable;
          setMode(saved?.mode || 'grid');
          setSearch(saved?.search || '');
          setFilters((saved?.filters || []).filter((f) => colSet.has(f.column)));
          setSortCol(saved?.sortCol && colSet.has(saved.sortCol) ? saved.sortCol : undefined);
          setSortDir(saved?.sortDir || 'ASC');
          setPageSize(saved?.pageSize || 50);
          setPage(0);
          setSandboxUnlocked(saved?.sandboxUnlocked ?? false);
          setAppliedSteps(saved?.appliedSteps ?? []);

          const dims = p.columns.filter((c) => !c.isNumeric && !c.isDate && c.distinctCount <= 40);
          const defaultRow = p.primaryDimension?.name || dims[0]?.name || p.columns[0]?.name || '';
          const defaultCol = dims.find((d) => d.name !== defaultRow)?.name || '';
          const defaultVal = p.primaryMeasure?.name || '';

          setPivotRowDim(saved?.pivotRowDim && colSet.has(saved.pivotRowDim) ? saved.pivotRowDim : defaultRow);
          setPivotColDim(saved?.pivotColDim && colSet.has(saved.pivotColDim) ? saved.pivotColDim : defaultCol);
          setPivotValCol(saved?.pivotValCol && colSet.has(saved.pivotValCol) ? saved.pivotValCol : defaultVal);
          setPivotAgg(
            saved?.pivotAgg || (p.primaryMeasure?.isPercent ? 'AVG' : p.primaryMeasure ? 'SUM' : 'COUNT'),
          );
          setPivotShowPct(saved?.pivotShowPct ?? false);
        } else {
          setFilters((prev) => {
            const next = prev.filter((f) => colSet.has(f.column));
            return next.length === prev.length ? prev : next;
          });
          setSortCol((prev) => (prev && colSet.has(prev) ? prev : undefined));
          setPivotRowDim((prev) => (prev && colSet.has(prev) ? prev : p.columns[0]?.name || ''));
          setPivotColDim((prev) => (prev && colSet.has(prev) ? prev : ''));
          setPivotValCol((prev) => (prev && colSet.has(prev) ? prev : p.primaryMeasure?.name || ''));
        }

        // Default cleanCol to first column that actually has missing values if possible
        const colWithNulls = p.columns.find((c) => c.nullCount > 0)?.name;
        setCleanCol((prev) => (prev && colSet.has(prev) ? prev : colWithNulls || p.columns[0]?.name || ''));
      } catch (err) {
        setGridError(err instanceof Error ? err.message : 'Unable to profile table.');
      } finally {
        setLoadingProfile(false);
      }
    },
    [activeTable, currentAnalyzedTable],
  );

  useEffect(() => {
    void refreshProfile(false);
  }, [refreshProfile]);

  // Persist per-table Explore UI state up to workspace store
  useEffect(() => {
    if (!activeTable || hydratedTableRef.current !== activeTable || !onPersistTableState) return;
    const nextState: PersistedTableExploreState = {
      mode,
      search,
      filters,
      sortCol,
      sortDir,
      pageSize,
      pivotRowDim,
      pivotColDim,
      pivotValCol,
      pivotAgg,
      pivotShowPct,
      sandboxUnlocked,
      appliedSteps,
    };
    const serialized = JSON.stringify({ activeTable, nextState });
    if (serialized === lastPersistedJsonRef.current) return;
    lastPersistedJsonRef.current = serialized;
    onPersistTableState(activeTable, nextState);
  }, [
    activeTable,
    mode,
    search,
    filters,
    sortCol,
    sortDir,
    pageSize,
    pivotRowDim,
    pivotColDim,
    pivotValCol,
    pivotAgg,
    pivotShowPct,
    sandboxUnlocked,
    appliedSteps,
    onPersistTableState,
  ]);

  // Execute live grid query whenever search/filters/sort/page changes
  useEffect(() => {
    if (!profile || mode !== 'grid') return;
    let cancelled = false;
    setLoadingGrid(true);
    setGridError('');

    const timer = window.setTimeout(async () => {
      try {
        const res = await queryTableGrid({
          tableName: profile.tableName,
          columns: profile.columns.map((c) => c.name),
          search,
          filters,
          sortCol,
          sortDir,
          page,
          pageSize,
        });
        if (!cancelled) {
          setGridData(res.result);
          setRowNumbers(res.rowNumbers);
          setFilteredCount(res.filteredCount);
        }
      } catch (err) {
        if (!cancelled) {
          setGridError(err instanceof Error ? err.message : 'Query failed.');
        }
      } finally {
        if (!cancelled) setLoadingGrid(false);
      }
    }, search ? 140 : 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [profile, mode, search, filters, sortCol, sortDir, page, pageSize]);

  // Scan table health metrics whenever Clean Data drawer is open
  useEffect(() => {
    if (!cleanOpen || !profile || mode !== 'grid') return;
    let cancelled = false;
    void scanTableHealthMetrics(profile.tableName, profile.columns)
      .then((rep) => {
        if (!cancelled) {
          setHealthReport(rep);
          // Auto-select a column with missing values if user hasn't picked one with missing values
          if (cleanOp === 'fill_nulls' && rep.missingByCol.length > 0) {
            const currentHasMissing = rep.missingByCol.some((m) => m.column === cleanCol);
            if (!currentHasMissing) {
              setCleanCol(rep.missingByCol[0].column);
            }
          }
        }
      })
      .catch(() => {
        if (!cancelled) setHealthReport(null);
      });
    return () => {
      cancelled = true;
    };
  }, [cleanOpen, profile, mode, cleanOp, cleanCol]);

  // Live preview of Smart Missing Value Imputation whenever fill_nulls parameters change
  useEffect(() => {
    if (!cleanOpen || mode !== 'grid' || cleanOp !== 'fill_nulls' || !profile || !cleanCol) {
      setFillPreview(null);
      return;
    }
    let cancelled = false;
    setLoadingFillPreview(true);
    const timer = window.setTimeout(() => {
      void previewMissingValueImputations({
        tableName: profile.tableName,
        column: cleanCol,
        strategy: fillStrategy,
        customValue: fillValue,
        treatTokensAsMissing,
      })
        .then((plan) => {
          if (!cancelled) setFillPreview(plan);
        })
        .catch(() => {
          if (!cancelled) setFillPreview(null);
        })
        .finally(() => {
          if (!cancelled) setLoadingFillPreview(false);
        });
    }, 110);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [cleanOpen, mode, cleanOp, profile, cleanCol, fillStrategy, fillValue, treatTokensAsMissing]);

  // Execute Pivot Table whenever pivot controls change
  useEffect(() => {
    if (!profile || mode !== 'pivot' || !pivotRowDim) return;
    let cancelled = false;
    setLoadingPivot(true);

    const cfg: PivotConfig = {
      tableName: profile.tableName,
      rowDim: pivotRowDim,
      colDim: pivotColDim,
      valueCol: pivotValCol,
      agg: pivotAgg,
      showPctOfTotal: pivotShowPct,
    };

    void runPivotTable(cfg, profile)
      .then((res) => {
        if (!cancelled) setPivotResult(res);
      })
      .catch((err) => {
        if (!cancelled) {
          onToast(err instanceof Error ? err.message : 'Pivot calculation failed.', 'error');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingPivot(false);
      });

    return () => {
      cancelled = true;
    };
  }, [profile, mode, pivotRowDim, pivotColDim, pivotValCol, pivotAgg, pivotShowPct, onToast]);

  const handleToggleSort = (colName: string) => {
    setPage(0);
    if (sortCol === colName) {
      if (sortDir === 'ASC') setSortDir('DESC');
      else setSortCol(undefined);
    } else {
      setSortCol(colName);
      setSortDir('ASC');
    }
  };

  const handleHistogramFilter = (column: string, value: string) => {
    setMode('grid');
    setPage(0);
    setFilters((prev) => {
      const exists = prev.some((f) => f.column === column && f.value === value && f.operator === '=');
      if (exists) return prev.filter((f) => !(f.column === column && f.value === value));
      return [
        ...prev.filter((f) => f.column !== column),
        { id: `${column}-${Date.now()}`, column, operator: '=', value },
      ];
    });
  };

  const handleFormulaCreated = useCallback(
    async (updatedTable: ParsedTable, ddl: string, colName: string) => {
      setAppliedSteps((prev) => [
        ...prev,
        {
          id: `step_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          timestamp: Date.now(),
          op: 'formula',
          column: colName,
          summary: `Added formula column "${colName}"`,
          sqlStep: `-- Added formula column "${colName}" to "${activeTable}"`,
        },
      ]);
      onTableMutated(updatedTable, ddl);
      onToast(`Added calculated column "${colName}" to ${activeTable}.`, 'success');
      await refreshProfile(true);
    },
    [onTableMutated, onToast, activeTable, refreshProfile],
  );

  const pushUndoAndCommit = useCallback(
    async (
      res: {
        parsedTable: ParsedTable;
        ddl: string;
        summaryNote: string;
        sqlStep: string;
        undoBackupTable: string;
      },
      meta?: { op: string; column?: string },
    ) => {
      if (!profile) return;
      setUndoStackByTable((prev) => ({
        ...prev,
        [profile.tableName]: [...(prev[profile.tableName] || []), res.undoBackupTable],
      }));
      setAppliedSteps((prev) => [
        ...prev,
        {
          id: `step_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          timestamp: Date.now(),
          op: meta?.op || 'clean',
          column: meta?.column,
          summary: res.summaryNote,
          sqlStep: res.sqlStep,
        },
      ]);
      onTableMutated(res.parsedTable, res.ddl);
      onToast(res.summaryNote, 'success');
      await refreshProfile(true);
    },
    [profile, onTableMutated, onToast, refreshProfile],
  );

  const handleApplyClean = async () => {
    if (!profile) return;
    const opMeta = CLEAN_OPS.find((o) => o.id === cleanOp);
    if (opMeta?.needsCol && !cleanCol) {
      onToast('Select a column to transform.', 'info');
      return;
    }
    if (cleanOp === 'rename_col' && !renameNewName.trim()) {
      onToast('Enter a new name for the column.', 'info');
      return;
    }
    if (cleanOp === 'find_replace' && !findText) {
      onToast('Enter the value or text to find.', 'info');
      return;
    }
    if (cleanOp === 'fill_nulls' && fillStrategy === 'custom' && !fillValue.trim()) {
      onToast('Enter a custom replacement value.', 'info');
      return;
    }

    setCleaningBusy(true);
    try {
      const res = await applyTableCleaningTransform({
        tableName: profile.tableName,
        op: cleanOp,
        column: cleanCol || undefined,
        fillStrategy,
        fillValue,
        treatTokensAsMissing,
        addEstimatedFlagCol: cleanOp === 'fill_nulls' ? addEstimatedFlagCol : false,
        findText,
        replaceText,
        matchExactCell,
        caseSensitive,
        splitDelimiter,
        targetType: castTargetType,
        newColumnName: renameNewName,
        existingNotes: currentAnalyzedTable?.ingestionNotes,
        preserveFromTable: currentAnalyzedTable,
      });
      if (cleanOp === 'rename_col') setRenameNewName('');
      await pushUndoAndCommit(res, { op: cleanOp, column: cleanCol || undefined });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Cleaning transform failed.', 'error');
    } finally {
      setCleaningBusy(false);
    }
  };

  const handleUndoClean = async () => {
    if (!profile) return;
    const stack = undoStackByTable[profile.tableName] || [];
    const lastBackup = stack[stack.length - 1];
    if (!lastBackup) return;
    setCleaningBusy(true);
    try {
      const res = await undoTableCleaningTransform(
        profile.tableName,
        lastBackup,
        currentAnalyzedTable?.ingestionNotes,
        currentAnalyzedTable,
      );
      setUndoStackByTable((prev) => ({
        ...prev,
        [profile.tableName]: (prev[profile.tableName] || []).slice(0, -1),
      }));
      setAppliedSteps((prev) => prev.slice(0, -1));
      onTableMutated(res.parsedTable, res.ddl);
      onToast(`Reverted last edit on ${profile.tableName}.`, 'info');
      await refreshProfile(true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to undo last transform.', 'error');
    } finally {
      setCleaningBusy(false);
    }
  };

  const handleDuplicateWorkingCopy = async (targetName?: string) => {
    if (!profile) return;
    setCleaningBusy(true);
    try {
      const created = await duplicateTableAsWorkingCopy({
        sourceTable: profile.tableName,
        targetName,
        existingTableNames: schema.tables.map((t) => t.name),
        preserveFromTable: currentAnalyzedTable,
      });
      setEditingCell(null);
      if (onDerivedTableCreated) {
        onDerivedTableCreated(created.parsedTable, created.ddl, {
          switchToTable: true,
          unlockSandbox: true,
        });
      } else {
        onTableMutated(created.parsedTable, created.ddl);
      }
      onToast(
        `Created editable working copy "${created.targetTableName}" — original "${profile.tableName}" stays untouched.`,
        'success',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to duplicate working copy.', 'error');
    } finally {
      setCleaningBusy(false);
    }
  };

  const handleIsolateIncompleteRows = async (targetCol?: string) => {
    if (!profile) return;
    setCleaningBusy(true);
    try {
      const isolated = await isolateIncompleteRowsTable({
        tableName: profile.tableName,
        column: targetCol,
        treatTokensAsMissing,
        existingTableNames: schema.tables.map((t) => t.name),
      });
      if (onDerivedTableCreated) {
        onDerivedTableCreated(isolated.parsedTable, isolated.ddl, {
          switchToTable: true,
        });
      } else {
        onTableMutated(isolated.parsedTable, isolated.ddl);
      }
      onToast(
        `Isolated ${isolated.exceptionCount.toLocaleString()} incomplete row(s) into "${isolated.targetTableName}".`,
        'success',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'No incomplete rows to isolate.', 'info');
    } finally {
      setCleaningBusy(false);
    }
  };

  const handleCompareVsOriginal = async () => {
    if (!profile) return;
    setCleaningBusy(true);
    try {
      const baseline = await materializeOriginalBaselineCopy({
        sourceTable: profile.tableName,
        existingTableNames: schema.tables.map((t) => t.name),
        preserveFromTable: currentAnalyzedTable,
      });
      if (onDerivedTableCreated) {
        onDerivedTableCreated(baseline.parsedTable, baseline.ddl, {
          openDiffAgainst: profile.tableName,
        });
      }
      onToast(`Opened Diff: "${baseline.targetTableName}" vs "${profile.tableName}".`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to compare against original.', 'error');
    } finally {
      setCleaningBusy(false);
    }
  };

  const handleResetToOriginal = async () => {
    if (!profile) return;
    setCleaningBusy(true);
    try {
      const restored = await resetTableToOriginalBaseline(
        profile.tableName,
        currentAnalyzedTable,
      );
      setUndoStackByTable((prev) => ({
        ...prev,
        [profile.tableName]: [],
      }));
      setAppliedSteps([]);
      onTableMutated(restored.parsedTable, restored.ddl);
      onToast(`Restored "${profile.tableName}" to untouched original source data.`, 'success');
      await refreshProfile(true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to reset table.', 'error');
    } finally {
      setCleaningBusy(false);
    }
  };

  const fullSqlRecipeText = useMemo(() => {
    if (appliedSteps.length === 0) return '';
    return [
      `-- SchemaBrief Local Cleaning Recipe for "${activeTable}"`,
      `-- Generated ${new Date().toISOString().slice(0, 19).replace('T', ' ')}`,
      '',
      ...appliedSteps.map((st, idx) => `-- Step ${idx + 1}: ${st.summary}\n${st.sqlStep}`),
    ].join('\n\n');
  }, [appliedSteps, activeTable]);

  const handleCopySqlRecipe = () => {
    if (!fullSqlRecipeText || typeof navigator === 'undefined' || !navigator.clipboard) return;
    void navigator.clipboard.writeText(fullSqlRecipeText).then(() => {
      setCopiedSqlRecipe(true);
      onToast('Copied DuckDB SQL cleaning recipe to clipboard.', 'success');
      window.setTimeout(() => setCopiedSqlRecipe(false), 1600);
    });
  };

  const handleSaveCellEdit = async (nextVal: string, setNull: boolean) => {
    if (!profile || !editingCell) return;
    setCleaningBusy(true);
    try {
      const res = await updateTableCellLocal({
        tableName: profile.tableName,
        rowNumber: editingCell.rowNumber,
        column: editingCell.column.name,
        value: nextVal,
        setNull,
        existingNotes: currentAnalyzedTable?.ingestionNotes,
        preserveFromTable: currentAnalyzedTable,
      });
      setEditingCell(null);
      await pushUndoAndCommit(res, { op: 'cell_edit', column: editingCell.column.name });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update cell.', 'error');
    } finally {
      setCleaningBusy(false);
    }
  };

  const handleDeleteSingleRow = async (rowNum: number) => {
    if (!profile) return;
    setCleaningBusy(true);
    try {
      const res = await deleteTableRowLocal({
        tableName: profile.tableName,
        rowNumber: rowNum,
        existingNotes: currentAnalyzedTable?.ingestionNotes,
        preserveFromTable: currentAnalyzedTable,
      });
      setEditingCell(null);
      await pushUndoAndCommit(res, { op: 'delete_row' });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to delete row.', 'error');
    } finally {
      setCleaningBusy(false);
    }
  };

  const handleInsertLocalRow = async (valuesByCol: Record<string, string | null>) => {
    if (!profile) return;
    setCleaningBusy(true);
    try {
      const res = await insertTableRowLocal({
        tableName: profile.tableName,
        valuesByCol,
        existingNotes: currentAnalyzedTable?.ingestionNotes,
        preserveFromTable: currentAnalyzedTable,
      });
      setAddRowOpen(false);
      await pushUndoAndCommit(res, { op: 'insert_row' });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to add row.', 'error');
    } finally {
      setCleaningBusy(false);
    }
  };

  const handleExportPivotXlsx = () => {
    if (!pivotResult) return;
    const cols = [pivotResult.rowDim, ...pivotResult.colValues, 'Row Total'];
    const rows = pivotResult.rows.map((r) => {
      const obj: Record<string, unknown> = { [pivotResult.rowDim]: r.rowKey };
      for (const cv of pivotResult.colValues) obj[cv] = r.cells[cv] ?? 0;
      obj['Row Total'] = r.rowTotal;
      return obj;
    });
    const totalRow: Record<string, unknown> = { [pivotResult.rowDim]: 'Grand Total' };
    for (const cv of pivotResult.colValues) totalRow[cv] = pivotResult.colTotals[cv] ?? 0;
    totalRow['Row Total'] = pivotResult.grandTotal;
    rows.push(totalRow);

    exportRowsToXlsxFile(`${activeTable}_pivot`, 'Pivot', cols, rows);
    onToast('Exported Pivot Table to Excel (.xlsx).', 'success');
  };

  const totalPages = Math.max(1, Math.ceil(filteredCount / pageSize));
  const colMetaMap = useMemo(
    () => new Map((profile?.columns || []).map((c) => [c.name, c])),
    [profile],
  );
  const numericCols = useMemo(
    () => (profile?.columns || []).filter((c) => c.isNumeric),
    [profile],
  );
  const missingCountMap = useMemo(
    () => new Map((healthReport?.missingByCol || []).map((m) => [m.column, m.count])),
    [healthReport],
  );
  const undoCount = (undoStackByTable[activeTable] || []).length;
  const selectedCleanColMeta = cleanCol ? colMetaMap.get(cleanCol) : undefined;
  const hasBaselineReset = hasOriginalBaseline(activeTable);
  const showTransactionalFillWarning =
    cleanOp === 'fill_nulls' &&
    Boolean(cleanCol) &&
    isEstimatedFillStrategy(fillStrategy) &&
    isTransactionalOrIdColumn(cleanCol);

  const fillApplyDisabled =
    cleaningBusy ||
    (cleanOp === 'fill_nulls' &&
      ((fillStrategy === 'custom' && !fillValue.trim()) ||
        (fillPreview !== null && fillPreview.filledCount === 0)));

  const transformMenuItems: ActionDropdownItem[] = [
    {
      id: 'clean',
      label: cleanOpen ? 'Close Clean Data Panel' : 'Clean Data',
      description: 'Smart fill, trim spaces, deduplicate, find & replace',
      icon: <Wand2 className="w-4 h-4" />,
      active: cleanOpen,
      onSelect: () => {
        setMode('grid');
        setCleanOpen((v) => !v);
      },
    },
    ...(profile
      ? [
          {
            id: 'sandbox',
            label: sandboxUnlocked ? 'Lock Source (Read-only)' : 'Unlock Sandbox Edit',
            description: sandboxUnlocked
              ? 'Protect rows from manual edits again'
              : 'Allow inline cell edits & new rows (baseline stays recoverable)',
            icon: sandboxUnlocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />,
            active: sandboxUnlocked,
            dividerBefore: true,
            onSelect: () => {
              const next = !sandboxUnlocked;
              setMode('grid');
              setSandboxUnlocked(next);
              onToast(
                next
                  ? `Sandbox Edit Mode enabled on ${profile.tableName}. Original baseline stays recoverable.`
                  : `Source Locked on ${profile.tableName} (read-only protection).`,
                'info',
              );
            },
          } satisfies ActionDropdownItem,
          {
            id: 'add-row',
            label: 'Add Row',
            description: sandboxUnlocked ? 'Insert a new local row' : 'Unlock Sandbox Edit first',
            icon: <Plus className="w-4 h-4" />,
            disabled: !sandboxUnlocked,
            onSelect: () => {
              setMode('grid');
              setAddRowOpen(true);
            },
          } satisfies ActionDropdownItem,
        ]
      : []),
    {
      id: 'formula',
      label: 'Add Formula Column',
      description: 'Compute a new column with SQL expressions',
      icon: <Calculator className="w-4 h-4" />,
      dividerBefore: true,
      onSelect: () => setFormulaOpen(true),
    },
    ...(undoCount > 0
      ? [
          {
            id: 'undo',
            label: 'Undo Last Change',
            description: 'Revert the most recent local edit or cleaning step',
            badge: String(undoCount),
            icon: <Undo2 className="w-4 h-4" />,
            disabled: cleaningBusy,
            dividerBefore: true,
            onSelect: () => void handleUndoClean(),
          } satisfies ActionDropdownItem,
        ]
      : []),
  ];

  const exportMenuItems: ActionDropdownItem[] =
    mode === 'pivot' && pivotResult
      ? [
          {
            id: 'pivot-xlsx',
            label: 'Export Pivot (.xlsx)',
            description: 'Download cross-tab summary with Grand Total',
            icon: <FileSpreadsheet className="w-4 h-4" />,
            onSelect: handleExportPivotXlsx,
          },
        ]
      : gridData
        ? [
            {
              id: 'grid-csv',
              label: 'Export as CSV (.csv)',
              description: 'Formula-safe download of the current table view',
              icon: <Download className="w-4 h-4" />,
              onSelect: () => {
                exportRowsToCsvFile(activeTable, gridData.columns, gridData.rows);
                onToast('Exported current view to CSV.', 'success');
              },
            },
            {
              id: 'grid-xlsx',
              label: 'Export as Excel (.xlsx)',
              description: 'Formatted Excel workbook sheet for sharing',
              icon: <FileSpreadsheet className="w-4 h-4" />,
              onSelect: () => {
                exportRowsToXlsxFile(activeTable, activeTable, gridData.columns, gridData.rows);
                onToast('Exported current view to Excel (.xlsx).', 'success');
              },
            },
          ]
        : [];

  const nullColCount = useMemo(
    () => (profile?.columns || []).filter((c) => c.nullPct > 0).length,
    [profile],
  );

  return (
    <div className="lg:h-full lg:min-h-0 flex flex-col gap-2 lg:overflow-hidden">
      {/* Unified Single-Row h-9 Toolbar: Table + Mode Switcher | Grouped Transform & Export */}
      <div className="shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0">
          {schema.tables.length > 1 && (
            <select
              aria-label="Active table"
              value={activeTable}
              onChange={(e) => onSelectTable(e.target.value)}
              className="w-full sm:w-auto min-w-0 h-9 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] text-[12.5px] font-mono font-semibold text-[var(--fg)] focus:border-[var(--accent)] focus:outline-none truncate"
            >
              {schema.tables.map((t) => (
                <option key={t.name} value={t.name}>
                  {t.name} ({(t.rowCountHint ?? 0).toLocaleString()} rows)
                </option>
              ))}
            </select>
          )}

          {/* Segmented Mode Control (standardized h-9) */}
          <div className="w-full sm:w-auto h-9 grid grid-cols-3 sm:inline-flex items-center p-0.5 rounded-lg bg-[var(--surface-alt)] border border-[var(--border)]">
            {(
              [
                { id: 'grid', label: 'Data Grid', mobileLabel: 'Grid', icon: Table2 },
                { id: 'pivot', label: 'Pivot', mobileLabel: 'Pivot', icon: BarChart3 },
                { id: 'audit', label: 'Audit', mobileLabel: 'Audit', icon: Info },
              ] as const
            ).map((m) => {
              const Icon = m.icon;
              const active = mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMode(m.id)}
                  className={`cursor-pointer h-full px-2.5 sm:px-3 rounded-md text-[12.5px] font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap ${
                    active
                      ? 'bg-[var(--surface)] text-[var(--fg)] shadow-2xs border border-[var(--border)]/80'
                      : 'text-[var(--muted)] hover:text-[var(--fg)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="sm:hidden">{m.mobileLabel}</span>
                  <span className="hidden sm:inline">{m.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Group: Standardized Dropdown Actions */}
        <div className="flex items-center justify-end gap-2 shrink-0">
          {undoCount > 0 && (
            <button
              type="button"
              disabled={cleaningBusy}
              onClick={() => void handleUndoClean()}
              title="Undo last local edit or cleaning step"
              className="cursor-pointer h-9 px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] text-[12.5px] font-medium text-[var(--fg)] hover:border-[var(--accent)] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>Undo</span>
              <span className="font-mono text-[10.5px] tabular-nums text-[var(--accent-text)]">
                {undoCount}
              </span>
            </button>
          )}

          <ActionDropdown
            label="Transform"
            ariaLabel="Transform and edit data"
            icon={<SlidersHorizontal className="w-3.5 h-3.5" />}
            badge={sandboxUnlocked ? 'Edit' : undefined}
            items={transformMenuItems}
          />

          <ActionDropdown
            label="Export"
            ariaLabel="Export current view"
            icon={<Download className="w-3.5 h-3.5" />}
            items={exportMenuItems}
            variant="primary"
            disabled={exportMenuItems.length === 0}
          />
        </div>
      </div>

      {/* Compact Data Governance & Applied Steps Status Strip (when modified) */}
      {(appliedSteps.length > 0 || hasBaselineReset) && profile && (
        <div className="panel-enter shrink-0 px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/60 flex flex-wrap items-center justify-between gap-2 text-[12px]">
          <div className="flex items-center gap-2 text-[var(--fg)] min-w-0">
            <ShieldCheck className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
            <span className="font-mono font-medium truncate">
              Working Copy · {appliedSteps.length} step{appliedSteps.length === 1 ? '' : 's'} applied
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onDerivedTableCreated && hasBaselineReset && (
              <button
                type="button"
                disabled={cleaningBusy}
                onClick={() => void handleCompareVsOriginal()}
                className="cursor-pointer min-h-[32px] px-2.5 rounded-md border border-[var(--border-strong)] bg-[var(--surface)] text-[12px] font-medium text-[var(--fg)] hover:border-[var(--accent)] inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <GitCompareArrows className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>Compare vs Original</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setMode('audit')}
              className="cursor-pointer min-h-[32px] px-2.5 rounded-md border border-[var(--border-strong)] bg-[var(--surface)] text-[12px] font-medium text-[var(--fg)] hover:border-[var(--accent)] inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <History className="w-3.5 h-3.5" />
              <span>SQL Recipe</span>
            </button>
            {hasBaselineReset && (
              <button
                type="button"
                disabled={cleaningBusy}
                onClick={() => void handleResetToOriginal()}
                className="cursor-pointer min-h-[32px] px-2.5 rounded-md border border-rose-500/35 text-rose-700 dark:text-rose-300 bg-[var(--surface)] hover:bg-rose-50 dark:hover:bg-rose-950/30 text-[12px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset to Original</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Inline Browser-Local Data Cleaning & Quick Transform Studio */}
      {mode === 'grid' && cleanOpen && profile && (
        <section className="panel-enter shrink-0 max-h-[38vh] overflow-y-auto sidebar-scroll rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] p-3.5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--fg)]">
                <Sparkles className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                <span>Data Sanitization &amp; Prep Studio</span>
              </div>
              <p className="text-[12px] text-[var(--muted)]">
                Applied as reversible steps with SQL audit log and an untouched original baseline.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={cleaningBusy}
                onClick={() => void handleDuplicateWorkingCopy()}
                className="cursor-pointer min-h-[36px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[12px] font-medium text-[var(--fg)] hover:border-[var(--accent)] inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Duplicate Working Copy</span>
              </button>
              <button
                type="button"
                onClick={() => setCleanOpen(false)}
                aria-label="Close data cleaning studio"
                className="cursor-pointer min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-alt)] shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Real Live Data Health Check & Quick-Select Actions */}
          {healthReport && (
            <div className="pt-2 border-t border-[var(--border)] flex flex-wrap items-center gap-2 text-[12px]">
              <span className="text-[var(--muted)] font-medium">Health Check:</span>
              {healthReport.missingByCol.length === 0 &&
              healthReport.whitespaceByCol.length === 0 &&
              healthReport.duplicateRows === 0 ? (
                <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>No missing cells, extra spaces, or duplicate rows detected</span>
                </span>
              ) : (
                <>
                  {healthReport.missingByCol.slice(0, 3).map((m) => (
                    <button
                      key={`miss-${m.column}`}
                      type="button"
                      onClick={() => {
                        const isTx = isTransactionalOrIdColumn(m.column);
                        setCleanOp('fill_nulls');
                        setCleanCol(m.column);
                        setFillStrategy(isTx ? 'smart_lookup' : 'smart');
                        setAddEstimatedFlagCol(!isTx);
                      }}
                      className="cursor-pointer min-h-[32px] px-2.5 rounded-md border border-amber-500/40 bg-amber-50/60 dark:bg-amber-950/25 text-amber-800 dark:text-amber-200 font-medium hover:border-amber-500 whitespace-nowrap"
                    >
                      Fix {m.count} missing in {m.column}
                    </button>
                  ))}
                  {healthReport.missingByCol.length > 0 && (
                    <button
                      type="button"
                      disabled={cleaningBusy}
                      onClick={() => void handleIsolateIncompleteRows()}
                      className="cursor-pointer min-h-[32px] px-2.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg)] text-[var(--fg)] font-medium hover:border-[var(--accent)] whitespace-nowrap"
                    >
                      Isolate Incomplete Rows (Exceptions)
                    </button>
                  )}
                  {healthReport.whitespaceByCol.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setCleanOp('trim');
                        setCleanCol('');
                      }}
                      className="cursor-pointer min-h-[32px] px-2.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg)] text-[var(--fg)] font-medium hover:border-[var(--accent)] whitespace-nowrap"
                    >
                      Trim extra spaces ({healthReport.whitespaceByCol.reduce((s, x) => s + x.count, 0)} cells)
                    </button>
                  )}
                  {healthReport.duplicateRows > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setCleanOp('deduplicate');
                        setCleanCol('');
                      }}
                      className="cursor-pointer min-h-[32px] px-2.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg)] text-[var(--fg)] font-medium hover:border-[var(--accent)] whitespace-nowrap"
                    >
                      Remove {healthReport.duplicateRows} duplicate row{healthReport.duplicateRows === 1 ? '' : 's'}
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          {/* Primary Cleaning Controls Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
            <div className="lg:col-span-4 space-y-1">
              <label className="text-[11.5px] font-medium text-[var(--muted)]">Transform Action</label>
              <select
                value={cleanOp}
                onChange={(e) => setCleanOp(e.target.value as TableCleanOp)}
                className="w-full min-h-[42px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[13px] font-medium text-[var(--fg)]"
              >
                {CLEAN_OPS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-4 space-y-1">
              <label className="text-[11.5px] font-medium text-[var(--muted)]">Target Column</label>
              <select
                value={cleanCol}
                onChange={(e) => setCleanCol(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] font-mono text-[12.5px] text-[var(--fg)]"
              >
                {cleanOp === 'trim' && <option value="">All text columns</option>}
                {cleanOp === 'find_replace' && <option value="">All text columns</option>}
                {cleanOp === 'deduplicate' && <option value="">All columns (exact row match)</option>}
                {cleanOp === 'drop_null_rows' && <option value="">Completely blank rows only</option>}
                {profile.columns.map((c) => {
                  const missCnt = missingCountMap.get(c.name) || 0;
                  return (
                    <option key={c.name} value={c.name}>
                      {c.name} ({c.rawType.replace(/\(.+\)/, '')}
                      {missCnt > 0 ? ` · ${missCnt} missing` : ''})
                    </option>
                  );
                })}
              </select>
            </div>

            {cleanOp === 'fill_nulls' && (
              <div className="lg:col-span-4 space-y-1">
                <label className="text-[11.5px] font-medium text-[var(--muted)]">Fill Method</label>
                <select
                  value={fillStrategy}
                  onChange={(e) => {
                    const next = e.target.value as FillMissingStrategy;
                    setFillStrategy(next);
                    setAddEstimatedFlagCol(isEstimatedFillStrategy(next));
                  }}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[13px] text-[var(--fg)]"
                >
                  <optgroup label="Deterministic Rules (No Guessing)">
                    <option value="smart_lookup">Peer Column Match Only (Verified Lookup)</option>
                    <option value="ffill">Copy Row Above (Forward Fill)</option>
                    <option value="bfill">Copy Row Below (Backward Fill)</option>
                    <option value="custom">Custom Rule (e.g. &quot;Unknown&quot;)…</option>
                  </optgroup>
                  <optgroup label="Statistical / Time-Series Estimates">
                    <option value="smart">Auto-Fit Estimate (Context + Before/After)</option>
                    <option value="interpolate">Linear Step (Between Before &amp; After)</option>
                    <option value="mode">Most Common Value (Mode)</option>
                    {selectedCleanColMeta?.isNumeric && (
                      <>
                        <option value="mean">Column Average (Mean)</option>
                        <option value="median">Column Median (Middle)</option>
                        <option value="zero">0 (Zero)</option>
                      </>
                    )}
                  </optgroup>
                </select>
              </div>
            )}

            {cleanOp === 'cast_type' && (
              <div className="lg:col-span-4 space-y-1">
                <label className="text-[11.5px] font-medium text-[var(--muted)]">Convert To</label>
                <select
                  value={castTargetType}
                  onChange={(e) =>
                    setCastTargetType(e.target.value as 'VARCHAR' | 'DOUBLE' | 'BIGINT' | 'DATE')
                  }
                  className="w-full min-h-[42px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] font-mono text-[12.5px] text-[var(--fg)]"
                >
                  <option value="DOUBLE">DOUBLE (Decimal Number)</option>
                  <option value="BIGINT">BIGINT (Whole Integer)</option>
                  <option value="DATE">DATE (YYYY-MM-DD, MM/DD/YYYY)</option>
                  <option value="VARCHAR">VARCHAR (Text)</option>
                </select>
              </div>
            )}

            {cleanOp === 'rename_col' && (
              <div className="lg:col-span-4 space-y-1">
                <label className="text-[11.5px] font-medium text-[var(--muted)]">New Name</label>
                <input
                  type="text"
                  value={renameNewName}
                  onChange={(e) => setRenameNewName(e.target.value)}
                  placeholder="e.g. clean_column_name"
                  className="w-full min-h-[42px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] font-mono text-[12.5px] text-[var(--fg)]"
                />
              </div>
            )}

            {cleanOp === 'split_col' && (
              <div className="lg:col-span-4 space-y-1">
                <label className="text-[11.5px] font-medium text-[var(--muted)]">Split Delimiter</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={splitDelimiter}
                    onChange={(e) => setSplitDelimiter(e.target.value)}
                    placeholder=","
                    className="w-20 min-h-[42px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] font-mono text-[13px] text-[var(--fg)] text-center"
                  />
                  {[
                    { label: 'Comma', val: ',' },
                    { label: 'Space', val: ' ' },
                    { label: 'Dash', val: '-' },
                    { label: '@', val: '@' },
                  ].map((d) => (
                    <button
                      key={d.label}
                      type="button"
                      onClick={() => setSplitDelimiter(d.val)}
                      className={`cursor-pointer min-h-[38px] px-2.5 rounded-md border text-[12px] font-medium ${
                        splitDelimiter === d.val
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                          : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--fg)]'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Extra Inputs & Options Row for Fill Missing / Find & Replace */}
          {cleanOp === 'fill_nulls' && (
            <div className="space-y-3 pt-1">
              {showTransactionalFillWarning && (
                <div className="rounded-lg border border-amber-500/45 bg-amber-50/70 dark:bg-amber-950/25 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-[12px]">
                  <div className="flex items-start gap-2 text-amber-900 dark:text-amber-200">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      <strong className="font-semibold">Audit Guardrail:</strong> &quot;{cleanCol}&quot; looks like an ID or financial field. Statistical estimates synthesize values—use Peer Match or Isolate Exceptions for accounting/audit integrity.
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setFillStrategy('smart_lookup')}
                      className="cursor-pointer min-h-[32px] px-2.5 rounded-md border border-amber-600/35 bg-[var(--surface)] text-amber-900 dark:text-amber-100 font-medium whitespace-nowrap"
                    >
                      Peer Match Only
                    </button>
                    <button
                      type="button"
                      disabled={cleaningBusy}
                      onClick={() => void handleIsolateIncompleteRows(cleanCol)}
                      className="cursor-pointer min-h-[32px] px-2.5 rounded-md border border-amber-600/35 bg-[var(--surface)] text-amber-900 dark:text-amber-100 font-medium whitespace-nowrap"
                    >
                      Isolate Exceptions
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                {fillStrategy === 'custom' ? (
                  <div className="flex-1 max-w-sm space-y-1">
                    <label className="text-[11.5px] font-medium text-[var(--muted)]">
                      Custom Replacement Value
                    </label>
                    <input
                      type="text"
                      value={fillValue}
                      onChange={(e) => setFillValue(e.target.value)}
                      placeholder="e.g. Unknown or 0"
                      className="w-full min-h-[42px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[13px] text-[var(--fg)]"
                    />
                  </div>
                ) : (
                  <p className="text-[12px] text-[var(--muted)]">
                    {fillStrategy === 'smart_lookup'
                      ? 'Deterministic match only: fills missing cells only when another column in the same row strictly determines the value (>=95% consistency).'
                      : fillStrategy === 'smart'
                        ? 'Analyzes correlated peer columns plus numeric/date/text trends before & after each gap (marks estimated fills for traceability).'
                        : fillStrategy === 'interpolate'
                          ? 'Calculates intermediate values linearly between the row before and row after each gap.'
                          : fillStrategy === 'ffill'
                            ? 'Copies the closest valid value above downward into blank gaps (ideal for Excel merged headers).'
                            : fillStrategy === 'bfill'
                              ? 'Pulls the closest valid value below upward into gaps.'
                              : 'Fills gaps using the selected column summary value.'}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-4 shrink-0">
                  <label className="inline-flex items-center gap-2 text-[12px] text-[var(--fg)] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={treatTokensAsMissing}
                      onChange={(e) => setTreatTokensAsMissing(e.target.checked)}
                      className="w-4 h-4 accent-[var(--accent)]"
                    />
                    <span>Treat &quot;N/A&quot;, &quot;-&quot;, &quot;null&quot; as missing</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-[12px] text-[var(--fg)] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={addEstimatedFlagCol}
                      onChange={(e) => setAddEstimatedFlagCol(e.target.checked)}
                      className="w-4 h-4 accent-[var(--accent)]"
                    />
                    <span>Add &quot;{cleanCol}_is_estimated&quot; flag</span>
                  </label>
                </div>
              </div>

              {/* Live Before → After Imputation Preview */}
              <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] overflow-hidden">
                <div className="px-3.5 py-2 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2 text-[12px]">
                  <span className="font-medium text-[var(--fg)]">
                    Live Preview · {cleanCol}
                  </span>
                  {loadingFillPreview ? (
                    <span className="inline-flex items-center gap-1.5 text-[var(--muted)]">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />
                      <span>Analyzing rows…</span>
                    </span>
                  ) : fillPreview ? (
                    <span className="font-mono tabular-nums text-[var(--muted)]">
                      {fillPreview.filledCount > 0
                        ? `${fillPreview.filledCount} cell${fillPreview.filledCount === 1 ? '' : 's'} (${fillPreview.deterministicCount} verified · ${fillPreview.estimatedCount} estimated)`
                        : '0 fillable cells'}
                    </span>
                  ) : null}
                </div>

                {fillPreview && fillPreview.patches.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[12px]">
                      <thead>
                        <tr className="bg-[var(--surface-alt)]/60 border-b border-[var(--border)] text-[var(--muted)]">
                          <th className="px-3 py-1.5 font-medium whitespace-nowrap">Row</th>
                          <th className="px-3 py-1.5 font-medium whitespace-nowrap">Current</th>
                          <th className="px-3 py-1.5 font-medium whitespace-nowrap text-[var(--accent-text)]">
                            Suggested Value
                          </th>
                          <th className="px-3 py-1.5 font-medium whitespace-nowrap">Basis</th>
                          <th className="px-3 py-1.5 font-medium">How It Fits</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]">
                        {fillPreview.patches.slice(0, 4).map((p) => (
                          <tr key={p.rowNumber}>
                            <td className="px-3 py-1.5 font-mono tabular-nums text-[var(--muted)] whitespace-nowrap">
                              #{p.rowNumber}
                            </td>
                            <td className="px-3 py-1.5 font-mono text-rose-600 dark:text-rose-400 whitespace-nowrap">
                              {p.beforeRaw === null || p.beforeRaw === undefined || p.beforeRaw === ''
                                ? 'NULL'
                                : String(p.beforeRaw)}
                            </td>
                            <td className="px-3 py-1.5 font-mono font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                              {String(p.newValue)}
                            </td>
                            <td className="px-3 py-1.5 font-mono text-[11px] whitespace-nowrap">
                              <span
                                className={
                                  p.isEstimated
                                    ? 'text-amber-700 dark:text-amber-300'
                                    : 'text-emerald-700 dark:text-emerald-400'
                                }
                              >
                                {p.isEstimated ? 'Estimated' : 'Verified'}
                              </span>
                            </td>
                            <td className="px-3 py-1.5 text-[var(--muted)]">
                              {p.reason}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {fillPreview.patches.length > 4 && (
                      <div className="px-3 py-1.5 text-[11.5px] text-[var(--muted)] border-t border-[var(--border)] bg-[var(--surface-alt)]/30">
                        + {(fillPreview.patches.length - 4).toLocaleString()} more missing cells ready to fill
                      </div>
                    )}
                  </div>
                ) : !loadingFillPreview && fillPreview ? (
                  <div className="px-3.5 py-2.5 text-[12px] text-[var(--muted)] flex flex-wrap items-center justify-between gap-2">
                    <span>{fillPreview.summary}</span>
                    {fillPreview.missingCount > 0 && (
                      <button
                        type="button"
                        disabled={cleaningBusy}
                        onClick={() => void handleIsolateIncompleteRows(cleanCol)}
                        className="cursor-pointer text-[12px] font-medium text-[var(--accent-text)] hover:underline"
                      >
                        Isolate {fillPreview.missingCount} incomplete rows →
                      </button>
                    )}
                  </div>
                ) : null}
              </div>
            </div>
          )}

          {cleanOp === 'find_replace' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end pt-1">
              <div className="lg:col-span-4 space-y-1">
                <label className="text-[11.5px] font-medium text-[var(--muted)]">Find Value / Text</label>
                <input
                  type="text"
                  value={findText}
                  onChange={(e) => setFindText(e.target.value)}
                  placeholder="e.g. N/A or Pending"
                  className="w-full min-h-[42px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[13px] text-[var(--fg)]"
                />
              </div>
              <div className="lg:col-span-4 space-y-1">
                <label className="text-[11.5px] font-medium text-[var(--muted)]">Replace With</label>
                <input
                  type="text"
                  value={replaceText}
                  onChange={(e) => setReplaceText(e.target.value)}
                  placeholder="Replacement text or number"
                  className="w-full min-h-[42px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[13px] text-[var(--fg)]"
                />
              </div>
              <div className="lg:col-span-4 flex flex-wrap items-center gap-4 min-h-[42px]">
                <label className="inline-flex items-center gap-2 text-[12.5px] text-[var(--fg)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={matchExactCell}
                    onChange={(e) => setMatchExactCell(e.target.checked)}
                    className="w-4 h-4 accent-[var(--accent)]"
                  />
                  <span>Exact cell</span>
                </label>
                <label className="inline-flex items-center gap-2 text-[12.5px] text-[var(--fg)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={caseSensitive}
                    onChange={(e) => setCaseSensitive(e.target.checked)}
                    className="w-4 h-4 accent-[var(--accent)]"
                  />
                  <span>Match case</span>
                </label>
              </div>
            </div>
          )}

          {/* Collapsible Applied Steps Log */}
          {appliedSteps.length > 0 && (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] overflow-hidden">
              <div className="px-3.5 py-2 flex items-center justify-between gap-2 text-[12px]">
                <button
                  type="button"
                  onClick={() => setStepsDrawerOpen((v) => !v)}
                  className="cursor-pointer inline-flex items-center gap-1.5 font-medium text-[var(--fg)] hover:text-[var(--accent-text)]"
                >
                  <History className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                  <span>
                    Applied Steps ({appliedSteps.length}) {stepsDrawerOpen ? '▾' : '▸'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleCopySqlRecipe}
                  className="cursor-pointer inline-flex items-center gap-1 text-[var(--accent-text)] font-medium hover:underline"
                >
                  <Copy className="w-3 h-3" />
                  <span>{copiedSqlRecipe ? 'Copied SQL' : 'Copy SQL Recipe'}</span>
                </button>
              </div>
              {stepsDrawerOpen && (
                <ol className="px-3.5 pb-2.5 pt-1 border-t border-[var(--border)] space-y-1 text-[12px] text-[var(--muted)] font-mono">
                  {appliedSteps.map((st, idx) => (
                    <li key={st.id} className="truncate">
                      {idx + 1}. {st.summary}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}

          {/* Action Footer */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2 border-t border-[var(--border)]">
            <span className="text-[12px] text-[var(--muted)]">
              {sandboxUnlocked
                ? 'Sandbox Edit Mode is ON: click any cell to edit, or lock Source Protection above.'
                : 'Source Locked: bulk cleaning tracks Applied Steps; unlock Sandbox Mode for manual cell edits.'}
            </span>
            <div className="flex items-center justify-end gap-2">
              {undoCount > 0 && (
                <button
                  type="button"
                  disabled={cleaningBusy}
                  onClick={() => void handleUndoClean()}
                  className="cursor-pointer min-h-[40px] px-3.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[12.5px] font-medium text-[var(--fg)] inline-flex items-center gap-1.5"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span>Undo Last</span>
                </button>
              )}
              <button
                type="button"
                disabled={fillApplyDisabled}
                onClick={() => void handleApplyClean()}
                className="cursor-pointer min-h-[40px] px-5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[13px] font-semibold hover:brightness-105 disabled:opacity-45 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                {cleaningBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Apply Clean Step</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Collapsible Live Column Profile Strip (smooth grid-rows reveal, off by default for max data space) */}
      {mode === 'grid' && (
        <div
          className="collapse-grid shrink-0"
          data-open={showProfiles ? 'true' : 'false'}
          aria-hidden={!showProfiles}
        >
          <section aria-label="Column distribution profiles" className="collapse-inner">
            <div className="pb-1">
              {loadingProfile ? (
                <div className="flex gap-2 overflow-x-auto pb-0.5 no-scrollbar">
                  {[1, 2, 3, 4, 5, 6].map((i) => (
                    <div key={i} className="w-[172px] h-[88px] shrink-0 rounded-xl skeleton-shimmer" />
                  ))}
                </div>
              ) : profile ? (
                <div className="flex gap-2 overflow-x-auto pb-0.5 sidebar-scroll">
                  {profile.columns.map((col) => {
                    const activeF = filters.find((f) => f.column === col.name);
                    return (
                      <div
                        key={col.name}
                        className={`w-[172px] shrink-0 rounded-xl border bg-[var(--surface)] p-2 flex flex-col justify-between gap-1 transition-colors ${
                          activeF ? 'border-[var(--accent)]' : 'border-[var(--border)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-semibold text-[var(--fg)] truncate">
                          {col.displayLabel}
                        </div>
                        <div className="text-[10.5px] font-mono text-[var(--muted)] truncate">
                          {col.rawType.replace(/\(.+\)/, '')} · {col.distinctCount.toLocaleString()}{' '}
                          unique
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onQuickChartColumn(profile.tableName, col.name)}
                        title={`Chart ${col.displayLabel}`}
                        aria-label={`Chart ${col.displayLabel}`}
                        className="cursor-pointer w-7 h-7 rounded-md text-[var(--muted)] hover:text-[var(--accent-text)] hover:bg-[var(--surface-alt)] inline-flex items-center justify-center shrink-0"
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <MiniHistogram
                      col={col}
                      onClickValue={(val) => handleHistogramFilter(col.name, val)}
                    />

                    <div className="flex items-center justify-between text-[10.5px] font-mono tabular-nums text-[var(--muted)] pt-0.5 border-t border-[var(--border)]/70">
                      <span className="truncate max-w-[125px]">
                        {col.isNumeric && col.min !== undefined && col.max !== undefined
                          ? `${formatCompactMetric(Number(col.min), { isCurrency: col.isCurrency, isPercent: col.isPercent })}–${formatCompactMetric(Number(col.max), { isCurrency: col.isCurrency, isPercent: col.isPercent })}`
                          : col.isDate && col.min && col.max
                            ? `${col.min.slice(0, 10)}–${col.max.slice(0, 10)}`
                            : col.bins[0]?.label || 'Text'}
                      </span>
                      <span className={col.nullPct > 0 ? 'text-amber-600 dark:text-amber-400' : ''}>
                        {col.nullPct > 0 ? `${col.nullPct}% null` : '0% null'}
                      </span>
                    </div>
                  </div>
                );
              })}
                </div>
              ) : null}
            </div>
          </section>
        </div>
      )}

      {/* MODE 1: INTERACTIVE SPREADSHEET GRID */}
      {mode === 'grid' && (
        <section
          key="explore-grid"
          className="view-switch flex-1 min-h-0 flex flex-col border border-[var(--border)] bg-[var(--surface)] rounded-xl overflow-hidden"
        >
          {/* Compact Search + Profiles Toggle + Active Filters + Mobile View Toggle */}
          <div className="shrink-0 px-3 py-2 border-b border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <div className="relative flex-1 max-w-md">
                <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(0);
                  }}
                  placeholder={`Search across all ${profile?.columns.length || 0} columns…`}
                  className="w-full h-8 pl-8 pr-8 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[12.5px] text-[var(--fg)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Clear search"
                    className="cursor-pointer absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[var(--muted)] hover:text-[var(--fg)]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Mobile Card vs Table Layout Toggle */}
              <div className="sm:hidden inline-flex items-center p-1 rounded-lg bg-[var(--surface-alt)] border border-[var(--border)] shrink-0">
                <button
                  type="button"
                  onClick={() => setMobileLayout('cards')}
                  aria-label="Mobile card view"
                  className={`cursor-pointer min-h-[32px] px-2.5 rounded text-[11.5px] font-medium inline-flex items-center gap-1 ${
                    mobileLayout === 'cards'
                      ? 'bg-[var(--surface)] text-[var(--fg)] shadow-xs'
                      : 'text-[var(--muted)]'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>Cards</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMobileLayout('table')}
                  aria-label="Mobile table view"
                  className={`cursor-pointer min-h-[32px] px-2.5 rounded text-[11.5px] font-medium inline-flex items-center gap-1 ${
                    mobileLayout === 'table'
                      ? 'bg-[var(--surface)] text-[var(--fg)] shadow-xs'
                      : 'text-[var(--muted)]'
                  }`}
                >
                  <Table2 className="w-3.5 h-3.5" />
                  <span>Sheet</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--muted)] font-mono tabular-nums">
              {filters.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilters((prev) => prev.filter((x) => x.id !== f.id))}
                  className="cursor-pointer inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[var(--accent-soft)] text-[var(--accent-text)] font-sans text-[12px] font-medium"
                >
                  <Filter className="w-3 h-3" />
                  <span>
                    {f.column} {f.operator} {f.value}
                  </span>
                  <X className="w-3 h-3" />
                </button>
              ))}
              {filters.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFilters([])}
                  className="cursor-pointer text-[12px] font-sans text-[var(--muted)] hover:text-[var(--fg)] underline"
                >
                  Clear all
                </button>
              )}
              <button
                type="button"
                aria-expanded={showProfiles}
                onClick={() => setShowProfiles((v) => !v)}
                className={`cursor-pointer h-8 px-2.5 rounded-lg border font-sans text-[12px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                  showProfiles
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg)] text-[var(--fg)] hover:border-[var(--accent)]'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5 shrink-0" />
                <span>Profiles</span>
                {profile && (
                  <span className="font-mono text-[10.5px] opacity-75 tabular-nums">
                    {profile.columns.length}
                  </span>
                )}
                {!showProfiles && nullColCount > 0 && (
                  <span className="hidden sm:inline font-mono text-[10.5px] text-amber-600 dark:text-amber-400">
                    · {nullColCount} null
                  </span>
                )}
              </button>
              <span className="whitespace-nowrap">
                {filteredCount.toLocaleString()} of {(profile?.rowCount ?? 0).toLocaleString()} rows
              </span>
            </div>
          </div>

          {gridError && (
            <div className="p-4 text-[13px] text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/20 border-b border-[var(--border)]">
              {gridError}
            </div>
          )}

          {/* MOBILE CARD VIEW (< sm when mobileLayout === 'cards') */}
          <div className={`${mobileLayout === 'cards' ? 'sm:hidden' : 'hidden'} divide-y divide-[var(--border)]`}>
            {loadingGrid && !gridData ? (
              <div className="p-4 space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-24 rounded-lg skeleton-shimmer" />
                ))}
              </div>
            ) : !gridData || gridData.rows.length === 0 ? (
              <div className="px-4 py-12 text-center text-[13.5px] text-[var(--muted)]">
                No rows match your current search or filter.
              </div>
            ) : (
              gridData.rows.map((row, rIdx) => {
                const rn = rowNumbers[rIdx] || page * pageSize + rIdx + 1;
                return (
                  <div key={rIdx} className="p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-[11.5px] text-[var(--muted)] font-mono tabular-nums">
                      <span>Row #{rn}</span>
                      {sandboxUnlocked && (
                        <button
                          type="button"
                          disabled={cleaningBusy}
                          onClick={() => void handleDeleteSingleRow(rn)}
                          className="cursor-pointer min-h-[32px] px-2 rounded text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 inline-flex items-center gap-1 font-sans"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {gridData.columns.map((col) => {
                        const meta = colMetaMap.get(col);
                        const val = row[col];
                        const isNull = val === null || val === undefined || val === '';
                        const formatted = formatCellValue(val, {
                          isCurrency: meta?.isCurrency,
                          isPercent: meta?.isPercent,
                          isDate: meta?.isDate,
                        });
                        return (
                          <button
                            key={col}
                            type="button"
                            onClick={() =>
                              meta &&
                              setEditingCell({
                                rowNumber: rn,
                                column: meta,
                                value: val,
                              })
                            }
                            className="cursor-pointer text-left p-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] hover:border-[var(--accent)] min-h-[48px]"
                          >
                            <div className="flex items-center justify-between gap-1 text-[10.5px] text-[var(--muted)]">
                              <span className="truncate">{meta?.displayLabel || col}</span>
                              {sandboxUnlocked && <Pencil className="w-2.5 h-2.5 opacity-60 shrink-0" />}
                            </div>
                            <div
                              className={`text-[12.5px] truncate mt-0.5 ${
                                meta?.isNumeric || meta?.isDate ? 'font-mono tabular-nums' : ''
                              } ${isNull ? 'text-[var(--muted)]/60 italic' : 'text-[var(--fg)] font-medium'}`}
                            >
                              {formatted}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* DESKTOP & SHEET TABLE VIEW */}
          <div
            className={`flex-1 min-h-0 overflow-auto sidebar-scroll ${
              mobileLayout === 'cards' ? 'hidden sm:block' : 'block'
            }`}
          >
            <table className="w-full border-collapse text-left">
              <thead className="sticky top-0 z-10 bg-[var(--surface-alt)] shadow-[0_1px_0_0_var(--border)]">
                <tr>
                  <th className="w-11 px-2.5 py-2 text-[11px] font-mono font-medium text-[var(--muted)] text-center select-none">
                    #
                  </th>
                  {(gridData?.columns || profile?.columns.map((c) => c.name) || []).map((col) => {
                    const meta = colMetaMap.get(col);
                    const sorted = sortCol === col;
                    return (
                      <th
                        key={col}
                        className={`px-3 py-2 text-[12px] font-semibold text-[var(--fg)] whitespace-nowrap select-none ${
                          meta?.isNumeric ? 'text-right' : 'text-left'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleToggleSort(col)}
                          className={`cursor-pointer inline-flex items-center gap-1 hover:text-[var(--accent-text)] ${
                            meta?.isNumeric ? 'flex-row-reverse' : ''
                          }`}
                        >
                          <span>{meta?.displayLabel || col}</span>
                          {sorted ? (
                            sortDir === 'ASC' ? (
                              <ArrowUp className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                            ) : (
                              <ArrowDown className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                            )
                          ) : (
                            <ArrowUpDown className="w-3 h-3 opacity-35" />
                          )}
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>

              <tbody className="divide-y divide-[var(--border)] text-[13px]">
                {loadingGrid && !gridData ? (
                  [1, 2, 3, 4, 5, 6].map((r) => (
                    <tr key={r}>
                      <td colSpan={Math.max(2, (profile?.columns.length || 4) + 1)} className="px-4 py-3">
                        <div className="h-4 rounded skeleton-shimmer" />
                      </td>
                    </tr>
                  ))
                ) : !gridData || gridData.rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={Math.max(2, (profile?.columns.length || 1) + 1)}
                      className="px-4 py-12 text-center text-[13.5px] text-[var(--muted)]"
                    >
                      No rows match your current search or filter.
                    </td>
                  </tr>
                ) : (
                  gridData.rows.map((row, rIdx) => {
                    const rn = rowNumbers[rIdx] || page * pageSize + rIdx + 1;
                    return (
                      <tr
                        key={rIdx}
                        className="hover:bg-[var(--surface-alt)]/55 transition-colors group"
                      >
                        <td className="px-2.5 py-1.5 text-center font-mono tabular-nums text-[11px] text-[var(--muted)] select-none">
                          {rn}
                        </td>
                        {gridData.columns.map((col) => {
                          const meta = colMetaMap.get(col);
                          const val = row[col];
                          const isNull = val === null || val === undefined || val === '';
                          const formatted = formatCellValue(val, {
                            isCurrency: meta?.isCurrency,
                            isPercent: meta?.isPercent,
                            isDate: meta?.isDate,
                          });
                          return (
                            <td
                              key={col}
                              onClick={() =>
                                meta &&
                                setEditingCell({
                                  rowNumber: rn,
                                  column: meta,
                                  value: val,
                                })
                              }
                              className={`px-3 py-1.5 whitespace-nowrap max-w-[260px] truncate cursor-pointer transition-colors hover:bg-[var(--accent-soft)]/40 ${
                                meta?.isNumeric
                                  ? 'text-right font-mono tabular-nums text-[12.5px]'
                                  : meta?.isDate
                                    ? 'font-mono tabular-nums text-[12.5px]'
                                    : ''
                              } ${isNull ? 'text-[var(--muted)]/55 italic' : 'text-[var(--fg)]'}`}
                              title={`${isNull ? 'NULL' : formatted} — ${sandboxUnlocked ? 'click to edit' : 'click to inspect'}`}
                            >
                              {formatted}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Compact Pagination Footer */}
          <div className="shrink-0 px-3 py-1.5 border-t border-[var(--border)] bg-[var(--surface-alt)]/40 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--muted)]">
            <div className="flex items-center gap-2">
              <span>Rows per page</span>
              <select
                aria-label="Rows per page"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(0);
                }}
                className="h-7 px-2 rounded border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--fg)] font-mono text-[12px]"
              >
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
                <option value={250}>250</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5 font-mono tabular-nums">
              <span className="mr-1">
                Page {page + 1} of {totalPages}
              </span>
              <button
                type="button"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                aria-label="Previous page"
                className="cursor-pointer h-7 w-7 inline-flex items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--fg)] hover:border-[var(--accent)] disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={page + 1 >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                aria-label="Next page"
                className="cursor-pointer h-7 w-7 inline-flex items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--fg)] hover:border-[var(--accent)] disabled:opacity-40"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </section>
      )}

      {/* MODE 2: EXCEL-STYLE PIVOT TABLE */}
      {mode === 'pivot' && profile && (
        <section
          key="explore-pivot"
          className="view-switch flex-1 min-h-0 overflow-y-auto sidebar-scroll space-y-3 pr-0.5"
        >
          <div className="border border-[var(--border)] bg-[var(--surface)] rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <div className="space-y-1">
              <label className="text-[11.5px] font-medium text-[var(--muted)]">Rows</label>
              <select
                value={pivotRowDim}
                onChange={(e) => setPivotRowDim(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[13px] text-[var(--fg)]"
              >
                {profile.columns.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.displayLabel}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[11.5px] font-medium text-[var(--muted)]">
                Columns (optional)
              </label>
              <select
                value={pivotColDim}
                onChange={(e) => setPivotColDim(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[13px] text-[var(--fg)]"
              >
                <option value="">None (1D summary)</option>
                {profile.columns
                  .filter((c) => c.name !== pivotRowDim)
                  .map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.displayLabel}
                    </option>
                  ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[11.5px] font-medium text-[var(--muted)]">Values</label>
              <select
                value={pivotValCol}
                onChange={(e) => {
                  const col = e.target.value;
                  setPivotValCol(col);
                  const meta = colMetaMap.get(col);
                  if (!col) setPivotAgg('COUNT');
                  else if (meta?.isPercent) setPivotAgg('AVG');
                  else if (pivotAgg === 'COUNT') setPivotAgg('SUM');
                }}
                className="w-full min-h-[40px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[13px] text-[var(--fg)]"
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
              <label className="text-[11.5px] font-medium text-[var(--muted)]">Summarize by</label>
              <select
                value={pivotAgg}
                onChange={(e) => setPivotAgg(e.target.value as AggOp)}
                className="w-full min-h-[40px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[13px] font-mono text-[var(--fg)]"
              >
                <option value="SUM">SUM</option>
                <option value="AVG">AVG</option>
                <option value="COUNT">COUNT</option>
                <option value="MIN">MIN</option>
                <option value="MAX">MAX</option>
              </select>
            </div>

            <label className="min-h-[40px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] flex items-center gap-2 text-[12.5px] font-medium text-[var(--fg)] cursor-pointer">
              <input
                type="checkbox"
                checked={pivotShowPct}
                onChange={(e) => setPivotShowPct(e.target.checked)}
                className="w-4 h-4 accent-[var(--accent)]"
              />
              <span>Show % of total</span>
            </label>
          </div>

          <div className="border border-[var(--border)] bg-[var(--surface)] rounded-xl overflow-hidden">
            {loadingPivot ? (
              <div className="p-10 flex items-center justify-center gap-2 text-[13px] text-[var(--muted)]">
                <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
                <span>Calculating pivot matrix in DuckDB-Wasm…</span>
              </div>
            ) : pivotResult ? (
              <div className="overflow-x-auto sidebar-scroll">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="bg-[var(--surface-alt)] border-b border-[var(--border)]">
                      <th className="sticky left-0 z-10 bg-[var(--surface-alt)] px-4 py-2.5 text-[12px] font-semibold text-[var(--fg)] border-r border-[var(--border)] whitespace-nowrap">
                        {colMetaMap.get(pivotResult.rowDim)?.displayLabel || pivotResult.rowDim}
                      </th>
                      {pivotResult.colValues.map((cv) => (
                        <th
                          key={cv}
                          className="px-3.5 py-2.5 text-right text-[12px] font-semibold text-[var(--fg)] whitespace-nowrap"
                        >
                          {cv}
                        </th>
                      ))}
                      {pivotResult.colDim && (
                        <th className="px-4 py-2.5 text-right text-[12px] font-bold text-[var(--accent-text)] bg-[var(--accent-soft)]/50 border-l border-[var(--border)] whitespace-nowrap">
                          Row Total
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)] text-[13px]">
                    {pivotResult.rows.map((r) => (
                      <tr key={r.rowKey} className="hover:bg-[var(--surface-alt)]/50">
                        <td className="sticky left-0 z-10 bg-[var(--surface)] px-4 py-2.5 font-medium text-[var(--fg)] border-r border-[var(--border)] whitespace-nowrap">
                          {r.rowKey}
                        </td>
                        {pivotResult.colValues.map((cv) => {
                          const v = r.cells[cv] ?? 0;
                          const pct =
                            pivotResult.grandTotal > 0
                              ? Math.round((v / pivotResult.grandTotal) * 1000) / 10
                              : 0;
                          return (
                            <td
                              key={cv}
                              className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[12.5px] text-[var(--fg)] whitespace-nowrap"
                            >
                              {pivotShowPct
                                ? `${pct}%`
                                : formatCellValue(v, {
                                    isCurrency: pivotResult.isCurrency,
                                    isPercent: pivotResult.isPercent,
                                  })}
                            </td>
                          );
                        })}
                        {pivotResult.colDim && (
                          <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-[12.5px] text-[var(--fg)] bg-[var(--surface-alt)]/35 border-l border-[var(--border)] whitespace-nowrap">
                            {pivotShowPct && pivotResult.grandTotal > 0
                              ? `${Math.round((r.rowTotal / pivotResult.grandTotal) * 1000) / 10}%`
                              : formatCellValue(r.rowTotal, {
                                  isCurrency: pivotResult.isCurrency,
                                  isPercent: pivotResult.isPercent,
                                })}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-[var(--surface-alt)] border-t-2 border-[var(--border-strong)] font-semibold">
                      <td className="sticky left-0 z-10 bg-[var(--surface-alt)] px-4 py-2.5 text-[12.5px] text-[var(--fg)] border-r border-[var(--border)]">
                        Grand Total
                      </td>
                      {pivotResult.colValues.map((cv) => {
                        const v = pivotResult.colTotals[cv] ?? 0;
                        return (
                          <td
                            key={cv}
                            className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[12.5px] text-[var(--fg)]"
                          >
                            {pivotShowPct && pivotResult.grandTotal > 0
                              ? `${Math.round((v / pivotResult.grandTotal) * 1000) / 10}%`
                              : formatCellValue(v, {
                                  isCurrency: pivotResult.isCurrency,
                                  isPercent: pivotResult.isPercent,
                                })}
                          </td>
                        );
                      })}
                      {pivotResult.colDim && (
                        <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-[12.5px] text-[var(--accent-text)] bg-[var(--accent-soft)]/50 border-l border-[var(--border)]">
                          {pivotShowPct
                            ? '100%'
                            : formatCellValue(pivotResult.grandTotal, {
                                isCurrency: pivotResult.isCurrency,
                                isPercent: pivotResult.isPercent,
                              })}
                        </td>
                      )}
                    </tr>
                  </tfoot>
                </table>
              </div>
            ) : null}
          </div>
        </section>
      )}

      {/* MODE 3: TRANSPARENT INGESTION, APPLIED STEPS & SQL AUDIT */}
      {mode === 'audit' && profile && (
        <section
          key="explore-audit"
          className="view-switch flex-1 min-h-0 overflow-y-auto sidebar-scroll grid grid-cols-1 lg:grid-cols-12 gap-4 content-start pr-0.5"
        >
          <div className="lg:col-span-5 space-y-4">
            <div className="border border-[var(--border)] bg-[var(--surface)] rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[14.5px] font-semibold text-[var(--fg)]">
                  Applied Steps &amp; SQL Audit Trail
                </h3>
                {appliedSteps.length > 0 && (
                  <button
                    type="button"
                    onClick={handleCopySqlRecipe}
                    className="cursor-pointer text-[12px] font-medium text-[var(--accent-text)] hover:underline inline-flex items-center gap-1"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedSqlRecipe ? 'Copied' : 'Copy SQL'}</span>
                  </button>
                )}
              </div>
              <dl className="grid grid-cols-2 gap-3 text-[13px]">
                <div className="p-3 rounded-lg bg-[var(--surface-alt)]/70">
                  <dt className="text-[11.5px] text-[var(--muted)]">Table</dt>
                  <dd className="font-mono font-semibold text-[var(--fg)] mt-0.5 truncate">
                    {profile.tableName}
                  </dd>
                </div>
                <div className="p-3 rounded-lg bg-[var(--surface-alt)]/70">
                  <dt className="text-[11.5px] text-[var(--muted)]">Exact Rows</dt>
                  <dd className="font-mono font-semibold tabular-nums text-[var(--fg)] mt-0.5">
                    {profile.rowCount.toLocaleString()}
                  </dd>
                </div>
              </dl>

              {appliedSteps.length > 0 ? (
                <div className="space-y-2 pt-2 border-t border-[var(--border)]">
                  <div className="text-[12px] font-medium text-[var(--muted)]">
                    Transformation Steps ({appliedSteps.length})
                  </div>
                  <ol className="space-y-2 text-[12.5px] text-[var(--fg)]">
                    {appliedSteps.map((st, idx) => (
                      <li
                        key={st.id}
                        className="p-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] space-y-1"
                      >
                        <div className="font-medium">
                          {idx + 1}. {st.summary}
                        </div>
                        <div className="font-mono text-[11px] text-[var(--muted)] truncate">
                          {st.sqlStep}
                        </div>
                      </li>
                    ))}
                  </ol>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {onDerivedTableCreated && hasBaselineReset && (
                      <button
                        type="button"
                        disabled={cleaningBusy}
                        onClick={() => void handleCompareVsOriginal()}
                        className="cursor-pointer min-h-[36px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] text-[12px] font-medium text-[var(--fg)] hover:border-[var(--accent)] inline-flex items-center gap-1.5"
                      >
                        <GitCompareArrows className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                        <span>Compare vs Original</span>
                      </button>
                    )}
                    {hasBaselineReset && (
                      <button
                        type="button"
                        disabled={cleaningBusy}
                        onClick={() => void handleResetToOriginal()}
                        className="cursor-pointer min-h-[36px] px-3 rounded-lg border border-rose-500/35 text-rose-700 dark:text-rose-300 bg-[var(--surface)] text-[12px] font-medium inline-flex items-center gap-1.5"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reset to Original</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-2 pt-2 border-t border-[var(--border)]">
                  <div className="text-[12px] font-medium text-[var(--muted)]">Parser &amp; Cleaning History</div>
                  {currentAnalyzedTable?.ingestionNotes &&
                  currentAnalyzedTable.ingestionNotes.length > 0 ? (
                    <ul className="space-y-1.5 text-[13px] text-[var(--fg)] list-disc pl-4">
                      {currentAnalyzedTable.ingestionNotes.map((note, idx) => (
                        <li key={idx}>{note}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[13px] text-[var(--muted)]">
                      Source untouched—no manual edits or cleaning transformations applied yet.
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 border border-[var(--border)] bg-[var(--surface)] rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border)] text-[14px] font-semibold text-[var(--fg)]">
              Column Schema &amp; Exact Statistics
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[12.5px]">
                <thead>
                  <tr className="bg-[var(--surface-alt)]/70 border-b border-[var(--border)] text-[var(--muted)]">
                    <th className="px-4 py-2 font-medium">Column</th>
                    <th className="px-3 py-2 font-medium">SQL Type</th>
                    <th className="px-3 py-2 font-medium text-right">Unique</th>
                    <th className="px-3 py-2 font-medium text-right">Null %</th>
                    <th className="px-3 py-2 font-medium">Min – Max</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {profile.columns.map((c) => (
                    <tr key={c.name}>
                      <td className="px-4 py-2 font-mono font-medium text-[var(--fg)]">{c.name}</td>
                      <td className="px-3 py-2 font-mono text-[var(--muted)]">{c.rawType}</td>
                      <td className="px-3 py-2 font-mono tabular-nums text-right text-[var(--fg)]">
                        {c.distinctCount.toLocaleString()}
                      </td>
                      <td
                        className={`px-3 py-2 font-mono tabular-nums text-right ${
                          c.nullPct > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-[var(--muted)]'
                        }`}
                      >
                        {c.nullPct}%
                      </td>
                      <td className="px-3 py-2 font-mono text-[11.5px] text-[var(--muted)] truncate max-w-[180px]">
                        {c.min !== undefined && c.max !== undefined ? `${c.min} → ${c.max}` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* FORMULA COLUMN STUDIO */}
      {profile && (
        <FormulaColumnSheet
          open={formulaOpen}
          profile={profile}
          onClose={() => setFormulaOpen(false)}
          onCreated={(updatedTable, ddl, name) => void handleFormulaCreated(updatedTable, ddl, name)}
        />
      )}

      {/* INLINE CELL INSPECTOR / SANDBOX EDITOR & DELETE ROW MODAL */}
      {profile && (
        <EditCellModal
          open={Boolean(editingCell)}
          tableName={profile.tableName}
          rowNumber={editingCell?.rowNumber || 1}
          column={editingCell?.column || null}
          initialValue={editingCell?.value}
          busy={cleaningBusy}
          readOnly={!sandboxUnlocked}
          onClose={() => setEditingCell(null)}
          onUnlockSandbox={() => {
            setSandboxUnlocked(true);
            onToast(
              `Sandbox Edit Mode enabled on ${profile.tableName}. Original data remains recoverable.`,
              'info',
            );
          }}
          onDuplicateAndEdit={() => handleDuplicateWorkingCopy()}
          onSaveCell={handleSaveCellEdit}
          onDeleteRow={() =>
            editingCell ? handleDeleteSingleRow(editingCell.rowNumber) : Promise.resolve()
          }
        />
      )}

      {/* LOCAL ADD ROW MODAL */}
      {profile && (
        <AddRowModal
          open={addRowOpen}
          tableName={profile.tableName}
          columns={profile.columns}
          busy={cleaningBusy}
          onClose={() => setAddRowOpen(false)}
          onAddRow={handleInsertLocalRow}
        />
      )}
    </div>
  );
}
