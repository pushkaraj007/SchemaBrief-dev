import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AreaChart as AreaChartIcon,
  BarChart3,
  BarChartHorizontal,
  LineChart as LineChartIcon,
  Loader2,
  PieChart as PieChartIcon,
  Plus,
  ScatterChart as ScatterChartIcon,
  X,
} from 'lucide-react';
import type { PersistedVisualCardSpec } from '../../engine/localWorkspaceStore.ts';
import type { AggOp, ChartKind, ChartPayload } from '../../engine/types.ts';
import {
  runCrossFilteredChart,
  type CrossFilterPredicate,
  type ExactColumnProfile,
  type ExactTableProfile,
} from '../../engine/workbenchEngine.ts';
import { StudioChartCard } from './StudioChartCard.tsx';

interface AddVisualModalProps {
  open: boolean;
  profile: ExactTableProfile;
  existingSpecs: PersistedVisualCardSpec[];
  activeFilters: CrossFilterPredicate[];
  onClose: () => void;
  onAdd: (spec: PersistedVisualCardSpec) => void;
}

const VISUAL_TYPE_OPTIONS: ReadonlyArray<{
  id: ChartKind;
  label: string;
  hint: string;
  icon: typeof BarChart3;
}> = [
  { id: 'bar', label: 'Bar Chart', hint: 'Compare groups', icon: BarChart3 },
  { id: 'horizontal-bar', label: 'Horizontal Bar', hint: 'Ranked list', icon: BarChartHorizontal },
  { id: 'line', label: 'Line Chart', hint: 'Track trend', icon: LineChartIcon },
  { id: 'area', label: 'Area Chart', hint: 'Volume over time', icon: AreaChartIcon },
  { id: 'pie', label: 'Donut Chart', hint: 'Share of total', icon: PieChartIcon },
  { id: 'scatter', label: 'Scatter Plot', hint: 'Correlation', icon: ScatterChartIcon },
];

const AGG_OPTIONS: ReadonlyArray<{ id: AggOp; label: string }> = [
  { id: 'SUM', label: 'Sum' },
  { id: 'AVG', label: 'Average' },
  { id: 'COUNT', label: 'Count' },
  { id: 'MAX', label: 'Max' },
  { id: 'MIN', label: 'Min' },
];

const SCOPE_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0, label: 'All' },
  { value: 10, label: 'Top 10' },
  { value: 25, label: 'Top 25' },
  { value: 50, label: 'Top 50' },
];

const WIDTH_OPTIONS: ReadonlyArray<{ span: 4 | 6 | 8 | 12; label: string }> = [
  { span: 4, label: '1/3' },
  { span: 6, label: '1/2' },
  { span: 8, label: '2/3' },
  { span: 12, label: 'Full' },
];

function isGoodCategory(c: ExactColumnProfile, rowCount: number): boolean {
  if (c.isNumeric || c.isDate || c.unit === 'id') return false;
  if (/(?:^|_)(id|code|uuid|sku|email)(?:$|_)/i.test(c.name)) return false;
  return (
    c.distinctCount >= 2 &&
    c.distinctCount <= Math.min(30, Math.max(8, Math.floor(rowCount * 0.65)))
  );
}

export function AddVisualModal({
  open,
  profile,
  existingSpecs,
  activeFilters,
  onClose,
  onAdd,
}: AddVisualModalProps) {
  const numericCols = useMemo(
    () => profile.columns.filter((c) => c.isNumeric && c.unit !== 'id'),
    [profile],
  );
  const categoricalDims = useMemo(() => {
    const good = profile.columns.filter((c) => isGoodCategory(c, profile.rowCount));
    if (good.length > 0) return good;
    return profile.columns.filter((c) => !c.isNumeric && !c.isDate);
  }, [profile]);
  const groupableCols = useMemo(
    () =>
      profile.columns.filter(
        (c) => !c.isNumeric && !c.isDate && c.unit !== 'id' && c.distinctCount >= 2 && c.distinctCount <= 15,
      ),
    [profile],
  );

  const [chartKind, setChartKind] = useState<ChartKind>('bar');
  const [xColumn, setXColumn] = useState('');
  const [yColumn, setYColumn] = useState('');
  const [agg, setAgg] = useState<AggOp>('SUM');
  const [groupByColumn, setGroupByColumn] = useState('');
  const [sortBy, setSortBy] = useState<'value-desc' | 'value-asc' | 'label-asc'>('value-desc');
  const [limit, setLimit] = useState(0);
  const [colSpan, setColSpan] = useState<4 | 6 | 8 | 12>(6);
  const [title, setTitle] = useState('');

  // Live preview chart state
  const [previewPayload, setPreviewPayload] = useState<ChartPayload | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  // Seed smart defaults every time the popup opens
  useEffect(() => {
    if (!open) return;
    const usedX = new Set(existingSpecs.map((s) => s.xColumn));
    const unusedDim = categoricalDims.find((c) => !usedX.has(c.name));
    const defaultX = unusedDim || categoricalDims[0] || profile.primaryDate || profile.columns[0];
    const pm = profile.primaryMeasure || numericCols[0];

    setChartKind(defaultX?.isDate ? 'area' : 'bar');
    setXColumn(defaultX?.name || profile.columns[0]?.name || '');
    setYColumn(pm?.name || '');
    setAgg(pm ? (pm.isPercent ? 'AVG' : 'SUM') : 'COUNT');
    setGroupByColumn('');
    setSortBy(defaultX?.isDate ? 'label-asc' : 'value-desc');
    setLimit(defaultX && defaultX.distinctCount > 25 ? 25 : 0);
    setColSpan(6);
    setTitle('');
  }, [open, profile, existingSpecs, categoricalDims, numericCols]);

  // Lock background scroll & Escape key to dismiss
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  // Smart axis suggestions when switching visual type inside the popup
  const handleSelectKind = (nextKind: ChartKind) => {
    setChartKind(nextKind);
    if (nextKind === 'scatter') {
      if (numericCols.length >= 2) {
        setXColumn(numericCols[0].name);
        setYColumn(numericCols[1].name);
      } else if (numericCols.length === 1) {
        setXColumn(numericCols[0].name);
        setYColumn(numericCols[0].name);
      }
      setGroupByColumn('');
    } else if (nextKind === 'line' || nextKind === 'area') {
      if (profile.primaryDate) {
        setXColumn(profile.primaryDate.name);
        setSortBy('label-asc');
      }
    } else if (nextKind === 'pie') {
      setGroupByColumn('');
      const smallDim = categoricalDims.find((d) => d.distinctCount <= 8) || categoricalDims[0];
      if (smallDim && profile.columns.find((c) => c.name === xColumn)?.isNumeric) {
        setXColumn(smallDim.name);
      }
      setSortBy('value-desc');
    } else {
      const curMeta = profile.columns.find((c) => c.name === xColumn);
      if (curMeta?.isNumeric && categoricalDims[0]) {
        setXColumn(categoricalDims[0].name);
      }
    }
  };

  // Live DuckDB-Wasm chart preview as user configures the popup
  useEffect(() => {
    if (!open || !xColumn) return;
    let cancelled = false;
    setLoadingPreview(true);
    void runCrossFilteredChart({
      profile,
      chartKind,
      xColumn,
      yColumn,
      agg,
      groupByColumn: chartKind === 'pie' || chartKind === 'scatter' ? undefined : groupByColumn || undefined,
      sortBy,
      limit,
      title: title.trim() || undefined,
      crossFilters: activeFilters,
    })
      .then((res) => {
        if (!cancelled) setPreviewPayload(res);
      })
      .catch(() => {
        if (!cancelled) setPreviewPayload(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingPreview(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, profile, chartKind, xColumn, yColumn, agg, groupByColumn, sortBy, limit, title, activeFilters]);

  if (!open || typeof document === 'undefined') return null;

  const handleSubmit = () => {
    if (!xColumn) return;
    const spec: PersistedVisualCardSpec = {
      id: `v-${Date.now()}`,
      chartKind,
      xColumn,
      yColumn,
      agg: !yColumn ? 'COUNT' : agg,
      groupByColumn: chartKind === 'pie' || chartKind === 'scatter' ? '' : groupByColumn,
      sortBy,
      limit,
      colSpan,
      heightPx: 300,
      title: title.trim() || undefined,
    };
    onAdd(spec);
    onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center p-0 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Create new visualization"
    >
      <div
        className="modal-backdrop fixed inset-0 bg-black/55 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative z-10 w-full max-w-5xl max-h-[94dvh] sm:max-h-[92dvh] rounded-t-2xl sm:rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] shadow-2xl flex flex-col overflow-hidden sheet-up">
        {/* Modal Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-[var(--border)] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-[15.5px] sm:text-[16px] font-bold text-[var(--fg)]">Create Visual</h2>
            <p className="text-[11.5px] sm:text-[12px] text-[var(--muted)] mt-0.5 line-clamp-2">
              Choose a chart type, map columns from{' '}
              <span className="font-mono text-[var(--fg)] font-medium">{profile.tableName}</span>,
              and preview live before adding.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="cursor-pointer h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-alt)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Two-Column Body: Left Configuration + Right Live Preview */}
        <div className="flex-1 min-h-0 overflow-y-auto sidebar-scroll grid grid-cols-1 lg:grid-cols-12">
          {/* Left Configuration Column */}
          <div className="lg:col-span-6 p-4 sm:p-5 space-y-4 sm:space-y-5 border-b lg:border-b-0 lg:border-r border-[var(--border)]">
            {/* Step 1: Chart Type Selection Grid */}
            <div className="space-y-2">
              <div className="text-[12px] font-semibold text-[var(--fg)]">1. Visualization Type</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {VISUAL_TYPE_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = chartKind === opt.id;
                  const disabled = opt.id === 'scatter' && numericCols.length < 2;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => handleSelectKind(opt.id)}
                      className={`cursor-pointer p-2.5 rounded-xl border text-left transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]/70'
                          : 'border-[var(--border)] bg-[var(--bg)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 mb-1.5 ${
                          active ? 'text-[var(--accent-text)]' : 'text-[var(--muted)]'
                        }`}
                      />
                      <div className="text-[12.5px] font-semibold text-[var(--fg)] leading-tight">
                        {opt.label}
                      </div>
                      <div className="text-[11px] text-[var(--muted)] mt-0.5">{opt.hint}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Step 2: Data Mapping */}
            <div className="space-y-3">
              <div className="text-[12px] font-semibold text-[var(--fg)]">2. Data Fields</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11.5px] font-medium text-[var(--muted)]">
                    {chartKind === 'pie'
                      ? 'Category Slice'
                      : chartKind === 'scatter'
                        ? 'X-Axis (Numeric)'
                        : 'X-Axis / Group By'}
                  </label>
                  <select
                    value={xColumn}
                    onChange={(e) => setXColumn(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] font-mono text-[12px] text-[var(--fg)] focus:border-[var(--accent)] focus:outline-none"
                  >
                    {(chartKind === 'scatter' && numericCols.length > 0
                      ? numericCols
                      : profile.columns
                    ).map((c) => (
                      <option key={c.name} value={c.name}>
                        {c.displayLabel}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11.5px] font-medium text-[var(--muted)]">
                    Metric (Y-Axis)
                  </label>
                  <select
                    value={yColumn}
                    onChange={(e) => {
                      const col = e.target.value;
                      const meta = profile.columns.find((c) => c.name === col);
                      setYColumn(col);
                      setAgg(
                        !col ? 'COUNT' : meta?.isPercent ? 'AVG' : agg === 'COUNT' ? 'SUM' : agg,
                      );
                    }}
                    className="w-full h-9 px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] font-mono text-[12px] text-[var(--fg)] focus:border-[var(--accent)] focus:outline-none"
                  >
                    {chartKind !== 'scatter' && <option value="">Row Count (*)</option>}
                    {numericCols.map((c) => (
                      <option key={c.name} value={c.name}>
                        {c.displayLabel}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11.5px] font-medium text-[var(--muted)]">Aggregation</label>
                  <select
                    value={agg}
                    disabled={!yColumn || chartKind === 'scatter'}
                    onChange={(e) => setAgg(e.target.value as AggOp)}
                    className="w-full h-9 px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[12px] text-[var(--fg)] disabled:opacity-45"
                  >
                    {AGG_OPTIONS.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11.5px] font-medium text-[var(--muted)]">
                    Split Series (Optional)
                  </label>
                  <select
                    value={groupByColumn}
                    disabled={chartKind === 'pie' || chartKind === 'scatter'}
                    onChange={(e) => setGroupByColumn(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] font-mono text-[12px] text-[var(--fg)] disabled:opacity-45"
                  >
                    <option value="">Single Series</option>
                    {groupableCols
                      .filter((c) => c.name !== xColumn)
                      .map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.displayLabel}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Step 3: Scope, Sort, Size & Title */}
            <div className="space-y-3">
              <div className="text-[12px] font-semibold text-[var(--fg)]">3. Display & Size</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11.5px] font-medium text-[var(--muted)]">Sort Order</label>
                  <select
                    value={sortBy}
                    onChange={(e) =>
                      setSortBy(e.target.value as 'value-desc' | 'value-asc' | 'label-asc')
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[12px] text-[var(--fg)]"
                  >
                    <option value="value-desc">Highest First</option>
                    <option value="value-asc">Lowest First</option>
                    <option value="label-asc">A → Z / Chronological</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11.5px] font-medium text-[var(--muted)]">
                    Card Width on Grid
                  </label>
                  <div className="grid grid-cols-4 gap-1 p-0.5 rounded-lg bg-[var(--surface-alt)] border border-[var(--border)]">
                    {WIDTH_OPTIONS.map((w) => (
                      <button
                        key={w.span}
                        type="button"
                        onClick={() => setColSpan(w.span)}
                        className={`cursor-pointer h-8 rounded-md text-[11.5px] font-mono font-medium transition-colors ${
                          colSpan === w.span
                            ? 'bg-[var(--surface)] text-[var(--accent-text)] shadow-2xs'
                            : 'text-[var(--muted)] hover:text-[var(--fg)]'
                        }`}
                      >
                        {w.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11.5px] font-medium text-[var(--muted)]">
                  Display Scope (Groups Shown)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex p-0.5 rounded-lg bg-[var(--surface-alt)] border border-[var(--border)]">
                    {SCOPE_OPTIONS.map((p) => (
                      <button
                        key={p.value}
                        type="button"
                        onClick={() => setLimit(p.value)}
                        className={`cursor-pointer h-8 px-2 sm:px-2.5 rounded-md text-[11.5px] font-medium whitespace-nowrap ${
                          limit === p.value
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
                    value={limit}
                    onChange={(e) =>
                      setLimit(Math.max(0, Math.min(500, Number(e.target.value) || 0)))
                    }
                    title="0 = Show all groups, or enter custom Top N"
                    aria-label="Custom group limit"
                    className="w-16 h-9 px-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] font-mono text-[12px] text-[var(--fg)]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11.5px] font-medium text-[var(--muted)]">
                  Custom Title (Optional)
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Leave blank to auto-generate title…"
                  className="w-full h-9 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[12.5px] text-[var(--fg)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Right Live Preview Column */}
          <div className="lg:col-span-6 p-4 sm:p-5 bg-[var(--bg)] flex flex-col justify-between gap-4">
            <div className="space-y-2.5 sm:space-y-3 flex-1 flex flex-col">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-[var(--fg)]">Live Preview</span>
                <span className="text-[11px] font-mono text-[var(--muted)] truncate">
                  {activeFilters.length > 0
                    ? `Using ${activeFilters.length} active filter${activeFilters.length === 1 ? '' : 's'}`
                    : `${profile.rowCount.toLocaleString()} rows`}
                </span>
              </div>

              <div className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 sm:p-4 flex flex-col min-h-[250px] sm:min-h-[340px]">
                <div className="pb-2 mb-2.5 sm:pb-2.5 sm:mb-3 border-b border-[var(--border)]">
                  <div className="text-[13.5px] sm:text-[14px] font-semibold text-[var(--fg)] truncate">
                    {previewPayload?.title ||
                      title.trim() ||
                      `${agg} of ${yColumn || 'Rows'} by ${xColumn}`}
                  </div>
                  <div className="text-[11px] sm:text-[11.5px] font-mono text-[var(--muted)] mt-0.5 truncate">
                    {previewPayload?.subtitle || profile.tableName}
                  </div>
                </div>

                <div className="flex-1 flex items-center justify-center min-w-0">
                  {loadingPreview && !previewPayload ? (
                    <div className="flex items-center gap-2 text-[12.5px] text-[var(--muted)]">
                      <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
                      <span>Rendering preview…</span>
                    </div>
                  ) : previewPayload ? (
                    <div className="w-full">
                      <StudioChartCard chart={previewPayload} height={240} bare />
                    </div>
                  ) : (
                    <div className="text-[12.5px] text-[var(--muted)] text-center px-4">
                      Choose compatible X and Y columns to preview this visual.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer CTA Bar */}
        <div className="px-4 sm:px-5 py-3 sm:py-3.5 pb-safe border-t border-[var(--border)] bg-[var(--surface)] grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2 sm:gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer h-10 sm:h-9 px-4 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[12.5px] font-medium text-[var(--fg)] hover:border-[var(--fg)]/40"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!xColumn}
            onClick={handleSubmit}
            className="cursor-pointer h-10 sm:h-9 px-4 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[12.5px] font-semibold hover:brightness-105 disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Add to Dashboard</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
