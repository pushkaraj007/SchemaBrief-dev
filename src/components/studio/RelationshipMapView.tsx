import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import dagre from '@dagrejs/dagre';
import {
  Background,
  BackgroundVariant,
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useOnViewportChange,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowLeftRight,
  BarChart3,
  Check,
  CheckCircle2,
  Code2,
  Columns3,
  Copy,
  Download,
  Expand,
  GitCompareArrows,
  KeyRound,
  Layers,
  Link2,
  Loader2,
  Map as MapIcon,
  Maximize2,
  Merge,
  Minimize2,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Table2,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type { AnalyzedSchema, AnalyzedTable } from '../../engine/types.ts';
import {
  testJoinEdgeLive,
  type DiscoveredKeyMatch,
  type LiveEdgeTestResult,
} from '../../engine/workbenchEngine.ts';

export interface UnifiedRelationEdge {
  id: string;
  sourceTable: string;
  sourceCol: string;
  targetTable: string;
  targetCol: string;
  kind: 'declared' | 'verified-overlap' | 'inferred' | 'trap' | 'custom';
  cardinality?: string;
  overlapPct?: number;
  reason: string;
}

interface SnapshotPair {
  id: string;
  tableA: string;
  tableB: string;
  similarityPct: number;
  sharedCols: number;
}

interface MapTableNodeData extends Record<string, unknown> {
  table: AnalyzedTable;
  compact: boolean;
  layoutDir: 'LR' | 'TB';
  isSelected: boolean;
  isNeighbor: boolean;
  dimmed: boolean;
  connectedCols: Set<string>;
  highlightedCols: Set<string>;
  selectedColName: string | null;
  relationCount: number;
  isSnapshotTwin: boolean;
  onSelectColumn: (tableName: string, colName: string) => void;
}

interface RelationEdgeData extends Record<string, unknown> {
  relation: UnifiedRelationEdge;
  isSelected: boolean;
  dimmed: boolean;
  dark: boolean;
  pairIndex: number;
  pairTotal: number;
}

type EdgeFilterMode = 'primary' | 'all' | 'traps';

type InspectSelection =
  | { kind: 'table'; tableName: string; columnName?: string }
  | { kind: 'edge'; edge: UnifiedRelationEdge };

export interface RelationshipMapViewProps {
  schema: AnalyzedSchema;
  discoveredMatches: DiscoveredKeyMatch[];
  dark: boolean;
  canRunQueries: boolean;
  onLoadInLookup?: (params: {
    leftTable: string;
    rightTable: string;
    leftKey: string;
    rightKey: string;
  }) => void;
  onOpenSqlInLab?: (sql: string) => void;
  onExploreTable?: (tableName: string) => void;
  onChartTable?: (tableName: string) => void;
  onDiffTable?: (tableName: string) => void;
  onToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

function getRoleMeta(role: AnalyzedTable['role']): {
  label: string;
  barClass: string;
  textClass: string;
} {
  switch (role) {
    case 'master':
      return {
        label: 'Lookup Table',
        barClass: 'bg-emerald-500',
        textClass: 'text-emerald-700 dark:text-emerald-400',
      };
    case 'fact':
      return {
        label: 'Records Table',
        barClass: 'bg-[var(--accent)]',
        textClass: 'text-[var(--accent-text)]',
      };
    case 'shadow':
      return {
        label: 'History Table',
        barClass: 'bg-amber-500',
        textClass: 'text-amber-700 dark:text-amber-400',
      };
    default:
      return {
        label: 'Table',
        barClass: 'bg-slate-400 dark:bg-slate-600',
        textClass: 'text-[var(--muted)]',
      };
  }
}

function shortSqlType(raw: string): string {
  return raw
    .replace(/\(.*\)/, '')
    .replace(/^CHARACTER VARYING$/i, 'VARCHAR')
    .replace(/^DOUBLE PRECISION$/i, 'DOUBLE')
    .replace(/^TIMESTAMP.*/i, 'TIMESTAMP')
    .slice(0, 10);
}

function detectSnapshotPairs(tables: AnalyzedTable[]): SnapshotPair[] {
  const pairs: SnapshotPair[] = [];
  for (let i = 0; i < tables.length; i++) {
    for (let j = i + 1; j < tables.length; j++) {
      const a = tables[i];
      const b = tables[j];
      const setA = new Set(a.columns.map((c) => c.name.toLowerCase()));
      const setB = new Set(b.columns.map((c) => c.name.toLowerCase()));
      let shared = 0;
      for (const name of setA) {
        if (setB.has(name)) shared++;
      }
      const unionSize = new Set([...setA, ...setB]).size;
      if (unionSize >= 3) {
        const sim = Math.round((shared / unionSize) * 100);
        if (sim >= 65) {
          pairs.push({
            id: `${a.name}::${b.name}`,
            tableA: a.name,
            tableB: b.name,
            similarityPct: sim,
            sharedCols: shared,
          });
        }
      }
    }
  }
  return pairs;
}

function TableCardNode({ data }: NodeProps<Node<MapTableNodeData>>) {
  const {
    table,
    compact,
    isSelected,
    isNeighbor,
    dimmed,
    connectedCols,
    highlightedCols,
    selectedColName,
    relationCount,
    isSnapshotTwin,
    onSelectColumn,
  } = data;

  const role = getRoleMeta(table.role);

  // Always show all connected/highlighted/key columns so per-column port handles ALWAYS align accurately
  const visibleColumns = useMemo(() => {
    if (!compact || table.columns.length <= 7) return table.columns;
    const mustShow = table.columns.filter(
      (c) =>
        connectedCols.has(c.name.toLowerCase()) ||
        highlightedCols.has(c.name.toLowerCase()) ||
        c.isPrimaryKey ||
        c.role === 'pk' ||
        c.role === 'fk',
    );
    const rest = table.columns.filter((c) => !mustShow.includes(c));
    const maxTotal = Math.max(7, mustShow.length);
    return [...mustShow, ...rest].slice(0, maxTotal);
  }, [compact, table.columns, connectedCols, highlightedCols]);

  const hiddenCount = Math.max(0, table.columns.length - visibleColumns.length);

  return (
    <div
      className={`w-[274px] rounded-xl border bg-[var(--surface)] text-[var(--fg)] transition-opacity duration-150 shadow-sm ${
        isSelected
          ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/30 shadow-md'
          : isNeighbor
            ? 'border-[var(--accent)]/75'
            : 'border-[var(--border-strong)]'
      } ${dimmed ? 'opacity-25' : 'opacity-100'}`}
    >
      <div className={`h-[3px] w-full rounded-t-[11px] ${role.barClass}`} />

      {/* Fallback node-level handles if an edge targets a collapsed column */}
      <Handle
        id="t-__node__"
        type="target"
        position={Position.Left}
        className="!opacity-0 !pointer-events-none !w-1 !h-1"
      />
      <Handle
        id="s-__node__"
        type="source"
        position={Position.Right}
        className="!opacity-0 !pointer-events-none !w-1 !h-1"
      />

      {/* Card Header */}
      <div className="px-3.5 py-2.5 border-b border-[var(--border)] bg-[var(--surface-alt)]/55">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Table2 className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
            <span className="font-mono text-[12.5px] font-bold tracking-tight text-[var(--fg)] truncate">
              {table.name}
            </span>
          </div>
          <span className={`shrink-0 text-[10.5px] font-semibold ${role.textClass}`}>
            {role.label}
          </span>
        </div>

        <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[var(--muted)] font-mono tabular-nums">
          {typeof table.rowCountHint === 'number' && (
            <>
              <span>{table.rowCountHint.toLocaleString()} rows</span>
              <span aria-hidden="true">·</span>
            </>
          )}
          <span>{table.columns.length} cols</span>
          {relationCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[var(--accent-text)] font-medium">
                {relationCount} link{relationCount === 1 ? '' : 's'}
              </span>
            </>
          )}
          {isSnapshotTwin && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-600 dark:text-amber-400">Snapshot</span>
            </>
          )}
        </div>
      </div>

      {/* Column Rows with Exact Per-Column Left & Right Connection Ports */}
      <div className="divide-y divide-[var(--border)]/55">
        {visibleColumns.map((col) => {
          const lower = col.name.toLowerCase();
          const isKey = col.isPrimaryKey || col.role === 'pk';
          const isFk = col.role === 'fk';
          const isLinked = connectedCols.has(lower);
          const isHighlighted = highlightedCols.has(lower);
          const isSelectedCol = selectedColName?.toLowerCase() === lower;

          return (
            <div
              key={col.name}
              onClick={(e) => {
                e.stopPropagation();
                onSelectColumn(table.name, col.name);
              }}
              className={`group/col relative px-3.5 py-1.5 flex items-center justify-between gap-2 text-[11.5px] cursor-pointer transition-colors ${
                isSelectedCol
                  ? 'bg-[var(--accent-soft)] text-[var(--fg)]'
                  : isHighlighted
                    ? 'bg-[var(--accent-soft)]/75'
                    : isLinked
                      ? 'bg-[var(--accent-soft)]/30 hover:bg-[var(--accent-soft)]/60'
                      : 'hover:bg-[var(--surface-alt)]/70'
              }`}
            >
              {/* Left Target Handle aligned right on this column row */}
              <Handle
                id={`t-${col.name}`}
                type="target"
                position={Position.Left}
                style={{ left: -5, top: '50%' }}
                className={`!w-2.5 !h-2.5 !rounded-full !border-2 transition-opacity ${
                  isHighlighted
                    ? '!bg-[var(--accent)] !border-[var(--surface)] !opacity-100 scale-110'
                    : isLinked
                      ? '!bg-[var(--surface)] !border-[var(--accent)] !opacity-100'
                      : '!bg-[var(--surface)] !border-[var(--border-strong)] !opacity-0 group-hover/col:!opacity-100'
                }`}
              />

              <div className="flex items-center gap-1.5 min-w-0">
                {isKey ? (
                  <KeyRound className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : isLinked || isFk ? (
                  <Link2 className="w-3 h-3 text-[var(--accent-text)] shrink-0" />
                ) : (
                  <span className="w-3 shrink-0" />
                )}
                <span
                  className={`font-mono truncate ${
                    isKey || isLinked || isSelectedCol
                      ? 'font-semibold text-[var(--fg)]'
                      : 'text-[var(--fg)]/85'
                  }`}
                >
                  {col.name}
                </span>
              </div>

              <span className="shrink-0 font-mono text-[10px] text-[var(--muted)] uppercase">
                {shortSqlType(col.rawType)}
              </span>

              {/* Right Source Handle aligned right on this column row (drag to connect!) */}
              <Handle
                id={`s-${col.name}`}
                type="source"
                position={Position.Right}
                style={{ right: -5, top: '50%' }}
                className={`!w-2.5 !h-2.5 !rounded-full !border-2 transition-opacity ${
                  isHighlighted
                    ? '!bg-[var(--accent)] !border-[var(--surface)] !opacity-100 scale-110'
                    : isLinked
                      ? '!bg-[var(--accent)] !border-[var(--surface)] !opacity-100'
                      : '!bg-[var(--accent)] !border-[var(--surface)] !opacity-0 group-hover/col:!opacity-100'
                }`}
              />
            </div>
          );
        })}

        {hiddenCount > 0 && (
          <div className="px-3.5 py-1.5 text-[11px] text-[var(--muted)] bg-[var(--bg)]/45 text-center rounded-b-[11px]">
            +{hiddenCount} more column{hiddenCount === 1 ? '' : 's'}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Custom smooth Bezier relationship edge with de-overlapped pill-free label tag
 * that shows cardinality + match coverage cleanly without colliding with neighbor edges.
 */
function SmartRelationEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  data,
}: EdgeProps<Edge<RelationEdgeData>>) {
  const rel = data?.relation;
  const isSelected = Boolean(data?.isSelected);
  const dimmed = Boolean(data?.dimmed);
  const dark = Boolean(data?.dark);
  const pairIndex = data?.pairIndex ?? 0;
  const pairTotal = data?.pairTotal ?? 1;

  const isTrap = rel?.kind === 'trap';
  const isDeclared = rel?.kind === 'declared';
  const isCustom = rel?.kind === 'custom';

  const stroke = isTrap
    ? '#E11D48'
    : isCustom
      ? '#8B5CF6'
      : isDeclared
        ? '#10B981'
        : '#2563EB';

  // Slightly vary curvature when multiple edges connect the same table pair
  const curvature = pairTotal > 1 ? 0.22 + pairIndex * 0.14 : 0.28;
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    curvature,
  });

  // De-overlap label vertically when multiple lines exist between the same pair
  const offsetY = pairTotal > 1 ? (pairIndex - (pairTotal - 1) / 2) * 28 : 0;

  const shortBadge = rel
    ? isTrap
      ? `${rel.sourceCol} · M:N Trap`
      : isCustom
        ? `${rel.sourceCol} → ${rel.targetCol} · Custom`
        : rel.overlapPct !== undefined
          ? `${rel.cardinality || 'Link'} · ${rel.overlapPct}%`
          : rel.cardinality || `${rel.sourceCol} → ${rel.targetCol}`
    : '';

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        interactionWidth={22}
        style={{
          stroke,
          strokeWidth: isSelected ? 3 : isTrap ? 1.8 : 2.2,
          strokeDasharray: isTrap ? '5 4' : isCustom ? '6 3' : undefined,
          opacity: dimmed ? 0.14 : isSelected ? 1 : 0.88,
          cursor: 'pointer',
          transition: 'opacity 150ms ease, stroke-width 150ms ease',
        }}
      />
      {rel && !dimmed && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY + offsetY}px)`,
              pointerEvents: 'all',
            }}
            className="nodrag nopan"
          >
            <div
              className={`px-2 py-0.5 rounded-md border font-mono text-[10.5px] font-semibold whitespace-nowrap shadow-xs cursor-pointer transition-all ${
                isSelected
                  ? 'scale-105 ring-2 ring-[var(--accent)]/35'
                  : 'hover:scale-105'
              } ${
                isTrap
                  ? dark
                    ? 'bg-rose-950/95 border-rose-700 text-rose-200'
                    : 'bg-rose-50 border-rose-300 text-rose-700'
                  : isCustom
                    ? dark
                      ? 'bg-violet-950/95 border-violet-600 text-violet-200'
                      : 'bg-violet-50 border-violet-300 text-violet-700'
                    : isDeclared
                      ? dark
                        ? 'bg-emerald-950/95 border-emerald-700 text-emerald-200'
                        : 'bg-emerald-50 border-emerald-300 text-emerald-700'
                      : dark
                        ? 'bg-slate-900/95 border-blue-500/70 text-blue-200'
                        : 'bg-white border-blue-300 text-blue-700'
              }`}
            >
              {isSelected ? `${rel.sourceCol} = ${rel.targetCol} (${shortBadge})` : shortBadge}
            </div>
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const NODE_TYPES = { tableCard: TableCardNode };
const EDGE_TYPES = { smartRelation: SmartRelationEdge };

function buildUnifiedEdges(
  schema: AnalyzedSchema,
  discoveredMatches: DiscoveredKeyMatch[],
  customEdges: UnifiedRelationEdge[],
): UnifiedRelationEdge[] {
  const result: UnifiedRelationEdge[] = [];
  const seenPairs = new Set<string>();
  const tableSet = new Set(schema.tables.map((t) => t.name));

  const pairKey = (t1: string, c1: string, t2: string, c2: string) => {
    const a = `${t1}.${c1}`.toLowerCase();
    const b = `${t2}.${c2}`.toLowerCase();
    return a < b ? `${a}|${b}` : `${b}|${a}`;
  };

  // 0. User-drawn custom links first
  for (const ce of customEdges) {
    if (!tableSet.has(ce.sourceTable) || !tableSet.has(ce.targetTable)) continue;
    const key = pairKey(ce.sourceTable, ce.sourceCol, ce.targetTable, ce.targetCol);
    if (seenPairs.has(key)) continue;
    seenPairs.add(key);
    result.push(ce);
  }

  // 1. Live DuckDB value-overlap matches (orient Many -> One so arrows flow cleanly FK -> PK)
  for (const m of discoveredMatches) {
    if (!tableSet.has(m.leftTable) || !tableSet.has(m.rightTable)) continue;
    const key = pairKey(m.leftTable, m.leftCol, m.rightTable, m.rightCol);
    if (seenPairs.has(key)) continue;
    seenPairs.add(key);

    // If left is unique (PK) and right is non-unique (FK), flip direction so FK -> PK reads left-to-right!
    const flip = m.leftUnique && !m.rightUnique;
    const sourceTable = flip ? m.rightTable : m.leftTable;
    const sourceCol = flip ? m.rightCol : m.leftCol;
    const targetTable = flip ? m.leftTable : m.rightTable;
    const targetCol = flip ? m.leftCol : m.rightCol;
    const rawCard = flip ? 'N:1' : m.cardinality;
    const orientedCard = rawCard === 'M:N (FAN-OUT)' ? 'Many-to-Many' : rawCard;

    result.push({
      id: `live-${m.id}`,
      sourceTable,
      sourceCol,
      targetTable,
      targetCol,
      kind: m.fanOutRisk ? 'trap' : 'verified-overlap',
      cardinality: orientedCard,
      overlapPct: m.overlapPct,
      reason: m.fanOutRisk
        ? `${m.overlapPct}% value overlap on duplicate keys (${orientedCard}) — merging all matches multiplies rows.`
        : `Verified in DuckDB: ${m.matchedDistinct.toLocaleString()} matching key values (${m.overlapPct}% coverage, ${orientedCard}).`,
    });
  }

  // 2. Declared DDL FKs, inferred FKs, and schema traps
  for (const e of schema.edges) {
    if (!tableSet.has(e.sourceTable) || !tableSet.has(e.targetTable)) continue;
    const key = pairKey(e.sourceTable, e.sourceColumn, e.targetTable, e.targetColumn);
    if (seenPairs.has(key)) continue;
    seenPairs.add(key);

    result.push({
      id: `schema-${e.id}`,
      sourceTable: e.sourceTable,
      sourceCol: e.sourceColumn,
      targetTable: e.targetTable,
      targetCol: e.targetColumn,
      kind: e.kind === 'declared' ? 'declared' : e.kind === 'trap' ? 'trap' : 'inferred',
      cardinality: e.kind === 'trap' ? 'M:N Trap' : e.kind === 'declared' ? 'FK' : 'Inferred',
      reason: e.reason,
    });
  }

  return result;
}

function computeLayout(
  tables: AnalyzedTable[],
  edges: UnifiedRelationEdge[],
  dir: 'LR' | 'TB',
  compact: boolean,
): Map<string, { x: number; y: number; width: number; height: number }> {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({
    rankdir: dir,
    nodesep: dir === 'LR' ? 76 : 84,
    ranksep: dir === 'LR' ? 210 : 120,
    marginx: 40,
    marginy: 40,
  });

  const dims = new Map<string, { width: number; height: number }>();
  for (const t of tables) {
    const shownCols = compact ? Math.min(8, t.columns.length) : t.columns.length;
    const extraRow = compact && t.columns.length > 8 ? 28 : 0;
    const height = 68 + shownCols * 29 + extraRow;
    const width = 278;
    dims.set(t.name, { width, height });
    g.setNode(t.name, { width, height });
  }

  const primaryEdges = edges.filter((e) => e.kind !== 'trap');
  const edgesToUse = primaryEdges.length > 0 ? primaryEdges : edges;
  const addedEdgePairs = new Set<string>();
  for (const e of edgesToUse) {
    if (e.sourceTable === e.targetTable) continue;
    const k = `${e.sourceTable}->${e.targetTable}`;
    if (addedEdgePairs.has(k)) continue;
    addedEdgePairs.add(k);
    g.setEdge(e.sourceTable, e.targetTable);
  }

  dagre.layout(g);

  const positions = new Map<string, { x: number; y: number; width: number; height: number }>();
  tables.forEach((t, idx) => {
    const d = dims.get(t.name) || { width: 278, height: 240 };
    const pos = g.node(t.name);
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
      positions.set(t.name, {
        x: Math.round(pos.x - d.width / 2),
        y: Math.round(pos.y - d.height / 2),
        width: d.width,
        height: d.height,
      });
    } else {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      positions.set(t.name, {
        x: col * 380 + 40,
        y: row * 300 + 40,
        width: d.width,
        height: d.height,
      });
    }
  });

  return positions;
}

/**
 * Generates a ready-to-run multi-table LEFT JOIN DuckDB SQL query traversing
 * safe primary relationships from the starting table via BFS.
 */
function buildMultiTableJoinSql(
  tables: AnalyzedTable[],
  primaryEdges: UnifiedRelationEdge[],
  startTableName?: string,
): string | null {
  if (tables.length === 0) return null;
  const start =
    tables.find((t) => t.name === startTableName) ||
    tables.find((t) => t.role === 'fact') ||
    tables[0];

  const visited = new Set<string>([start.name]);
  const aliases = new Map<string, string>([[start.name, 't0']]);
  const joins: string[] = [];
  const queue: string[] = [start.name];
  let aliasIdx = 1;

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const curAlias = aliases.get(cur)!;
    for (const e of primaryEdges) {
      if (e.sourceTable === cur && !visited.has(e.targetTable)) {
        const nextAlias = `t${aliasIdx++}`;
        visited.add(e.targetTable);
        aliases.set(e.targetTable, nextAlias);
        joins.push(
          `LEFT JOIN "${e.targetTable}" ${nextAlias}\n  ON ${curAlias}."${e.sourceCol}" = ${nextAlias}."${e.targetCol}"`,
        );
        queue.push(e.targetTable);
      } else if (e.targetTable === cur && !visited.has(e.sourceTable)) {
        const nextAlias = `t${aliasIdx++}`;
        visited.add(e.sourceTable);
        aliases.set(e.sourceTable, nextAlias);
        joins.push(
          `LEFT JOIN "${e.sourceTable}" ${nextAlias}\n  ON ${curAlias}."${e.targetCol}" = ${nextAlias}."${e.sourceCol}"`,
        );
        queue.push(e.sourceTable);
      }
    }
  }

  if (joins.length === 0) {
    return `SELECT *\nFROM "${start.name}"\nLIMIT 100;`;
  }

  const selectCols = Array.from(visited)
    .map((tbl) => `${aliases.get(tbl)}.*`)
    .join(', ');
  return `SELECT ${selectCols}\nFROM "${start.name}" t0\n${joins.join('\n')}\nLIMIT 100;`;
}

function buildMermaidErd(tables: AnalyzedTable[], edges: UnifiedRelationEdge[]): string {
  const lines: string[] = ['erDiagram'];
  for (const e of edges) {
    const relSym =
      e.cardinality === '1:1'
        ? '||--||'
        : e.cardinality === '1:N'
          ? '||--o{'
          : e.kind === 'trap'
            ? '}o..o{'
            : '}o--||';
    lines.push(`  ${e.sourceTable} ${relSym} ${e.targetTable} : "${e.sourceCol} = ${e.targetCol}"`);
  }
  for (const t of tables) {
    lines.push(`  ${t.name} {`);
    for (const c of t.columns.slice(0, 12)) {
      const keyTag = c.isPrimaryKey || c.role === 'pk' ? ' PK' : c.role === 'fk' ? ' FK' : '';
      lines.push(`    ${shortSqlType(c.rawType)} ${c.name}${keyTag}`);
    }
    lines.push('  }');
  }
  return lines.join('\n');
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function downloadDiagramSvg(
  tables: AnalyzedTable[],
  edges: UnifiedRelationEdge[],
  positions: Map<string, { x: number; y: number; width: number; height: number }>,
  dark: boolean,
) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const t of tables) {
    const p = positions.get(t.name);
    if (!p) continue;
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x + p.width);
    maxY = Math.max(maxY, p.y + p.height);
  }

  if (!Number.isFinite(minX)) return;
  const pad = 48;
  const width = Math.max(680, maxX - minX + pad * 2);
  const height = Math.max(420, maxY - minY + pad * 2);
  const ox = -minX + pad;
  const oy = -minY + pad;

  const bg = dark ? '#0B1120' : '#F8FAFC';
  const cardBg = dark ? '#111827' : '#FFFFFF';
  const cardHeaderBg = dark ? '#1E293B' : '#F1F5F9';
  const border = dark ? '#334155' : '#CBD5E1';
  const fg = dark ? '#F8FAFC' : '#0F172A';
  const muted = dark ? '#94A3B8' : '#64748B';

  const edgeSvgs = edges
    .map((e) => {
      const a = positions.get(e.sourceTable);
      const b = positions.get(e.targetTable);
      if (!a || !b) return '';
      const x1 = a.x + a.width + ox;
      const y1 = a.y + a.height / 2 + oy;
      const x2 = b.x + ox;
      const y2 = b.y + b.height / 2 + oy;
      const cx = (x1 + x2) / 2;
      const stroke =
        e.kind === 'trap' ? '#E11D48' : e.kind === 'declared' ? '#10B981' : '#2563EB';
      const dash = e.kind === 'trap' ? 'stroke-dasharray="6 4"' : '';
      const label = `${e.sourceCol} = ${e.targetCol}${e.cardinality ? ` (${e.cardinality})` : ''}`;
      return `<g>
        <path d="M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}" fill="none" stroke="${stroke}" stroke-width="2" ${dash} />
        <rect x="${cx - 78}" y="${(y1 + y2) / 2 - 11}" width="156" height="22" rx="6" fill="${cardBg}" stroke="${stroke}" stroke-width="1" />
        <text x="${cx}" y="${(y1 + y2) / 2 + 4}" text-anchor="middle" font-family="monospace" font-size="10" fill="${fg}">${escapeXml(label.slice(0, 26))}</text>
      </g>`;
    })
    .join('\n');

  const nodeSvgs = tables
    .map((t) => {
      const p = positions.get(t.name);
      if (!p) return '';
      const x = p.x + ox;
      const y = p.y + oy;
      const cols = t.columns.slice(0, 12);
      const h = Math.max(p.height, 56 + cols.length * 24 + 12);
      const rowsSvg = cols
        .map((c, idx) => {
          const ry = y + 58 + idx * 24;
          return `<text x="${x + 12}" y="${ry}" font-family="monospace" font-size="11" fill="${fg}">${escapeXml(c.name)}</text>
            <text x="${x + p.width - 12}" y="${ry}" text-anchor="end" font-family="monospace" font-size="10" fill="${muted}">${escapeXml(shortSqlType(c.rawType))}</text>`;
        })
        .join('\n');

      return `<g>
        <rect x="${x}" y="${y}" width="${p.width}" height="${h}" rx="10" fill="${cardBg}" stroke="${border}" stroke-width="1.2" />
        <rect x="${x}" y="${y}" width="${p.width}" height="40" rx="10" fill="${cardHeaderBg}" />
        <text x="${x + 12}" y="${y + 24}" font-family="monospace" font-size="12.5" font-weight="700" fill="${fg}">${escapeXml(t.name)}</text>
        ${rowsSvg}
      </g>`;
    })
    .join('\n');

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="100%" height="100%" fill="${bg}" />
  ${edgeSvgs}
  ${nodeSvgs}
</svg>`;

  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `schemabrief_relationship_map.svg`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function CanvasZoomHud({
  containerRef,
  fitTriggerKey,
  focusTableId,
  layoutDir,
  showMiniMap,
  onToggleLayoutDir,
  onToggleMiniMap,
  onResetAll,
}: {
  containerRef: React.RefObject<HTMLDivElement | null>;
  fitTriggerKey: string;
  focusTableId: { id: string; nonce: number } | null;
  layoutDir: 'LR' | 'TB';
  showMiniMap: boolean;
  onToggleLayoutDir: () => void;
  onToggleMiniMap: () => void;
  onResetAll: () => void;
}) {
  const { zoomIn, zoomOut, fitView, setViewport, getViewport } = useReactFlow();
  const [zoomPct, setZoomPct] = useState(100);

  useOnViewportChange({
    onChange: (vp) => {
      setZoomPct(Math.round(vp.zoom * 100));
    },
  });

  const runFit = useCallback(
    (duration = 220) => {
      void fitView({
        padding: 0.22,
        minZoom: 0.25,
        maxZoom: 1.0,
        duration,
      });
    },
    [fitView],
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const scheduleFit = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            runFit(180);
          });
        });
      }
    };

    scheduleFit();
    const timer = window.setTimeout(scheduleFit, 200);

    let lastW = el.clientWidth;
    let lastH = el.clientHeight;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width === 0 || rect.height === 0) return;
      if (
        Math.abs(rect.width - lastW) > 20 ||
        Math.abs(rect.height - lastH) > 20 ||
        lastW === 0
      ) {
        lastW = rect.width;
        lastH = rect.height;
        scheduleFit();
      }
    });
    ro.observe(el);

    return () => {
      window.clearTimeout(timer);
      ro.disconnect();
    };
  }, [containerRef, fitTriggerKey, runFit]);

  useEffect(() => {
    if (!focusTableId) return;
    void fitView({
      nodes: [{ id: focusTableId.id }],
      padding: 0.45,
      maxZoom: 1.05,
      duration: 280,
    });
  }, [focusTableId, fitView]);

  return (
    <div className="absolute bottom-3 right-3 z-20 flex items-center gap-1 p-1 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)]/95 backdrop-blur-sm shadow-md">
      <button
        type="button"
        onClick={() => void zoomOut({ duration: 160 })}
        aria-label="Zoom out"
        title="Zoom out"
        className="cursor-pointer h-8 w-8 inline-flex items-center justify-center rounded-lg text-[var(--fg)] hover:bg-[var(--surface-alt)]"
      >
        <Minus className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={() => {
          const cur = getViewport();
          void setViewport({ x: cur.x, y: cur.y, zoom: 1 }, { duration: 180 });
        }}
        title="Reset zoom to 100%"
        className="cursor-pointer h-8 px-2 rounded-lg font-mono text-[11px] font-semibold tabular-nums text-[var(--fg)] hover:bg-[var(--surface-alt)] min-w-[46px]"
      >
        {zoomPct}%
      </button>

      <button
        type="button"
        onClick={() => void zoomIn({ duration: 160 })}
        aria-label="Zoom in"
        title="Zoom in"
        className="cursor-pointer h-8 w-8 inline-flex items-center justify-center rounded-lg text-[var(--fg)] hover:bg-[var(--surface-alt)]"
      >
        <Plus className="w-3.5 h-3.5" />
      </button>

      <div className="w-px h-4 bg-[var(--border)] mx-0.5" />

      <button
        type="button"
        onClick={() => runFit(220)}
        aria-label="Fit map to screen"
        title="Center and fit all tables"
        className="cursor-pointer h-8 px-2.5 inline-flex items-center gap-1 rounded-lg text-[11.5px] font-medium text-[var(--fg)] hover:bg-[var(--surface-alt)] whitespace-nowrap"
      >
        <Maximize2 className="w-3.5 h-3.5 text-[var(--accent-text)]" />
        <span className="hidden sm:inline">Fit</span>
      </button>

      <button
        type="button"
        onClick={onToggleLayoutDir}
        aria-label="Toggle layout direction"
        title={layoutDir === 'LR' ? 'Switch to Vertical layout' : 'Switch to Horizontal layout'}
        className="cursor-pointer h-8 w-8 inline-flex items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-alt)]"
      >
        {layoutDir === 'LR' ? (
          <ArrowDownUp className="w-3.5 h-3.5" />
        ) : (
          <ArrowLeftRight className="w-3.5 h-3.5" />
        )}
      </button>

      <button
        type="button"
        onClick={onToggleMiniMap}
        aria-label="Toggle minimap"
        title="Toggle minimap"
        className={`cursor-pointer hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-lg ${
          showMiniMap
            ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
            : 'text-[var(--muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-alt)]'
        }`}
      >
        <MapIcon className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={onResetAll}
        aria-label="Reset layout"
        title="Reset layout & selection"
        className="cursor-pointer h-8 w-8 inline-flex items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-alt)]"
      >
        <RotateCcw className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

function RelationshipMapInner({
  schema,
  discoveredMatches,
  dark,
  canRunQueries,
  onLoadInLookup,
  onOpenSqlInLab,
  onExploreTable,
  onChartTable,
  onDiffTable,
  onToast,
}: RelationshipMapViewProps) {
  const canvasRef = useRef<HTMLDivElement | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [edgeFilter, setEdgeFilter] = useState<EdgeFilterMode>('primary');
  const [layoutDir, setLayoutDir] = useState<'LR' | 'TB'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'TB' : 'LR',
  );
  const [compactCols, setCompactCols] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [showMiniMap, setShowMiniMap] = useState(false);
  const [layoutNonce, setLayoutNonce] = useState(0);
  const [focusTableId, setFocusTableId] = useState<{ id: string; nonce: number } | null>(null);
  const [selection, setSelection] = useState<InspectSelection | null>(null);
  const [customEdges, setCustomEdges] = useState<UnifiedRelationEdge[]>([]);
  const [copiedMermaid, setCopiedMermaid] = useState(false);

  // Live DuckDB join proof when an edge is selected
  const [edgeProof, setEdgeProof] = useState<LiveEdgeTestResult | null>(null);
  const [loadingProof, setLoadingProof] = useState(false);

  useEffect(() => {
    if (!fullscreen && (!selection || (typeof window !== 'undefined' && window.innerWidth >= 1024))) {
      return;
    }
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [fullscreen, selection]);

  const snapshotPairs = useMemo(() => detectSnapshotPairs(schema.tables), [schema.tables]);
  const snapshotTableSet = useMemo(() => {
    const s = new Set<string>();
    for (const p of snapshotPairs) {
      s.add(p.tableA);
      s.add(p.tableB);
    }
    return s;
  }, [snapshotPairs]);

  const unifiedEdges = useMemo(
    () => buildUnifiedEdges(schema, discoveredMatches, customEdges),
    [schema, discoveredMatches, customEdges],
  );

  const primaryEdges = useMemo(
    () => unifiedEdges.filter((e) => e.kind !== 'trap'),
    [unifiedEdges],
  );
  const trapEdges = useMemo(
    () => unifiedEdges.filter((e) => e.kind === 'trap'),
    [unifiedEdges],
  );

  // If user is on 'primary' and there are zero primary links (only traps), automatically display all
  const effectiveEdgeFilter: EdgeFilterMode =
    edgeFilter === 'primary' && primaryEdges.length === 0 && trapEdges.length > 0
      ? 'all'
      : edgeFilter;

  const visibleUnifiedEdges = useMemo(() => {
    if (effectiveEdgeFilter === 'primary') return primaryEdges;
    if (effectiveEdgeFilter === 'traps') return trapEdges;
    return unifiedEdges;
  }, [effectiveEdgeFilter, primaryEdges, trapEdges, unifiedEdges]);

  // Run live DuckDB proof automatically when an edge is clicked or drawn
  useEffect(() => {
    if (!selection || selection.kind !== 'edge' || !canRunQueries) {
      setEdgeProof(null);
      return;
    }
    let cancelled = false;
    setLoadingProof(true);
    setEdgeProof(null);
    const e = selection.edge;
    void testJoinEdgeLive(e.sourceTable, e.sourceCol, e.targetTable, e.targetCol)
      .then((res) => {
        if (!cancelled) setEdgeProof(res);
      })
      .catch(() => {
        if (!cancelled) setEdgeProof(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingProof(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selection, canRunQueries]);

  const positions = useMemo(
    () => computeLayout(schema.tables, visibleUnifiedEdges, layoutDir, compactCols),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [schema.tables, visibleUnifiedEdges, layoutDir, compactCols, layoutNonce],
  );

  const handleSelectColumn = useCallback((tableName: string, colName: string) => {
    setSelection({ kind: 'table', tableName, columnName: colName });
  }, []);

  // Drag-to-connect handler: draw a custom join between ANY two columns on the canvas!
  const handleConnect = useCallback(
    (conn: Connection) => {
      if (!conn.source || !conn.target || conn.source === conn.target) return;
      const sourceTableObj = schema.tables.find((t) => t.name === conn.source);
      const targetTableObj = schema.tables.find((t) => t.name === conn.target);
      if (!sourceTableObj || !targetTableObj) return;

      const rawSrcCol = (conn.sourceHandle || '').replace(/^[st]-/, '');
      const rawTgtCol = (conn.targetHandle || '').replace(/^[st]-/, '');
      const sourceCol =
        sourceTableObj.columns.find((c) => c.name === rawSrcCol)?.name ||
        sourceTableObj.columns[0]?.name;
      const targetCol =
        targetTableObj.columns.find((c) => c.name === rawTgtCol)?.name ||
        targetTableObj.columns[0]?.name;
      if (!sourceCol || !targetCol) return;

      const newEdge: UnifiedRelationEdge = {
        id: `custom-${Date.now()}`,
        sourceTable: conn.source,
        sourceCol,
        targetTable: conn.target,
        targetCol,
        kind: 'custom',
        cardinality: 'Custom',
        reason: `User-drawn relationship between ${conn.source}.${sourceCol} and ${conn.target}.${targetCol}. Testing live match coverage in DuckDB-Wasm.`,
      };

      setCustomEdges((prev) => [
        ...prev.filter(
          (e) =>
            !(
              e.sourceTable === newEdge.sourceTable &&
              e.sourceCol === newEdge.sourceCol &&
              e.targetTable === newEdge.targetTable &&
              e.targetCol === newEdge.targetCol
            ),
        ),
        newEdge,
      ]);
      setSelection({ kind: 'edge', edge: newEdge });
      onToast?.(`Testing join ${conn.source}.${sourceCol} → ${conn.target}.${targetCol}`, 'info');
    },
    [schema.tables, onToast],
  );

  // Neighbor & exact column highlighting
  const {
    selectedTables,
    neighborTables,
    connectedColsByTable,
    highlightedColsByTable,
    relationCountByTable,
  } = useMemo(() => {
    const sel = new Set<string>();
    const nbr = new Set<string>();
    const colsMap = new Map<string, Set<string>>();
    const hiColsMap = new Map<string, Set<string>>();
    const relCount = new Map<string, number>();

    const addToMap = (m: Map<string, Set<string>>, tbl: string, col: string) => {
      if (!m.has(tbl)) m.set(tbl, new Set());
      m.get(tbl)!.add(col.toLowerCase());
    };

    for (const e of visibleUnifiedEdges) {
      relCount.set(e.sourceTable, (relCount.get(e.sourceTable) || 0) + 1);
      relCount.set(e.targetTable, (relCount.get(e.targetTable) || 0) + 1);
      addToMap(colsMap, e.sourceTable, e.sourceCol);
      addToMap(colsMap, e.targetTable, e.targetCol);
    }

    if (selection?.kind === 'table') {
      sel.add(selection.tableName);
      if (selection.columnName) {
        addToMap(hiColsMap, selection.tableName, selection.columnName);
      }
      for (const e of visibleUnifiedEdges) {
        if (e.sourceTable === selection.tableName) {
          if (!selection.columnName || e.sourceCol.toLowerCase() === selection.columnName.toLowerCase()) {
            nbr.add(e.targetTable);
            addToMap(hiColsMap, e.sourceTable, e.sourceCol);
            addToMap(hiColsMap, e.targetTable, e.targetCol);
          }
        }
        if (e.targetTable === selection.tableName) {
          if (!selection.columnName || e.targetCol.toLowerCase() === selection.columnName.toLowerCase()) {
            nbr.add(e.sourceTable);
            addToMap(hiColsMap, e.sourceTable, e.sourceCol);
            addToMap(hiColsMap, e.targetTable, e.targetCol);
          }
        }
      }
    } else if (selection?.kind === 'edge') {
      sel.add(selection.edge.sourceTable);
      sel.add(selection.edge.targetTable);
      addToMap(hiColsMap, selection.edge.sourceTable, selection.edge.sourceCol);
      addToMap(hiColsMap, selection.edge.targetTable, selection.edge.targetCol);
    }

    return {
      selectedTables: sel,
      neighborTables: nbr,
      connectedColsByTable: colsMap,
      highlightedColsByTable: hiColsMap,
      relationCountByTable: relCount,
    };
  }, [selection, visibleUnifiedEdges]);

  const computedNodes = useMemo<Node<MapTableNodeData>[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    const hasSelection = selectedTables.size > 0;

    return schema.tables.map((t, idx) => {
      const pos = positions.get(t.name) || {
        x: (idx % 2) * 360 + 40,
        y: Math.floor(idx / 2) * 280 + 40,
        width: 278,
        height: 240,
      };
      const matchesSearch =
        !q ||
        t.name.toLowerCase().includes(q) ||
        t.columns.some((c) => c.name.toLowerCase().includes(q));
      const isSelected = selectedTables.has(t.name);
      const isNeighbor = neighborTables.has(t.name);
      const dimmed =
        (Boolean(q) && !matchesSearch) || (hasSelection && !isSelected && !isNeighbor);

      return {
        id: t.name,
        type: 'tableCard',
        position: { x: pos.x, y: pos.y },
        data: {
          table: t,
          compact: compactCols,
          layoutDir,
          isSelected,
          isNeighbor,
          dimmed,
          connectedCols: connectedColsByTable.get(t.name) || new Set<string>(),
          highlightedCols: highlightedColsByTable.get(t.name) || new Set<string>(),
          selectedColName:
            selection?.kind === 'table' && selection.tableName === t.name
              ? selection.columnName || null
              : null,
          relationCount: relationCountByTable.get(t.name) || 0,
          isSnapshotTwin: snapshotTableSet.has(t.name),
          onSelectColumn: handleSelectColumn,
        },
      };
    });
  }, [
    schema.tables,
    positions,
    searchQuery,
    selectedTables,
    neighborTables,
    compactCols,
    layoutDir,
    connectedColsByTable,
    highlightedColsByTable,
    selection,
    relationCountByTable,
    snapshotTableSet,
    handleSelectColumn,
  ]);

  const computedEdges = useMemo<Edge<RelationEdgeData>[]>(() => {
    const hasSelection = selectedTables.size > 0;

    // Group edges by table pair so parallel edges stagger their labels cleanly
    const pairCounts = new Map<string, number>();
    const pairSeen = new Map<string, number>();
    for (const e of visibleUnifiedEdges) {
      const pairId = [e.sourceTable, e.targetTable].sort().join('::');
      pairCounts.set(pairId, (pairCounts.get(pairId) || 0) + 1);
    }

    return visibleUnifiedEdges.map((e) => {
      const pairId = [e.sourceTable, e.targetTable].sort().join('::');
      const pairIndex = pairSeen.get(pairId) || 0;
      pairSeen.set(pairId, pairIndex + 1);
      const pairTotal = pairCounts.get(pairId) || 1;

      const isSelectedEdge = selection?.kind === 'edge' && selection.edge.id === e.id;
      const touchesSelection =
        selection?.kind === 'table'
          ? (e.sourceTable === selection.tableName &&
              (!selection.columnName ||
                e.sourceCol.toLowerCase() === selection.columnName.toLowerCase())) ||
            (e.targetTable === selection.tableName &&
              (!selection.columnName ||
                e.targetCol.toLowerCase() === selection.columnName.toLowerCase()))
          : false;
      const dimmed = hasSelection && !isSelectedEdge && !touchesSelection;

      const stroke =
        e.kind === 'trap'
          ? '#E11D48'
          : e.kind === 'custom'
            ? '#8B5CF6'
            : e.kind === 'declared'
              ? '#10B981'
              : '#2563EB';

      return {
        id: e.id,
        type: 'smartRelation',
        source: e.sourceTable,
        sourceHandle: `s-${e.sourceCol}`,
        target: e.targetTable,
        targetHandle: `t-${e.targetCol}`,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: stroke,
          width: 14,
          height: 14,
        },
        data: {
          relation: e,
          isSelected: isSelectedEdge,
          dimmed,
          dark,
          pairIndex,
          pairTotal,
        },
      };
    });
  }, [visibleUnifiedEdges, selection, selectedTables, dark]);

  const [nodes, setNodes, onNodesChange] = useNodesState(computedNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(computedEdges);

  useEffect(() => {
    setNodes(computedNodes);
  }, [computedNodes, setNodes]);

  useEffect(() => {
    setEdges(computedEdges);
  }, [computedEdges, setEdges]);

  const handleNodeClick = useCallback((_evt: React.MouseEvent, node: Node) => {
    setSelection({ kind: 'table', tableName: node.id });
  }, []);

  const handleEdgeClick = useCallback((_evt: React.MouseEvent, edge: Edge) => {
    const rel = (edge.data as RelationEdgeData | undefined)?.relation;
    if (rel) setSelection({ kind: 'edge', edge: rel });
  }, []);

  const handlePaneClick = useCallback(() => {
    setSelection(null);
  }, []);

  const selectedTableObj = useMemo(() => {
    if (!selection || selection.kind !== 'table') return null;
    return schema.tables.find((t) => t.name === selection.tableName) || null;
  }, [selection, schema.tables]);

  const selectedTableEdges = useMemo(() => {
    if (!selectedTableObj) return [];
    return unifiedEdges.filter(
      (e) => e.sourceTable === selectedTableObj.name || e.targetTable === selectedTableObj.name,
    );
  }, [selectedTableObj, unifiedEdges]);

  const handleGenerateMultiJoinSql = (startTable?: string) => {
    if (!onOpenSqlInLab) return;
    const sql = buildMultiTableJoinSql(schema.tables, primaryEdges, startTable);
    if (!sql) return;
    setFullscreen(false);
    onOpenSqlInLab(sql);
    onToast?.('Generated multi-table JOIN SQL in Query Lab.', 'success');
  };

  const handleCopyMermaid = async () => {
    const erd = buildMermaidErd(schema.tables, visibleUnifiedEdges);
    try {
      await navigator.clipboard.writeText(erd);
      setCopiedMermaid(true);
      onToast?.('Copied Mermaid ER diagram to clipboard.', 'success');
      window.setTimeout(() => setCopiedMermaid(false), 1800);
    } catch {
      onToast?.('Unable to copy Mermaid diagram.', 'error');
    }
  };

  const canvasBg = dark ? '#0B1120' : '#F8FAFC';
  const gridDotColor = dark ? '#1E293B' : '#CBD5E1';

  // Schema model plain-English summary
  const lookupCount = schema.tables.filter((t) => t.role === 'master').length;
  const recordsCount = schema.tables.filter((t) => t.role === 'fact').length;

  const inspectorContent = selection ? (
    selection.kind === 'table' && selectedTableObj ? (
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-2 pb-3 border-b border-[var(--border)]">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Table2 className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
              <h3 className="font-mono text-[14px] font-bold text-[var(--fg)] truncate">
                {selectedTableObj.name}
              </h3>
            </div>
            <p className="mt-1 text-[11.5px] text-[var(--muted)] font-mono tabular-nums">
              {typeof selectedTableObj.rowCountHint === 'number'
                ? `${selectedTableObj.rowCountHint.toLocaleString()} rows · `
                : ''}
              {selectedTableObj.columns.length} cols · {selectedTableEdges.length} links
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSelection(null)}
            aria-label="Close inspector"
            className="cursor-pointer h-8 w-8 inline-flex items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-alt)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Focused Column Callout when user clicked a specific column row */}
        {selection.columnName && (() => {
          const colObj = selectedTableObj.columns.find((c) => c.name === selection.columnName);
          if (!colObj) return null;
          return (
            <div className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)]/50 p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[12px] font-bold text-[var(--fg)]">
                  {colObj.name}
                </span>
                <span className="font-mono text-[10.5px] text-[var(--accent-text)] uppercase">
                  {shortSqlType(colObj.rawType)}
                </span>
              </div>
              {colObj.sampleValues && colObj.sampleValues.length > 0 && (
                <div className="text-[11px] font-mono text-[var(--muted)] truncate">
                  Samples: {colObj.sampleValues.slice(0, 4).join(' · ')}
                </div>
              )}
              <div className="text-[11px] text-[var(--muted)]">
                Tip: Drag from this column&apos;s right handle to any column on another table to live-test a join.
              </div>
            </div>
          );
        })()}

        {/* 1-Click Table Actions */}
        {canRunQueries && (
          <div className="grid grid-cols-2 gap-2">
            {onExploreTable && (
              <button
                type="button"
                onClick={() => {
                  setFullscreen(false);
                  onExploreTable(selectedTableObj.name);
                }}
                className="cursor-pointer h-9 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[12px] font-medium text-[var(--fg)] hover:border-[var(--accent)] inline-flex items-center justify-center gap-1.5"
              >
                <Table2 className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>Explore</span>
              </button>
            )}
            {onChartTable && (
              <button
                type="button"
                onClick={() => {
                  setFullscreen(false);
                  onChartTable(selectedTableObj.name);
                }}
                className="cursor-pointer h-9 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[12px] font-medium text-[var(--fg)] hover:border-[var(--accent)] inline-flex items-center justify-center gap-1.5"
              >
                <BarChart3 className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>Visuals</span>
              </button>
            )}
            {onOpenSqlInLab && primaryEdges.length > 0 && (
              <button
                type="button"
                onClick={() => handleGenerateMultiJoinSql(selectedTableObj.name)}
                className="cursor-pointer h-9 px-3 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[12px] font-semibold hover:brightness-105 inline-flex items-center justify-center gap-1.5 col-span-2"
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>Generate Joined SQL from {selectedTableObj.name}</span>
              </button>
            )}
            {onDiffTable && schema.tables.length >= 2 && (
              <button
                type="button"
                onClick={() => {
                  setFullscreen(false);
                  onDiffTable(selectedTableObj.name);
                }}
                className="cursor-pointer h-9 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[12px] font-medium text-[var(--fg)] hover:border-[var(--accent)] inline-flex items-center justify-center gap-1.5 col-span-2"
              >
                <GitCompareArrows className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>Compare in Diff</span>
              </button>
            )}
          </div>
        )}

        {/* Connected Relationships */}
        {selectedTableEdges.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[12px] font-semibold text-[var(--fg)]">
              Links ({selectedTableEdges.length})
            </div>
            <div className="space-y-1.5">
              {selectedTableEdges.map((edge) => (
                <button
                  key={edge.id}
                  type="button"
                  onClick={() => setSelection({ kind: 'edge', edge })}
                  className={`cursor-pointer w-full text-left px-3 py-2 rounded-lg border transition-colors ${
                    edge.kind === 'trap'
                      ? 'border-rose-300 dark:border-rose-800 bg-rose-50/50 dark:bg-rose-950/20'
                      : 'border-[var(--border)] bg-[var(--bg)]/60 hover:border-[var(--accent)]'
                  }`}
                >
                  <div className="font-mono text-[11.5px] font-semibold text-[var(--fg)] truncate">
                    {edge.sourceTable}.{edge.sourceCol} → {edge.targetTable}.{edge.targetCol}
                  </div>
                  <div className="mt-0.5 text-[11px] font-mono text-[var(--muted)] flex items-center gap-2">
                    <span
                      className={
                        edge.kind === 'trap'
                          ? 'text-rose-600 dark:text-rose-400 font-semibold'
                          : 'text-emerald-600 dark:text-emerald-400 font-semibold'
                      }
                    >
                      {edge.cardinality || 'Link'}
                    </span>
                    {edge.overlapPct !== undefined && <span>· {edge.overlapPct}% match</span>}
                    <span className="ml-auto text-[var(--accent-text)]">Test →</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Columns List */}
        <div className="space-y-1.5">
          <div className="text-[12px] font-semibold text-[var(--fg)]">
            Columns ({selectedTableObj.columns.length})
          </div>
          <div className="border border-[var(--border)] rounded-lg divide-y divide-[var(--border)]/60 overflow-hidden">
            {selectedTableObj.columns.map((col) => (
              <div
                key={col.name}
                onClick={() =>
                  setSelection({ kind: 'table', tableName: selectedTableObj.name, columnName: col.name })
                }
                className={`cursor-pointer px-3 py-2 flex items-start justify-between gap-2 text-[12px] ${
                  selection.columnName === col.name
                    ? 'bg-[var(--accent-soft)]/70'
                    : 'bg-[var(--bg)]/40 hover:bg-[var(--surface-alt)]/50'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-mono font-medium text-[var(--fg)] truncate flex items-center gap-1.5">
                    <span>{col.name}</span>
                    {(col.isPrimaryKey || col.role === 'pk') && (
                      <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                        PK
                      </span>
                    )}
                    {col.role === 'fk' && (
                      <span className="text-[10px] font-semibold text-[var(--accent-text)]">
                        FK
                      </span>
                    )}
                  </div>
                  {col.sampleValues && col.sampleValues.length > 0 && (
                    <div className="text-[11px] font-mono text-[var(--muted)] truncate mt-0.5">
                      {col.sampleValues.slice(0, 3).join(' · ')}
                    </div>
                  )}
                </div>
                <span className="font-mono text-[10.5px] text-[var(--muted)] shrink-0">
                  {shortSqlType(col.rawType)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    ) : selection.kind === 'edge' ? (
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-2 pb-3 border-b border-[var(--border)]">
          <div className="flex items-start gap-2 min-w-0">
            {selection.edge.kind === 'trap' ? (
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0">
              <h3 className="font-mono text-[12.5px] font-bold text-[var(--fg)] break-words">
                {selection.edge.sourceTable}.{selection.edge.sourceCol} →{' '}
                {selection.edge.targetTable}.{selection.edge.targetCol}
              </h3>
              <p className="mt-1 text-[11.5px] text-[var(--muted)]">
                {selection.edge.cardinality || 'Relationship'}
                {selection.edge.overlapPct !== undefined
                  ? ` · ${selection.edge.overlapPct}% value match`
                  : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSelection(null)}
            aria-label="Close inspector"
            className="cursor-pointer h-8 w-8 inline-flex items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-alt)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-[12.5px] text-[var(--muted)] leading-relaxed">{selection.edge.reason}</p>

        {/* Live DuckDB Join Cardinality Proof */}
        {canRunQueries && (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)]/70 p-3 space-y-2.5">
            <div className="text-[11.5px] font-semibold text-[var(--fg)] flex items-center justify-between">
              <span>Live DuckDB Join Verification</span>
              {loadingProof && <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />}
            </div>
            {edgeProof ? (
              <>
                <div className="grid grid-cols-3 gap-2 font-mono tabular-nums">
                  <div className="p-2 rounded-md bg-[var(--surface)] border border-[var(--border)]">
                    <div className="text-[10px] text-[var(--muted)] truncate">
                      {edgeProof.sourceTable}
                    </div>
                    <div className="text-[13.5px] font-bold text-[var(--fg)]">
                      {edgeProof.sourceRows.toLocaleString()}
                    </div>
                  </div>
                  <div className="p-2 rounded-md bg-[var(--surface)] border border-[var(--border)]">
                    <div className="text-[10px] text-[var(--muted)] truncate">
                      {edgeProof.targetTable}
                    </div>
                    <div className="text-[13.5px] font-bold text-[var(--fg)]">
                      {edgeProof.targetRows.toLocaleString()}
                    </div>
                  </div>
                  <div className="p-2 rounded-md bg-[var(--surface)] border border-[var(--border)]">
                    <div className="text-[10px] text-[var(--muted)]">Joined</div>
                    <div
                      className={`text-[13.5px] font-bold ${
                        edgeProof.verdict === 'fan-out'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {edgeProof.joinedRows.toLocaleString()}
                    </div>
                  </div>
                </div>
                <div className="text-[11.5px] font-mono tabular-nums text-[var(--muted)] flex flex-wrap gap-x-3 gap-y-1">
                  <span>
                    Status:{' '}
                    <strong
                      className={
                        edgeProof.verdict === 'fan-out'
                          ? 'text-rose-600 dark:text-rose-400'
                          : edgeProof.verdict === 'empty'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                      }
                    >
                      {edgeProof.verdict === 'fan-out'
                        ? `MULTIPLIES ROWS (${edgeProof.fanOutMultiplier}×)`
                        : edgeProof.verdict === 'empty'
                          ? '0 MATCHES'
                          : 'SAFE JOIN'}
                    </strong>
                  </span>
                  {edgeProof.unmatchedSource > 0 && (
                    <span className="text-amber-700 dark:text-amber-400">
                      {edgeProof.unmatchedSource} left #N/A
                    </span>
                  )}
                  {edgeProof.unmatchedTarget > 0 && (
                    <span>{edgeProof.unmatchedTarget} right unmatched</span>
                  )}
                </div>
              </>
            ) : !loadingProof ? (
              <div className="text-[12px] text-[var(--muted)]">
                Could not compute live proof for this edge.
              </div>
            ) : null}
          </div>
        )}

        {/* SQL Preview */}
        <pre className="p-3 rounded-lg border border-[var(--border)] bg-[var(--code-bg)] font-mono text-[11px] leading-relaxed text-[var(--fg)] overflow-x-auto whitespace-pre-wrap">
          {`SELECT a.*, b.*\nFROM "${selection.edge.sourceTable}" a\nLEFT JOIN "${selection.edge.targetTable}" b\n  ON a."${selection.edge.sourceCol}" = b."${selection.edge.targetCol}"\nLIMIT 50;`}
        </pre>

        {/* 1-Click Actions */}
        <div className="space-y-2">
          {onLoadInLookup && canRunQueries && (
            <button
              type="button"
              onClick={() => {
                setFullscreen(false);
                onLoadInLookup({
                  leftTable: selection.edge.sourceTable,
                  rightTable: selection.edge.targetTable,
                  leftKey: selection.edge.sourceCol,
                  rightKey: selection.edge.targetCol,
                });
              }}
              className="cursor-pointer w-full h-10 px-4 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[12.5px] font-semibold hover:brightness-105 inline-flex items-center justify-center gap-2"
            >
              <Merge className="w-4 h-4" />
              <span>Merge in Lookup Tool</span>
            </button>
          )}
          {onOpenSqlInLab && (
            <button
              type="button"
              onClick={() => {
                setFullscreen(false);
                onOpenSqlInLab(
                  `SELECT a.*, b.*\nFROM "${selection.edge.sourceTable}" a\nLEFT JOIN "${selection.edge.targetTable}" b\n  ON a."${selection.edge.sourceCol}" = b."${selection.edge.targetCol}"\nLIMIT 50;`,
                );
              }}
              className="cursor-pointer w-full h-9 px-4 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[12px] font-medium text-[var(--fg)] hover:border-[var(--accent)] inline-flex items-center justify-center gap-2"
            >
              <Terminal className="w-3.5 h-3.5 text-[var(--accent-text)]" />
              <span>Open Join SQL in Query Lab</span>
            </button>
          )}
          {onOpenSqlInLab && edgeProof && edgeProof.unmatchedSource > 0 && (
            <button
              type="button"
              onClick={() => {
                setFullscreen(false);
                onOpenSqlInLab(
                  `-- Unmatched orphan rows (#N/A) in ${selection.edge.sourceTable}\nSELECT a.*\nFROM "${selection.edge.sourceTable}" a\nLEFT JOIN "${selection.edge.targetTable}" b\n  ON a."${selection.edge.sourceCol}" = b."${selection.edge.targetCol}"\nWHERE b."${selection.edge.targetCol}" IS NULL\nLIMIT 100;`,
                );
              }}
              className="cursor-pointer w-full h-9 px-4 rounded-lg border border-amber-400/50 bg-amber-500/10 text-[12px] font-medium text-amber-800 dark:text-amber-300 hover:border-amber-500 inline-flex items-center justify-center gap-2"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Find {edgeProof.unmatchedSource} Unmatched #N/A Rows</span>
            </button>
          )}
          {selection.edge.kind === 'custom' && (
            <button
              type="button"
              onClick={() => {
                const idToDrop = selection.edge.id;
                setCustomEdges((prev) => prev.filter((e) => e.id !== idToDrop));
                setSelection(null);
                onToast?.('Removed custom relationship link.', 'info');
              }}
              className="cursor-pointer w-full h-9 px-4 rounded-lg border border-rose-300 dark:border-rose-800 text-[12px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 inline-flex items-center justify-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Remove Custom Link</span>
            </button>
          )}
        </div>
      </div>
    ) : null
  ) : null;

  const mapShell = (
    <div
      className={
        fullscreen
          ? 'fixed inset-0 z-[100] bg-[var(--surface)] flex flex-col'
          : 'border border-[var(--border)] bg-[var(--surface)] rounded-xl overflow-hidden flex flex-col'
      }
    >
      {/* Clean Single-Row Toolbar (Zero overflow or clipping) */}
      <div className="px-3.5 py-2.5 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2 shrink-0 bg-[var(--surface)]">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="relative w-48 sm:w-56">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--muted)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Find table or column…"
              className="h-9 w-full pl-8 pr-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[12.5px] text-[var(--fg)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>

          {/* Semantic Link Filter (Default: Primary Key Links — Zero Spaghetti) */}
          <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--surface-alt)] border border-[var(--border)] shrink-0">
            {(
              [
                { id: 'primary', label: `Key Links (${primaryEdges.length})` },
                { id: 'all', label: `All (${unifiedEdges.length})` },
                { id: 'traps', label: `Traps (${trapEdges.length})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setEdgeFilter(opt.id)}
                className={`cursor-pointer h-8 px-2.5 rounded-md text-[11.5px] font-medium whitespace-nowrap transition-colors ${
                  effectiveEdgeFilter === opt.id
                    ? 'bg-[var(--surface)] text-[var(--fg)] shadow-2xs'
                    : 'text-[var(--muted)] hover:text-[var(--fg)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {onOpenSqlInLab && primaryEdges.length > 0 && (
            <button
              type="button"
              onClick={() => handleGenerateMultiJoinSql()}
              title="Generate a multi-table LEFT JOIN query across verified links"
              className="cursor-pointer h-9 px-3 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[12px] font-semibold hover:brightness-105 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Join All SQL</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setCompactCols((v) => !v)}
            title={compactCols ? 'Expand all columns on cards' : 'Show key columns only'}
            className={`cursor-pointer h-9 px-2.5 rounded-lg border text-[12px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              !compactCols
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                : 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] hover:border-[var(--border-strong)]'
            }`}
          >
            <Columns3 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{compactCols ? 'All Cols' : 'Compact'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopyMermaid()}
            title="Copy Mermaid ER diagram code"
            className="cursor-pointer h-9 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[12px] font-medium text-[var(--fg)] hover:border-[var(--accent)] inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            {copiedMermaid ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <Code2 className="w-3.5 h-3.5" />
            )}
            <span className="hidden md:inline">{copiedMermaid ? 'Copied' : 'Mermaid'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              downloadDiagramSvg(schema.tables, visibleUnifiedEdges, positions, dark);
              onToast?.('Exported Relationship Map as SVG.', 'success');
            }}
            title="Download diagram as SVG"
            className="cursor-pointer h-9 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[12px] font-medium text-[var(--fg)] hover:border-[var(--accent)] inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden md:inline">SVG</span>
          </button>

          <button
            type="button"
            onClick={() => setFullscreen((v) => !v)}
            title={fullscreen ? 'Exit fullscreen' : 'Expand map fullscreen'}
            className="cursor-pointer h-9 px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] text-[12px] font-medium text-[var(--fg)] hover:border-[var(--accent)] inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            {fullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Expand className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{fullscreen ? 'Exit' : 'Expand'}</span>
          </button>
        </div>
      </div>

      {/* Clean Quick-Focus Table Strip + Drag-to-Connect Hint (Contained inside shell, never clipped) */}
      <div className="px-3.5 py-2 border-b border-[var(--border)] bg-[var(--bg)]/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar min-w-0">
          {schema.tables.map((t) => {
            const active = selection?.kind === 'table' && selection.tableName === t.name;
            return (
              <button
                key={t.name}
                type="button"
                onClick={() => {
                  setSelection({ kind: 'table', tableName: t.name });
                  setFocusTableId({ id: t.name, nonce: Date.now() });
                }}
                className={`cursor-pointer h-7 px-2.5 rounded-md border font-mono text-[11.5px] whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--fg)] hover:border-[var(--accent)]'
                }`}
              >
                {t.name}
              </button>
            );
          })}
        </div>

        <span className="text-[11.5px] text-[var(--muted)] hidden md:inline">
          Drag between any two column handles to live-test a custom join · Click any line to verify
        </span>
      </div>

      {/* Main Canvas + Docked Schema Intelligence & Inspector Sidebar */}
      <div
        className={
          fullscreen
            ? 'flex-1 min-h-0 flex relative'
            : 'flex flex-col lg:flex-row relative'
        }
      >
        <div
          ref={canvasRef}
          className={
            fullscreen
              ? 'flex-1 min-w-0 h-full relative'
              : 'w-full lg:flex-1 lg:min-w-0 h-[58dvh] min-h-[420px] max-h-[640px] sm:h-[560px] lg:h-[620px] relative'
          }
          style={{ backgroundColor: canvasBg }}
        >
          <ReactFlow
            className="w-full h-full"
            style={
              {
                width: '100%',
                height: '100%',
                backgroundColor: canvasBg,
                colorScheme: dark ? 'dark' : 'light',
                '--xy-background-color': canvasBg,
                '--xy-background-color-props': canvasBg,
              } as React.CSSProperties
            }
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={handleConnect}
            onNodeClick={handleNodeClick}
            onEdgeClick={handleEdgeClick}
            onPaneClick={handlePaneClick}
            fitView
            fitViewOptions={{ padding: 0.22, minZoom: 0.25, maxZoom: 1.0 }}
            minZoom={0.2}
            maxZoom={2.2}
            zoomOnPinch
            zoomOnScroll
            panOnDrag
            nodesDraggable
            elementsSelectable
          >
            <Background
              variant={BackgroundVariant.Dots}
              gap={22}
              size={1.2}
              color={gridDotColor}
              bgColor={canvasBg}
            />

            {showMiniMap && (
              <MiniMap
                pannable
                zoomable
                position="bottom-left"
                nodeColor={dark ? '#334155' : '#94A3B8'}
                maskColor={dark ? 'rgba(15, 23, 42, 0.72)' : 'rgba(241, 245, 249, 0.72)'}
                className="!bg-[var(--surface)] !border !border-[var(--border-strong)] !rounded-lg !shadow-sm !m-3"
              />
            )}

            <CanvasZoomHud
              containerRef={canvasRef}
              fitTriggerKey={`${schema.tables.length}-${visibleUnifiedEdges.length}-${layoutDir}-${compactCols}-${fullscreen}-${layoutNonce}`}
              focusTableId={focusTableId}
              layoutDir={layoutDir}
              showMiniMap={showMiniMap}
              onToggleLayoutDir={() => setLayoutDir((d) => (d === 'LR' ? 'TB' : 'LR'))}
              onToggleMiniMap={() => setShowMiniMap((v) => !v)}
              onResetAll={() => {
                setSelection(null);
                setSearchQuery('');
                setEdgeFilter('primary');
                setLayoutNonce((n) => n + 1);
              }}
            />
          </ReactFlow>
        </div>

        {/* Desktop Docked Right-Hand Intelligence Panel */}
        <aside
          className={`hidden lg:flex flex-col w-[360px] shrink-0 border-l border-[var(--border)] bg-[var(--surface)] overflow-y-auto sidebar-scroll ${
            fullscreen ? 'h-full' : 'max-h-[620px]'
          }`}
        >
          {selection ? (
            <div className="p-4">{inspectorContent}</div>
          ) : (
            <div className="p-4 space-y-4">
              {/* Schema-Aware Model Diagnosis */}
              <div className="pb-3 border-b border-[var(--border)] space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[13.5px] font-semibold text-[var(--fg)]">
                    Schema Model Overview
                  </h3>
                  <span className="font-mono text-[11px] text-[var(--muted)]">
                    {schema.tables.length} tables
                  </span>
                </div>
                <p className="text-[12px] text-[var(--muted)] leading-relaxed">
                  {primaryEdges.length > 0 ? (
                    <>
                      Detected <strong className="text-[var(--fg)] font-medium">{primaryEdges.length} verified key link{primaryEdges.length === 1 ? '' : 's'}</strong>
                      {lookupCount > 0 && recordsCount > 0
                        ? ` connecting ${recordsCount} records table${recordsCount === 1 ? '' : 's'} to ${lookupCount} lookup table${lookupCount === 1 ? '' : 's'}.`
                        : ' across your tables.'}
                    </>
                  ) : (
                    'No unique primary-key joins detected automatically. Drag between any two column handles on the canvas to test a custom join.'
                  )}
                </p>
              </div>

              {/* Period / Snapshot Twin Detection (e.g., Q1_ORDERS vs Q2_ORDERS) */}
              {snapshotPairs.length > 0 && (
                <div className="rounded-lg border border-amber-400/40 bg-amber-500/8 p-3 space-y-2">
                  <div className="flex items-center gap-1.5 text-[12px] font-semibold text-amber-800 dark:text-amber-300">
                    <Layers className="w-3.5 h-3.5 shrink-0" />
                    <span>Parallel Snapshot Tables Detected</span>
                  </div>
                  {snapshotPairs.map((pair) => (
                    <div key={pair.id} className="space-y-1.5">
                      <div className="font-mono text-[11.5px] font-semibold text-[var(--fg)]">
                        {pair.tableA} ↔ {pair.tableB}
                      </div>
                      <p className="text-[11.5px] text-[var(--muted)] leading-snug">
                        {pair.similarityPct}% identical columns ({pair.sharedCols} shared). These look like two versions or time periods of the same dataset rather than a foreign-key join.
                      </p>
                      {onDiffTable && canRunQueries && (
                        <button
                          type="button"
                          onClick={() => {
                            setFullscreen(false);
                            onDiffTable(pair.tableA);
                          }}
                          className="cursor-pointer w-full h-8 px-2.5 rounded-md border border-amber-500/50 bg-[var(--surface)] text-[11.5px] font-semibold text-amber-800 dark:text-amber-300 hover:border-amber-500 inline-flex items-center justify-center gap-1.5"
                        >
                          <GitCompareArrows className="w-3.5 h-3.5" />
                          <span>Compare {pair.tableA} vs {pair.tableB} in Diff</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Verified Primary Key Links List */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-[var(--fg)]">
                    Verified Key Links ({primaryEdges.length})
                  </span>
                  {trapEdges.length > 0 && effectiveEdgeFilter === 'primary' && (
                    <button
                      type="button"
                      onClick={() => setEdgeFilter('all')}
                      className="cursor-pointer text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:underline"
                    >
                      +{trapEdges.length} duplicate-key trap{trapEdges.length === 1 ? '' : 's'} hidden
                    </button>
                  )}
                </div>

                {primaryEdges.length === 0 ? (
                  <div className="p-3.5 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg)]/50 text-[12px] text-[var(--muted)] space-y-1.5">
                    <div className="font-semibold text-[var(--fg)]">Draw a custom link</div>
                    <p>
                      Hover any column row on the map and drag from its right dot to a column on another table to verify match rates live.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {primaryEdges.map((edge) => (
                      <div
                        key={edge.id}
                        className="rounded-lg border border-[var(--border)] bg-[var(--bg)]/55 hover:border-[var(--border-strong)] p-3 space-y-2 transition-colors"
                      >
                        <div className="font-mono text-[11.5px] font-semibold text-[var(--fg)] break-words">
                          {edge.sourceTable}.{edge.sourceCol}
                          <span className="text-[var(--muted)] mx-1">→</span>
                          {edge.targetTable}.{edge.targetCol}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 text-[11px] font-mono">
                          <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                            {edge.kind === 'declared'
                              ? 'Confirmed FK'
                              : edge.kind === 'custom'
                                ? 'Custom Link'
                                : 'Safe Join'}
                          </span>
                          {edge.cardinality && (
                            <span className="text-[var(--muted)]">· {edge.cardinality}</span>
                          )}
                          {edge.overlapPct !== undefined && (
                            <span className="text-[var(--muted)]">· {edge.overlapPct}% match</span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 pt-0.5">
                          <button
                            type="button"
                            onClick={() => setSelection({ kind: 'edge', edge })}
                            className="cursor-pointer flex-1 h-8 px-2.5 rounded-md border border-[var(--border-strong)] bg-[var(--surface)] text-[11.5px] font-medium text-[var(--fg)] hover:border-[var(--accent)]"
                          >
                            Verify Rows
                          </button>
                          {onLoadInLookup && canRunQueries && (
                            <button
                              type="button"
                              onClick={() => {
                                setFullscreen(false);
                                onLoadInLookup({
                                  leftTable: edge.sourceTable,
                                  rightTable: edge.targetTable,
                                  leftKey: edge.sourceCol,
                                  rightKey: edge.targetCol,
                                });
                              }}
                              className="cursor-pointer flex-1 h-8 px-2.5 rounded-md bg-[var(--accent)] text-[var(--accent-fg)] text-[11.5px] font-semibold hover:brightness-105 inline-flex items-center justify-center gap-1"
                            >
                              <Merge className="w-3 h-3" />
                              <span>Merge</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Clean Compact Legend */}
              <div className="pt-3 border-t border-[var(--border)] space-y-1.5 text-[11.5px] text-[var(--muted)]">
                <div className="font-semibold text-[var(--fg)] text-[12px]">Legend</div>
                <div className="flex items-center gap-2">
                  <span className="w-4 h-[2px] bg-blue-600 inline-block shrink-0" />
                  <span>Verified key join (N:1 / 1:1 — safe merge)</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-4 h-[2px] bg-emerald-500 inline-block shrink-0" />
                  <span>Declared Foreign Key constraint</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-4 h-0 border-t-2 border-dashed border-violet-500 inline-block shrink-0" />
                  <span>Custom drag-drawn relationship</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-4 h-0 border-t-2 border-dashed border-rose-600 inline-block shrink-0" />
                  <span>Duplicate-key trap (Many-to-Many multiplies rows)</span>
                </div>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );

  return (
    <>
      {fullscreen && typeof document !== 'undefined'
        ? createPortal(mapShell, document.body)
        : mapShell}

      {/* Mobile Portaled Inspector Sheet (<lg) */}
      {selection &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="lg:hidden fixed inset-0 z-[110] flex flex-col justify-end">
            <div
              className="modal-backdrop fixed inset-0 bg-black/50 backdrop-blur-[1px]"
              onClick={() => setSelection(null)}
              aria-hidden="true"
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Map item inspector"
              className="relative z-10 max-h-[82dvh] bg-[var(--surface)] rounded-t-2xl border-t border-[var(--border-strong)] shadow-2xl flex flex-col sheet-up pb-safe"
            >
              <div className="pt-2.5 pb-1 flex justify-center shrink-0">
                <div className="w-10 h-1 rounded-full bg-[var(--border-strong)]" />
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4">
                {inspectorContent}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

export function RelationshipMapView(props: RelationshipMapViewProps) {
  return (
    <ReactFlowProvider>
      <RelationshipMapInner {...props} />
    </ReactFlowProvider>
  );
}

export default RelationshipMapView;
