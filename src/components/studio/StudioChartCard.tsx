import { useEffect, useId, useMemo, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BarChart3,
  Code2,
  Copy,
  CopyPlus,
  Download,
  Expand,
  FileSpreadsheet,
  Filter,
  Image as ImageIcon,
  MoreHorizontal,
  SlidersHorizontal,
  Table2,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import type { ChartKind, ChartPayload } from '../../engine/types.ts';
import {
  exportRowsToCsvFile,
  exportRowsToXlsxFile,
  formatCellValue,
  formatCompactMetric,
} from '../../engine/workbenchEngine.ts';
import { exportVisualCardPng, exportVisualCardSvg } from '../../engine/visualExportEngine.ts';

const STUDIO_SERIES_COLORS = [
  '#2563EB', // Cobalt
  '#0EA5E9', // Sky
  '#10B981', // Emerald
  '#F59E0B', // Amber
  '#8B5CF6', // Violet
  '#EC4899', // Rose
];

const SWITCHABLE_KINDS: ReadonlyArray<{ id: ChartKind; label: string }> = [
  { id: 'bar', label: 'Bar' },
  { id: 'horizontal-bar', label: 'H-Bar' },
  { id: 'line', label: 'Line' },
  { id: 'area', label: 'Area' },
  { id: 'pie', label: 'Donut' },
];

/**
 * Measures its real pixel width via ResizeObserver and only mounts Recharts
 * once width > 0 and height > 0, preventing 0x0 ResponsiveContainer warnings.
 */
function MeasuredChartBox({
  height,
  children,
}: {
  height: number;
  children: ReactElement;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [measuredWidth, setMeasuredWidth] = useState(0);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const update = () => {
      const w = Math.floor(el.getBoundingClientRect().width);
      if (w > 0) setMeasuredWidth((prev) => (prev === w ? prev : w));
    };

    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = Math.floor(entries[0]?.contentRect?.width ?? 0);
      if (w > 0) setMeasuredWidth((prev) => (prev === w ? prev : w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const safeHeight = Math.max(120, Math.floor(height));

  return (
    <div
      ref={hostRef}
      style={{ width: '100%', height: safeHeight }}
      className="select-none min-w-0"
    >
      {measuredWidth > 0 ? (
        <ResponsiveContainer width={measuredWidth} height={safeHeight}>
          {children}
        </ResponsiveContainer>
      ) : null}
    </div>
  );
}

export interface StudioChartCardProps {
  chart: ChartPayload;
  height?: number;
  /** When bare=true, parent owns the single unified card header; StudioChartCard renders chart/table viewport, SQL drawer & fullscreen lightbox only */
  bare?: boolean;
  viewMode?: 'chart' | 'table';
  onViewModeChange?: (mode: 'chart' | 'table') => void;
  showAvgLine?: boolean;
  onShowAvgLineChange?: (show: boolean) => void;
  showSql?: boolean;
  onShowSqlChange?: (show: boolean) => void;
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  chartContainerRef?: React.RefObject<HTMLDivElement | null>;
  activeFilterValue?: string | null;
  onSelectCategory?: (value: string) => void;
  onQuickChangeKind?: (kind: ChartKind) => void;
  onDuplicate?: () => void;
  onEdit?: () => void;
  onRemove?: () => void;
}

function truncateLabel(raw: string, maxChars: number): string {
  const s = String(raw ?? '').trim();
  if (s.length <= maxChars) return s;
  return `${s.slice(0, Math.max(4, maxChars - 1))}…`;
}

function humanizeMetricName(raw?: string): string {
  if (!raw) return 'Value';
  return raw
    .replace(/^(SUM|AVG|COUNT|MIN|MAX)\s+of\s+/i, (_, fn: string) => `${fn.toUpperCase()} · `)
    .replace(/_/g, ' ');
}

function CompactYAxisTick({
  x = 0,
  y = 0,
  payload,
  maxChars,
}: {
  x?: number;
  y?: number;
  payload?: { value?: string | number };
  maxChars: number;
}) {
  const text = truncateLabel(String(payload?.value ?? ''), maxChars);
  return (
    <g transform={`translate(${x},${y})`}>
      <text
        x={-8}
        y={0}
        dy={4}
        textAnchor="end"
        fill="var(--muted)"
        fontSize={11.5}
        fontFamily="var(--font-sans)"
      >
        {text}
      </text>
    </g>
  );
}

interface CustomTooltipProps {
  active?: boolean;
  label?: string | number;
  payload?: Array<{ name?: string; value?: unknown; color?: string }>;
  isCurrency?: boolean;
  isPercent?: boolean;
  yLabel?: string;
  seriesTotal?: number;
  canCrossFilter?: boolean;
  activeFilterValue?: string | null;
}

function StudioTooltip({
  active,
  label,
  payload,
  isCurrency,
  isPercent,
  yLabel,
  seriesTotal,
  canCrossFilter,
  activeFilterValue,
}: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const labelStr = label !== undefined && label !== '' ? String(label) : '';
  const isCurrentlyFiltered = Boolean(activeFilterValue && labelStr && activeFilterValue === labelStr);

  return (
    <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface)]/98 backdrop-blur-md px-3 sm:px-3.5 py-2 sm:py-2.5 shadow-lg min-w-[160px] sm:min-w-[190px] max-w-[calc(100vw-40px)] sm:max-w-[300px] pointer-events-none">
      {labelStr && (
        <div className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-[var(--border)]">
          <span className="text-[12.5px] font-semibold text-[var(--fg)] truncate">{labelStr}</span>
          {isCurrentlyFiltered && (
            <span className="text-[10px] font-semibold text-[var(--accent-text)] shrink-0">
              Active filter
            </span>
          )}
        </div>
      )}
      <div className="space-y-1.5">
        {payload.map((entry, idx) => {
          const numVal = typeof entry.value === 'number' ? entry.value : Number(entry.value);
          const formatted = Number.isFinite(numVal)
            ? formatCompactMetric(numVal, { isCurrency, isPercent })
            : String(entry.value ?? '');
          const sharePct =
            seriesTotal && seriesTotal > 0 && Number.isFinite(numVal) && numVal >= 0 && payload.length === 1
              ? Math.round((numVal / seriesTotal) * 1000) / 10
              : null;
          const rawName =
            entry.name && entry.name !== 'value' && entry.name !== 'y_val'
              ? entry.name
              : yLabel || 'Value';
          const name = humanizeMetricName(rawName);
          return (
            <div key={idx} className="flex items-center justify-between gap-4 text-[12px]">
              <span className="flex items-center gap-1.5 text-[var(--muted)] min-w-0">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: entry.color || STUDIO_SERIES_COLORS[0] }}
                />
                <span className="truncate">{name}</span>
              </span>
              <span className="font-mono font-semibold text-[var(--fg)] tabular-nums shrink-0 inline-flex items-baseline gap-1.5">
                <span>{formatted}</span>
                {sharePct !== null && (
                  <span className="text-[10.5px] font-normal text-[var(--muted)]">
                    {sharePct}%
                  </span>
                )}
              </span>
            </div>
          );
        })}
      </div>
      {canCrossFilter && (
        <div className="mt-2 pt-1.5 border-t border-[var(--border)]/70 text-[10.5px] text-[var(--muted)]">
          {isCurrentlyFiltered ? 'Click again to clear filter' : 'Click to cross-filter dashboard'}
        </div>
      )}
    </div>
  );
}

export function StudioChartCard({
  chart,
  height = 285,
  bare = false,
  viewMode: controlledViewMode,
  onViewModeChange,
  showAvgLine: controlledShowAvgLine,
  onShowAvgLineChange,
  showSql: controlledShowSql,
  onShowSqlChange,
  expanded: controlledExpanded,
  onExpandedChange,
  chartContainerRef,
  activeFilterValue,
  onSelectCategory,
  onQuickChangeKind,
  onDuplicate,
  onEdit,
  onRemove,
}: StudioChartCardProps) {
  const reactId = useId().replace(/:/g, '');
  const [internalShowSql, setInternalShowSql] = useState(false);
  const [internalViewMode, setInternalViewMode] = useState<'chart' | 'table'>('chart');
  const [internalShowAvgLine, setInternalShowAvgLine] = useState(false);
  const [internalExpanded, setInternalExpanded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [containerWidth, setContainerWidth] = useState(0);

  const viewMode = controlledViewMode ?? internalViewMode;
  const setViewMode = (next: 'chart' | 'table') => {
    if (onViewModeChange) onViewModeChange(next);
    else setInternalViewMode(next);
  };

  const showAvgLine = controlledShowAvgLine ?? internalShowAvgLine;
  const setShowAvgLine = (next: boolean) => {
    if (onShowAvgLineChange) onShowAvgLineChange(next);
    else setInternalShowAvgLine(next);
  };

  const showSql = controlledShowSql ?? internalShowSql;
  const setShowSql = (next: boolean) => {
    if (onShowSqlChange) onShowSqlChange(next);
    else setInternalShowSql(next);
  };

  const expanded = controlledExpanded ?? internalExpanded;
  const setExpanded = (next: boolean) => {
    if (onExpandedChange) onExpandedChange(next);
    else setInternalExpanded(next);
  };

  const localBoxRef = useRef<HTMLDivElement | null>(null);
  const chartBoxRef = chartContainerRef ?? localBoxRef;
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = chartBoxRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width || 0;
      if (w > 0) setContainerWidth(Math.round(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [chartBoxRef]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menuOpen]);

  useEffect(() => {
    if (!expanded) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [expanded]);

  const isCompact = !expanded && containerWidth > 0 && containerWidth < 430;
  const rows = chart.result.rows;
  const seriesKeys = chart.yKeys && chart.yKeys.length > 0 ? chart.yKeys : [chart.yKey];
  const isHorizontal = chart.chartKind === 'horizontal-bar' || Boolean(chart.horizontal);
  const effectiveKind: ChartKind = isHorizontal ? 'horizontal-bar' : chart.chartKind;

  const seriesTotal = useMemo(() => {
    if (seriesKeys.length !== 1) return 0;
    return rows.reduce((sum, r) => sum + Math.max(0, Number(r[chart.yKey] || 0)), 0);
  }, [seriesKeys.length, rows, chart.yKey]);

  const pieTotal = effectiveKind === 'pie' ? seriesTotal : 0;

  const seriesAverage = useMemo(() => {
    if (rows.length === 0 || seriesKeys.length !== 1) return null;
    const vals = rows.map((r) => Number(r[chart.yKey])).filter((n) => Number.isFinite(n));
    if (vals.length === 0) return null;
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  }, [rows, seriesKeys.length, chart.yKey]);

  const formatTick = (val: unknown) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return String(val ?? '');
    return formatCompactMetric(n, { isCurrency: chart.isCurrency, isPercent: chart.isPercent });
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(chart.sql);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 1500);
    } catch {
      // Ignore
    }
  };

  const handlePointClick = (rawLabel: unknown) => {
    if (!onSelectCategory || rawLabel === null || rawLabel === undefined) return;
    onSelectCategory(String(rawLabel));
  };

  const supportsAvgLine =
    seriesKeys.length === 1 &&
    seriesAverage !== null &&
    effectiveKind !== 'pie' &&
    effectiveKind !== 'scatter';

  const renderChartBody = (targetHeight: number, compactLayout: boolean) => {
    if (rows.length === 0) {
      return (
        <div
          style={{ height: targetHeight }}
          className="flex items-center justify-center text-[13px] text-[var(--muted)]"
        >
          No matching rows for current filter selection.
        </div>
      );
    }

    if (viewMode === 'table') {
      return (
        <div
          className="overflow-auto sidebar-scroll rounded-lg border border-[var(--border)]"
          style={{ maxHeight: targetHeight }}
        >
          <table className="w-full border-collapse text-left text-[12px]">
            <thead className="sticky top-0 bg-[var(--surface-alt)] border-b border-[var(--border)]">
              <tr>
                {chart.result.columns.map((col) => (
                  <th
                    key={col}
                    className="px-3 py-2 font-semibold text-[var(--fg)] whitespace-nowrap"
                  >
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]/60">
              {rows.map((row, idx) => {
                const labelVal = String(row[chart.xKey] ?? '');
                const isSelected = Boolean(activeFilterValue && activeFilterValue === labelVal);
                return (
                  <tr
                    key={idx}
                    onClick={() => handlePointClick(row[chart.xKey])}
                    className={`${onSelectCategory ? 'cursor-pointer' : ''} ${
                      isSelected
                        ? 'bg-[var(--accent-soft)]'
                        : 'hover:bg-[var(--surface-alt)]/50'
                    }`}
                  >
                    {chart.result.columns.map((col) => {
                      const val = row[col];
                      const isNum = typeof val === 'number';
                      return (
                        <td
                          key={col}
                          className={`px-3 py-1.5 whitespace-nowrap ${
                            isNum
                              ? 'font-mono tabular-nums font-medium text-[var(--fg)]'
                              : 'text-[var(--fg)]'
                          }`}
                        >
                          {isNum && (col === chart.yKey || seriesKeys.includes(col))
                            ? formatCompactMetric(val, {
                                isCurrency: chart.isCurrency,
                                isPercent: chart.isPercent,
                              })
                            : formatCellValue(val)}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      );
    }

    const xAxisInterval = rows.length <= 8 ? 0 : compactLayout ? 'preserveStartEnd' : 'equidistantPreserveStart';

    return (
      <MeasuredChartBox height={targetHeight}>
          {effectiveKind === 'horizontal-bar' ? (
            <BarChart
              data={rows}
              layout="vertical"
              margin={{ top: 6, right: compactLayout ? 14 : 24, left: 4, bottom: 6 }}
            >
              <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--border)" strokeOpacity={0.75} />
              <XAxis
                type="number"
                tickFormatter={formatTick}
                tick={{ fill: 'var(--muted)', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                type="category"
                dataKey={chart.xKey}
                width={compactLayout ? 96 : 138}
                axisLine={false}
                tickLine={false}
                tick={<CompactYAxisTick maxChars={compactLayout ? 13 : 20} />}
              />
              <Tooltip
                cursor={{ fill: 'var(--accent)', fillOpacity: 0.045, stroke: 'none' }}
                allowEscapeViewBox={{ x: false, y: false }}
                content={
                  <StudioTooltip
                    isCurrency={chart.isCurrency}
                    isPercent={chart.isPercent}
                    yLabel={chart.yLabel}
                    seriesTotal={seriesTotal}
                    canCrossFilter={Boolean(onSelectCategory)}
                    activeFilterValue={activeFilterValue}
                  />
                }
              />
              {showAvgLine && seriesAverage !== null && (
                <ReferenceLine
                  x={seriesAverage}
                  stroke="#F59E0B"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  label={{
                    value: `Avg ${formatTick(seriesAverage)}`,
                    position: 'top',
                    fill: '#D97706',
                    fontSize: 10.5,
                  }}
                />
              )}
              <Bar
                dataKey={chart.yKey}
                radius={[0, 5, 5, 0]}
                barSize={compactLayout ? 18 : 22}
                activeBar={false}
                isAnimationActive={false}
                className={onSelectCategory ? 'cursor-pointer' : undefined}
                onClick={(data) => {
                  const d = data as unknown as {
                    payload?: Record<string, unknown>;
                  } & Record<string, unknown>;
                  handlePointClick(d?.payload?.[chart.xKey] ?? d?.[chart.xKey]);
                }}
              >
                {rows.map((entry, idx) => {
                  const valStr = String(entry[chart.xKey] ?? '');
                  const hasFilter = Boolean(activeFilterValue);
                  const isSelected = hasFilter && activeFilterValue === valStr;
                  const dimmed = hasFilter && !isSelected;
                  return (
                    <Cell
                      key={`cell-${idx}`}
                      fill={isSelected ? '#1D4ED8' : STUDIO_SERIES_COLORS[0]}
                      fillOpacity={dimmed ? 0.22 : isSelected ? 1 : 0.9}
                      style={{ transition: 'fill-opacity 160ms ease' }}
                    />
                  );
                })}
              </Bar>
            </BarChart>
          ) : effectiveKind === 'line' ? (
            <LineChart
              data={rows}
              margin={{ top: 12, right: compactLayout ? 14 : 24, left: 4, bottom: 8 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" strokeOpacity={0.75} />
              <XAxis
                dataKey={chart.xKey}
                tick={{ fill: 'var(--muted)', fontSize: 11 }}
                tickFormatter={(v) => truncateLabel(String(v), compactLayout ? 10 : 14)}
                interval={xAxisInterval}
                padding={{ left: 14, right: 14 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                width={compactLayout ? 52 : 64}
                tickFormatter={formatTick}
                tick={{ fill: 'var(--muted)', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                cursor={{ stroke: 'var(--accent)', strokeWidth: 1, strokeDasharray: '3 3', strokeOpacity: 0.45 }}
                allowEscapeViewBox={{ x: false, y: false }}
                content={
                  <StudioTooltip
                    isCurrency={chart.isCurrency}
                    isPercent={chart.isPercent}
                    yLabel={chart.yLabel}
                    activeFilterValue={activeFilterValue}
                  />
                }
              />
              {showAvgLine && seriesAverage !== null && (
                <ReferenceLine
                  y={seriesAverage}
                  stroke="#F59E0B"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  label={{
                    value: `Avg ${formatTick(seriesAverage)}`,
                    position: 'insideTopRight',
                    fill: '#D97706',
                    fontSize: 10.5,
                  }}
                />
              )}
              {seriesKeys.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
              {seriesKeys.map((sk, idx) => (
                <Line
                  key={sk}
                  type="monotone"
                  dataKey={sk}
                  stroke={STUDIO_SERIES_COLORS[idx % STUDIO_SERIES_COLORS.length]}
                  strokeWidth={2.4}
                  dot={{ r: 3.5, strokeWidth: 2, fill: 'var(--surface)' }}
                  activeDot={{ r: 5.5, strokeWidth: 2, fill: STUDIO_SERIES_COLORS[idx % STUDIO_SERIES_COLORS.length] }}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          ) : effectiveKind === 'area' ? (
            <AreaChart
              data={rows}
              margin={{ top: 12, right: compactLayout ? 14 : 24, left: 4, bottom: 8 }}
            >
              <defs>
                {seriesKeys.map((sk, idx) => {
                  const color = STUDIO_SERIES_COLORS[idx % STUDIO_SERIES_COLORS.length];
                  return (
                    <linearGradient
                      key={`grad-${sk}`}
                      id={`areaGrad-${reactId}-${idx}`}
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop offset="0%" stopColor={color} stopOpacity={0.26} />
                      <stop offset="95%" stopColor={color} stopOpacity={0.01} />
                    </linearGradient>
                  );
                })}
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" strokeOpacity={0.75} />
              <XAxis
                dataKey={chart.xKey}
                tick={{ fill: 'var(--muted)', fontSize: 11 }}
                tickFormatter={(v) => truncateLabel(String(v), compactLayout ? 10 : 14)}
                interval={xAxisInterval}
                padding={{ left: 14, right: 14 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                width={compactLayout ? 52 : 64}
                tickFormatter={formatTick}
                tick={{ fill: 'var(--muted)', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                cursor={{ stroke: 'var(--accent)', strokeWidth: 1, strokeDasharray: '3 3', strokeOpacity: 0.45 }}
                allowEscapeViewBox={{ x: false, y: false }}
                content={
                  <StudioTooltip
                    isCurrency={chart.isCurrency}
                    isPercent={chart.isPercent}
                    yLabel={chart.yLabel}
                    activeFilterValue={activeFilterValue}
                  />
                }
              />
              {showAvgLine && seriesAverage !== null && (
                <ReferenceLine
                  y={seriesAverage}
                  stroke="#F59E0B"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  label={{
                    value: `Avg ${formatTick(seriesAverage)}`,
                    position: 'insideTopRight',
                    fill: '#D97706',
                    fontSize: 10.5,
                  }}
                />
              )}
              {seriesKeys.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
              {seriesKeys.map((sk, idx) => (
                <Area
                  key={sk}
                  type="monotone"
                  dataKey={sk}
                  stroke={STUDIO_SERIES_COLORS[idx % STUDIO_SERIES_COLORS.length]}
                  fill={`url(#areaGrad-${reactId}-${idx})`}
                  strokeWidth={2.4}
                  dot={{ r: 3, strokeWidth: 2, fill: 'var(--surface)' }}
                  activeDot={{ r: 5 }}
                  isAnimationActive={false}
                />
              ))}
            </AreaChart>
          ) : effectiveKind === 'pie' ? (
            <PieChart>
              <Tooltip
                allowEscapeViewBox={{ x: false, y: false }}
                content={
                  <StudioTooltip
                    isCurrency={chart.isCurrency}
                    isPercent={chart.isPercent}
                    yLabel={chart.yLabel}
                    seriesTotal={seriesTotal}
                    canCrossFilter={Boolean(onSelectCategory)}
                    activeFilterValue={activeFilterValue}
                  />
                }
              />
              <Pie
                data={rows}
                dataKey={chart.yKey}
                nameKey={chart.xKey}
                cx="50%"
                cy="47%"
                innerRadius={compactLayout ? 48 : expanded ? 86 : 60}
                outerRadius={compactLayout ? 78 : expanded ? 132 : 94}
                paddingAngle={2.5}
                stroke="var(--surface)"
                strokeWidth={2}
                isAnimationActive={false}
                className={onSelectCategory ? 'cursor-pointer' : undefined}
                onClick={(data) => {
                  const d = data as unknown as {
                    payload?: Record<string, unknown>;
                  } & Record<string, unknown>;
                  handlePointClick(d?.payload?.[chart.xKey] ?? d?.[chart.xKey]);
                }}
              >
                {rows.map((entry, idx) => {
                  const valStr = String(entry[chart.xKey] ?? '');
                  const hasFilter = Boolean(activeFilterValue);
                  const isSelected = hasFilter && activeFilterValue === valStr;
                  const dimmed = hasFilter && !isSelected;
                  return (
                    <Cell
                      key={`slice-${idx}`}
                      fill={STUDIO_SERIES_COLORS[idx % STUDIO_SERIES_COLORS.length]}
                      fillOpacity={dimmed ? 0.22 : 0.96}
                      style={{ transition: 'fill-opacity 160ms ease' }}
                    />
                  );
                })}
              </Pie>
              <text
                x="50%"
                y="45%"
                textAnchor="middle"
                dominantBaseline="central"
                fill="var(--fg)"
                fontSize={compactLayout ? 13.5 : expanded ? 20 : 16}
                fontWeight={700}
                fontFamily="var(--font-mono)"
              >
                {formatCompactMetric(pieTotal, {
                  isCurrency: chart.isCurrency,
                  isPercent: chart.isPercent,
                })}
              </text>
              <text
                x="50%"
                y="53%"
                textAnchor="middle"
                dominantBaseline="central"
                fill="var(--muted)"
                fontSize={10.5}
              >
                Total
              </text>
              <Legend
                wrapperStyle={{ fontSize: 11.5, paddingTop: 6 }}
                formatter={(val) => truncateLabel(String(val), compactLayout ? 14 : 22)}
              />
            </PieChart>
          ) : effectiveKind === 'scatter' ? (
            <ScatterChart
              margin={{ top: 10, right: compactLayout ? 12 : 22, left: 4, bottom: 8 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" strokeOpacity={0.75} />
              <XAxis
                type="number"
                dataKey={chart.xKey}
                name={chart.xLabel}
                tick={{ fill: 'var(--muted)', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                type="number"
                dataKey={chart.yKey}
                name={chart.yLabel}
                width={compactLayout ? 52 : 64}
                tickFormatter={formatTick}
                tick={{ fill: 'var(--muted)', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                cursor={{ strokeDasharray: '3 3', stroke: 'var(--border-strong)' }}
                allowEscapeViewBox={{ x: false, y: false }}
                content={
                  <StudioTooltip
                    isCurrency={chart.isCurrency}
                    isPercent={chart.isPercent}
                    yLabel={chart.yLabel}
                  />
                }
              />
              <Scatter
                data={rows}
                fill={STUDIO_SERIES_COLORS[0]}
                fillOpacity={0.82}
                isAnimationActive={false}
              />
            </ScatterChart>
          ) : (
            <BarChart
              data={rows}
              margin={{ top: 12, right: compactLayout ? 10 : 18, left: 4, bottom: 8 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" strokeOpacity={0.75} />
              <XAxis
                dataKey={chart.xKey}
                tick={{ fill: 'var(--muted)', fontSize: 11 }}
                tickFormatter={(v) => truncateLabel(String(v), compactLayout ? 11 : 16)}
                interval={rows.length <= 10 ? 0 : 'preserveStartEnd'}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                width={compactLayout ? 52 : 64}
                tickFormatter={formatTick}
                tick={{ fill: 'var(--muted)', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                cursor={{ fill: 'var(--accent)', fillOpacity: 0.045, stroke: 'none' }}
                allowEscapeViewBox={{ x: false, y: false }}
                content={
                  <StudioTooltip
                    isCurrency={chart.isCurrency}
                    isPercent={chart.isPercent}
                    yLabel={chart.yLabel}
                    seriesTotal={seriesTotal}
                    canCrossFilter={Boolean(onSelectCategory && seriesKeys.length === 1)}
                    activeFilterValue={activeFilterValue}
                  />
                }
              />
              {showAvgLine && seriesAverage !== null && (
                <ReferenceLine
                  y={seriesAverage}
                  stroke="#F59E0B"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  label={{
                    value: `Avg ${formatTick(seriesAverage)}`,
                    position: 'insideTopRight',
                    fill: '#D97706',
                    fontSize: 10.5,
                  }}
                />
              )}
              {seriesKeys.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
              {seriesKeys.map((sk, idx) => (
                <Bar
                  key={sk}
                  dataKey={sk}
                  fill={STUDIO_SERIES_COLORS[idx % STUDIO_SERIES_COLORS.length]}
                  radius={[5, 5, 0, 0]}
                  maxBarSize={compactLayout ? 32 : 44}
                  activeBar={false}
                  isAnimationActive={false}
                  className={
                    onSelectCategory && seriesKeys.length === 1 ? 'cursor-pointer' : undefined
                  }
                  onClick={(data) => {
                    if (seriesKeys.length !== 1) return;
                    const d = data as unknown as {
                      payload?: Record<string, unknown>;
                    } & Record<string, unknown>;
                    handlePointClick(d?.payload?.[chart.xKey] ?? d?.[chart.xKey]);
                  }}
                >
                  {seriesKeys.length === 1 &&
                    rows.map((entry, rIdx) => {
                      const valStr = String(entry[chart.xKey] ?? '');
                      const hasFilter = Boolean(activeFilterValue);
                      const isSelected = hasFilter && activeFilterValue === valStr;
                      const dimmed = hasFilter && !isSelected;
                      return (
                        <Cell
                          key={`bar-cell-${rIdx}`}
                          fill={isSelected ? '#1D4ED8' : STUDIO_SERIES_COLORS[0]}
                          fillOpacity={dimmed ? 0.22 : isSelected ? 1 : 0.9}
                          style={{ transition: 'fill-opacity 160ms ease' }}
                        />
                      );
                    })}
                </Bar>
              ))}
            </BarChart>
          )}
      </MeasuredChartBox>
    );
  };

  const chartHeight =
    isHorizontal && rows.length > 7
      ? Math.max(height, Math.min(440, rows.length * (isCompact ? 32 : 36)))
      : isCompact
        ? Math.max(235, height - 24)
        : height;

  return (
    <>
      <article
        className={
          bare
            ? 'flex flex-col min-w-0 flex-1'
            : 'border border-[var(--border)] bg-[var(--surface)] rounded-xl flex flex-col min-w-0'
        }
      >
        {/* Standalone Header (ONLY rendered when bare=false; VisualsStudioView renders a single unified header) */}
        {!bare && (
          <div className="px-4 pt-3.5 pb-2.5 border-b border-[var(--border)] flex flex-col gap-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <h3 className="text-[14.5px] font-semibold text-[var(--fg)] leading-snug truncate">
                  {chart.title}
                </h3>
                <p className="text-[12px] text-[var(--muted)] truncate mt-0.5">
                  {chart.subtitle}
                  {onSelectCategory && !isCompact && (
                    <span className="text-[var(--accent-text)]"> · Click to cross-filter</span>
                  )}
                </p>
              </div>

              <div className="flex items-center gap-1 shrink-0" ref={menuRef}>
                {onEdit && (
                  <button
                    type="button"
                    onClick={onEdit}
                    title="Customize visual"
                    aria-label="Customize visual"
                    className="cursor-pointer min-h-[34px] px-2.5 rounded-md border border-[var(--border)] text-[12px] font-medium text-[var(--fg)] hover:border-[var(--accent)] hover:text-[var(--accent-text)] inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Edit</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setExpanded(true)}
                  title="Expand chart fullscreen"
                  aria-label="Expand chart fullscreen"
                  className="cursor-pointer min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-md text-[var(--muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-alt)]"
                >
                  <Expand className="w-3.5 h-3.5" />
                </button>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setMenuOpen((v) => !v)}
                    aria-label="More chart actions"
                    className="cursor-pointer min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-md text-[var(--muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-alt)]"
                  >
                    <MoreHorizontal className="w-4 h-4" />
                  </button>

                  {menuOpen && (
                    <div className="absolute right-0 mt-1 w-48 max-w-[calc(100vw-2rem)] rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] shadow-lg py-1 z-30">
                      {supportsAvgLine && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowAvgLine(!showAvgLine);
                            setMenuOpen(false);
                          }}
                          className="cursor-pointer w-full px-3 py-2 text-left text-[12.5px] text-[var(--fg)] hover:bg-[var(--surface-alt)] inline-flex items-center gap-2"
                        >
                          <TrendingUp className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                          <span>{showAvgLine ? 'Hide Avg Line' : 'Show Avg Line'}</span>
                        </button>
                      )}
                      {onDuplicate && (
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            onDuplicate();
                          }}
                          className="cursor-pointer w-full px-3 py-2 text-left text-[12.5px] text-[var(--fg)] hover:bg-[var(--surface-alt)] inline-flex items-center gap-2"
                        >
                          <CopyPlus className="w-3.5 h-3.5 text-[var(--muted)]" />
                          <span>Duplicate Visual</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setShowSql(!showSql);
                          setMenuOpen(false);
                        }}
                        className="cursor-pointer w-full px-3 py-2 text-left text-[12.5px] text-[var(--fg)] hover:bg-[var(--surface-alt)] inline-flex items-center gap-2"
                      >
                        <Code2 className="w-3.5 h-3.5 text-[var(--muted)]" />
                        <span>{showSql ? 'Hide SQL' : 'Inspect SQL'}</span>
                      </button>
                      {viewMode === 'chart' && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              void exportVisualCardPng(
                                chartBoxRef.current,
                                chart.title,
                                chart.subtitle,
                              );
                              setMenuOpen(false);
                            }}
                            className="cursor-pointer w-full px-3 py-2 text-left text-[12.5px] text-[var(--fg)] hover:bg-[var(--surface-alt)] inline-flex items-center gap-2"
                          >
                            <ImageIcon className="w-3.5 h-3.5 text-[var(--muted)]" />
                            <span>Download PNG (2×)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              exportVisualCardSvg(
                                chartBoxRef.current,
                                chart.title,
                                chart.subtitle,
                              );
                              setMenuOpen(false);
                            }}
                            className="cursor-pointer w-full px-3 py-2 text-left text-[12.5px] text-[var(--fg)] hover:bg-[var(--surface-alt)] inline-flex items-center gap-2"
                          >
                            <ImageIcon className="w-3.5 h-3.5 text-[var(--muted)]" />
                            <span>Download SVG</span>
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          exportRowsToCsvFile(chart.title, chart.result.columns, rows);
                          setMenuOpen(false);
                        }}
                        className="cursor-pointer w-full px-3 py-2 text-left text-[12.5px] text-[var(--fg)] hover:bg-[var(--surface-alt)] inline-flex items-center gap-2"
                      >
                        <Download className="w-3.5 h-3.5 text-[var(--muted)]" />
                        <span>Export CSV</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          exportRowsToXlsxFile(chart.title, 'ChartData', chart.result.columns, rows);
                          setMenuOpen(false);
                        }}
                        className="cursor-pointer w-full px-3 py-2 text-left text-[12.5px] text-[var(--fg)] hover:bg-[var(--surface-alt)] inline-flex items-center gap-2"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5 text-[var(--muted)]" />
                        <span>Export Excel</span>
                      </button>
                      {onRemove && (
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            onRemove();
                          }}
                          className="cursor-pointer w-full px-3 py-2 text-left text-[12.5px] text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 inline-flex items-center gap-2 border-t border-[var(--border)] mt-1 pt-2"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove Visual</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar min-w-0">
                {onQuickChangeKind && effectiveKind !== 'scatter' && viewMode === 'chart' && (
                  <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[var(--surface-alt)] shrink-0">
                    {SWITCHABLE_KINDS.map((k) => {
                      const active = effectiveKind === k.id;
                      return (
                        <button
                          key={k.id}
                          type="button"
                          onClick={() => onQuickChangeKind(k.id)}
                          className={`cursor-pointer px-2 py-1 rounded-md text-[11.5px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                            active
                              ? 'bg-[var(--surface)] text-[var(--fg)] shadow-xs'
                              : 'text-[var(--muted)] hover:text-[var(--fg)]'
                          }`}
                        >
                          {k.label}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[var(--surface-alt)] shrink-0">
                  <button
                    type="button"
                    onClick={() => setViewMode('chart')}
                    title="Chart view"
                    aria-label="Chart view"
                    className={`cursor-pointer px-2 py-1 rounded-md text-[11.5px] inline-flex items-center gap-1 transition-colors ${
                      viewMode === 'chart'
                        ? 'bg-[var(--surface)] text-[var(--fg)] shadow-xs font-medium'
                        : 'text-[var(--muted)] hover:text-[var(--fg)]'
                    }`}
                  >
                    <BarChart3 className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('table')}
                    title="Data table view"
                    aria-label="Data table view"
                    className={`cursor-pointer px-2 py-1 rounded-md text-[11.5px] inline-flex items-center gap-1 transition-colors ${
                      viewMode === 'table'
                        ? 'bg-[var(--surface)] text-[var(--fg)] shadow-xs font-medium'
                        : 'text-[var(--muted)] hover:text-[var(--fg)]'
                    }`}
                  >
                    <Table2 className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {activeFilterValue && (
                <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--accent-text)] shrink-0">
                  <Filter className="w-3 h-3" />
                  <span className="max-w-[110px] truncate">{activeFilterValue}</span>
                </span>
              )}
            </div>
          </div>
        )}

        {/* Responsive Chart / Data Table Viewport */}
        <div
          ref={chartBoxRef}
          className={bare ? 'flex-1 min-w-0' : 'p-3 sm:p-4 flex-1 min-w-0'}
        >
          {renderChartBody(chartHeight, isCompact)}
        </div>

        {/* Collapsible SQL Inspector */}
        {showSql && (
          <div className="mt-3 px-4 py-3 border-t border-[var(--border)] bg-[var(--code-bg)] rounded-lg">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-[11px] font-mono font-medium text-[var(--muted)]">
                DuckDB-Wasm SQL
              </span>
              <button
                type="button"
                onClick={() => void handleCopySql()}
                className="cursor-pointer inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--accent-text)] hover:underline"
              >
                <Copy className="w-3 h-3" />
                <span>{copiedSql ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <pre className="text-[11.5px] font-mono text-[var(--fg)] overflow-x-auto leading-relaxed">
              {chart.sql}
            </pre>
          </div>
        )}
      </article>

      {/* Fullscreen Chart Lightbox (Portaled at z-[100]) */}
      {expanded &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] bg-[var(--surface)] flex flex-col"
            role="dialog"
            aria-modal="true"
            aria-label={chart.title}
          >
            <div className="px-4 sm:px-6 py-3.5 border-b border-[var(--border)] flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h3 className="text-[16px] font-bold text-[var(--fg)] truncate">{chart.title}</h3>
                <p className="text-[12px] text-[var(--muted)] truncate">{chart.subtitle}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {supportsAvgLine && (
                  <button
                    type="button"
                    onClick={() => setShowAvgLine(!showAvgLine)}
                    className={`cursor-pointer h-9 px-3 rounded-lg border text-[12px] font-medium inline-flex items-center gap-1.5 ${
                      showAvgLine
                        ? 'border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-400'
                        : 'border-[var(--border)] text-[var(--fg)]'
                    }`}
                  >
                    <TrendingUp className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Avg Line</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setViewMode(viewMode === 'chart' ? 'table' : 'chart')}
                  className="cursor-pointer h-9 px-3 rounded-lg border border-[var(--border)] text-[12px] font-medium text-[var(--fg)] inline-flex items-center gap-1.5"
                >
                  {viewMode === 'chart' ? (
                    <>
                      <Table2 className="w-3.5 h-3.5" />
                      <span>Table</span>
                    </>
                  ) : (
                    <>
                      <BarChart3 className="w-3.5 h-3.5" />
                      <span>Chart</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  aria-label="Close fullscreen chart"
                  className="cursor-pointer h-9 w-9 inline-flex items-center justify-center rounded-lg border border-[var(--border-strong)] text-[var(--fg)] hover:bg-[var(--surface-alt)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 p-4 sm:p-6 overflow-auto">
              {renderChartBody(
                typeof window !== 'undefined' ? Math.max(360, window.innerHeight - 160) : 480,
                false,
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
