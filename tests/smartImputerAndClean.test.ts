import { describe, expect, it } from 'vitest';
import {
  computeSmartImputations,
  isCellMissingValue,
  isEstimatedFillStrategy,
  isTransactionalOrIdColumn,
} from '../src/engine/smartImputer.ts';
import { buildCleanColumnExpr } from '../src/engine/workbenchEngine.ts';

describe('Smart Missing Value Imputation & Cleaning Expressions', () => {
  it('recognizes NULL, blank strings, and placeholder tokens like N/A or "-" as missing', () => {
    expect(isCellMissingValue(null)).toBe(true);
    expect(isCellMissingValue(undefined)).toBe(true);
    expect(isCellMissingValue('')).toBe(true);
    expect(isCellMissingValue('   ')).toBe(true);
    expect(isCellMissingValue('N/A')).toBe(true);
    expect(isCellMissingValue('null')).toBe(true);
    expect(isCellMissingValue('-')).toBe(true);
    expect(isCellMissingValue('N/A', false)).toBe(false);
    expect(isCellMissingValue(0)).toBe(false);
    expect(isCellMissingValue('EMEA')).toBe(false);
  });

  it('fits missing numeric gaps linearly between values before and after and marks them estimated', () => {
    const rows = [
      { day: 1, revenue: 100 },
      { day: 2, revenue: null },
      { day: 3, revenue: null },
      { day: 4, revenue: 400 },
      { day: 5, revenue: 500 },
      { day: 6, revenue: null },
    ];

    const plan = computeSmartImputations({
      rows,
      targetCol: 'revenue',
      colMeta: { name: 'revenue', rawType: 'BIGINT', isNumeric: true, isDate: false },
      allColumns: [
        { name: 'day', rawType: 'BIGINT', isNumeric: true, isDate: false },
        { name: 'revenue', rawType: 'BIGINT', isNumeric: true, isDate: false },
      ],
      strategy: 'smart',
    });

    expect(plan.filledCount).toBe(3);
    expect(plan.patches.map((p) => p.newValue)).toEqual([200, 300, 600]);
    expect(plan.hasEstimatedPatches).toBe(true);
    expect(plan.estimatedCount).toBe(3);
  });

  it('uses strict peer-column lookup deterministically without statistical guessing in smart_lookup mode', () => {
    const rows = [
      { product_line: 'Analytics Suite', unit_price: 1800 },
      { product_line: 'Data Pipeline', unit_price: 2200 },
      { product_line: 'Data Pipeline', unit_price: null },
      { product_line: 'Cloud Storage', unit_price: 950 },
      { product_line: 'Analytics Suite', unit_price: 1800 },
      { product_line: 'Data Pipeline', unit_price: 2200 },
      { product_line: 'Unknown Tier', unit_price: null },
    ];

    const plan = computeSmartImputations({
      rows,
      targetCol: 'unit_price',
      colMeta: { name: 'unit_price', rawType: 'DOUBLE', isNumeric: true, isDate: false },
      allColumns: [
        { name: 'product_line', rawType: 'VARCHAR', isNumeric: false, isDate: false },
        { name: 'unit_price', rawType: 'DOUBLE', isNumeric: true, isDate: false },
      ],
      strategy: 'smart_lookup',
    });

    expect(plan.filledCount).toBe(1);
    expect(plan.remainingMissingCount).toBe(1);
    expect(plan.patches[0].newValue).toBe(2200);
    expect(plan.patches[0].isEstimated).toBe(false);
    expect(plan.hasEstimatedPatches).toBe(false);
    expect(plan.patches[0].reason).toContain('product_line');
  });

  it('flags transactional and identifier columns for audit guardrails', () => {
    expect(isTransactionalOrIdColumn('gross_revenue')).toBe(true);
    expect(isTransactionalOrIdColumn('order_id')).toBe(true);
    expect(isTransactionalOrIdColumn('unit_price')).toBe(true);
    expect(isTransactionalOrIdColumn('daily_temperature_c')).toBe(false);
    expect(isEstimatedFillStrategy('smart_lookup')).toBe(false);
    expect(isEstimatedFillStrategy('ffill')).toBe(false);
    expect(isEstimatedFillStrategy('smart')).toBe(true);
    expect(isEstimatedFillStrategy('mean')).toBe(true);
  });

  it('interpolates dates and extends consistent calendar cadences cleanly', () => {
    const rows = [
      { order_date: '2025-01-01' },
      { order_date: null },
      { order_date: '2025-01-05' },
      { order_date: '2025-01-07' },
      { order_date: 'N/A' },
    ];

    const plan = computeSmartImputations({
      rows,
      targetCol: 'order_date',
      colMeta: { name: 'order_date', rawType: 'DATE', isNumeric: false, isDate: true },
      allColumns: [{ name: 'order_date', rawType: 'DATE', isNumeric: false, isDate: true }],
      strategy: 'smart',
    });

    expect(plan.filledCount).toBe(2);
    expect(plan.patches[0].newValue).toBe('2025-01-03');
    expect(plan.patches[1].newValue).toBe('2025-01-09');
  });

  it('generates NULL-preserving SQL expressions for trim, find_replace, and multi-format dates', () => {
    const trimSql = buildCleanColumnExpr('trim', 'company_name');
    expect(trimSql).toContain('CASE WHEN "company_name" IS NULL THEN NULL');
    expect(trimSql).toContain('REGEXP_REPLACE');

    const replaceSql = buildCleanColumnExpr('find_replace', 'order_status', {
      findText: 'Pending',
      replaceText: 'In Review',
      matchExactCell: true,
      caseSensitive: false,
    });
    expect(replaceSql).toContain('CASE WHEN');
    expect(replaceSql).toContain("'In Review'");

    const dateSql = buildCleanColumnExpr('cast_type', 'signup_date', { targetType: 'DATE' });
    expect(dateSql).toContain('TRY_STRPTIME');
    expect(dateSql).toContain('%m/%d/%Y');
  });
});
