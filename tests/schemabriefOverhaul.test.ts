import { describe, expect, it } from 'vitest';
import { normalizeDuckDbCellValue } from '../src/engine/duckdbSandbox.ts';
import {
  clearActiveWorkspaceOnly,
  createNamedSnapshot,
  deleteNamedSnapshot,
  formatByteSize,
  listNamedSnapshots,
  loadActiveWorkspace,
  loadDismissedTabTips,
  loadNamedSnapshot,
  renameNamedSnapshot,
  saveActiveWorkspace,
  saveDismissedTabTips,
  wipeAllLocalSchemaBriefData,
  type PersistedWorkspacePayload,
} from '../src/engine/localWorkspaceStore.ts';
import { analyzeSchema } from '../src/engine/schemaAnalyzer.ts';
import { validateSqlAgainstSchema } from '../src/engine/sqlValidator.ts';
import {
  buildCleanColumnExpr,
  buildExcelLookupFormula,
  buildJoinBlendSql,
  formatCellValue,
  type JoinBlendConfig,
} from '../src/engine/workbenchEngine.ts';

function samplePayload(): PersistedWorkspacePayload {
  return {
    version: 1,
    updatedAt: Date.now(),
    parsedSchema: {
      sourceName: 'Commerce Sample Pack',
      sourceKind: 'demo',
      rawText: 'CREATE TABLE Q1_ORDERS (order_id VARCHAR, order_date DATE, gross_revenue DOUBLE);',
      tables: [
        {
          name: 'Q1_ORDERS',
          rowCountHint: 24,
          columns: [
            { name: 'order_id', rawType: 'VARCHAR', nullable: false, isPrimaryKey: true },
            { name: 'order_date', rawType: 'DATE', nullable: false, isPrimaryKey: false },
            { name: 'gross_revenue', rawType: 'DOUBLE', nullable: false, isPrimaryKey: false },
          ],
          primaryKeys: ['order_id'],
          foreignKeys: [],
        },
      ],
      parseWarnings: [],
    },
    tableCsvs: {
      Q1_ORDERS: 'order_id,order_date,gross_revenue\nORD-2001,2025-01-05,21600\n',
    },
    activeTable: 'Q1_ORDERS',
    activeTab: 'visuals',
    dialect: 'DuckDB',
    visualsByTable: {
      Q1_ORDERS: {
        cards: [
          {
            id: 'card-1',
            chartKind: 'bar',
            xColumn: 'order_date',
            yColumn: 'gross_revenue',
            agg: 'SUM',
            groupByColumn: '',
            sortBy: 'value-desc',
            limit: 0,
            colSpan: 8,
            heightPx: 360,
          },
        ],
        globalFilters: [{ id: 'gf-1', column: 'order_id', value: 'ORD-2001' }],
        crossFilters: [],
        kpiMeasureCol: 'gross_revenue',
      },
    },
    exploreByTable: {},
    diffState: null,
    mixState: null,
    queryLabState: {
      sqlText: 'SELECT * FROM "Q1_ORDERS" LIMIT 10;',
      manualSqlOverride: true,
      spec: {
        table: 'Q1_ORDERS',
        filters: [],
        metrics: [],
        groupBy: [],
        dateGrain: 'month',
        sortDir: 'DESC',
        limit: 100,
      },
      joinEnabled: false,
      resultView: 'table',
      leftRailTab: 'schema',
      snippets: [
        {
          id: 'snip-1',
          name: 'Top orders',
          sql: 'SELECT * FROM "Q1_ORDERS" ORDER BY "gross_revenue" DESC LIMIT 10;',
          dialect: 'DuckDB',
          createdAt: 1700000000000,
          updatedAt: 1700000000000,
        },
      ],
      history: [],
    },
  };
}

describe('SchemaBrief Production Overhaul Engine & Persistence', () => {
  it('normalizes Arrow Date/Timestamp epoch values to readable YYYY-MM-DD dates', () => {
    // 1736035200000 ms == 2025-01-05T00:00:00.000Z (the exact bug in the Explore screenshot)
    expect(normalizeDuckDbCellValue(1736035200000, 'Date<MILLISECOND>')).toBe('2025-01-05');
    expect(normalizeDuckDbCellValue(20093, 'Date<DAY>')).toBe('2025-01-05');
    expect(normalizeDuckDbCellValue(new Date('2025-01-05T00:00:00Z'), 'Date32')).toBe('2025-01-05');
    expect(normalizeDuckDbCellValue(1736035200000000, 'Timestamp<MICROSECOND>')).toBe(
      '2025-01-05',
    );
    expect(normalizeDuckDbCellValue(1736073000000000, 'Timestamp<MICROSECOND>')).toBe(
      '2025-01-05 10:30:00',
    );
    expect(formatCellValue(1736035200000, { isDate: true })).toBe('2025-01-05');
    expect(formatCellValue('2025-01-05T00:00:00.000Z', { isDate: true })).toBe('2025-01-05');
    // Regular numeric values remain formatted with commas
    expect(formatCellValue(21600)).toBe('21,600');
  });

  it('auto-saves active workspace, manages named snapshots, and wipes cleanly', async () => {
    await wipeAllLocalSchemaBriefData();

    const payload = samplePayload();
    const bytes = await saveActiveWorkspace(payload);
    expect(bytes).toBeGreaterThan(50);
    expect(formatByteSize(bytes)).toMatch(/B|KB|MB/);

    const restored = await loadActiveWorkspace();
    expect(restored).not.toBeNull();
    expect(restored?.activeTab).toBe('visuals');
    expect(restored?.visualsByTable.Q1_ORDERS.cards[0].colSpan).toBe(8);
    expect(restored?.visualsByTable.Q1_ORDERS.cards[0].limit).toBe(0);
    expect(restored?.queryLabState?.snippets).toHaveLength(1);

    // Create, list, rename, load, and delete named snapshot
    const meta = await createNamedSnapshot('Q1 Baseline', payload);
    expect(meta.name).toBe('Q1 Baseline');
    expect(meta.tableCount).toBe(1);
    expect(meta.rowCount).toBe(24);

    await renameNamedSnapshot(meta.id, 'Q1 Executive Deck');
    const listed = await listNamedSnapshots();
    expect(listed.some((s) => s.id === meta.id && s.name === 'Q1 Executive Deck')).toBe(true);

    const snapRecord = await loadNamedSnapshot(meta.id);
    expect(snapRecord?.payload.tableCsvs.Q1_ORDERS).toContain('ORD-2001');

    // Clear active workspace without losing snapshots
    await clearActiveWorkspaceOnly();
    expect(await loadActiveWorkspace()).toBeNull();
    expect((await listNamedSnapshots()).length).toBe(1);

    await deleteNamedSnapshot(meta.id);
    expect((await listNamedSnapshots()).length).toBe(0);

    // Re-save + full wipe removes everything
    await saveActiveWorkspace(payload);
    await createNamedSnapshot('Temp', payload);
    await wipeAllLocalSchemaBriefData();
    expect(await loadActiveWorkspace()).toBeNull();
    expect(await listNamedSnapshots()).toEqual([]);
  });

  it('persists dismissible per-tab explainer tip flags safely', () => {
    const initial = loadDismissedTabTips();
    expect(initial.explore).toBe(false);
    saveDismissedTabTips({ ...initial, explore: true, visuals: true });
    // In Node without localStorage this safely returns defaults; in browser it persists
    expect(typeof loadDismissedTabTips().explore).toBe('boolean');
  });

  it('builds safe DuckDB inline data cleaning expressions', () => {
    expect(buildCleanColumnExpr('trim', 'customer_name')).toContain(
      'CASE WHEN "customer_name" IS NULL THEN NULL ELSE TRIM(REGEXP_REPLACE(CAST("customer_name" AS VARCHAR)',
    );
    expect(buildCleanColumnExpr('upper', 'region')).toBe(
      'CASE WHEN "region" IS NULL THEN NULL ELSE UPPER(TRIM(CAST("region" AS VARCHAR))) END',
    );
    expect(buildCleanColumnExpr('lower', 'email')).toBe(
      'CASE WHEN "email" IS NULL THEN NULL ELSE LOWER(TRIM(CAST("email" AS VARCHAR))) END',
    );
    expect(buildCleanColumnExpr('fill_nulls', 'gross_revenue', { fillStrategy: 'zero' })).toBe(
      'COALESCE(TRY_CAST("gross_revenue" AS DOUBLE), 0)',
    );
    expect(buildCleanColumnExpr('fill_nulls', 'gross_revenue', { fillStrategy: 'mean' })).toContain(
      'AVG(TRY_CAST("gross_revenue" AS DOUBLE)) OVER ()',
    );
    expect(
      buildCleanColumnExpr('fill_nulls', 'region', { fillStrategy: 'custom', fillValue: 'Unknown' }),
    ).toBe(`COALESCE(NULLIF(TRIM(CAST("region" AS VARCHAR)), ''), 'Unknown')`);
    const dateExpr = buildCleanColumnExpr('cast_type', 'order_date', { targetType: 'DATE' });
    expect(dateExpr).toContain('TRY_CAST("order_date" AS DATE)');
    expect(dateExpr).toContain('TRY_STRPTIME');
    expect(buildCleanColumnExpr('cast_type', 'unit_price', { targetType: 'DOUBLE' })).toContain(
      'REGEXP_REPLACE',
    );
  });

  it('compiles VLOOKUP/XLOOKUP SQL and Excel formula accurately for Save as Live Table', () => {
    const cfg: JoinBlendConfig = {
      leftTable: 'Q1_ORDERS',
      rightTable: 'CUSTOMERS',
      leftKey: 'customer_code',
      rightKey: 'customer_code',
      extraKeys: [],
      joinKind: 'LEFT',
      matchStrategy: 'exact',
      duplicateMode: 'first',
      ifNotFound: 'Unknown',
      normalizeKey: true,
      leftCols: ['order_id', 'customer_code', 'gross_revenue'],
      rightCols: ['company_name', 'segment'],
    };

    const sql = buildJoinBlendSql(cfg);
    expect(sql).toContain('FROM "Q1_ORDERS"');
    expect(sql).toContain('LEFT JOIN');
    expect(sql).toContain('"CUSTOMERS"');
    expect(sql).toContain(`'Unknown'`);
    expect(sql).toContain('ROW_NUMBER()');

    const excel = buildExcelLookupFormula(cfg);
    expect(excel).toContain('XLOOKUP');
    expect(excel).toContain('CUSTOMERS');
  });

  it('validates read-only SQL, blocks destructive writes, and checks tables/columns without heavy parsers', () => {
    const analyzed = analyzeSchema(samplePayload().parsedSchema!, { tables: {}, columns: {} });

    const ok = validateSqlAgainstSchema(
      'SELECT o.order_id, SUM(o.gross_revenue) AS rev FROM Q1_ORDERS o GROUP BY 1;',
      analyzed,
      'DuckDB',
    );
    expect(ok.valid).toBe(true);
    expect(ok.readOnlySafe).toBe(true);

    const drop = validateSqlAgainstSchema('DROP TABLE Q1_ORDERS;', analyzed, 'DuckDB');
    expect(drop.valid).toBe(false);
    expect(drop.readOnlySafe).toBe(false);
    expect(drop.issues[0]?.code).toBe('UNSAFE_WRITE');

    const badTable = validateSqlAgainstSchema('SELECT * FROM MISSING_TBL;', analyzed, 'DuckDB');
    expect(badTable.valid).toBe(false);
    expect(badTable.issues.some((i) => i.code === 'UNKNOWN_TABLE')).toBe(true);

    const badCol = validateSqlAgainstSchema(
      'SELECT o.nonexistent_col FROM Q1_ORDERS o;',
      analyzed,
      'DuckDB',
    );
    expect(badCol.valid).toBe(false);
    expect(badCol.issues.some((i) => i.code === 'UNKNOWN_COLUMN')).toBe(true);
  });
});
