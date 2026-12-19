import {
  dropRelationIfExists,
  executeDuckDbSql,
  getDuckDbConnection,
  quoteIdent,
} from './duckdbSandbox.ts';
import {
  computeSmartImputations,
  isCellMissingValue,
  isEstimatedFillStrategy,
  isTransactionalOrIdColumn,
  type FillMissingStrategy,
  type ImputationPatch,
  type ImputationPlanResult,
} from './smartImputer.ts';
import {
  escapeSqlString,
  exportRowsToCsvFile,
  exportRowsToXlsxFile,
  formatCellValue,
  formatCompactMetric,
  humanizeColName,
  isDateType,
  isNumericType,
  looksLikeCurrency,
  looksLikePercent,
} from './workbenchFormatting.ts';
export { isEstimatedFillStrategy, isTransactionalOrIdColumn };
export type { FillMissingStrategy, ImputationPatch, ImputationPlanResult };
import type {
  AggOp,
  AnalyzedColumn,
  AnalyzedSchema,
  AnalyzedTable,
  ChartKind,
  ChartPayload,
  ColumnSemanticUnit,
  DuckDbQueryResult,
  ParsedColumn,
  ParsedTable,
  SqlDialect,
} from './types.ts';

/* ============================================================================
 * 1. SHARED TYPES FOR THE UNIFIED WORKBENCH ENGINE
 * ============================================================================ */

export interface HistogramBin {
  label: string;
  count: number;
  filterValue?: string;
}

export interface ExactColumnProfile {
  name: string;
  displayLabel: string;
  rawType: string;
  unit: ColumnSemanticUnit;
  isNumeric: boolean;
  isDate: boolean;
  isCurrency: boolean;
  isPercent: boolean;
  distinctCount: number;
  nullCount: number;
  nullPct: number;
  min?: string;
  max?: string;
  avg?: number;
  bins: HistogramBin[];
}

export interface ExactTableProfile {
  tableName: string;
  rowCount: number;
  columns: ExactColumnProfile[];
  primaryMeasure?: ExactColumnProfile;
  primaryDate?: ExactColumnProfile;
  primaryDimension?: ExactColumnProfile;
}

export type FilterOperator =
  | '='
  | '!='
  | '>'
  | '>='
  | '<'
  | '<='
  | 'contains'
  | 'is_null'
  | 'is_not_null';

export interface GridFilterRule {
  id: string;
  column: string;
  operator: FilterOperator;
  value: string;
}

export interface CrossFilterPredicate {
  column: string;
  value: string;
}

export interface PivotConfig {
  tableName: string;
  rowDim: string;
  colDim: string; // '' for 1D summary pivot
  valueCol: string;
  agg: AggOp;
  showPctOfTotal?: boolean;
}

export interface PivotResult {
  rowDim: string;
  colDim: string;
  colValues: string[];
  rows: Array<{
    rowKey: string;
    cells: Record<string, number>;
    rowTotal: number;
  }>;
  colTotals: Record<string, number>;
  grandTotal: number;
  isCurrency: boolean;
  isPercent: boolean;
  sql: string;
  elapsedMs: number;
}

export interface SchemaDiffItem {
  column: string;
  status: 'added' | 'removed' | 'type-changed';
  typeA?: string;
  typeB?: string;
}

export interface CellDiffDetail {
  column: string;
  oldVal: unknown;
  newVal: unknown;
  numericDelta?: number;
  pctDelta?: number;
}

export interface DiffRowRecord {
  key: string;
  status: 'added' | 'removed' | 'modified' | 'unchanged';
  rowA: Record<string, unknown> | null;
  rowB: Record<string, unknown> | null;
  changedCells: CellDiffDetail[];
}

export interface NumericVarianceItem {
  column: string;
  label: string;
  isCurrency: boolean;
  isPercent: boolean;
  totalA: number;
  totalB: number;
  delta: number;
  deltaPct: number | null;
}

export interface TableDiffResult {
  tableA: string;
  tableB: string;
  keyColA: string;
  keyColB: string;
  counts: {
    totalA: number;
    totalB: number;
    added: number;
    removed: number;
    modified: number;
    unchanged: number;
  };
  schemaDiff: SchemaDiffItem[];
  sharedColumns: string[];
  variances: NumericVarianceItem[];
  rows: DiffRowRecord[];
  sql: string;
  elapsedMs: number;
}

export interface DiscoveredKeyMatch {
  id: string;
  leftTable: string;
  leftCol: string;
  rightTable: string;
  rightCol: string;
  matchedDistinct: number;
  leftDistinct: number;
  rightDistinct: number;
  overlapPct: number;
  leftUnique: boolean;
  rightUnique: boolean;
  cardinality: '1:1' | '1:N' | 'N:1' | 'M:N (FAN-OUT)';
  fanOutRisk: boolean;
}

export type JoinBlendKind = 'LEFT' | 'INNER' | 'FULL' | 'LEFT_ANTI';
export type JoinMatchStrategy = 'exact' | 'range_lte' | 'range_gte' | 'contains' | 'starts_with';
export type JoinDuplicateMode = 'first' | 'last' | 'all';

export interface JoinKeyPair {
  leftKey: string;
  rightKey: string;
}

export interface JoinBlendConfig {
  leftTable: string;
  rightTable: string;
  leftKey: string;
  rightKey: string;
  extraKeys?: JoinKeyPair[];
  joinKind: JoinBlendKind;
  matchStrategy?: JoinMatchStrategy;
  duplicateMode?: JoinDuplicateMode;
  ifNotFound?: string;
  normalizeKey: boolean;
  leftCols: string[];
  rightCols: string[];
}

export interface JoinBlendPreview {
  leftRows: number;
  rightRows: number;
  outputRows: number;
  matchedLeftRows: number;
  unmatchedLeftRows: number;
  unmatchedRightRows: number;
  matchRatePct: number;
  fanOutRatio: number;
  hasFanOut: boolean;
  sql: string;
  excelFormula: string;
  preview: DuckDbQueryResult;
}

export interface FormulaPreviewResult {
  sqlExpr: string;
  columns: string[];
  rows: Array<Record<string, unknown>>;
  elapsedMs: number;
}

export interface LiveEdgeTestResult {
  sourceTable: string;
  targetTable: string;
  sourceCol: string;
  targetCol: string;
  sourceRows: number;
  targetRows: number;
  joinedRows: number;
  fanOutMultiplier: number;
  unmatchedSource: number;
  unmatchedTarget: number;
  verdict: 'safe' | 'fan-out' | 'empty';
}

export interface VisualQuerySpec {
  table: string;
  joinTable?: string;
  joinLeftCol?: string;
  joinRightCol?: string;
  joinType?: 'LEFT' | 'INNER';
  filters: GridFilterRule[];
  metrics: Array<{ id: string; column: string; agg: AggOp | 'COUNT_DISTINCT' }>;
  groupBy: string[];
  dateGrain?: 'year' | 'quarter' | 'month' | 'day';
  sortBy?: string;
  sortDir: 'DESC' | 'ASC';
  limit: number;
}

/* ============================================================================
 * 2. FORMATTING & EXPORT HELPERS (CSV + NATIVE EXCEL .XLSX)
 * ============================================================================ */

export {
  escapeSqlString,
  isNumericType,
  isDateType,
  looksLikePercent,
  looksLikeCurrency,
  humanizeColName,
  formatCompactMetric,
  formatCellValue,
  exportRowsToCsvFile,
  exportRowsToXlsxFile,
} from './workbenchFormatting.ts';

export function pickDefaultDashboardTable(schema: AnalyzedSchema): string {
  const factWithMoney = schema.tables.find(
    (t) => t.role === 'fact' && t.columns.some((c) => c.role === 'money'),
  );
  if (factWithMoney) return factWithMoney.name;
  const anyFact = schema.tables.find((t) => t.role === 'fact');
  if (anyFact) return anyFact.name;
  const nonNoise = schema.tables.find((t) => t.role !== 'reference' && t.role !== 'shadow');
  return (nonNoise || schema.tables[0])?.name || '';
}

/* ============================================================================
 * 3. EXACT COLUMN PROFILING + REAL DUCKDB MINI-HISTOGRAMS
 * ============================================================================ */

export async function profileTableExact(
  tableName: string,
  analyzedTable?: AnalyzedTable,
): Promise<ExactTableProfile> {
  const qTable = quoteIdent(tableName);
  const cntRes = await executeDuckDbSql(`SELECT COUNT(*) AS cnt FROM ${qTable};`, 1);
  const rowCount = Number(cntRes.rows[0]?.cnt || 0);

  const summaryRes = await executeDuckDbSql(`SUMMARIZE SELECT * FROM ${qTable};`, 200);
  const metaMap = new Map<string, AnalyzedColumn>(
    (analyzedTable?.columns || []).map((c) => [c.name.toUpperCase(), c]),
  );

  const columns: ExactColumnProfile[] = [];

  for (const r of summaryRes.rows) {
    const colName = String(r.column_name || '');
    const rawType = String(r.column_type || 'VARCHAR').toUpperCase();
    const meta = metaMap.get(colName.toUpperCase());
    const numeric = isNumericType(rawType);
    const date = isDateType(rawType) || meta?.inferredUnit === 'date';
    const isPercent = numeric && looksLikePercent(colName, meta?.inferredUnit);
    const isCurrency = numeric && !isPercent && looksLikeCurrency(colName, meta?.inferredUnit);
    const unit: ColumnSemanticUnit =
      meta?.inferredUnit ||
      (date
        ? 'date'
        : isPercent
          ? 'percent'
          : isCurrency
            ? 'currency'
            : numeric
              ? 'number'
              : 'text');

    const nullPctRaw = Number(String(r.null_percentage || '0').replace('%', '')) || 0;
    const nullPct = Math.round(nullPctRaw * 10) / 10;
    const nullCount = Math.round((nullPctRaw / 100) * rowCount);
    const distinctCount = Number(r.approx_unique || 0);
    const min = r.min !== null && r.min !== undefined ? String(r.min) : undefined;
    const max = r.max !== null && r.max !== undefined ? String(r.max) : undefined;
    const avg =
      r.avg !== null && r.avg !== undefined && Number.isFinite(Number(r.avg))
        ? Number(r.avg)
        : undefined;

    // Build real 6–8 bar mini distribution histogram directly in DuckDB
    const bins: HistogramBin[] = [];
    const qCol = quoteIdent(colName);
    if (rowCount > 0 && distinctCount > 0) {
      try {
        if (numeric && min !== undefined && max !== undefined && Number(max) > Number(min) && distinctCount > 6) {
          const minNum = Number(min);
          const maxNum = Number(max);
          const bucketCount = 8;
          const step = (maxNum - minNum) / bucketCount;
          const histRes = await executeDuckDbSql(
            `SELECT LEAST(${bucketCount - 1}, GREATEST(0, CAST(FLOOR((CAST(${qCol} AS DOUBLE) - ${minNum}) / ${step}) AS INT))) AS b,
                    COUNT(*) AS cnt
             FROM ${qTable}
             WHERE ${qCol} IS NOT NULL
             GROUP BY 1
             ORDER BY 1 ASC;`,
            bucketCount + 2,
          );
          const countMap = new Map<number, number>();
          for (const hr of histRes.rows) {
            countMap.set(Number(hr.b), Number(hr.cnt || 0));
          }
          for (let i = 0; i < bucketCount; i++) {
            const lo = minNum + i * step;
            const hi = lo + step;
            bins.push({
              label: `${formatCompactMetric(lo, { isCurrency, isPercent })}–${formatCompactMetric(hi, { isCurrency, isPercent })}`,
              count: countMap.get(i) || 0,
            });
          }
        } else if (date) {
          const histRes = await executeDuckDbSql(
            `SELECT STRFTIME(CAST(${qCol} AS TIMESTAMP), '%Y-%m') AS lbl, COUNT(*) AS cnt
             FROM ${qTable}
             WHERE ${qCol} IS NOT NULL
             GROUP BY 1
             ORDER BY 1 ASC
             LIMIT 10;`,
            10,
          );
          for (const hr of histRes.rows) {
            const lbl = String(hr.lbl || '');
            bins.push({ label: lbl, count: Number(hr.cnt || 0) });
          }
        } else {
          const topRes = await executeDuckDbSql(
            `SELECT CAST(${qCol} AS VARCHAR) AS lbl, COUNT(*) AS cnt
             FROM ${qTable}
             WHERE ${qCol} IS NOT NULL
             GROUP BY 1
             ORDER BY 2 DESC
             LIMIT 6;`,
            6,
          );
          for (const hr of topRes.rows) {
            const lbl = String(hr.lbl || '');
            bins.push({ label: lbl, count: Number(hr.cnt || 0), filterValue: lbl });
          }
        }
      } catch {
        // Non-fatal: keep empty bins on unusual types
      }
    }

    columns.push({
      name: colName,
      displayLabel: meta?.displayLabel || humanizeColName(colName),
      rawType,
      unit,
      isNumeric: numeric,
      isDate: date,
      isCurrency,
      isPercent,
      distinctCount,
      nullCount,
      nullPct,
      min,
      max,
      avg,
      bins,
    });
  }

  const measures = columns.filter((c) => c.isNumeric && c.unit !== 'id');
  const isAdditiveTotal = (name: string) =>
    /(?:^|_)(revenue|rev|sales|amount|amt|gross|net|profit|total|spend|budget|acv|arr|mrr|balance|aum|nav_val|value)(?:$|_)/i.test(
      name,
    ) && !/(?:^|_)(unit_price|price_per|per_unit|per_shr|rate|pct|percent|discount)(?:$|_)/i.test(name);

  const primaryMeasure =
    measures.find((c) => isAdditiveTotal(c.name)) ||
    measures.find((c) => c.isCurrency && !/unit_price|per_/i.test(c.name)) ||
    measures.find((c) => c.isCurrency) ||
    measures.find((c) => !c.isPercent) ||
    measures[0];

  const primaryDate = columns.find((c) => c.isDate);
  const primaryDimension =
    columns.find(
      (c) =>
        !c.isNumeric &&
        !c.isDate &&
        c.unit !== 'id' &&
        c.distinctCount >= 2 &&
        c.distinctCount <= 25,
    ) || columns.find((c) => !c.isNumeric && !c.isDate && c.distinctCount >= 2);

  return {
    tableName,
    rowCount,
    columns,
    primaryMeasure,
    primaryDate,
    primaryDimension,
  };
}

/* ============================================================================
 * 4. FILTER PREDICATES, INTERACTIVE GRID, AUTOCOMPLETE & FORMULA COLUMNS
 * ============================================================================ */

function buildFilterSqlClause(
  filters: GridFilterRule[],
  tableAlias?: string,
): string[] {
  const parts: string[] = [];
  const prefix = tableAlias ? `${tableAlias}.` : '';

  for (const f of filters) {
    if (!f.column) continue;
    const colRef = `${prefix}${quoteIdent(f.column)}`;
    if (f.operator === 'is_null') {
      parts.push(`${colRef} IS NULL`);
      continue;
    }
    if (f.operator === 'is_not_null') {
      parts.push(`${colRef} IS NOT NULL`);
      continue;
    }
    if (!f.value.trim()) continue;
    const rawVal = f.value.trim();
    const escaped = escapeSqlString(rawVal);

    if (f.operator === 'contains') {
      parts.push(`LOWER(CAST(${colRef} AS VARCHAR)) LIKE '%${escaped.toLowerCase()}%'`);
      continue;
    }

    const isNum = /^-?\d+(?:\.\d+)?$/.test(rawVal);
    if (['>', '>=', '<', '<='].includes(f.operator) && isNum) {
      parts.push(`TRY_CAST(${colRef} AS DOUBLE) ${f.operator} ${Number(rawVal)}`);
    } else if (f.operator === '=' || f.operator === '!=') {
      const sqlOp = f.operator === '!=' ? '<>' : '=';
      parts.push(`CAST(${colRef} AS VARCHAR) ${sqlOp} '${escaped}'`);
    } else {
      parts.push(`CAST(${colRef} AS VARCHAR) ${f.operator} '${escaped}'`);
    }
  }
  return parts;
}

export async function queryTableGrid(params: {
  tableName: string;
  columns: string[];
  search: string;
  filters: GridFilterRule[];
  sortCol?: string;
  sortDir?: 'ASC' | 'DESC';
  page: number;
  pageSize: number;
}): Promise<{
  result: DuckDbQueryResult;
  filteredCount: number;
  rowNumbers: number[];
  sql: string;
}> {
  const qTable = quoteIdent(params.tableName);
  const whereParts = buildFilterSqlClause(params.filters);

  if (params.search.trim() && params.columns.length > 0) {
    const q = escapeSqlString(params.search.trim().toLowerCase());
    const searchOr = params.columns
      .map((c) => `LOWER(COALESCE(CAST(${quoteIdent(c)} AS VARCHAR), '')) LIKE '%${q}%'`)
      .join(' OR ');
    whereParts.push(`(${searchOr})`);
  }

  const whereSql = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';
  const orderSql = params.sortCol
    ? `ORDER BY ${quoteIdent(params.sortCol)} ${params.sortDir || 'ASC'} NULLS LAST`
    : '';
  const offset = Math.max(0, params.page * params.pageSize);

  const cntRes = await executeDuckDbSql(
    `SELECT COUNT(*) AS cnt FROM ${qTable} ${whereSql};`,
    1,
  );
  const filteredCount = Number(cntRes.rows[0]?.cnt || 0);

  const rawSql = `WITH __numbered AS (SELECT *, ROW_NUMBER() OVER () AS __sb_rn FROM ${qTable}) SELECT * FROM __numbered ${whereSql} ${orderSql} LIMIT ${params.pageSize} OFFSET ${offset};`;
  const rawRes = await executeDuckDbSql(rawSql, params.pageSize);

  const rowNumbers = rawRes.rows.map((r) => Number(r.__sb_rn || 0));
  const cleanColumns = rawRes.columns.filter((c) => c !== '__sb_rn');
  const cleanRows = rawRes.rows.map((r) => {
    const copy: Record<string, unknown> = {};
    for (const c of cleanColumns) copy[c] = r[c];
    return copy;
  });

  const sql = `SELECT * FROM ${qTable} ${whereSql} ${orderSql} LIMIT ${params.pageSize} OFFSET ${offset};`;
  return {
    result: {
      columns: cleanColumns,
      rows: cleanRows,
      rowCount: rawRes.rowCount,
      elapsedMs: rawRes.elapsedMs,
    },
    filteredCount,
    rowNumbers,
    sql,
  };
}

export async function fetchDistinctColumnValues(
  tableName: string,
  columnName: string,
  limit = 100,
): Promise<string[]> {
  try {
    const res = await executeDuckDbSql(
      `SELECT CAST(${quoteIdent(columnName)} AS VARCHAR) AS v, COUNT(*) AS c
       FROM ${quoteIdent(tableName)}
       WHERE ${quoteIdent(columnName)} IS NOT NULL
       GROUP BY 1
       ORDER BY 2 DESC, 1 ASC
       LIMIT ${limit};`,
      limit,
    );
    return res.rows.map((r) => String(r.v ?? ''));
  } catch {
    return [];
  }
}

function splitTopLevelArgs(argStr: string): string[] {
  const args: string[] = [];
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let cur = '';
  for (let i = 0; i < argStr.length; i++) {
    const ch = argStr[i];
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      cur += ch;
    } else if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      cur += ch;
    } else if (!inSingle && !inDouble) {
      if (ch === '(') {
        depth++;
        cur += ch;
      } else if (ch === ')') {
        depth--;
        cur += ch;
      } else if (ch === ',' && depth === 0) {
        args.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) args.push(cur.trim());
  return args;
}

function replaceExcelFunction(
  input: string,
  fnName: string,
  builder: (args: string[]) => string | null,
): string {
  const regex = new RegExp(`\\b${fnName}\\s*\\(`, 'i');
  let out = input;
  let guard = 0;
  while (guard < 25) {
    guard++;
    const match = regex.exec(out);
    if (!match) break;
    const startIdx = match.index;
    const openParenIdx = startIdx + match[0].length - 1;
    let depth = 0;
    let inSingle = false;
    let inDouble = false;
    let endIdx = -1;
    for (let i = openParenIdx; i < out.length; i++) {
      const ch = out[i];
      if (ch === "'" && !inDouble) inSingle = !inSingle;
      else if (ch === '"' && !inSingle) inDouble = !inDouble;
      else if (!inSingle && !inDouble) {
        if (ch === '(') depth++;
        else if (ch === ')') {
          depth--;
          if (depth === 0) {
            endIdx = i;
            break;
          }
        }
      }
    }
    if (endIdx === -1) break;
    const inner = out.slice(openParenIdx + 1, endIdx);
    const args = splitTopLevelArgs(inner);
    const replacement = builder(args);
    if (replacement === null) break;
    out = out.slice(0, startIdx) + replacement + out.slice(endIdx + 1);
  }
  return out;
}

/**
 * Translates familiar Excel-style formulas (=IF(...), =IFERROR(...), =YEAR(...), "text")
 * cleanly into valid DuckDB SQL while leaving native DuckDB SQL expressions intact.
 */
export function translateExcelFormulaToDuckDb(
  rawExpr: string,
  knownColumns: string[] = [],
): string {
  let expr = rawExpr.trim();
  if (expr.startsWith('=')) expr = expr.slice(1).trim();
  if (!expr) return '';

  const colSet = new Set(knownColumns.map((c) => c.toLowerCase()));

  // Convert Excel double-quoted text literals ("High") to SQL single quotes ('High'),
  // while preserving double-quoted column identifiers ("gross_revenue").
  expr = expr.replace(/"([^"]*)"/g, (_full, inner: string) => {
    if (colSet.has(inner.toLowerCase())) {
      return `"${inner}"`;
    }
    return `'${inner.replace(/'/g, "''")}'`;
  });

  // Translate IF(cond, trueVal, falseVal) -> CASE WHEN cond THEN trueVal ELSE falseVal END
  expr = replaceExcelFunction(expr, 'IF', (args) => {
    if (args.length < 2) return null;
    const cond = args[0];
    const tVal = args[1];
    const fVal = args[2] ?? 'NULL';
    return `(CASE WHEN ${cond} THEN ${tVal} ELSE ${fVal} END)`;
  });

  // Translate IFERROR(a, fallback) -> COALESCE(a, fallback)
  expr = replaceExcelFunction(expr, 'IFERROR', (args) => {
    if (args.length < 2) return null;
    return `COALESCE(${args[0]}, ${args[1]})`;
  });

  // Translate LEN(x) -> LENGTH(CAST(x AS VARCHAR))
  expr = replaceExcelFunction(expr, 'LEN', (args) => {
    if (args.length !== 1) return null;
    return `LENGTH(CAST(${args[0]} AS VARCHAR))`;
  });

  // Translate LEFT(x, n) -> SUBSTR(CAST(x AS VARCHAR), 1, n)
  expr = replaceExcelFunction(expr, 'LEFT', (args) => {
    if (args.length !== 2) return null;
    return `SUBSTR(CAST(${args[0]} AS VARCHAR), 1, ${args[1]})`;
  });

  // Translate YEAR / MONTH / DAY cleanly on dates or ISO date strings
  expr = replaceExcelFunction(expr, 'YEAR', (args) => {
    if (args.length !== 1) return null;
    return `EXTRACT(YEAR FROM TRY_CAST(${args[0]} AS DATE))`;
  });
  expr = replaceExcelFunction(expr, 'MONTH', (args) => {
    if (args.length !== 1) return null;
    return `EXTRACT(MONTH FROM TRY_CAST(${args[0]} AS DATE))`;
  });
  expr = replaceExcelFunction(expr, 'DAY', (args) => {
    if (args.length !== 1) return null;
    return `EXTRACT(DAY FROM TRY_CAST(${args[0]} AS DATE))`;
  });

  // Translate AND(a, b, ...) / OR(a, b, ...)
  expr = replaceExcelFunction(expr, 'AND', (args) => {
    if (args.length < 2) return null;
    return `(${args.join(' AND ')})`;
  });
  expr = replaceExcelFunction(expr, 'OR', (args) => {
    if (args.length < 2) return null;
    return `(${args.join(' OR ')})`;
  });

  return expr;
}

export async function previewCalculatedColumn(
  tableName: string,
  newColumnName: string,
  rawExpression: string,
  knownColumns: string[],
): Promise<FormulaPreviewResult> {
  const sqlExpr = translateExcelFormulaToDuckDb(rawExpression, knownColumns);
  if (!sqlExpr) throw new Error('Enter a formula expression to preview.');
  if (/;|\b(DROP|DELETE|UPDATE|INSERT|ALTER|CREATE|TRUNCATE|ATTACH|COPY)\b/i.test(sqlExpr)) {
    throw new Error('Formula must be a safe read-only expression.');
  }

  const alias =
    newColumnName
      .trim()
      .replace(/[^A-Za-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .toLowerCase() || 'preview_result';

  // Surface up to 3 referenced source columns alongside the computed column for instant verification
  const referenced = knownColumns
    .filter((c) => new RegExp(`\\b${c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(sqlExpr))
    .slice(0, 3);
  const contextCols = referenced.length > 0 ? referenced : knownColumns.slice(0, 2);

  const qTable = quoteIdent(tableName);
  const selectList = [
    ...contextCols.map((c) => quoteIdent(c)),
    `(${sqlExpr}) AS ${quoteIdent(alias)}`,
  ].join(', ');

  const res = await executeDuckDbSql(`SELECT ${selectList} FROM ${qTable} LIMIT 5;`, 5);
  return {
    sqlExpr,
    columns: res.columns,
    rows: res.rows,
    elapsedMs: res.elapsedMs,
  };
}

export async function addCalculatedColumnToTable(
  tableName: string,
  newColumnName: string,
  sqlExpression: string,
  knownColumns: string[] = [],
): Promise<{ parsedTable: ParsedTable; ddl: string }> {
  const cleanCol = newColumnName
    .trim()
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
  if (!cleanCol) throw new Error('Enter a valid column name.');

  const expr = translateExcelFormulaToDuckDb(sqlExpression, knownColumns);
  if (!expr) throw new Error('Enter a formula expression (e.g. =ROUND(gross_revenue * (1 - discount_pct / 100), 2)).');
  if (/;|\b(DROP|DELETE|UPDATE|INSERT|ALTER|CREATE|TRUNCATE|ATTACH|COPY)\b/i.test(expr)) {
    throw new Error('Formula must be a safe read-only expression.');
  }

  const conn = await getDuckDbConnection();
  const qTable = quoteIdent(tableName);
  const qNew = quoteIdent(cleanCol);

  // Validate expression on a 1-row dry run first so existing table is never broken
  await conn.query(`SELECT (${expr}) AS ${qNew} FROM ${qTable} LIMIT 1;`);

  await ensureOriginalBaselineSnapshot(tableName);

  // Materialize cleanly via temp table swap (handles both TABLE and VIEW targets safely)
  const tmpName = `__tmp_calc_${Date.now()}`;
  const qTmp = quoteIdent(tmpName);
  await conn.query(`CREATE TEMP TABLE ${qTmp} AS SELECT *, (${expr}) AS ${qNew} FROM ${qTable};`);
  await dropRelationIfExists(conn, tableName);
  await conn.query(`CREATE TABLE ${qTable} AS SELECT * FROM ${qTmp};`);
  await dropRelationIfExists(conn, tmpName);

  return describeMaterializedTable(tableName, { isVirtualView: false });
}

export async function describeMaterializedTable(
  tableName: string,
  opts?: { sourceFile?: string; isVirtualView?: boolean; preserveFromTable?: ParsedTable },
): Promise<{ parsedTable: ParsedTable; ddl: string }> {
  const qTable = quoteIdent(tableName);
  const desc = await executeDuckDbSql(`DESCRIBE ${qTable};`, 200);
  const cntRes = await executeDuckDbSql(`SELECT COUNT(*) AS cnt FROM ${qTable};`, 1);
  const rowCount = Number(cntRes.rows[0]?.cnt || 0);

  const prev = opts?.preserveFromTable;
  const prevPkSet = new Set((prev?.primaryKeys || []).map((k) => k.toLowerCase()));

  const cols: ParsedColumn[] = desc.rows.map((r) => {
    const colName = String(r.column_name || '');
    const rawType = String(r.column_type || 'VARCHAR').toUpperCase();
    const numeric = isNumericType(rawType);
    const date = isDateType(rawType);
    const prevCol = prev?.columns.find((c) => c.name.toLowerCase() === colName.toLowerCase());
    const inferredUnit: ColumnSemanticUnit = date
      ? 'date'
      : numeric && looksLikePercent(colName)
        ? 'percent'
        : numeric && looksLikeCurrency(colName)
          ? 'currency'
          : numeric
            ? 'number'
            : /id$|_id$|code$|_cd$|key$/i.test(colName)
              ? 'id'
              : 'text';
    return {
      name: colName,
      displayLabel: prevCol?.displayLabel || humanizeColName(colName),
      rawType,
      nullable: String(r.null || 'YES').toUpperCase() !== 'NO',
      isPrimaryKey: prevPkSet.has(colName.toLowerCase()) || Boolean(prevCol?.isPrimaryKey),
      inferredUnit,
    };
  });

  const colNamesLower = new Set(cols.map((c) => c.name.toLowerCase()));
  const primaryKeys = (prev?.primaryKeys || []).filter((pk) => colNamesLower.has(pk.toLowerCase()));
  const foreignKeys = (prev?.foreignKeys || []).filter((fk) =>
    colNamesLower.has(fk.column.toLowerCase()),
  );

  const ddl = `CREATE TABLE ${tableName} (\n${cols
    .map((c) => `  ${c.name} ${c.rawType}${c.isPrimaryKey ? ' PRIMARY KEY' : ''}`)
    .join(',\n')}\n);`;

  return {
    parsedTable: {
      name: tableName,
      columns: cols,
      primaryKeys,
      foreignKeys,
      rowCountHint: rowCount,
      sourceFile: opts?.sourceFile ?? prev?.sourceFile,
      isVirtualView: opts?.isVirtualView ?? false,
    },
    ddl,
  };
}

export type TableCleanOp =
  | 'trim'
  | 'upper'
  | 'lower'
  | 'title'
  | 'sentence'
  | 'fill_nulls'
  | 'find_replace'
  | 'deduplicate'
  | 'drop_null_rows'
  | 'split_col'
  | 'cast_type'
  | 'rename_col'
  | 'drop_col';

export interface TableHealthReport {
  totalRows: number;
  duplicateRows: number;
  missingByCol: Array<{ column: string; displayLabel: string; count: number; pct: number }>;
  whitespaceByCol: Array<{ column: string; displayLabel: string; count: number }>;
}

export async function scanTableHealthMetrics(
  tableName: string,
  columns: ExactColumnProfile[],
): Promise<TableHealthReport> {
  const qTable = quoteIdent(tableName);
  const countRes = await executeDuckDbSql(
    `SELECT COUNT(*) AS total_cnt, COUNT(*) - COUNT(DISTINCT *) AS dup_cnt FROM ${qTable};`,
    1,
  ).catch(() => null);

  let totalRows = Number(countRes?.rows[0]?.total_cnt || 0);
  let duplicateRows = Math.max(0, Number(countRes?.rows[0]?.dup_cnt || 0));

  if (!countRes) {
    const fallbackCnt = await executeDuckDbSql(`SELECT COUNT(*) AS total_cnt FROM ${qTable};`, 1);
    totalRows = Number(fallbackCnt.rows[0]?.total_cnt || 0);
    duplicateRows = 0;
  }

  const missingByCol: TableHealthReport['missingByCol'] = [];
  const whitespaceByCol: TableHealthReport['whitespaceByCol'] = [];

  if (totalRows > 0 && columns.length > 0) {
    const missingChecks = columns.map((c, idx) => {
      const qc = quoteIdent(c.name);
      return `SUM(CASE WHEN ${qc} IS NULL OR TRIM(CAST(${qc} AS VARCHAR)) = '' OR LOWER(TRIM(CAST(${qc} AS VARCHAR))) IN ('null', 'n/a', 'na', 'nan', 'none', '-', '--', '?') THEN 1 ELSE 0 END) AS m_${idx}`;
    });
    const textCols = columns.filter((c) => !c.isNumeric && !c.isDate);
    const wsChecks = textCols.map((c, idx) => {
      const qc = quoteIdent(c.name);
      return `SUM(CASE WHEN ${qc} IS NOT NULL AND (CAST(${qc} AS VARCHAR) <> TRIM(CAST(${qc} AS VARCHAR)) OR REGEXP_MATCHES(CAST(${qc} AS VARCHAR), '\\s{2,}')) THEN 1 ELSE 0 END) AS w_${idx}`;
    });

    const metricRes = await executeDuckDbSql(
      `SELECT ${[...missingChecks, ...wsChecks].join(', ')} FROM ${qTable};`,
      1,
    ).catch(() => null);

    if (metricRes?.rows[0]) {
      const row = metricRes.rows[0];
      columns.forEach((c, idx) => {
        const cnt = Number(row[`m_${idx}`] || 0);
        if (cnt > 0) {
          missingByCol.push({
            column: c.name,
            displayLabel: c.displayLabel,
            count: cnt,
            pct: Math.round((cnt / totalRows) * 1000) / 10,
          });
        }
      });
      textCols.forEach((c, idx) => {
        const cnt = Number(row[`w_${idx}`] || 0);
        if (cnt > 0) {
          whitespaceByCol.push({
            column: c.name,
            displayLabel: c.displayLabel,
            count: cnt,
          });
        }
      });
    }
  }

  return {
    totalRows,
    duplicateRows,
    missingByCol,
    whitespaceByCol,
  };
}

export async function previewMissingValueImputations(params: {
  tableName: string;
  column: string;
  strategy: FillMissingStrategy;
  customValue?: string;
  treatTokensAsMissing?: boolean;
}): Promise<ImputationPlanResult> {
  const qTable = quoteIdent(params.tableName);
  const descRes = await executeDuckDbSql(`DESCRIBE ${qTable};`, 250);
  const allCols = descRes.rows.map((r) => {
    const name = String(r.column_name || '');
    const rawType = String(r.column_type || 'VARCHAR').toUpperCase();
    return {
      name,
      rawType,
      isNumeric: isNumericType(rawType),
      isDate: isDateType(rawType),
    };
  });
  const colMeta = allCols.find((c) => c.name === params.column);
  if (!colMeta) {
    throw new Error(`Column "${params.column}" not found.`);
  }

  const rowsRes = await executeDuckDbSql(`SELECT * FROM ${qTable} LIMIT 15000;`, 15000);
  return computeSmartImputations({
    rows: rowsRes.rows,
    targetCol: params.column,
    colMeta,
    allColumns: allCols,
    strategy: params.strategy,
    customValue: params.customValue,
    treatTokensAsMissing: params.treatTokensAsMissing ?? true,
  });
}

export interface CleaningStepRecord {
  id: string;
  timestamp: number;
  op: string;
  column?: string;
  summary: string;
  sqlStep: string;
}

export interface TableCleanRequest {
  tableName: string;
  op: TableCleanOp;
  column?: string;
  fillValue?: string;
  fillStrategy?: FillMissingStrategy;
  treatTokensAsMissing?: boolean;
  addEstimatedFlagCol?: boolean;
  findText?: string;
  replaceText?: string;
  matchExactCell?: boolean;
  caseSensitive?: boolean;
  splitDelimiter?: string;
  targetType?: 'VARCHAR' | 'DOUBLE' | 'BIGINT' | 'DATE';
  newColumnName?: string;
  existingNotes?: string[];
  preserveFromTable?: ParsedTable;
}

export interface TableCleanResult {
  parsedTable: ParsedTable;
  ddl: string;
  summaryNote: string;
  sqlStep: string;
  undoBackupTable: string;
}

const originalBaselineTempMap = new Map<string, string>();

export function hasOriginalBaseline(tableName: string): boolean {
  return originalBaselineTempMap.has(tableName);
}

export async function clearOriginalBaselines(tableName?: string): Promise<void> {
  try {
    const conn = await getDuckDbConnection();
    if (tableName) {
      const tmp = originalBaselineTempMap.get(tableName);
      if (tmp) {
        await dropRelationIfExists(conn, tmp);
        originalBaselineTempMap.delete(tableName);
      }
      return;
    }
    for (const tmp of originalBaselineTempMap.values()) {
      await dropRelationIfExists(conn, tmp);
    }
  } catch {
    // Non-fatal if DuckDB connection is not initialized yet
  }
  if (tableName) {
    originalBaselineTempMap.delete(tableName);
  } else {
    originalBaselineTempMap.clear();
  }
}

export async function ensureOriginalBaselineSnapshot(tableName: string): Promise<string> {
  const conn = await getDuckDbConnection();
  const existing = originalBaselineTempMap.get(tableName);
  if (existing) {
    try {
      await conn.query(`SELECT 1 FROM ${quoteIdent(existing)} LIMIT 0;`);
      return existing;
    } catch {
      originalBaselineTempMap.delete(tableName);
    }
  }
  const safeBase = tableName.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 24);
  const origTmp = `__sb_orig_${safeBase}_${Date.now().toString(36)}`;
  await conn.query(`CREATE TEMP TABLE ${quoteIdent(origTmp)} AS SELECT * FROM ${quoteIdent(tableName)};`);
  originalBaselineTempMap.set(tableName, origTmp);
  return origTmp;
}

export async function resetTableToOriginalBaseline(
  tableName: string,
  preserveFromTable?: ParsedTable,
): Promise<{ parsedTable: ParsedTable; ddl: string }> {
  const origTmp = originalBaselineTempMap.get(tableName);
  if (!origTmp) {
    throw new Error(`"${tableName}" is already at its original untouched state.`);
  }
  const conn = await getDuckDbConnection();
  const qTable = quoteIdent(tableName);
  const qOrig = quoteIdent(origTmp);

  await dropRelationIfExists(conn, tableName);
  await conn.query(`CREATE TABLE ${qTable} AS SELECT * FROM ${qOrig};`);
  await dropRelationIfExists(conn, origTmp);
  originalBaselineTempMap.delete(tableName);

  const described = await describeMaterializedTable(tableName, {
    isVirtualView: false,
    preserveFromTable,
  });
  described.parsedTable.ingestionNotes = [];
  return described;
}

export async function materializeOriginalBaselineCopy(params: {
  sourceTable: string;
  targetName?: string;
  existingTableNames?: string[];
  preserveFromTable?: ParsedTable;
}): Promise<{ parsedTable: ParsedTable; ddl: string; targetTableName: string }> {
  const conn = await getDuckDbConnection();
  const existingSet = new Set((params.existingTableNames || []).map((n) => n.toLowerCase()));
  let candidate = (params.targetName || `${params.sourceTable}_original`).trim();
  let suffix = 2;
  while (existingSet.has(candidate.toLowerCase())) {
    candidate = `${params.sourceTable}_original_${suffix++}`;
  }
  const origTmp = originalBaselineTempMap.get(params.sourceTable);
  const sourceRef = origTmp ? quoteIdent(origTmp) : quoteIdent(params.sourceTable);

  await dropRelationIfExists(conn, candidate);
  await conn.query(`CREATE TABLE ${quoteIdent(candidate)} AS SELECT * FROM ${sourceRef};`);
  const described = await describeMaterializedTable(candidate, {
    isVirtualView: false,
    preserveFromTable: params.preserveFromTable,
  });
  described.parsedTable.name = candidate;
  described.parsedTable.ingestionNotes = [
    `Untouched original baseline copy of "${params.sourceTable}".`,
  ];
  return {
    parsedTable: described.parsedTable,
    ddl: described.ddl,
    targetTableName: candidate,
  };
}

export async function duplicateTableAsWorkingCopy(params: {
  sourceTable: string;
  targetName?: string;
  existingTableNames?: string[];
  preserveFromTable?: ParsedTable;
}): Promise<{ parsedTable: ParsedTable; ddl: string; targetTableName: string }> {
  const conn = await getDuckDbConnection();
  const existingSet = new Set((params.existingTableNames || []).map((n) => n.toLowerCase()));
  let candidate = (params.targetName || `${params.sourceTable}_cleaned`).trim();
  let suffix = 2;
  while (existingSet.has(candidate.toLowerCase())) {
    candidate = `${params.sourceTable}_cleaned_${suffix++}`;
  }

  await dropRelationIfExists(conn, candidate);
  await conn.query(
    `CREATE TABLE ${quoteIdent(candidate)} AS SELECT * FROM ${quoteIdent(params.sourceTable)};`,
  );
  const described = await describeMaterializedTable(candidate, {
    isVirtualView: false,
    preserveFromTable: params.preserveFromTable,
  });
  described.parsedTable.name = candidate;
  described.parsedTable.ingestionNotes = [
    `Working copy duplicated from "${params.sourceTable}".`,
  ];
  return {
    parsedTable: described.parsedTable,
    ddl: described.ddl,
    targetTableName: candidate,
  };
}

export async function isolateIncompleteRowsTable(params: {
  tableName: string;
  column?: string;
  treatTokensAsMissing?: boolean;
  existingTableNames?: string[];
}): Promise<{
  parsedTable: ParsedTable;
  ddl: string;
  exceptionCount: number;
  targetTableName: string;
}> {
  const conn = await getDuckDbConnection();
  const qTable = quoteIdent(params.tableName);
  const descRes = await executeDuckDbSql(`DESCRIBE ${qTable};`, 250);
  const allCols = descRes.rows.map((r) => String(r.column_name || '')).filter(Boolean);
  if (allCols.length === 0) throw new Error('Table has no columns.');

  const treatTokens = params.treatTokensAsMissing ?? true;
  const buildMissingPred = (col: string) => {
    const qc = quoteIdent(col);
    return treatTokens
      ? `(${qc} IS NULL OR TRIM(CAST(${qc} AS VARCHAR)) = '' OR LOWER(TRIM(CAST(${qc} AS VARCHAR))) IN ('null', 'n/a', 'na', 'nan', 'none', '-', '--', '?'))`
      : `(${qc} IS NULL OR TRIM(CAST(${qc} AS VARCHAR)) = '')`;
  };

  const whereClause = params.column
    ? buildMissingPred(params.column)
    : allCols.map(buildMissingPred).join(' OR ');

  const cntRes = await executeDuckDbSql(
    `SELECT COUNT(*) AS cnt FROM ${qTable} WHERE ${whereClause};`,
    1,
  );
  const exceptionCount = Number(cntRes.rows[0]?.cnt || 0);
  if (exceptionCount === 0) {
    throw new Error(
      params.column
        ? `No incomplete or missing rows found in "${params.column}".`
        : 'No incomplete or missing rows found in this table.',
    );
  }

  const existingSet = new Set((params.existingTableNames || []).map((n) => n.toLowerCase()));
  let candidate = `${params.tableName}_exceptions`;
  let suffix = 2;
  while (existingSet.has(candidate.toLowerCase())) {
    candidate = `${params.tableName}_exceptions_${suffix++}`;
  }

  await dropRelationIfExists(conn, candidate);
  await conn.query(`CREATE TABLE ${quoteIdent(candidate)} AS SELECT * FROM ${qTable} WHERE ${whereClause};`);

  const described = await describeMaterializedTable(candidate, { isVirtualView: false });
  described.parsedTable.ingestionNotes = [
    params.column
      ? `Extracted ${exceptionCount.toLocaleString()} incomplete row(s) missing "${params.column}" from "${params.tableName}".`
      : `Extracted ${exceptionCount.toLocaleString()} incomplete row(s) with missing cells from "${params.tableName}".`,
  ];

  return {
    parsedTable: described.parsedTable,
    ddl: described.ddl,
    exceptionCount,
    targetTableName: candidate,
  };
}

export function buildCleanColumnExpr(
  op: TableCleanOp,
  colName: string,
  opts?: {
    fillValue?: string;
    fillStrategy?: FillMissingStrategy;
    findText?: string;
    replaceText?: string;
    matchExactCell?: boolean;
    caseSensitive?: boolean;
    targetType?: 'VARCHAR' | 'DOUBLE' | 'BIGINT' | 'DATE';
    isNumeric?: boolean;
  },
): string {
  const qCol = quoteIdent(colName);
  switch (op) {
    case 'trim':
      return `CASE WHEN ${qCol} IS NULL THEN NULL ELSE TRIM(REGEXP_REPLACE(CAST(${qCol} AS VARCHAR), '\\s+', ' ', 'g')) END`;
    case 'upper':
      return `CASE WHEN ${qCol} IS NULL THEN NULL ELSE UPPER(TRIM(CAST(${qCol} AS VARCHAR))) END`;
    case 'lower':
      return `CASE WHEN ${qCol} IS NULL THEN NULL ELSE LOWER(TRIM(CAST(${qCol} AS VARCHAR))) END`;
    case 'title':
      return `CASE WHEN ${qCol} IS NULL THEN NULL ELSE ARRAY_TO_STRING(LIST_TRANSFORM(STRING_SPLIT(LOWER(TRIM(REGEXP_REPLACE(CAST(${qCol} AS VARCHAR), '\\s+', ' ', 'g'))), ' '), w -> CASE WHEN LENGTH(w) > 0 THEN UPPER(SUBSTR(w, 1, 1)) || SUBSTR(w, 2) ELSE '' END), ' ') END`;
    case 'sentence':
      return `CASE WHEN ${qCol} IS NULL OR TRIM(CAST(${qCol} AS VARCHAR)) = '' THEN ${qCol} ELSE UPPER(SUBSTR(TRIM(CAST(${qCol} AS VARCHAR)), 1, 1)) || LOWER(SUBSTR(TRIM(CAST(${qCol} AS VARCHAR)), 2)) END`;
    case 'fill_nulls': {
      if (opts?.fillStrategy === 'zero') {
        return `COALESCE(TRY_CAST(${qCol} AS DOUBLE), 0)`;
      }
      if (opts?.fillStrategy === 'mean') {
        return `COALESCE(TRY_CAST(${qCol} AS DOUBLE), ROUND(AVG(TRY_CAST(${qCol} AS DOUBLE)) OVER (), 2))`;
      }
      const raw = (opts?.fillValue ?? '').trim();
      const esc = escapeSqlString(raw);
      if (opts?.isNumeric && /^-?\d+(?:\.\d+)?$/.test(raw)) {
        return `COALESCE(${qCol}, ${Number(raw)})`;
      }
      return `COALESCE(NULLIF(TRIM(CAST(${qCol} AS VARCHAR)), ''), '${esc}')`;
    }
    case 'find_replace': {
      const findRaw = opts?.findText ?? '';
      const replaceRaw = opts?.replaceText ?? '';
      const escFind = escapeSqlString(findRaw);
      const escRepl = escapeSqlString(replaceRaw);
      if (opts?.matchExactCell) {
        const cmpLeft = opts?.caseSensitive
          ? `CAST(${qCol} AS VARCHAR)`
          : `LOWER(TRIM(CAST(${qCol} AS VARCHAR)))`;
        const cmpRight = opts?.caseSensitive
          ? `'${escFind}'`
          : `'${escapeSqlString(findRaw.trim().toLowerCase())}'`;
        const replExpr =
          opts?.isNumeric && /^-?\d+(?:\.\d+)?$/.test(replaceRaw.trim())
            ? String(Number(replaceRaw.trim()))
            : `'${escRepl}'`;
        return `CASE WHEN ${cmpLeft} = ${cmpRight} THEN ${replExpr} ELSE ${qCol} END`;
      }
      if (opts?.caseSensitive) {
        return `CASE WHEN ${qCol} IS NULL THEN NULL ELSE REPLACE(CAST(${qCol} AS VARCHAR), '${escFind}', '${escRepl}') END`;
      }
      const regexSafeFind = escapeSqlString(findRaw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      return `CASE WHEN ${qCol} IS NULL THEN NULL ELSE REGEXP_REPLACE(CAST(${qCol} AS VARCHAR), '(?i)${regexSafeFind}', '${escRepl}', 'g') END`;
    }
    case 'cast_type': {
      const t = opts?.targetType || 'VARCHAR';
      if (t === 'DATE') {
        return `COALESCE(TRY_CAST(${qCol} AS DATE), TRY_CAST(TRY_STRPTIME(TRIM(CAST(${qCol} AS VARCHAR)), '%m/%d/%Y') AS DATE), TRY_CAST(TRY_STRPTIME(TRIM(CAST(${qCol} AS VARCHAR)), '%d/%m/%Y') AS DATE), TRY_CAST(TRY_STRPTIME(TRIM(CAST(${qCol} AS VARCHAR)), '%d-%m-%Y') AS DATE), TRY_CAST(TRY_STRPTIME(TRIM(CAST(${qCol} AS VARCHAR)), '%Y/%m/%d') AS DATE))`;
      }
      if (t === 'DOUBLE') {
        return `TRY_CAST(NULLIF(REGEXP_REPLACE(CAST(${qCol} AS VARCHAR), '[^0-9.-]', '', 'g'), '') AS DOUBLE)`;
      }
      if (t === 'BIGINT') {
        return `TRY_CAST(ROUND(TRY_CAST(NULLIF(REGEXP_REPLACE(CAST(${qCol} AS VARCHAR), '[^0-9.-]', '', 'g'), '') AS DOUBLE)) AS BIGINT)`;
      }
      return `CAST(${qCol} AS VARCHAR)`;
    }
    default:
      return qCol;
  }
}

function sqlLiteralForColumn(
  val: unknown,
  rawType: string,
  opts?: { strictValidation?: boolean; colName?: string },
): string {
  if (val === null || val === undefined) return 'NULL';
  const upper = rawType.toUpperCase();
  if (isNumericType(upper)) {
    const cleaned =
      typeof val === 'number'
        ? val
        : Number(String(val).trim().replace(/[$,%\s]+/g, ''));
    if (!Number.isFinite(cleaned)) {
      if (opts?.strictValidation && String(val).trim() !== '') {
        throw new Error(
          `Column "${opts.colName || 'field'}" expects a number (got "${String(val).trim()}").`,
        );
      }
      return 'NULL';
    }
    if (/^(?:BIGINT|INT|INTEGER|SMALLINT|TINYINT|HUGEINT)/i.test(upper)) {
      return `CAST(${Math.round(cleaned)} AS ${upper})`;
    }
    return `CAST(${cleaned} AS DOUBLE)`;
  }
  if (isDateType(upper)) {
    const rawStr = String(val).trim();
    if (!rawStr) return 'NULL';
    const esc = escapeSqlString(rawStr);
    const shortEsc = escapeSqlString(rawStr.slice(0, 10));
    return `COALESCE(TRY_CAST('${shortEsc}' AS DATE), TRY_CAST(TRY_STRPTIME('${esc}', '%m/%d/%Y') AS DATE), TRY_CAST(TRY_STRPTIME('${esc}', '%d/%m/%Y') AS DATE))`;
  }
  return `'${escapeSqlString(String(val))}'`;
}

export async function applyTableCleaningTransform(
  req: TableCleanRequest,
): Promise<TableCleanResult> {
  const conn = await getDuckDbConnection();
  const qTable = quoteIdent(req.tableName);

  const descRes = await executeDuckDbSql(`DESCRIBE ${qTable};`, 250);
  const allCols = descRes.rows.map((r) => {
    const name = String(r.column_name || '');
    const rawType = String(r.column_type || 'VARCHAR').toUpperCase();
    return {
      name,
      rawType,
      isNumeric: isNumericType(rawType),
      isDate: isDateType(rawType),
    };
  });
  if (allCols.length === 0) throw new Error('Table has no columns to clean.');

  const undoBackupTable = `__undo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const qUndo = quoteIdent(undoBackupTable);
  const tmpName = `__clean_tmp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const qTmp = quoteIdent(tmpName);

  await ensureOriginalBaselineSnapshot(req.tableName);
  // Snapshot before mutating so 1-click Undo is instant & lossless
  await conn.query(`CREATE TEMP TABLE ${qUndo} AS SELECT * FROM ${qTable};`);

  let summaryNote = '';
  let sqlStep = '';
  let patchTableNameToClean = '';
  try {
    if (req.op === 'fill_nulls') {
      if (!req.column) throw new Error('Select a column to fill missing values.');
      const targetMeta = allCols.find((c) => c.name === req.column);
      if (!targetMeta) throw new Error(`Column "${req.column}" not found.`);

      const strategy: FillMissingStrategy = req.fillStrategy || 'smart';
      if (strategy === 'custom' && (req.fillValue ?? '').trim() === '') {
        throw new Error('Enter a custom replacement value.');
      }

      const rowsRes = await executeDuckDbSql(`SELECT * FROM ${qTable} LIMIT 25000;`, 25000);
      const plan = computeSmartImputations({
        rows: rowsRes.rows,
        targetCol: req.column,
        colMeta: targetMeta,
        allColumns: allCols,
        strategy,
        customValue: req.fillValue,
        treatTokensAsMissing: req.treatTokensAsMissing ?? true,
      });

      if (plan.patches.length === 0) {
        throw new Error(plan.summary || `No missing or empty values found in "${req.column}".`);
      }

      const targetIsNum = targetMeta.isNumeric;
      const targetIsDate = targetMeta.isDate;
      const allPatchesFitType =
        (targetIsNum && plan.patches.every((p) => typeof p.newValue === 'number')) ||
        (targetIsDate && plan.patches.every((p) => /^\d{4}-\d{2}-\d{2}/.test(String(p.newValue)))) ||
        (!targetIsNum && !targetIsDate);

      const patchTableName = `__patch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      patchTableNameToClean = patchTableName;
      const qPatch = quoteIdent(patchTableName);
      const patchColType = allPatchesFitType ? targetMeta.rawType : 'VARCHAR';

      await conn.query(`CREATE TEMP TABLE ${qPatch} (__rn BIGINT, __val ${patchColType});`);
      const chunkSize = 350;
      for (let i = 0; i < plan.patches.length; i += chunkSize) {
        const slice = plan.patches.slice(i, i + chunkSize);
        const vals = slice
          .map((p) => `(${p.rowNumber}, ${sqlLiteralForColumn(p.newValue, patchColType)})`)
          .join(', ');
        await conn.query(`INSERT INTO ${qPatch} VALUES ${vals};`);
      }

      const flagColName = `${req.column}_is_estimated`;
      const addFlag = Boolean(req.addEstimatedFlagCol);
      const existingFlagCol = allCols.find(
        (c) => c.name.toLowerCase() === flagColName.toLowerCase(),
      );

      const selectColsParts: string[] = [];
      for (const c of allCols) {
        const qc = quoteIdent(c.name);
        if (addFlag && existingFlagCol && c.name === existingFlagCol.name) {
          continue;
        }
        if (c.name === req.column) {
          selectColsParts.push(
            allPatchesFitType
              ? `COALESCE(p.__val, t.${qc}) AS ${qc}`
              : `COALESCE(CAST(p.__val AS VARCHAR), CAST(t.${qc} AS VARCHAR)) AS ${qc}`,
          );
          if (addFlag) {
            const qFlag = quoteIdent(flagColName);
            selectColsParts.push(
              existingFlagCol
                ? `(COALESCE(TRY_CAST(t.${qFlag} AS BOOLEAN), FALSE) OR (p.__rn IS NOT NULL)) AS ${qFlag}`
                : `(p.__rn IS NOT NULL) AS ${qFlag}`,
            );
          }
        } else {
          selectColsParts.push(`t.${qc}`);
        }
      }

      await conn.query(
        `CREATE TEMP TABLE ${qTmp} AS WITH __src AS (SELECT *, ROW_NUMBER() OVER () AS __rn FROM ${qTable}) SELECT ${selectColsParts.join(', ')} FROM __src t LEFT JOIN ${qPatch} p ON t.__rn = p.__rn ORDER BY t.__rn;`,
      );
      await dropRelationIfExists(conn, patchTableName);
      summaryNote = addFlag
        ? `${plan.summary} Flagged edited cells in "${flagColName}".`
        : plan.summary;
      sqlStep = `-- Fill missing "${req.column}" (${strategy}, ${plan.filledCount} cells${addFlag ? `, flagged in "${flagColName}"` : ''})`;
    } else if (req.op === 'find_replace') {
      const findTxt = req.findText ?? '';
      if (!findTxt) throw new Error('Enter the text or value to find.');
      if (req.column) {
        const targetMeta = allCols.find((c) => c.name === req.column);
        if (!targetMeta) throw new Error(`Column "${req.column}" not found.`);
        const expr = buildCleanColumnExpr('find_replace', req.column, {
          findText: findTxt,
          replaceText: req.replaceText ?? '',
          matchExactCell: req.matchExactCell,
          caseSensitive: req.caseSensitive,
          isNumeric: targetMeta.isNumeric,
        });
        const selectList = allCols
          .map((c) => (c.name === req.column ? `${expr} AS ${quoteIdent(c.name)}` : quoteIdent(c.name)))
          .join(', ');
        await conn.query(`CREATE TEMP TABLE ${qTmp} AS SELECT ${selectList} FROM ${qTable};`);
        summaryNote = `Replaced "${findTxt}" with "${req.replaceText ?? ''}" in "${req.column}".`;
        sqlStep = `CREATE OR REPLACE TABLE ${qTable} AS SELECT ${selectList} FROM ${qTable};`;
      } else {
        const selectList = allCols
          .map((c) => {
            if (c.isNumeric || c.isDate) return quoteIdent(c.name);
            const expr = buildCleanColumnExpr('find_replace', c.name, {
              findText: findTxt,
              replaceText: req.replaceText ?? '',
              matchExactCell: req.matchExactCell,
              caseSensitive: req.caseSensitive,
              isNumeric: false,
            });
            return `${expr} AS ${quoteIdent(c.name)}`;
          })
          .join(', ');
        await conn.query(`CREATE TEMP TABLE ${qTmp} AS SELECT ${selectList} FROM ${qTable};`);
        summaryNote = `Replaced "${findTxt}" with "${req.replaceText ?? ''}" across text columns.`;
        sqlStep = `CREATE OR REPLACE TABLE ${qTable} AS SELECT ${selectList} FROM ${qTable};`;
      }
    } else if (req.op === 'drop_null_rows') {
      const beforeRes = await executeDuckDbSql(`SELECT COUNT(*) AS cnt FROM ${qTable};`, 1);
      const beforeCnt = Number(beforeRes.rows[0]?.cnt || 0);
      if (req.column) {
        const qc = quoteIdent(req.column);
        const cond = `${qc} IS NOT NULL AND TRIM(CAST(${qc} AS VARCHAR)) <> '' AND LOWER(TRIM(CAST(${qc} AS VARCHAR))) NOT IN ('null', 'n/a', 'na', 'nan', 'none', '-', '--', '?')`;
        await conn.query(`CREATE TEMP TABLE ${qTmp} AS SELECT * FROM ${qTable} WHERE ${cond};`);
        sqlStep = `CREATE OR REPLACE TABLE ${qTable} AS SELECT * FROM ${qTable} WHERE ${cond};`;
      } else {
        const anyPresent = allCols
          .map((c) => {
            const qc = quoteIdent(c.name);
            return `(${qc} IS NOT NULL AND TRIM(CAST(${qc} AS VARCHAR)) <> '')`;
          })
          .join(' OR ');
        await conn.query(`CREATE TEMP TABLE ${qTmp} AS SELECT * FROM ${qTable} WHERE ${anyPresent};`);
        sqlStep = `CREATE OR REPLACE TABLE ${qTable} AS SELECT * FROM ${qTable} WHERE ${anyPresent};`;
      }
      const afterRes = await executeDuckDbSql(`SELECT COUNT(*) AS cnt FROM ${qTmp};`, 1);
      const removedCnt = beforeCnt - Number(afterRes.rows[0]?.cnt || 0);
      if (removedCnt <= 0) {
        throw new Error('No blank or missing rows were found to remove.');
      }
      summaryNote = req.column
        ? `Removed ${removedCnt} row${removedCnt === 1 ? '' : 's'} missing "${req.column}".`
        : `Removed ${removedCnt} completely blank row${removedCnt === 1 ? '' : 's'}.`;
    } else if (req.op === 'split_col') {
      if (!req.column) throw new Error('Select a column to split.');
      const delim = req.splitDelimiter ?? ',';
      if (!delim) throw new Error('Enter a delimiter to split on (e.g. comma or space).');
      const existingNames = new Set(allCols.map((c) => c.name.toLowerCase()));
      const mkUnique = (base: string) => {
        let cand = base;
        let idx = 2;
        while (existingNames.has(cand.toLowerCase())) {
          cand = `${base}_${idx++}`;
        }
        existingNames.add(cand.toLowerCase());
        return cand;
      };
      const part1Name = mkUnique(`${req.column}_part1`);
      const part2Name = mkUnique(`${req.column}_part2`);
      const qSrc = quoteIdent(req.column);
      const escDelim = escapeSqlString(delim);
      const selectParts: string[] = [];
      for (const c of allCols) {
        selectParts.push(quoteIdent(c.name));
        if (c.name === req.column) {
          selectParts.push(
            `NULLIF(TRIM(SPLIT_PART(CAST(${qSrc} AS VARCHAR), '${escDelim}', 1)), '') AS ${quoteIdent(part1Name)}`,
          );
          selectParts.push(
            `CASE WHEN STRPOS(CAST(${qSrc} AS VARCHAR), '${escDelim}') > 0 THEN NULLIF(TRIM(SUBSTR(CAST(${qSrc} AS VARCHAR), STRPOS(CAST(${qSrc} AS VARCHAR), '${escDelim}') + ${delim.length})), '') ELSE NULL END AS ${quoteIdent(part2Name)}`,
          );
        }
      }
      await conn.query(`CREATE TEMP TABLE ${qTmp} AS SELECT ${selectParts.join(', ')} FROM ${qTable};`);
      summaryNote = `Split "${req.column}" into "${part1Name}" and "${part2Name}".`;
      sqlStep = `CREATE OR REPLACE TABLE ${qTable} AS SELECT ${selectParts.join(', ')} FROM ${qTable};`;
    } else if (req.op === 'deduplicate') {
      const beforeRes = await executeDuckDbSql(`SELECT COUNT(*) AS cnt FROM ${qTable};`, 1);
      const beforeCnt = Number(beforeRes.rows[0]?.cnt || 0);
      if (req.column) {
        const qKey = quoteIdent(req.column);
        const query = `SELECT * FROM ${qTable} QUALIFY ROW_NUMBER() OVER (PARTITION BY LOWER(TRIM(COALESCE(CAST(${qKey} AS VARCHAR), ''))) ORDER BY 1) = 1`;
        await conn.query(`CREATE TEMP TABLE ${qTmp} AS ${query};`);
        sqlStep = `CREATE OR REPLACE TABLE ${qTable} AS ${query};`;
      } else {
        await conn.query(`CREATE TEMP TABLE ${qTmp} AS SELECT DISTINCT * FROM ${qTable};`);
        sqlStep = `CREATE OR REPLACE TABLE ${qTable} AS SELECT DISTINCT * FROM ${qTable};`;
      }
      const afterRes = await executeDuckDbSql(`SELECT COUNT(*) AS cnt FROM ${qTmp};`, 1);
      const removedCnt = beforeCnt - Number(afterRes.rows[0]?.cnt || 0);
      if (removedCnt <= 0) {
        throw new Error(
          req.column
            ? `No duplicate values found in "${req.column}".`
            : 'No duplicate rows found in this table.',
        );
      }
      summaryNote = req.column
        ? `Removed ${removedCnt} duplicate row${removedCnt === 1 ? '' : 's'} by "${req.column}".`
        : `Removed ${removedCnt} exact duplicate row${removedCnt === 1 ? '' : 's'}.`;
    } else if (req.op === 'drop_col') {
      if (!req.column) throw new Error('Select a column to drop.');
      const remaining = allCols.filter((c) => c.name !== req.column);
      if (remaining.length === 0) throw new Error('Cannot drop the last remaining column.');
      const selectList = remaining.map((c) => quoteIdent(c.name)).join(', ');
      await conn.query(`CREATE TEMP TABLE ${qTmp} AS SELECT ${selectList} FROM ${qTable};`);
      summaryNote = `Dropped column "${req.column}".`;
      sqlStep = `CREATE OR REPLACE TABLE ${qTable} AS SELECT ${selectList} FROM ${qTable};`;
    } else if (req.op === 'rename_col') {
      if (!req.column) throw new Error('Select a column to rename.');
      const cleanNew = (req.newColumnName || '')
        .trim()
        .replace(/[^A-Za-z0-9_]+/g, '_')
        .replace(/^_+|_+$/g, '');
      if (!cleanNew) throw new Error('Enter a valid new column name.');
      if (allCols.some((c) => c.name.toLowerCase() === cleanNew.toLowerCase() && c.name !== req.column)) {
        throw new Error(`Column "${cleanNew}" already exists.`);
      }
      const selectList = allCols
        .map((c) =>
          c.name === req.column
            ? `${quoteIdent(c.name)} AS ${quoteIdent(cleanNew)}`
            : quoteIdent(c.name),
        )
        .join(', ');
      await conn.query(`CREATE TEMP TABLE ${qTmp} AS SELECT ${selectList} FROM ${qTable};`);
      summaryNote = `Renamed column "${req.column}" → "${cleanNew}".`;
      sqlStep = `CREATE OR REPLACE TABLE ${qTable} AS SELECT ${selectList} FROM ${qTable};`;
    } else if (req.op === 'trim' && !req.column) {
      const selectList = allCols
        .map((c) =>
          /CHAR|TEXT|STR/i.test(c.rawType)
            ? `CASE WHEN ${quoteIdent(c.name)} IS NULL THEN NULL ELSE TRIM(REGEXP_REPLACE(CAST(${quoteIdent(c.name)} AS VARCHAR), '\\s+', ' ', 'g')) END AS ${quoteIdent(c.name)}`
            : quoteIdent(c.name),
        )
        .join(', ');
      await conn.query(`CREATE TEMP TABLE ${qTmp} AS SELECT ${selectList} FROM ${qTable};`);
      summaryNote = 'Trimmed leading, trailing & extra spaces across all text columns.';
      sqlStep = `CREATE OR REPLACE TABLE ${qTable} AS SELECT ${selectList} FROM ${qTable};`;
    } else {
      if (!req.column) throw new Error('Select a column to transform.');
      const targetMeta = allCols.find((c) => c.name === req.column);
      if (!targetMeta) throw new Error(`Column "${req.column}" not found.`);
      const expr = buildCleanColumnExpr(req.op, req.column, {
        fillValue: req.fillValue,
        fillStrategy: req.fillStrategy,
        targetType: req.targetType,
        isNumeric: targetMeta.isNumeric,
      });
      const selectList = allCols
        .map((c) => (c.name === req.column ? `${expr} AS ${quoteIdent(c.name)}` : quoteIdent(c.name)))
        .join(', ');
      await conn.query(`CREATE TEMP TABLE ${qTmp} AS SELECT ${selectList} FROM ${qTable};`);
      sqlStep = `CREATE OR REPLACE TABLE ${qTable} AS SELECT ${selectList} FROM ${qTable};`;

      if (req.op === 'trim') summaryNote = `Trimmed & normalized spaces in "${req.column}".`;
      else if (req.op === 'upper') summaryNote = `Converted "${req.column}" to UPPERCASE.`;
      else if (req.op === 'lower') summaryNote = `Converted "${req.column}" to lowercase.`;
      else if (req.op === 'title') summaryNote = `Converted "${req.column}" to Title Case.`;
      else if (req.op === 'sentence') summaryNote = `Converted "${req.column}" to Sentence case.`;
      else if (req.op === 'cast_type') {
        summaryNote = `Converted "${req.column}" to ${req.targetType || 'VARCHAR'}.`;
      }
    }

    await dropRelationIfExists(conn, req.tableName);
    await conn.query(`CREATE TABLE ${qTable} AS SELECT * FROM ${qTmp};`);
    await dropRelationIfExists(conn, tmpName);

    const described = await describeMaterializedTable(req.tableName, {
      isVirtualView: false,
      preserveFromTable: req.preserveFromTable,
    });
    described.parsedTable.ingestionNotes = [...(req.existingNotes || []), summaryNote];
    return {
      parsedTable: described.parsedTable,
      ddl: described.ddl,
      summaryNote,
      sqlStep,
      undoBackupTable,
    };
  } catch (err) {
    if (patchTableNameToClean) await dropRelationIfExists(conn, patchTableNameToClean);
    await dropRelationIfExists(conn, tmpName);
    await dropRelationIfExists(conn, undoBackupTable);
    throw err;
  }
}

export async function updateTableCellLocal(params: {
  tableName: string;
  rowNumber: number;
  column: string;
  value: string;
  setNull: boolean;
  existingNotes?: string[];
  preserveFromTable?: ParsedTable;
}): Promise<TableCleanResult> {
  const conn = await getDuckDbConnection();
  const qTable = quoteIdent(params.tableName);
  const descRes = await executeDuckDbSql(`DESCRIBE ${qTable};`, 250);
  const allCols = descRes.rows.map((r) => ({
    name: String(r.column_name || ''),
    rawType: String(r.column_type || 'VARCHAR').toUpperCase(),
  }));
  const targetMeta = allCols.find((c) => c.name === params.column);
  if (!targetMeta) throw new Error(`Column "${params.column}" not found.`);

  await ensureOriginalBaselineSnapshot(params.tableName);

  const undoBackupTable = `__undo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const tmpName = `__cell_tmp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const qUndo = quoteIdent(undoBackupTable);
  const qTmp = quoteIdent(tmpName);

  await conn.query(`CREATE TEMP TABLE ${qUndo} AS SELECT * FROM ${qTable};`);
  try {
    const newExpr = params.setNull
      ? `CAST(NULL AS ${targetMeta.rawType})`
      : sqlLiteralForColumn(params.value, targetMeta.rawType, {
          strictValidation: true,
          colName: params.column,
        });

    const selectCols = allCols
      .map((c) => {
        const qc = quoteIdent(c.name);
        if (c.name !== params.column) return qc;
        return `CASE WHEN __sb_rn = ${Math.trunc(params.rowNumber)} THEN ${newExpr} ELSE ${qc} END AS ${qc}`;
      })
      .join(', ');

    await conn.query(
      `CREATE TEMP TABLE ${qTmp} AS WITH __src AS (SELECT *, ROW_NUMBER() OVER () AS __sb_rn FROM ${qTable}) SELECT ${selectCols} FROM __src ORDER BY __sb_rn;`,
    );
    await dropRelationIfExists(conn, params.tableName);
    await conn.query(`CREATE TABLE ${qTable} AS SELECT * FROM ${qTmp};`);
    await dropRelationIfExists(conn, tmpName);

    const described = await describeMaterializedTable(params.tableName, {
      isVirtualView: false,
      preserveFromTable: params.preserveFromTable,
    });
    const summaryNote = params.setNull
      ? `Sandbox edit: cleared "${params.column}" (row #${params.rowNumber}) to NULL.`
      : `Sandbox edit: "${params.column}" (row #${params.rowNumber}) → "${params.value}".`;
    const sqlStep = `-- ${summaryNote}`;
    described.parsedTable.ingestionNotes = [...(params.existingNotes || []), summaryNote];
    return {
      parsedTable: described.parsedTable,
      ddl: described.ddl,
      summaryNote,
      sqlStep,
      undoBackupTable,
    };
  } catch (err) {
    await dropRelationIfExists(conn, tmpName);
    await dropRelationIfExists(conn, undoBackupTable);
    throw err;
  }
}

export async function insertTableRowLocal(params: {
  tableName: string;
  valuesByCol: Record<string, string | null>;
  existingNotes?: string[];
  preserveFromTable?: ParsedTable;
}): Promise<TableCleanResult> {
  const conn = await getDuckDbConnection();
  const qTable = quoteIdent(params.tableName);
  const descRes = await executeDuckDbSql(`DESCRIBE ${qTable};`, 250);
  const allCols = descRes.rows.map((r) => ({
    name: String(r.column_name || ''),
    rawType: String(r.column_type || 'VARCHAR').toUpperCase(),
  }));
  if (allCols.length === 0) throw new Error('Table has no columns.');

  await ensureOriginalBaselineSnapshot(params.tableName);

  const undoBackupTable = `__undo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const tmpName = `__ins_tmp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const qUndo = quoteIdent(undoBackupTable);
  const qTmp = quoteIdent(tmpName);

  await conn.query(`CREATE TEMP TABLE ${qUndo} AS SELECT * FROM ${qTable};`);
  try {
    await conn.query(`CREATE TEMP TABLE ${qTmp} AS SELECT * FROM ${qTable};`);
    const rowExprs = allCols.map((c) => {
      const raw = params.valuesByCol[c.name];
      if (raw === null || raw === undefined || String(raw).trim() === '') return 'NULL';
      return sqlLiteralForColumn(raw, c.rawType, { strictValidation: true, colName: c.name });
    });
    const insertSql = `INSERT INTO ${qTable} VALUES (${rowExprs.join(', ')});`;
    await conn.query(`INSERT INTO ${qTmp} VALUES (${rowExprs.join(', ')});`);
    await dropRelationIfExists(conn, params.tableName);
    await conn.query(`CREATE TABLE ${qTable} AS SELECT * FROM ${qTmp};`);
    await dropRelationIfExists(conn, tmpName);

    const described = await describeMaterializedTable(params.tableName, {
      isVirtualView: false,
      preserveFromTable: params.preserveFromTable,
    });
    const summaryNote = `Sandbox edit: added 1 local row to ${params.tableName}.`;
    described.parsedTable.ingestionNotes = [...(params.existingNotes || []), summaryNote];
    return {
      parsedTable: described.parsedTable,
      ddl: described.ddl,
      summaryNote,
      sqlStep: insertSql,
      undoBackupTable,
    };
  } catch (err) {
    await dropRelationIfExists(conn, tmpName);
    await dropRelationIfExists(conn, undoBackupTable);
    throw err;
  }
}

export async function deleteTableRowLocal(params: {
  tableName: string;
  rowNumber: number;
  existingNotes?: string[];
  preserveFromTable?: ParsedTable;
}): Promise<TableCleanResult> {
  const conn = await getDuckDbConnection();
  const qTable = quoteIdent(params.tableName);
  const descRes = await executeDuckDbSql(`DESCRIBE ${qTable};`, 250);
  const allCols = descRes.rows.map((r) => String(r.column_name || ''));

  await ensureOriginalBaselineSnapshot(params.tableName);

  const undoBackupTable = `__undo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const tmpName = `__del_tmp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const qUndo = quoteIdent(undoBackupTable);
  const qTmp = quoteIdent(tmpName);

  await conn.query(`CREATE TEMP TABLE ${qUndo} AS SELECT * FROM ${qTable};`);
  try {
    const selectList = allCols.map((c) => quoteIdent(c)).join(', ');
    await conn.query(
      `CREATE TEMP TABLE ${qTmp} AS WITH __src AS (SELECT *, ROW_NUMBER() OVER () AS __sb_rn FROM ${qTable}) SELECT ${selectList} FROM __src WHERE __sb_rn <> ${Math.trunc(params.rowNumber)} ORDER BY __sb_rn;`,
    );
    await dropRelationIfExists(conn, params.tableName);
    await conn.query(`CREATE TABLE ${qTable} AS SELECT * FROM ${qTmp};`);
    await dropRelationIfExists(conn, tmpName);

    const described = await describeMaterializedTable(params.tableName, {
      isVirtualView: false,
      preserveFromTable: params.preserveFromTable,
    });
    const summaryNote = `Sandbox edit: deleted row #${params.rowNumber} from ${params.tableName}.`;
    described.parsedTable.ingestionNotes = [...(params.existingNotes || []), summaryNote];
    return {
      parsedTable: described.parsedTable,
      ddl: described.ddl,
      summaryNote,
      sqlStep: `-- ${summaryNote}`,
      undoBackupTable,
    };
  } catch (err) {
    await dropRelationIfExists(conn, tmpName);
    await dropRelationIfExists(conn, undoBackupTable);
    throw err;
  }
}

export async function undoTableCleaningTransform(
  tableName: string,
  undoBackupTable: string,
  existingNotes?: string[],
  preserveFromTable?: ParsedTable,
): Promise<{ parsedTable: ParsedTable; ddl: string }> {
  const conn = await getDuckDbConnection();
  const qTable = quoteIdent(tableName);
  const qUndo = quoteIdent(undoBackupTable);

  await dropRelationIfExists(conn, tableName);
  await conn.query(`CREATE TABLE ${qTable} AS SELECT * FROM ${qUndo};`);
  await dropRelationIfExists(conn, undoBackupTable);

  const described = await describeMaterializedTable(tableName, {
    isVirtualView: false,
    preserveFromTable,
  });
  described.parsedTable.ingestionNotes = (existingNotes || []).slice(0, -1);
  return described;
}

/* ============================================================================
 * 5. EXCEL-STYLE PIVOT TABLE ENGINE
 * ============================================================================ */

export async function runPivotTable(
  config: PivotConfig,
  profile: ExactTableProfile,
): Promise<PivotResult> {
  const qTable = quoteIdent(config.tableName);
  const qRow = quoteIdent(config.rowDim);
  const valMeta = profile.columns.find((c) => c.name === config.valueCol);
  const isCurrency = Boolean(config.agg !== 'COUNT' && valMeta?.isCurrency);
  const isPercent = Boolean(config.agg !== 'COUNT' && valMeta?.isPercent);

  const valExpr =
    config.agg === 'COUNT' || !config.valueCol
      ? 'COUNT(*)'
      : `ROUND(${config.agg}(TRY_CAST(${quoteIdent(config.valueCol)} AS DOUBLE)), 2)`;

  const started = performance.now();

  if (!config.colDim || config.colDim === config.rowDim) {
    const sql = `SELECT COALESCE(CAST(${qRow} AS VARCHAR), '(Blank)') AS row_key,\n       ${valExpr} AS val\nFROM ${qTable}\nGROUP BY 1\nORDER BY 2 DESC\nLIMIT 200;`;
    const res = await executeDuckDbSql(sql, 200);
    const colKey =
      config.agg === 'COUNT' || !config.valueCol
        ? 'Row Count'
        : `${config.agg}(${valMeta?.displayLabel || config.valueCol})`;

    let grandTotal = 0;
    const rows = res.rows.map((r) => {
      const v = Number(r.val || 0);
      grandTotal += v;
      return {
        rowKey: String(r.row_key ?? '(Blank)'),
        cells: { [colKey]: v },
        rowTotal: v,
      };
    });

    if (config.agg === 'AVG' && rows.length > 0) {
      grandTotal = Math.round((grandTotal / rows.length) * 100) / 100;
    }

    return {
      rowDim: config.rowDim,
      colDim: '',
      colValues: [colKey],
      rows,
      colTotals: { [colKey]: Math.round(grandTotal * 100) / 100 },
      grandTotal: Math.round(grandTotal * 100) / 100,
      isCurrency,
      isPercent,
      sql,
      elapsedMs: Math.max(1, Math.round(performance.now() - started)),
    };
  }

  const qCol = quoteIdent(config.colDim);
  const sql = `SELECT COALESCE(CAST(${qRow} AS VARCHAR), '(Blank)') AS row_key,\n       COALESCE(CAST(${qCol} AS VARCHAR), '(Blank)') AS col_key,\n       ${valExpr} AS val\nFROM ${qTable}\nGROUP BY 1, 2\nORDER BY 1 ASC, 2 ASC\nLIMIT 1500;`;
  const res = await executeDuckDbSql(sql, 1500);

  const colTotalsMap = new Map<string, number>();
  const rowMap = new Map<string, Record<string, number>>();

  for (const r of res.rows) {
    const rk = String(r.row_key ?? '(Blank)');
    const ck = String(r.col_key ?? '(Blank)');
    const v = Number(r.val || 0);
    colTotalsMap.set(ck, (colTotalsMap.get(ck) || 0) + v);
    const rowObj = rowMap.get(rk) || {};
    rowObj[ck] = v;
    rowMap.set(rk, rowObj);
  }

  // Cap visible pivot columns to top 12 by total to keep matrix crisp on desktop & mobile
  const colValues = Array.from(colTotalsMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([k]) => k);

  const colTotals: Record<string, number> = {};
  for (const cv of colValues) colTotals[cv] = 0;

  let grandTotal = 0;
  const rows = Array.from(rowMap.entries()).map(([rowKey, cells]) => {
    let rowTotal = 0;
    let nonZeroCount = 0;
    const trimmedCells: Record<string, number> = {};
    for (const cv of colValues) {
      const v = cells[cv] ?? 0;
      trimmedCells[cv] = v;
      rowTotal += v;
      if (cells[cv] !== undefined) nonZeroCount++;
      colTotals[cv] += v;
    }
    if (config.agg === 'AVG' && nonZeroCount > 0) {
      rowTotal = Math.round((rowTotal / nonZeroCount) * 100) / 100;
    }
    grandTotal += rowTotal;
    return {
      rowKey,
      cells: trimmedCells,
      rowTotal: Math.round(rowTotal * 100) / 100,
    };
  });

  rows.sort((a, b) => b.rowTotal - a.rowTotal);
  if (config.agg === 'AVG' && rows.length > 0) {
    grandTotal = Math.round((grandTotal / rows.length) * 100) / 100;
    for (const cv of colValues) {
      const active = rows.filter((r) => r.cells[cv] !== 0).length;
      colTotals[cv] = active > 0 ? Math.round((colTotals[cv] / active) * 100) / 100 : 0;
    }
  } else {
    for (const cv of colValues) {
      colTotals[cv] = Math.round(colTotals[cv] * 100) / 100;
    }
  }

  return {
    rowDim: config.rowDim,
    colDim: config.colDim,
    colValues,
    rows,
    colTotals,
    grandTotal: Math.round(grandTotal * 100) / 100,
    isCurrency,
    isPercent,
    sql,
    elapsedMs: Math.max(1, Math.round(performance.now() - started)),
  };
}

/* ============================================================================
 * 6. GIT-STYLE SPREADSHEET & DATABASE DIFF ENGINE (COMPARE A vs B)
 * ============================================================================ */

export async function runTableDiff(params: {
  tableA: AnalyzedTable;
  tableB: AnalyzedTable;
  keyColA: string;
  keyColB: string;
  normalizeKey: boolean;
}): Promise<TableDiffResult> {
  const { tableA, tableB, keyColA, keyColB, normalizeKey } = params;
  const started = performance.now();

  // 1. Schema Diff
  const mapA = new Map(tableA.columns.map((c) => [c.name.toLowerCase(), c]));
  const mapB = new Map(tableB.columns.map((c) => [c.name.toLowerCase(), c]));
  const schemaDiff: SchemaDiffItem[] = [];
  const sharedColumns: string[] = [];

  for (const colA of tableA.columns) {
    const colB = mapB.get(colA.name.toLowerCase());
    if (!colB) {
      schemaDiff.push({ column: colA.name, status: 'removed', typeA: colA.rawType });
    } else {
      sharedColumns.push(colA.name);
      if (colA.rawType.toUpperCase() !== colB.rawType.toUpperCase()) {
        schemaDiff.push({
          column: colA.name,
          status: 'type-changed',
          typeA: colA.rawType,
          typeB: colB.rawType,
        });
      }
    }
  }
  for (const colB of tableB.columns) {
    if (!mapA.has(colB.name.toLowerCase())) {
      schemaDiff.push({ column: colB.name, status: 'added', typeB: colB.rawType });
    }
  }

  // 2. Fetch both tables cleanly (deduplicated per key for 1-to-1 diff accuracy)
  const qA = quoteIdent(tableA.name);
  const qB = quoteIdent(tableB.name);
  const kA = quoteIdent(keyColA);
  const kB = quoteIdent(keyColB);

  const keyExprA = normalizeKey ? `LOWER(TRIM(CAST(${kA} AS VARCHAR)))` : `CAST(${kA} AS VARCHAR)`;
  const keyExprB = normalizeKey ? `LOWER(TRIM(CAST(${kB} AS VARCHAR)))` : `CAST(${kB} AS VARCHAR)`;

  const [resA, resB] = await Promise.all([
    executeDuckDbSql(`SELECT * FROM ${qA} LIMIT 2500;`, 2500),
    executeDuckDbSql(`SELECT * FROM ${qB} LIMIT 2500;`, 2500),
  ]);

  const toKey = (v: unknown): string => {
    const s = v === null || v === undefined ? '' : String(v);
    return normalizeKey ? s.trim().toLowerCase() : s;
  };

  const mapRowsA = new Map<string, Record<string, unknown>>();
  for (const r of resA.rows) {
    const k = toKey(r[keyColA]);
    if (k) mapRowsA.set(k, r);
  }

  const mapRowsB = new Map<string, Record<string, unknown>>();
  for (const r of resB.rows) {
    const k = toKey(r[keyColB]);
    if (k) mapRowsB.set(k, r);
  }

  const allKeys = Array.from(new Set([...mapRowsA.keys(), ...mapRowsB.keys()]));
  const diffRows: DiffRowRecord[] = [];
  let added = 0;
  let removed = 0;
  let modified = 0;
  let unchanged = 0;

  const compareCols = sharedColumns.filter(
    (c) => c.toLowerCase() !== keyColA.toLowerCase() && c.toLowerCase() !== keyColB.toLowerCase(),
  );

  for (const k of allKeys) {
    const rA = mapRowsA.get(k) || null;
    const rB = mapRowsB.get(k) || null;

    if (rA && !rB) {
      removed++;
      diffRows.push({
        key: String(rA[keyColA] ?? k),
        status: 'removed',
        rowA: rA,
        rowB: null,
        changedCells: [],
      });
    } else if (!rA && rB) {
      added++;
      diffRows.push({
        key: String(rB[keyColB] ?? k),
        status: 'added',
        rowA: null,
        rowB: rB,
        changedCells: [],
      });
    } else if (rA && rB) {
      const changedCells: CellDiffDetail[] = [];
      for (const col of compareCols) {
        const bColName = mapB.get(col.toLowerCase())?.name || col;
        const vA = rA[col];
        const vB = rB[bColName];
        const sA = vA === null || vA === undefined ? '' : String(vA).trim();
        const sB = vB === null || vB === undefined ? '' : String(vB).trim();
        if (sA !== sB) {
          const nA = Number(vA);
          const nB = Number(vB);
          const bothNum =
            sA !== '' && sB !== '' && Number.isFinite(nA) && Number.isFinite(nB);
          if (bothNum && Math.abs(nA - nB) < 1e-6) continue;
          const numericDelta = bothNum ? Math.round((nB - nA) * 100) / 100 : undefined;
          const pctDelta =
            bothNum && nA !== 0 ? Math.round(((nB - nA) / Math.abs(nA)) * 1000) / 10 : undefined;
          changedCells.push({
            column: col,
            oldVal: vA,
            newVal: vB,
            numericDelta,
            pctDelta,
          });
        }
      }

      if (changedCells.length > 0) {
        modified++;
        diffRows.push({
          key: String(rB[keyColB] ?? rA[keyColA] ?? k),
          status: 'modified',
          rowA: rA,
          rowB: rB,
          changedCells,
        });
      } else {
        unchanged++;
        diffRows.push({
          key: String(rB[keyColB] ?? rA[keyColA] ?? k),
          status: 'unchanged',
          rowA: rA,
          rowB: rB,
          changedCells: [],
        });
      }
    }
  }

  // Sort discrepancies first: modified -> added -> removed -> unchanged
  const orderRank = { modified: 0, added: 1, removed: 2, unchanged: 3 };
  diffRows.sort((a, b) => orderRank[a.status] - orderRank[b.status]);

  // 3. Exact Numeric Column Variance Summary via DuckDB
  const variances: NumericVarianceItem[] = [];
  for (const col of sharedColumns) {
    const colA = mapA.get(col.toLowerCase());
    const colB = mapB.get(col.toLowerCase());
    if (!colA || !colB) continue;
    if (!isNumericType(colA.rawType) || !isNumericType(colB.rawType)) continue;
    if (colA.inferredUnit === 'id' || colA.isPrimaryKey) continue;

    const isPercent = looksLikePercent(colA.name, colA.inferredUnit);
    const isCurrency = !isPercent && looksLikeCurrency(colA.name, colA.inferredUnit);
    const fn = isPercent ? 'AVG' : 'SUM';

    try {
      const [sA, sB] = await Promise.all([
        executeDuckDbSql(
          `SELECT ROUND(${fn}(TRY_CAST(${quoteIdent(colA.name)} AS DOUBLE)), 2) AS v FROM ${qA};`,
          1,
        ),
        executeDuckDbSql(
          `SELECT ROUND(${fn}(TRY_CAST(${quoteIdent(colB.name)} AS DOUBLE)), 2) AS v FROM ${qB};`,
          1,
        ),
      ]);
      const totalA = Number(sA.rows[0]?.v || 0);
      const totalB = Number(sB.rows[0]?.v || 0);
      const delta = Math.round((totalB - totalA) * 100) / 100;
      const deltaPct =
        totalA !== 0 ? Math.round(((totalB - totalA) / Math.abs(totalA)) * 1000) / 10 : null;
      variances.push({
        column: colA.name,
        label: colA.displayLabel || humanizeColName(colA.name),
        isCurrency,
        isPercent,
        totalA,
        totalB,
        delta,
        deltaPct,
      });
    } catch {
      // Skip non-aggregatable column
    }
  }

  const sql = `SELECT COALESCE(a.${kA}, b.${kB}) AS match_key,\n       CASE\n         WHEN a.${kA} IS NULL THEN 'ADDED'\n         WHEN b.${kB} IS NULL THEN 'REMOVED'\n         ELSE 'MATCHED'\n       END AS diff_status\nFROM ${qA} a\nFULL OUTER JOIN ${qB} b\n  ON ${keyExprA.replace(kA, `a.${kA}`)} = ${keyExprB.replace(kB, `b.${kB}`)};`;

  return {
    tableA: tableA.name,
    tableB: tableB.name,
    keyColA,
    keyColB,
    counts: {
      totalA: resA.rowCount,
      totalB: resB.rowCount,
      added,
      removed,
      modified,
      unchanged,
    },
    schemaDiff,
    sharedColumns,
    variances,
    rows: diffRows,
    sql,
    elapsedMs: Math.max(1, Math.round(performance.now() - started)),
  };
}

/* ============================================================================
 * 7. SMART CROSS-TABLE & CROSS-NAME KEY DISCOVERY + NO-VLOOKUP MIX & MATCH
 * ============================================================================ */

export async function discoverCrossTableMatches(
  tables: AnalyzedTable[],
): Promise<DiscoveredKeyMatch[]> {
  if (tables.length < 2) return [];
  const matches: DiscoveredKeyMatch[] = [];
  const conn = await getDuckDbConnection();

  const isKeyLikeCol = (c: AnalyzedColumn): boolean =>
    c.isPrimaryKey ||
    c.role === 'pk' ||
    c.role === 'fk' ||
    c.inferredUnit === 'id' ||
    /(?:^|_)(id|code|cd|key|sku|email|acct|account|num|no|order|cust|client|user|product|fund)(?:$|_)/i.test(
      c.name,
    );

  for (let i = 0; i < tables.length; i++) {
    for (let j = i + 1; j < tables.length; j++) {
      const a = tables[i];
      const b = tables[j];

      const keyColsA = a.columns.filter((c) => !isDateType(c.rawType) && isKeyLikeCol(c));
      const keyColsB = b.columns.filter((c) => !isDateType(c.rawType) && isKeyLikeCol(c));

      // Also include shared category/name columns to surface potential fan-out risks cleanly
      const sharedNonKey = a.columns.filter(
        (ca) =>
          !isKeyLikeCol(ca) &&
          !isNumericType(ca.rawType) &&
          !isDateType(ca.rawType) &&
          b.columns.some((cb) => cb.name.toLowerCase() === ca.name.toLowerCase()),
      );

      const candidatePairs: Array<{ ca: AnalyzedColumn; cb: AnalyzedColumn }> = [];
      const seenPair = new Set<string>();

      for (const ca of keyColsA) {
        for (const cb of keyColsB) {
          const sig = `${ca.name.toLowerCase()}::${cb.name.toLowerCase()}`;
          if (!seenPair.has(sig)) {
            seenPair.add(sig);
            candidatePairs.push({ ca, cb });
          }
        }
      }
      for (const ca of sharedNonKey.slice(0, 3)) {
        const cb = b.columns.find((x) => x.name.toLowerCase() === ca.name.toLowerCase());
        if (cb) {
          const sig = `${ca.name.toLowerCase()}::${cb.name.toLowerCase()}`;
          if (!seenPair.has(sig)) {
            seenPair.add(sig);
            candidatePairs.push({ ca, cb });
          }
        }
      }

      for (const { ca, cb } of candidatePairs) {
        try {
          const qA = quoteIdent(a.name);
          const qB = quoteIdent(b.name);
          const qcA = quoteIdent(ca.name);
          const qcB = quoteIdent(cb.name);

          const res = await conn.query(`
            WITH a_vals AS (SELECT DISTINCT LOWER(TRIM(CAST(${qcA} AS VARCHAR))) AS v FROM ${qA} WHERE ${qcA} IS NOT NULL LIMIT 3000),
                 b_vals AS (SELECT DISTINCT LOWER(TRIM(CAST(${qcB} AS VARCHAR))) AS v FROM ${qB} WHERE ${qcB} IS NOT NULL LIMIT 3000)
            SELECT
              (SELECT COUNT(*) FROM ${qA}) AS rows_a,
              (SELECT COUNT(*) FROM ${qB}) AS rows_b,
              (SELECT COUNT(*) FROM a_vals) AS dist_a,
              (SELECT COUNT(*) FROM b_vals) AS dist_b,
              (SELECT COUNT(*) FROM a_vals INNER JOIN b_vals USING (v)) AS matched;
          `);
          const row = res.toArray()[0] as Record<string, unknown> | undefined;
          const rowsA = Number(row?.rows_a || 0);
          const rowsB = Number(row?.rows_b || 0);
          const distA = Number(row?.dist_a || 0);
          const distB = Number(row?.dist_b || 0);
          const matched = Number(row?.matched || 0);
          const minDist = Math.min(distA, distB);

          if (matched > 0 && minDist > 0) {
            const overlapPct = Math.round((matched / minDist) * 100);
            if (overlapPct < 35) continue;

            const leftUnique = rowsA > 0 && distA >= rowsA * 0.92;
            const rightUnique = rowsB > 0 && distB >= rowsB * 0.92;
            const cardinality: DiscoveredKeyMatch['cardinality'] =
              leftUnique && rightUnique
                ? '1:1'
                : leftUnique
                  ? '1:N'
                  : rightUnique
                    ? 'N:1'
                    : 'M:N (FAN-OUT)';

            matches.push({
              id: `${a.name}.${ca.name}::${b.name}.${cb.name}`,
              leftTable: a.name,
              leftCol: ca.name,
              rightTable: b.name,
              rightCol: cb.name,
              matchedDistinct: matched,
              leftDistinct: distA,
              rightDistinct: distB,
              overlapPct,
              leftUnique,
              rightUnique,
              cardinality,
              fanOutRisk: !leftUnique && !rightUnique,
            });
          }
        } catch {
          // Ignore non-castable columns
        }
      }
    }
  }

  // Sort safe high-overlap key matches first, then fan-out warnings
  return matches.sort((a, b) => {
    if (a.fanOutRisk !== b.fanOutRisk) return a.fanOutRisk ? 1 : -1;
    return b.overlapPct - a.overlapPct;
  });
}

function buildKeyPairPredicate(
  leftKey: string,
  rightKey: string,
  strategy: JoinMatchStrategy,
  normalizeKey: boolean,
): string {
  const qLk = quoteIdent(leftKey);
  const qRk = quoteIdent(rightKey);

  if (strategy === 'range_lte' || strategy === 'range_gte') {
    const lNum = `COALESCE(TRY_CAST(l.${qLk} AS DOUBLE), EPOCH(TRY_CAST(l.${qLk} AS TIMESTAMP)))`;
    const rNum = `COALESCE(TRY_CAST(r.${qRk} AS DOUBLE), EPOCH(TRY_CAST(r.${qRk} AS TIMESTAMP)))`;
    const op = strategy === 'range_lte' ? '>=' : '<=';
    return `(${lNum} IS NOT NULL AND ${rNum} IS NOT NULL AND ${lNum} ${op} ${rNum})`;
  }

  const lTxt = normalizeKey
    ? `LOWER(TRIM(CAST(l.${qLk} AS VARCHAR)))`
    : `CAST(l.${qLk} AS VARCHAR)`;
  const rTxt = normalizeKey
    ? `LOWER(TRIM(CAST(r.${qRk} AS VARCHAR)))`
    : `CAST(r.${qRk} AS VARCHAR)`;

  if (strategy === 'contains') {
    return `(LENGTH(${rTxt}) > 0 AND INSTR(${lTxt}, ${rTxt}) > 0)`;
  }
  if (strategy === 'starts_with') {
    return `(LENGTH(${rTxt}) > 0 AND STARTS_WITH(${lTxt}, ${rTxt}))`;
  }
  return `${lTxt} = ${rTxt}`;
}

export function buildExcelLookupFormula(config: JoinBlendConfig): string {
  const strategy = config.matchStrategy || 'exact';
  const dupMode = config.duplicateMode || 'first';
  const extras = (config.extraKeys || []).filter((k) => k.leftKey && k.rightKey);

  const lookupVal =
    extras.length > 0
      ? [config.leftKey, ...extras.map((k) => k.leftKey)].map((k) => `[${k}]`).join('&"|"&')
      : `[${config.leftKey}]`;
  const lookupArr =
    extras.length > 0
      ? [config.rightKey, ...extras.map((k) => k.rightKey)]
          .map((k) => `${config.rightTable}[${k}]`)
          .join('&"|"&')
      : `${config.rightTable}[${config.rightKey}]`;
  const returnArr =
    config.rightCols.length > 0
      ? `${config.rightTable}[[${config.rightCols[0]}]:[${config.rightCols[config.rightCols.length - 1]}]]`
      : `${config.rightTable}[*]`;

  const notFoundArg = config.ifNotFound?.trim() ? `"${config.ifNotFound.trim()}"` : '""';
  const matchModeArg =
    strategy === 'range_lte'
      ? '-1'
      : strategy === 'range_gte'
        ? '1'
        : strategy === 'contains' || strategy === 'starts_with'
          ? '2'
          : '0';
  const searchModeArg = dupMode === 'last' ? '-1' : '1';

  return `=XLOOKUP(${lookupVal}, ${lookupArr}, ${returnArr}, ${notFoundArg}, ${matchModeArg}, ${searchModeArg})`;
}

export function buildJoinBlendSql(config: JoinBlendConfig): string {
  const qL = quoteIdent(config.leftTable);
  const qR = quoteIdent(config.rightTable);
  const strategy: JoinMatchStrategy = config.matchStrategy || 'exact';
  const duplicateMode: JoinDuplicateMode = config.duplicateMode || 'first';
  const notFound = config.ifNotFound?.trim() || '';

  const allPairs: JoinKeyPair[] = [
    { leftKey: config.leftKey, rightKey: config.rightKey },
    ...(config.extraKeys || []).filter((p) => p.leftKey && p.rightKey),
  ];

  // Primary pair uses chosen strategy; any extra composite keys use exact matching
  const onConditions = allPairs.map((pair, idx) =>
    buildKeyPairPredicate(
      pair.leftKey,
      pair.rightKey,
      idx === 0 ? strategy : 'exact',
      config.normalizeKey,
    ),
  );
  const onSql = onConditions.join('\n  AND ');

  const usedAliases = new Set<string>();
  const selectParts: string[] = [];

  for (const col of config.leftCols) {
    usedAliases.add(col.toLowerCase());
    selectParts.push(`l.${quoteIdent(col)}`);
  }

  if (config.joinKind !== 'LEFT_ANTI') {
    const escapedFallback = escapeSqlString(notFound);
    const applyNotFound =
      Boolean(notFound) && (config.joinKind === 'LEFT' || config.joinKind === 'FULL');

    for (const col of config.rightCols) {
      const lower = col.toLowerCase();
      const targetAlias = usedAliases.has(lower)
        ? `${config.rightTable.toLowerCase()}_${col}`
        : col;
      usedAliases.add(targetAlias.toLowerCase());

      const rExpr = applyNotFound
        ? `COALESCE(CAST(r.${quoteIdent(col)} AS VARCHAR), '${escapedFallback}')`
        : `r.${quoteIdent(col)}`;

      if (targetAlias !== col || applyNotFound) {
        selectParts.push(`${rExpr} AS ${quoteIdent(targetAlias)}`);
      } else {
        selectParts.push(rExpr);
      }
    }
  }
  if (selectParts.length === 0) selectParts.push('l.*');

  const joinClause =
    config.joinKind === 'INNER'
      ? 'INNER JOIN'
      : config.joinKind === 'FULL'
        ? 'FULL OUTER JOIN'
        : 'LEFT JOIN';

  const antiWhere = config.joinKind === 'LEFT_ANTI' ? '\nWHERE r.__r_rn IS NULL' : '';

  // True Excel VLOOKUP / XLOOKUP single-match behavior via DuckDB QUALIFY
  let qualifyClause = '';
  if (config.joinKind !== 'FULL' && config.joinKind !== 'LEFT_ANTI') {
    const qRk = quoteIdent(config.rightKey);
    if (strategy === 'range_lte') {
      const rMetric = `COALESCE(TRY_CAST(r.${qRk} AS DOUBLE), EPOCH(TRY_CAST(r.${qRk} AS TIMESTAMP)))`;
      const tieDir = duplicateMode === 'last' ? 'DESC' : 'ASC';
      qualifyClause = `\nQUALIFY ROW_NUMBER() OVER (PARTITION BY l.__l_rn ORDER BY ${rMetric} DESC NULLS LAST, r.__r_rn ${tieDir}) = 1`;
    } else if (strategy === 'range_gte') {
      const rMetric = `COALESCE(TRY_CAST(r.${qRk} AS DOUBLE), EPOCH(TRY_CAST(r.${qRk} AS TIMESTAMP)))`;
      const tieDir = duplicateMode === 'last' ? 'DESC' : 'ASC';
      qualifyClause = `\nQUALIFY ROW_NUMBER() OVER (PARTITION BY l.__l_rn ORDER BY ${rMetric} ASC NULLS LAST, r.__r_rn ${tieDir}) = 1`;
    } else if (duplicateMode === 'first') {
      qualifyClause = `\nQUALIFY ROW_NUMBER() OVER (PARTITION BY l.__l_rn ORDER BY r.__r_rn ASC NULLS LAST) = 1`;
    } else if (duplicateMode === 'last') {
      qualifyClause = `\nQUALIFY ROW_NUMBER() OVER (PARTITION BY l.__l_rn ORDER BY r.__r_rn DESC NULLS LAST) = 1`;
    }
  }

  return `WITH __l AS (\n  SELECT *, ROW_NUMBER() OVER () AS __l_rn FROM ${qL}\n),\n__r AS (\n  SELECT *, ROW_NUMBER() OVER () AS __r_rn FROM ${qR}\n)\nSELECT\n  ${selectParts.join(',\n  ')}\nFROM __l l\n${joinClause} __r r\n  ON ${onSql}${antiWhere}${qualifyClause}`;
}

export async function previewJoinBlend(config: JoinBlendConfig): Promise<JoinBlendPreview> {
  const qL = quoteIdent(config.leftTable);
  const qR = quoteIdent(config.rightTable);
  const strategy: JoinMatchStrategy = config.matchStrategy || 'exact';

  const allPairs: JoinKeyPair[] = [
    { leftKey: config.leftKey, rightKey: config.rightKey },
    ...(config.extraKeys || []).filter((p) => p.leftKey && p.rightKey),
  ];
  const onSql = allPairs
    .map((pair, idx) =>
      buildKeyPairPredicate(
        pair.leftKey,
        pair.rightKey,
        idx === 0 ? strategy : 'exact',
        config.normalizeKey,
      ),
    )
    .join(' AND ');

  const baseSql = buildJoinBlendSql(config);
  const excelFormula = buildExcelLookupFormula(config);

  const [diagRes, previewRes] = await Promise.all([
    executeDuckDbSql(
      `SELECT
         (SELECT COUNT(*) FROM ${qL}) AS left_rows,
         (SELECT COUNT(*) FROM ${qR}) AS right_rows,
         (SELECT COUNT(*) FROM (${baseSql}) sub) AS out_rows,
         (SELECT COUNT(*) FROM ${qL} l WHERE EXISTS (SELECT 1 FROM ${qR} r WHERE ${onSql})) AS matched_left,
         (SELECT COUNT(*) FROM ${qR} r WHERE NOT EXISTS (SELECT 1 FROM ${qL} l WHERE ${onSql})) AS unmatched_right;`,
      1,
    ),
    executeDuckDbSql(`${baseSql}\nLIMIT 100;`, 100),
  ]);

  const d = diagRes.rows[0] || {};
  const leftRows = Number(d.left_rows || 0);
  const rightRows = Number(d.right_rows || 0);
  const outputRows = Number(d.out_rows || 0);
  const matchedLeftRows = Number(d.matched_left || 0);
  const unmatchedLeftRows = Math.max(0, leftRows - matchedLeftRows);
  const unmatchedRightRows = Number(d.unmatched_right || 0);
  const matchRatePct = leftRows > 0 ? Math.round((matchedLeftRows / leftRows) * 1000) / 10 : 0;
  const fanOutRatio = leftRows > 0 ? Math.round((outputRows / leftRows) * 100) / 100 : 1;
  const hasFanOut =
    config.joinKind !== 'FULL' && config.joinKind !== 'LEFT_ANTI' && outputRows > leftRows;

  return {
    leftRows,
    rightRows,
    outputRows,
    matchedLeftRows,
    unmatchedLeftRows,
    unmatchedRightRows,
    matchRatePct,
    fanOutRatio,
    hasFanOut,
    sql: `${baseSql};`,
    excelFormula,
    preview: previewRes,
  };
}

export async function materializeJoinTable(
  newTableName: string,
  config: JoinBlendConfig,
): Promise<{ parsedTable: ParsedTable; ddl: string }> {
  const safeName = newTableName
    .trim()
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase()
    .slice(0, 48);
  if (!safeName) throw new Error('Enter a valid name for the blended table.');
  if (safeName === config.leftTable.toUpperCase() || safeName === config.rightTable.toUpperCase()) {
    throw new Error('Choose a distinct name so you do not overwrite the source tables.');
  }

  const conn = await getDuckDbConnection();
  const qName = quoteIdent(safeName);
  const baseSql = buildJoinBlendSql(config);

  const tmpName = `__join_tmp_${Date.now()}`;
  const qTmp = quoteIdent(tmpName);
  await conn.query(`CREATE TEMP TABLE ${qTmp} AS ${baseSql};`);
  await dropRelationIfExists(conn, safeName);
  await conn.query(`CREATE TABLE ${qName} AS SELECT * FROM ${qTmp};`);
  await dropRelationIfExists(conn, tmpName);

  const described = await describeMaterializedTable(safeName, {
    sourceFile: `Lookup: ${config.leftTable} + ${config.rightTable}`,
    isVirtualView: false,
  });
  described.parsedTable.ingestionNotes = [
    `Created via ${config.joinKind} Lookup (${config.leftTable}.${config.leftKey} = ${config.rightTable}.${config.rightKey}).`,
  ];
  return described;
}

export async function testJoinEdgeLive(
  sourceTable: string,
  sourceCol: string,
  targetTable: string,
  targetCol: string,
): Promise<LiveEdgeTestResult> {
  const qS = quoteIdent(sourceTable);
  const qT = quoteIdent(targetTable);
  const qcS = quoteIdent(sourceCol);
  const qcT = quoteIdent(targetCol);

  const res = await executeDuckDbSql(
    `SELECT
       (SELECT COUNT(*) FROM ${qS}) AS s_rows,
       (SELECT COUNT(*) FROM ${qT}) AS t_rows,
       (SELECT COUNT(*) FROM ${qS} s INNER JOIN ${qT} t ON LOWER(TRIM(CAST(s.${qcS} AS VARCHAR))) = LOWER(TRIM(CAST(t.${qcT} AS VARCHAR)))) AS j_rows,
       (SELECT COUNT(*) FROM ${qS} s WHERE NOT EXISTS (SELECT 1 FROM ${qT} t WHERE LOWER(TRIM(CAST(s.${qcS} AS VARCHAR))) = LOWER(TRIM(CAST(t.${qcT} AS VARCHAR))))) AS unm_s,
       (SELECT COUNT(*) FROM ${qT} t WHERE NOT EXISTS (SELECT 1 FROM ${qS} s WHERE LOWER(TRIM(CAST(s.${qcS} AS VARCHAR))) = LOWER(TRIM(CAST(t.${qcT} AS VARCHAR))))) AS unm_t;`,
    1,
  );
  const r = res.rows[0] || {};
  const sourceRows = Number(r.s_rows || 0);
  const targetRows = Number(r.t_rows || 0);
  const joinedRows = Number(r.j_rows || 0);
  const maxBase = Math.max(sourceRows, targetRows, 1);
  const fanOutMultiplier = Math.round((joinedRows / maxBase) * 100) / 100;
  const verdict: LiveEdgeTestResult['verdict'] =
    joinedRows === 0 ? 'empty' : fanOutMultiplier > 1.05 ? 'fan-out' : 'safe';

  return {
    sourceTable,
    targetTable,
    sourceCol,
    targetCol,
    sourceRows,
    targetRows,
    joinedRows,
    fanOutMultiplier,
    unmatchedSource: Number(r.unm_s || 0),
    unmatchedTarget: Number(r.unm_t || 0),
    verdict,
  };
}

/* ============================================================================
 * 8. POWER BI CROSS-FILTERING CHARTS & KPI ENGINE
 * ============================================================================ */

export async function computeFilteredKpis(
  profile: ExactTableProfile,
  crossFilters: CrossFilterPredicate[],
  measureColOverride?: string,
): Promise<{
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
}> {
  const qTable = quoteIdent(profile.tableName);
  const whereParts = crossFilters.map(
    (f) => `CAST(${quoteIdent(f.column)} AS VARCHAR) = '${escapeSqlString(f.value)}'`,
  );
  const whereSql = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';

  const pm =
    (measureColOverride
      ? profile.columns.find((c) => c.name === measureColOverride && c.isNumeric)
      : undefined) || profile.primaryMeasure;

  if (!pm) {
    const cnt = await executeDuckDbSql(`SELECT COUNT(*) AS cnt FROM ${qTable} ${whereSql};`, 1);
    return {
      totalRows: profile.rowCount,
      filteredRows: Number(cnt.rows[0]?.cnt || 0),
      primaryColName: '',
      primaryLabel: 'Total Rows',
      primaryTotal: Number(cnt.rows[0]?.cnt || 0),
      primaryAvg: null,
      primaryMin: null,
      primaryMax: null,
      isCurrency: false,
      isPercent: false,
    };
  }

  const qCol = quoteIdent(pm.name);
  const res = await executeDuckDbSql(
    `SELECT COUNT(*) AS cnt,
            ROUND(SUM(TRY_CAST(${qCol} AS DOUBLE)), 2) AS sum_val,
            ROUND(AVG(TRY_CAST(${qCol} AS DOUBLE)), 2) AS avg_val,
            ROUND(MIN(TRY_CAST(${qCol} AS DOUBLE)), 2) AS min_val,
            ROUND(MAX(TRY_CAST(${qCol} AS DOUBLE)), 2) AS max_val
     FROM ${qTable}
     ${whereSql};`,
    1,
  );
  const row = res.rows[0] || {};
  return {
    totalRows: profile.rowCount,
    filteredRows: Number(row.cnt || 0),
    primaryColName: pm.name,
    primaryLabel: pm.displayLabel,
    primaryTotal: row.sum_val !== null && row.sum_val !== undefined ? Number(row.sum_val) : null,
    primaryAvg: row.avg_val !== null && row.avg_val !== undefined ? Number(row.avg_val) : null,
    primaryMin: row.min_val !== null && row.min_val !== undefined ? Number(row.min_val) : null,
    primaryMax: row.max_val !== null && row.max_val !== undefined ? Number(row.max_val) : null,
    isCurrency: pm.isCurrency,
    isPercent: pm.isPercent,
  };
}

export async function runCrossFilteredChart(params: {
  profile: ExactTableProfile;
  chartKind: ChartKind;
  xColumn: string;
  yColumn: string;
  agg: AggOp;
  groupByColumn?: string;
  sortBy?: 'value-desc' | 'value-asc' | 'label-asc';
  limit?: number;
  title?: string;
  crossFilters: CrossFilterPredicate[];
}): Promise<ChartPayload> {
  const { profile, chartKind, xColumn, yColumn, agg, groupByColumn, sortBy, title, crossFilters } =
    params;
  const qTable = quoteIdent(profile.tableName);
  const xCol = profile.columns.find((c) => c.name === xColumn) || profile.columns[0];
  const yCol = profile.columns.find((c) => c.name === yColumn);
  const gCol =
    groupByColumn && chartKind !== 'pie' && chartKind !== 'scatter'
      ? profile.columns.find((c) => c.name === groupByColumn)
      : undefined;

  if (!xCol) throw new Error('Select an X-axis column.');

  // Cross-filtering standard: apply all active cross-filters EXCEPT a filter on this chart's own X-axis
  // so the user can still see sibling bars and toggle between them smoothly!
  const applicableFilters = crossFilters.filter(
    (f) => f.column.toLowerCase() !== xCol.name.toLowerCase(),
  );
  const filterParts = applicableFilters.map(
    (f) => `CAST(${quoteIdent(f.column)} AS VARCHAR) = '${escapeSqlString(f.value)}'`,
  );

  const effectiveAgg: AggOp = !yCol ? 'COUNT' : agg;
  const isCurrency = Boolean(effectiveAgg !== 'COUNT' && yCol?.isCurrency);
  const isPercent = Boolean(effectiveAgg !== 'COUNT' && yCol?.isPercent);
  // limit === 0 explicitly requests ALL groups (up to a safe 500-group SVG render ceiling)
  const showAllGroups = params.limit === 0;
  const limitNum = showAllGroups
    ? 500
    : params.limit && params.limit > 0
      ? params.limit
      : chartKind === 'pie'
        ? 10
        : 25;

  if (chartKind === 'scatter' && yCol) {
    const whereParts = [
      `${quoteIdent(xCol.name)} IS NOT NULL`,
      `${quoteIdent(yCol.name)} IS NOT NULL`,
      ...filterParts,
    ];
    const scatterCap = showAllGroups ? 1000 : Math.max(50, limitNum * 10);
    const sql = `SELECT TRY_CAST(${quoteIdent(xCol.name)} AS DOUBLE) AS x_val,\n       TRY_CAST(${quoteIdent(yCol.name)} AS DOUBLE) AS y_val\nFROM ${qTable}\nWHERE ${whereParts.join(' AND ')}\nLIMIT ${scatterCap};`;
    const result = await executeDuckDbSql(sql, scatterCap);
    return {
      id: `vis-scatter-${Date.now()}`,
      title: title?.trim() || `${yCol.displayLabel} vs. ${xCol.displayLabel}`,
      subtitle: `${profile.tableName} · ${result.rowCount} points`,
      chartKind: 'scatter',
      xKey: 'x_val',
      yKey: 'y_val',
      xLabel: xCol.displayLabel,
      yLabel: yCol.displayLabel,
      sql,
      result,
      isCurrency,
      isPercent,
    };
  }

  const xExpr = xCol.isDate
    ? `STRFTIME(CAST(${quoteIdent(xCol.name)} AS TIMESTAMP), '%Y-%m')`
    : `CAST(${quoteIdent(xCol.name)} AS VARCHAR)`;
  const yExpr =
    effectiveAgg === 'COUNT' || !yCol
      ? 'COUNT(*)'
      : `ROUND(${effectiveAgg}(TRY_CAST(${quoteIdent(yCol.name)} AS DOUBLE)), 2)`;
  const yLabel =
    effectiveAgg === 'COUNT' || !yCol ? 'Row Count' : `${effectiveAgg} of ${yCol.displayLabel}`;

  if (gCol && gCol.name !== xCol.name) {
    const whereParts = [
      `${quoteIdent(xCol.name)} IS NOT NULL`,
      `${quoteIdent(gCol.name)} IS NOT NULL`,
      ...filterParts,
    ];
    const orderClause =
      sortBy === 'label-asc' || xCol.isDate
        ? 'ORDER BY 1 ASC'
        : sortBy === 'value-asc'
          ? 'ORDER BY 3 ASC'
          : 'ORDER BY 3 DESC';
    const sql = `SELECT ${xExpr} AS x_val,\n       CAST(${quoteIdent(gCol.name)} AS VARCHAR) AS s_key,\n       ${yExpr} AS y_val\nFROM ${qTable}\nWHERE ${whereParts.join(' AND ')}\nGROUP BY 1, 2\n${orderClause}\nLIMIT 1500;`;
    const rawRes = await executeDuckDbSql(sql, 1500);
    const seriesTotals = new Map<string, number>();
    for (const r of rawRes.rows) {
      const s = String(r.s_key ?? 'Other');
      seriesTotals.set(s, (seriesTotals.get(s) || 0) + Number(r.y_val || 0));
    }
    const topSeries = Array.from(seriesTotals.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([k]) => k);

    const pivotMap = new Map<string, Record<string, unknown>>();
    for (const r of rawRes.rows) {
      const xv = String(r.x_val ?? '');
      const s = String(r.s_key ?? 'Other');
      if (!topSeries.includes(s)) continue;
      const entry = pivotMap.get(xv) || { x_val: xv };
      entry[s] = Number(r.y_val || 0);
      pivotMap.set(xv, entry);
    }
    let rows = Array.from(pivotMap.values());
    const totalGroups = rows.length;
    if (xCol.isDate || sortBy === 'label-asc') {
      rows.sort((a, b) => String(a.x_val).localeCompare(String(b.x_val)));
    }
    rows = rows.slice(0, limitNum);

    return {
      id: `vis-grp-${Date.now()}`,
      title: title?.trim() || `${yLabel} by ${xCol.displayLabel} · ${gCol.displayLabel}`,
      subtitle: `${profile.tableName} · ${showAllGroups || rows.length === totalGroups ? `All ${rows.length} groups` : `Top ${rows.length} of ${totalGroups} groups`}`,
      chartKind: chartKind === 'horizontal-bar' ? 'bar' : chartKind,
      xKey: 'x_val',
      yKey: topSeries[0] || 'y_val',
      yKeys: topSeries,
      xLabel: xCol.displayLabel,
      yLabel,
      sql,
      result: {
        columns: ['x_val', ...topSeries],
        rows,
        rowCount: rows.length,
        elapsedMs: rawRes.elapsedMs,
      },
      isCurrency,
      isPercent,
    };
  }

  const orderClause =
    sortBy === 'value-asc'
      ? 'ORDER BY 2 ASC'
      : sortBy === 'label-asc' ||
          (!sortBy && (xCol.isDate || chartKind === 'line' || chartKind === 'area'))
        ? 'ORDER BY 1 ASC'
        : 'ORDER BY 2 DESC';

  const whereParts = [`${quoteIdent(xCol.name)} IS NOT NULL`, ...filterParts];
  const whereClause = whereParts.join(' AND ');
  const [totalGroupRes, result] = await Promise.all([
    executeDuckDbSql(`SELECT COUNT(DISTINCT ${xExpr}) AS cnt FROM ${qTable} WHERE ${whereClause};`, 1),
    executeDuckDbSql(
      `SELECT ${xExpr} AS x_val,\n       ${yExpr} AS y_val\nFROM ${qTable}\nWHERE ${whereClause}\nGROUP BY 1\n${orderClause}\nLIMIT ${limitNum};`,
      limitNum,
    ),
  ]);
  const totalGroups = Number(totalGroupRes.rows[0]?.cnt || result.rowCount);
  const sql = `SELECT ${xExpr} AS x_val,\n       ${yExpr} AS y_val\nFROM ${qTable}\nWHERE ${whereClause}\nGROUP BY 1\n${orderClause}\nLIMIT ${limitNum};`;

  return {
    id: `vis-${Date.now()}`,
    title: title?.trim() || `${yLabel} by ${xCol.displayLabel}`,
    subtitle: `${profile.tableName} · ${showAllGroups || result.rowCount >= totalGroups ? `All ${result.rowCount} groups` : `Top ${result.rowCount} of ${totalGroups} groups`}`,
    chartKind,
    xKey: 'x_val',
    yKey: 'y_val',
    xLabel: xCol.displayLabel,
    yLabel,
    sql,
    result,
    horizontal: chartKind === 'horizontal-bar',
    isCurrency,
    isPercent,
  };
}

/* ============================================================================
 * 9. 100% ACCURATE VISUAL QUERY COMPILER (METABASE NOTEBOOK STYLE)
 * ============================================================================ */

export function compileVisualQuerySql(
  spec: VisualQuerySpec,
  dialect: SqlDialect,
  tablesByName: Map<string, AnalyzedTable>,
): string {
  if (!spec.table) return '-- Select a table to compile SQL.';

  const hasJoin = Boolean(spec.joinTable && spec.joinLeftCol && spec.joinRightCol);
  const qBase = quoteIdent(spec.table);
  const baseRef = hasJoin ? `${qBase} a` : qBase;

  const colRef = (colSpec: string): string => {
    if (!hasJoin) return quoteIdent(colSpec);
    if (colSpec.includes('.')) {
      const [tbl, col] = colSpec.split('.');
      const alias = tbl === spec.joinTable ? 'b' : 'a';
      return `${alias}.${quoteIdent(col)}`;
    }
    return `a.${quoteIdent(colSpec)}`;
  };

  const selectItems: string[] = [];
  const groupByIndices: number[] = [];

  spec.groupBy.forEach((colSpec, idx) => {
    const cleanName = colSpec.includes('.') ? colSpec.split('.')[1] : colSpec;
    const tblName = colSpec.includes('.') ? colSpec.split('.')[0] : spec.table;
    const colMeta = tablesByName
      .get(tblName)
      ?.columns.find((c) => c.name.toLowerCase() === cleanName.toLowerCase());
    const ref = colRef(colSpec);

    if (colMeta && isDateType(colMeta.rawType) && spec.dateGrain) {
      const grainFmt =
        spec.dateGrain === 'year'
          ? '%Y'
          : spec.dateGrain === 'day'
            ? '%Y-%m-%d'
            : '%Y-%m';
      if (dialect === 'DuckDB') {
        selectItems.push(`STRFTIME(CAST(${ref} AS TIMESTAMP), '${grainFmt}') AS ${quoteIdent(cleanName)}`);
      } else if (dialect === 'MySQL') {
        selectItems.push(`DATE_FORMAT(${ref}, '${grainFmt}') AS ${quoteIdent(cleanName)}`);
      } else {
        const pgFmt =
          spec.dateGrain === 'year'
            ? 'YYYY'
            : spec.dateGrain === 'day'
              ? 'YYYY-MM-DD'
              : 'YYYY-MM';
        selectItems.push(`TO_CHAR(${ref}, '${pgFmt}') AS ${quoteIdent(cleanName)}`);
      }
    } else {
      selectItems.push(ref);
    }
    groupByIndices.push(idx + 1);
  });

  if (spec.metrics.length > 0) {
    for (const m of spec.metrics) {
      if (m.agg === 'COUNT' && (!m.column || m.column === '*')) {
        selectItems.push('COUNT(*) AS row_count');
      } else if (m.agg === 'COUNT_DISTINCT' && m.column) {
        const cleanName = m.column.includes('.') ? m.column.split('.')[1] : m.column;
        selectItems.push(`COUNT(DISTINCT ${colRef(m.column)}) AS unique_${cleanName.toLowerCase()}`);
      } else if (m.column) {
        const cleanName = m.column.includes('.') ? m.column.split('.')[1] : m.column;
        selectItems.push(
          `ROUND(${m.agg}(TRY_CAST(${colRef(m.column)} AS DOUBLE)), 2) AS ${m.agg.toLowerCase()}_${cleanName.toLowerCase()}`,
        );
      }
    }
  } else if (selectItems.length === 0) {
    selectItems.push(hasJoin ? 'a.*, b.*' : '*');
  }

  const joinSql = hasJoin
    ? `\n${spec.joinType || 'LEFT'} JOIN ${quoteIdent(spec.joinTable!)} b ON CAST(a.${quoteIdent(spec.joinLeftCol!)} AS VARCHAR) = CAST(b.${quoteIdent(spec.joinRightCol!)} AS VARCHAR)`
    : '';

  const whereParts: string[] = [];
  for (const f of spec.filters) {
    if (!f.column) continue;
    const ref = colRef(f.column);
    if (f.operator === 'is_null') {
      whereParts.push(`${ref} IS NULL`);
    } else if (f.operator === 'is_not_null') {
      whereParts.push(`${ref} IS NOT NULL`);
    } else if (f.value.trim()) {
      const val = f.value.trim();
      const esc = escapeSqlString(val);
      if (f.operator === 'contains') {
        whereParts.push(`LOWER(CAST(${ref} AS VARCHAR)) LIKE '%${esc.toLowerCase()}%'`);
      } else if (['>', '>=', '<', '<='].includes(f.operator) && /^-?\d+(?:\.\d+)?$/.test(val)) {
        whereParts.push(`TRY_CAST(${ref} AS DOUBLE) ${f.operator} ${Number(val)}`);
      } else {
        const op = f.operator === '!=' ? '<>' : f.operator;
        whereParts.push(`CAST(${ref} AS VARCHAR) ${op} '${esc}'`);
      }
    }
  }

  const whereSql = whereParts.length > 0 ? `\nWHERE ${whereParts.join('\n  AND ')}` : '';
  const groupSql =
    groupByIndices.length > 0 && spec.metrics.length > 0
      ? `\nGROUP BY ${groupByIndices.join(', ')}`
      : '';

  let orderSql = '';
  if (spec.sortBy) {
    orderSql = `\nORDER BY ${colRef(spec.sortBy)} ${spec.sortDir}`;
  } else if (spec.metrics.length > 0 && groupByIndices.length > 0) {
    orderSql = `\nORDER BY ${groupByIndices.length + 1} ${spec.sortDir}`;
  }

  const limitNum = Math.max(1, Math.min(1000, spec.limit || 100));
  const limitSql =
    dialect === 'SQL Server'
      ? ''
      : dialect === 'Oracle'
        ? `\nFETCH FIRST ${limitNum} ROWS ONLY`
        : `\nLIMIT ${limitNum}`;

  const selectPrefix = dialect === 'SQL Server' ? `SELECT TOP ${limitNum}` : 'SELECT';
  const selectBody =
    selectItems.length > 2 ? `\n  ${selectItems.join(',\n  ')}` : ` ${selectItems.join(', ')}`;
  return `${selectPrefix}${selectBody}\nFROM ${baseRef}${joinSql}${whereSql}${groupSql}${orderSql}${limitSql};`;
}
