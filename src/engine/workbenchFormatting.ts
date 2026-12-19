import type { ColumnSemanticUnit } from './types.ts';
import { neutralizeSpreadsheetFormula } from './fileGuards.ts';

export function escapeSqlString(val: string): string {
  return val.replace(/'/g, "''");
}

export function isNumericType(rawType: string): boolean {
  return /INT|BIGINT|SMALLINT|TINYINT|DEC|NUM|DOUBLE|FLOAT|REAL|HUGEINT/i.test(rawType);
}

export function isDateType(rawType: string): boolean {
  return /DATE|TIME|TIMESTAMP/i.test(rawType);
}

export function looksLikePercent(name: string, unit?: ColumnSemanticUnit): boolean {
  if (unit === 'percent') return true;
  if (unit === 'currency') return false;
  return /(?:^|_)(pct|percent|percentage|bps|return|yield|margin|rate|discount|ratio)(?:$|_)|%/i.test(
    name,
  );
}

export function looksLikeCurrency(name: string, unit?: ColumnSemanticUnit): boolean {
  if (unit === 'currency') return true;
  if (unit === 'percent') return false;
  if (looksLikePercent(name, unit)) return false;
  return /(?:^|_)(aum|amt|amount|price|cost|rev|revenue|fee|sales|spend|budget|salary|balance|gross|net|profit|nav|acv|mrr|arr|usd|eur|gbp|val|value)(?:$|_)/i.test(
    name,
  );
}

export function humanizeColName(name: string): string {
  return name
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

export function formatCompactMetric(
  val: number | null | undefined,
  opts?: { isCurrency?: boolean; isPercent?: boolean },
): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  if (opts?.isPercent) {
    return `${val.toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;
  }
  const prefix = opts?.isCurrency ? '$' : '';
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}${prefix}${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}${prefix}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${sign}${prefix}${(abs / 1_000).toFixed(1)}K`;
  return `${sign}${prefix}${abs.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

export function formatCellValue(
  val: unknown,
  opts?: { isCurrency?: boolean; isPercent?: boolean; isDate?: boolean },
): string {
  if (val === null || val === undefined || val === '') return '—';
  if (opts?.isDate) {
    if (typeof val === 'number' && Number.isFinite(val)) {
      const ms = Math.abs(val) < 200_000 ? val * 86_400_000 : val;
      const d = new Date(ms);
      if (!Number.isNaN(d.getTime())) {
        return d.toISOString().slice(0, 10);
      }
    }
    const str = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}T00:00:00(?:\.0+)?Z?$/.test(str)) {
      return str.slice(0, 10);
    }
    return str;
  }
  if (typeof val === 'number') {
    if (opts?.isPercent) return `${val.toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;
    if (opts?.isCurrency) {
      return `$${val.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
    }
    return val.toLocaleString(undefined, { maximumFractionDigits: 3 });
  }
  return String(val);
}

export function exportRowsToCsvFile(
  filename: string,
  columns: string[],
  rows: Array<Record<string, unknown>>,
): void {
  const esc = (v: unknown): string => {
    if (v === null || v === undefined) return '';
    const safe = neutralizeSpreadsheetFormula(String(v));
    const s = String(safe);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [
    columns.map(esc).join(','),
    ...rows.map((r) => columns.map((c) => esc(r[c])).join(',')),
  ].join('\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function exportRowsToXlsxFile(
  filename: string,
  sheetName: string,
  columns: string[],
  rows: Array<Record<string, unknown>>,
): Promise<void> {
  const XLSX = await import('xlsx');
  const ordered = rows.map((r) => {
    const obj: Record<string, unknown> = {};
    for (const c of columns) obj[c] = neutralizeSpreadsheetFormula(r[c] ?? '');
    return obj;
  });
  const ws = XLSX.utils.json_to_sheet(ordered, { header: columns });
  const wb = XLSX.utils.book_new();
  const safeSheet = sheetName.replace(/[\\/?*[\]:]/g, '_').slice(0, 31) || 'Data';
  XLSX.utils.book_append_sheet(wb, ws, safeSheet);
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}
