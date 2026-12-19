/**
 * Context-Aware Missing Value Imputation Engine (100% Browser-Local)
 *
 * Inspects surrounding rows (before & after) as well as correlated peer columns
 * in the same row to fill NULL / blank / placeholder ("N/A", "-", "null") cells
 * while clearly distinguishing deterministic rule-based matches from statistical estimates.
 */

export type FillMissingStrategy =
  | 'smart'
  | 'smart_lookup'
  | 'interpolate'
  | 'ffill'
  | 'bfill'
  | 'mode'
  | 'mean'
  | 'median'
  | 'zero'
  | 'custom';

export interface ImputerColumnMeta {
  name: string;
  rawType: string;
  isNumeric: boolean;
  isDate: boolean;
}

export interface ImputationPatch {
  rowIndex: number; // 0-based index in ordered rows
  rowNumber: number; // 1-based DuckDB ROW_NUMBER()
  beforeRaw: unknown;
  newValue: string | number;
  reason: string;
  /** True when the fill is a statistical estimate/interpolation rather than a deterministic rule/lookup. */
  isEstimated: boolean;
}

export interface ImputationPlanResult {
  strategy: FillMissingStrategy;
  totalRows: number;
  missingCount: number;
  filledCount: number;
  remainingMissingCount: number;
  deterministicCount: number;
  estimatedCount: number;
  hasEstimatedPatches: boolean;
  patches: ImputationPatch[];
  summary: string;
}

const MISSING_TOKEN_REGEX = /^(?:null|n\/a|na|nan|none|-|--|\?)$/i;

export function isCellMissingValue(val: unknown, treatTokensAsMissing = true): boolean {
  if (val === null || val === undefined) return true;
  if (typeof val === 'number') return !Number.isFinite(val);
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed === '') return true;
    if (treatTokensAsMissing && MISSING_TOKEN_REGEX.test(trimmed)) return true;
  }
  return false;
}

export function isEstimatedFillStrategy(strategy: FillMissingStrategy): boolean {
  return (
    strategy === 'smart' ||
    strategy === 'interpolate' ||
    strategy === 'mean' ||
    strategy === 'median' ||
    strategy === 'mode' ||
    strategy === 'zero'
  );
}

/**
 * Identifies columns representing independent financial transactions, identifiers, or ledger metrics
 * where statistically fabricating missing numbers can distort reconciliation or audits.
 */
export function isTransactionalOrIdColumn(colName: string): boolean {
  return /(?:^|_)(?:id|code|key|sku|invoice|order|tx|txn|revenue|sales|amount|amt|total|price|cost|fee|tax|payout|salary|wage|balance|payment|qty|quantity|discount)(?:$|_)/i.test(
    colName,
  );
}

function toFiniteNumber(val: unknown): number | null {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'bigint') return Number(val);
  if (typeof val === 'string') {
    const cleaned = val.trim().replace(/[$,%\s,]/g, '');
    if (!cleaned || MISSING_TOKEN_REGEX.test(cleaned)) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function parseIsoDayNumber(val: unknown): number | null {
  if (val instanceof Date) {
    const ms = val.getTime();
    return Number.isFinite(ms) ? Math.floor(ms / 86_400_000) : null;
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    return val > 100_000 ? Math.floor(val / 86_400_000) : Math.floor(val);
  }
  if (typeof val === 'string') {
    const s = val.trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    const ms = Date.parse(`${s}T00:00:00Z`);
    return Number.isFinite(ms) ? Math.floor(ms / 86_400_000) : null;
  }
  return null;
}

function formatDayNumberToIso(dayNum: number): string {
  const d = new Date(Math.round(dayNum) * 86_400_000);
  return d.toISOString().slice(0, 10);
}

function countDecimalPlaces(nums: number[]): number {
  let maxDecimals = 0;
  for (const n of nums.slice(0, 200)) {
    const s = String(n);
    const dot = s.indexOf('.');
    if (dot !== -1) {
      maxDecimals = Math.max(maxDecimals, Math.min(4, s.length - dot - 1));
    }
  }
  return maxDecimals;
}

function formatNumericFit(
  raw: number,
  isIntegerCol: boolean,
  observedDecimals: number,
): number {
  if (isIntegerCol) return Math.round(raw);
  const scale = Math.pow(10, Math.max(observedDecimals, 2));
  return Math.round(raw * scale) / scale;
}

interface PeerPredictor {
  peerCol: string;
  purity: number;
  groupModalValue: Map<string, { value: string | number; count: number; purity: number }>;
}

/**
 * Discovers categorical/ID columns in the same table that reliably determine `targetCol`
 * (e.g. `product_line` -> `unit_price`, or `customer_code` -> `region`).
 */
function findStrongPeerPredictor(
  rows: Array<Record<string, unknown>>,
  targetCol: string,
  allColumns: ImputerColumnMeta[],
  treatTokensAsMissing: boolean,
  strictMode = false,
): PeerPredictor | null {
  if (rows.length < 3) return null;

  let best: PeerPredictor | null = null;
  const candidateCols = allColumns.filter(
    (c) => c.name !== targetCol && !c.isNumeric && !c.isDate,
  );
  const minGroupPurity = strictMode ? 0.95 : 0.8;
  const minOverallPurity = strictMode ? 0.95 : 0.85;

  for (const col of candidateCols) {
    const buckets = new Map<string, Map<string, { raw: string | number; count: number }>>();
    let totalMultiGroupRows = 0;
    let totalMultiGroupModalHits = 0;

    for (const row of rows) {
      const peerRaw = row[col.name];
      const targetRaw = row[targetCol];
      if (isCellMissingValue(peerRaw, treatTokensAsMissing)) continue;
      if (isCellMissingValue(targetRaw, treatTokensAsMissing)) continue;

      const peerKey = String(peerRaw).trim();
      const targetKey = String(targetRaw).trim();
      const valNormalized: string | number =
        typeof targetRaw === 'number' ? targetRaw : targetKey;

      let freq = buckets.get(peerKey);
      if (!freq) {
        freq = new Map();
        buckets.set(peerKey, freq);
      }
      const existing = freq.get(targetKey);
      if (existing) {
        existing.count += 1;
      } else {
        freq.set(targetKey, { raw: valNormalized, count: 1 });
      }
    }

    if (buckets.size < 1 || buckets.size > Math.max(12, Math.floor(rows.length * 0.75))) {
      continue;
    }

    const groupModalValue = new Map<
      string,
      { value: string | number; count: number; purity: number }
    >();

    for (const [peerKey, freq] of buckets.entries()) {
      let groupTotal = 0;
      let bestEntry: { raw: string | number; count: number } | null = null;
      for (const entry of freq.values()) {
        groupTotal += entry.count;
        if (!bestEntry || entry.count > bestEntry.count) {
          bestEntry = entry;
        }
      }
      if (!bestEntry) continue;
      const groupPurity = bestEntry.count / groupTotal;
      if (groupTotal >= 2) {
        totalMultiGroupRows += groupTotal;
        totalMultiGroupModalHits += bestEntry.count;
      }
      if (groupPurity >= minGroupPurity) {
        groupModalValue.set(peerKey, {
          value: bestEntry.raw,
          count: groupTotal,
          purity: groupPurity,
        });
      }
    }

    if (totalMultiGroupRows < 3 || groupModalValue.size === 0) continue;
    const overallPurity = totalMultiGroupModalHits / totalMultiGroupRows;
    if (overallPurity >= minOverallPurity && (!best || overallPurity > best.purity)) {
      best = {
        peerCol: col.name,
        purity: overallPurity,
        groupModalValue,
      };
    }
  }

  return best;
}

export function computeSmartImputations(params: {
  rows: Array<Record<string, unknown>>;
  targetCol: string;
  colMeta: ImputerColumnMeta;
  allColumns: ImputerColumnMeta[];
  strategy: FillMissingStrategy;
  customValue?: string;
  treatTokensAsMissing?: boolean;
}): ImputationPlanResult {
  const {
    rows,
    targetCol,
    colMeta,
    allColumns,
    strategy,
    customValue = '',
    treatTokensAsMissing = true,
  } = params;

  const isIntCol = /^(?:BIGINT|INT|INTEGER|SMALLINT|TINYINT|HUGEINT|U?INT\d*)$/i.test(
    colMeta.rawType,
  );
  const missingIndices: number[] = [];
  const validIndices: number[] = [];
  const validNumbers: number[] = [];
  const validDays: Array<{ idx: number; day: number; str: string }> = [];
  const valueFreq = new Map<string, { raw: string | number; count: number }>();

  for (let i = 0; i < rows.length; i++) {
    const raw = rows[i][targetCol];
    if (isCellMissingValue(raw, treatTokensAsMissing)) {
      missingIndices.push(i);
    } else {
      validIndices.push(i);
      if (colMeta.isNumeric) {
        const n = toFiniteNumber(raw);
        if (n !== null) validNumbers.push(n);
      } else if (colMeta.isDate) {
        const d = parseIsoDayNumber(raw);
        if (d !== null) {
          validDays.push({ idx: i, day: d, str: formatDayNumberToIso(d) });
        }
      }
      const key = String(raw).trim();
      const valNormalized: string | number = typeof raw === 'number' ? raw : key;
      const existing = valueFreq.get(key);
      if (existing) existing.count += 1;
      else valueFreq.set(key, { raw: valNormalized, count: 1 });
    }
  }

  const missingCount = missingIndices.length;
  if (missingCount === 0) {
    return {
      strategy,
      totalRows: rows.length,
      missingCount: 0,
      filledCount: 0,
      remainingMissingCount: 0,
      deterministicCount: 0,
      estimatedCount: 0,
      hasEstimatedPatches: false,
      patches: [],
      summary: `No missing values found in "${targetCol}".`,
    };
  }

  const observedDecimals = colMeta.isNumeric ? countDecimalPlaces(validNumbers) : 0;
  const allNonNegative =
    validNumbers.length > 0 && validNumbers.every((n) => n >= 0);

  let colMean: number | null = null;
  let colMedian: number | null = null;
  if (validNumbers.length > 0) {
    const sum = validNumbers.reduce((a, b) => a + b, 0);
    colMean = formatNumericFit(sum / validNumbers.length, isIntCol, observedDecimals);
    const sorted = [...validNumbers].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const rawMedian =
      sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    colMedian = formatNumericFit(rawMedian, isIntCol, observedDecimals);
  }

  let colMode: string | number | null = null;
  let colModeCount = 0;
  for (const entry of valueFreq.values()) {
    if (entry.count > colModeCount) {
      colModeCount = entry.count;
      colMode = entry.raw;
    }
  }

  const peerPredictor =
    strategy === 'smart' || strategy === 'smart_lookup'
      ? findStrongPeerPredictor(
          rows,
          targetCol,
          allColumns,
          treatTokensAsMissing,
          strategy === 'smart_lookup',
        )
      : null;

  const prevValidIdx = new Array<number>(rows.length).fill(-1);
  let lastSeen = -1;
  for (let i = 0; i < rows.length; i++) {
    prevValidIdx[i] = lastSeen;
    if (!isCellMissingValue(rows[i][targetCol], treatTokensAsMissing)) {
      lastSeen = i;
    }
  }

  const nextValidIdx = new Array<number>(rows.length).fill(-1);
  let nextSeen = -1;
  for (let i = rows.length - 1; i >= 0; i--) {
    nextValidIdx[i] = nextSeen;
    if (!isCellMissingValue(rows[i][targetCol], treatTokensAsMissing)) {
      nextSeen = i;
    }
  }

  const patches: ImputationPatch[] = [];

  for (const idx of missingIndices) {
    const row = rows[idx];
    const pIdx = prevValidIdx[idx];
    const nIdx = nextValidIdx[idx];
    const pRaw = pIdx >= 0 ? rowVal(rows[pIdx][targetCol]) : null;
    const nRaw = nIdx >= 0 ? rowVal(rows[nIdx][targetCol]) : null;

    let newValue: string | number | null = null;
    let reason = '';
    let isEstimated = false;

    if (strategy === 'custom') {
      const trimmed = customValue.trim();
      if (colMeta.isNumeric && /^-?\d+(?:\.\d+)?$/.test(trimmed)) {
        newValue = Number(trimmed);
      } else {
        newValue = trimmed;
      }
      reason = `Custom rule ("${trimmed}")`;
      isEstimated = false;
    } else if (strategy === 'smart_lookup') {
      if (peerPredictor) {
        const peerCell = row[peerPredictor.peerCol];
        if (!isCellMissingValue(peerCell, treatTokensAsMissing)) {
          const match = peerPredictor.groupModalValue.get(String(peerCell).trim());
          if (match) {
            newValue = match.value;
            reason = `Verified match via ${peerPredictor.peerCol} = "${String(peerCell).trim()}"`;
            isEstimated = false;
          }
        }
      }
    } else if (strategy === 'zero') {
      newValue = colMeta.isNumeric ? 0 : '0';
      reason = 'Zero fallback (0)';
      isEstimated = true;
    } else if (strategy === 'mean') {
      if (colMean !== null) {
        newValue = colMean;
        reason = `Column average estimate (${colMean})`;
        isEstimated = true;
      }
    } else if (strategy === 'median') {
      if (colMedian !== null) {
        newValue = colMedian;
        reason = `Column median estimate (${colMedian})`;
        isEstimated = true;
      } else if (colMode !== null) {
        newValue = colMode;
        reason = `Most common value (${colMode})`;
        isEstimated = true;
      }
    } else if (strategy === 'mode') {
      if (colMode !== null) {
        newValue = colMode;
        reason = `Most common value (${colMode})`;
        isEstimated = true;
      }
    } else if (strategy === 'ffill') {
      if (pRaw !== null) {
        newValue = pRaw;
        reason = `Copied from row ${pIdx + 1} above`;
        isEstimated = false;
      } else if (nRaw !== null) {
        newValue = nRaw;
        reason = `Copied from row ${nIdx + 1} below (leading gap)`;
        isEstimated = false;
      }
    } else if (strategy === 'bfill') {
      if (nRaw !== null) {
        newValue = nRaw;
        reason = `Copied from row ${nIdx + 1} below`;
        isEstimated = false;
      } else if (pRaw !== null) {
        newValue = pRaw;
        reason = `Copied from row ${pIdx + 1} above (trailing gap)`;
        isEstimated = false;
      }
    } else if (strategy === 'interpolate' || strategy === 'smart') {
      if (strategy === 'smart' && peerPredictor) {
        const peerCell = row[peerPredictor.peerCol];
        if (!isCellMissingValue(peerCell, treatTokensAsMissing)) {
          const match = peerPredictor.groupModalValue.get(String(peerCell).trim());
          if (match) {
            newValue = match.value;
            reason = `Matched ${peerPredictor.peerCol} = "${String(peerCell).trim()}"`;
            isEstimated = false;
          }
        }
      }

      if (newValue === null && colMeta.isNumeric) {
        const pNum = pIdx >= 0 ? toFiniteNumber(rows[pIdx][targetCol]) : null;
        const nNum = nIdx >= 0 ? toFiniteNumber(rows[nIdx][targetCol]) : null;

        if (pNum !== null && nNum !== null) {
          if (Math.abs(pNum - nNum) < 1e-9) {
            newValue = pNum;
            reason = `Matched rows before & after (${pNum})`;
            isEstimated = true;
          } else {
            const ratio = (idx - pIdx) / (nIdx - pIdx);
            const rawFit = pNum + (nNum - pNum) * ratio;
            newValue = formatNumericFit(rawFit, isIntCol, observedDecimals);
            reason = `Interpolated between ${pNum} (row ${pIdx + 1}) & ${nNum} (row ${nIdx + 1})`;
            isEstimated = true;
          }
        } else if (pNum !== null) {
          const p2Idx = pIdx > 0 ? prevValidIdx[pIdx] : -1;
          const p2Num = p2Idx >= 0 ? toFiniteNumber(rows[p2Idx][targetCol]) : null;
          if (p2Num !== null && pIdx - p2Idx > 0) {
            const step = (pNum - p2Num) / (pIdx - p2Idx);
            const p3Idx = p2Idx > 0 ? prevValidIdx[p2Idx] : -1;
            const p3Num = p3Idx >= 0 ? toFiniteNumber(rows[p3Idx][targetCol]) : null;
            const prevStep =
              p3Num !== null && p2Idx - p3Idx > 0 ? (p2Num - p3Num) / (p2Idx - p3Idx) : step;
            const steadySequence =
              Math.abs(step) > 0 && Math.abs(step - prevStep) <= Math.max(1e-6, Math.abs(step) * 0.25);

            if (steadySequence) {
              let cand = formatNumericFit(pNum + step * (idx - pIdx), isIntCol, observedDecimals);
              if (allNonNegative && cand < 0) cand = 0;
              newValue = cand;
              reason = `Extended pattern (${step >= 0 ? '+' : ''}${formatNumericFit(step, isIntCol, observedDecimals)}/row after ${pNum})`;
              isEstimated = true;
            } else {
              newValue = pNum;
              reason = `Carried forward from row ${pIdx + 1} (${pNum})`;
              isEstimated = true;
            }
          } else {
            newValue = pNum;
            reason = `Carried forward from row ${pIdx + 1} (${pNum})`;
            isEstimated = true;
          }
        } else if (nNum !== null) {
          const n2Idx = nIdx + 1 < rows.length ? nextValidIdx[nIdx] : -1;
          const n2Num = n2Idx >= 0 ? toFiniteNumber(rows[n2Idx][targetCol]) : null;
          if (n2Num !== null && n2Idx - nIdx > 0) {
            const step = (n2Num - nNum) / (n2Idx - nIdx);
            const n3Idx = n2Idx + 1 < rows.length ? nextValidIdx[n2Idx] : -1;
            const n3Num = n3Idx >= 0 ? toFiniteNumber(rows[n3Idx][targetCol]) : null;
            const nextStep =
              n3Num !== null && n3Idx - n2Idx > 0 ? (n3Num - n2Num) / (n3Idx - n2Idx) : step;
            const steadySequence =
              Math.abs(step) > 0 && Math.abs(step - nextStep) <= Math.max(1e-6, Math.abs(step) * 0.25);

            if (steadySequence) {
              let cand = formatNumericFit(nNum - step * (nIdx - idx), isIntCol, observedDecimals);
              if (allNonNegative && cand < 0) cand = 0;
              newValue = cand;
              reason = `Extended pattern (${step >= 0 ? '+' : ''}${formatNumericFit(step, isIntCol, observedDecimals)}/row before ${nNum})`;
              isEstimated = true;
            } else {
              newValue = nNum;
              reason = `Carried backward from row ${nIdx + 1} (${nNum})`;
              isEstimated = true;
            }
          } else {
            newValue = nNum;
            reason = `Carried backward from row ${nIdx + 1} (${nNum})`;
            isEstimated = true;
          }
        } else if (colMedian !== null) {
          newValue = colMedian;
          reason = `Column median estimate (${colMedian})`;
          isEstimated = true;
        }
      }

      if (newValue === null && colMeta.isDate) {
        const pDay = pIdx >= 0 ? parseIsoDayNumber(rows[pIdx][targetCol]) : null;
        const nDay = nIdx >= 0 ? parseIsoDayNumber(rows[nIdx][targetCol]) : null;

        if (pDay !== null && nDay !== null) {
          const ratio = (idx - pIdx) / (nIdx - pIdx);
          const fitDay = Math.round(pDay + (nDay - pDay) * ratio);
          newValue = formatDayNumberToIso(fitDay);
          reason =
            pDay === nDay
              ? `Matched surrounding date (${newValue})`
              : `Interpolated date between ${formatDayNumberToIso(pDay)} & ${formatDayNumberToIso(nDay)}`;
          isEstimated = true;
        } else if (pDay !== null) {
          const p2Idx = pIdx > 0 ? prevValidIdx[pIdx] : -1;
          const p2Day = p2Idx >= 0 ? parseIsoDayNumber(rows[p2Idx][targetCol]) : null;
          const dayStep =
            p2Day !== null && pIdx - p2Idx > 0 ? Math.round((pDay - p2Day) / (pIdx - p2Idx)) : 0;
          if (dayStep > 0 && dayStep <= 366) {
            newValue = formatDayNumberToIso(pDay + dayStep * (idx - pIdx));
            reason = `Extended +${dayStep}d cadence from ${formatDayNumberToIso(pDay)}`;
            isEstimated = true;
          } else {
            newValue = formatDayNumberToIso(pDay);
            reason = `Copied date from row ${pIdx + 1}`;
            isEstimated = true;
          }
        } else if (nDay !== null) {
          const n2Idx = nIdx + 1 < rows.length ? nextValidIdx[nIdx] : -1;
          const n2Day = n2Idx >= 0 ? parseIsoDayNumber(rows[n2Idx][targetCol]) : null;
          const dayStep =
            n2Day !== null && n2Idx - nIdx > 0 ? Math.round((n2Day - nDay) / (n2Idx - nIdx)) : 0;
          if (dayStep > 0 && dayStep <= 366) {
            newValue = formatDayNumberToIso(nDay - dayStep * (nIdx - idx));
            reason = `Extended +${dayStep}d cadence before ${formatDayNumberToIso(nDay)}`;
            isEstimated = true;
          } else {
            newValue = formatDayNumberToIso(nDay);
            reason = `Copied date from row ${nIdx + 1}`;
            isEstimated = true;
          }
        }
      }

      if (newValue === null) {
        if (pRaw !== null && nRaw !== null && String(pRaw) === String(nRaw)) {
          newValue = pRaw;
          reason = `Matched rows before & after ("${pRaw}")`;
          isEstimated = true;
        } else if (strategy === 'smart' && colMode !== null) {
          newValue = colMode;
          reason = `Most common value ("${colMode}")`;
          isEstimated = true;
        } else if (pRaw !== null) {
          newValue = pRaw;
          reason = `Carried forward from row ${pIdx + 1}`;
          isEstimated = true;
        } else if (nRaw !== null) {
          newValue = nRaw;
          reason = `Copied from row ${nIdx + 1} below`;
          isEstimated = true;
        } else if (colMode !== null) {
          newValue = colMode;
          reason = `Most common value ("${colMode}")`;
          isEstimated = true;
        }
      }
    }

    if (newValue !== null) {
      patches.push({
        rowIndex: idx,
        rowNumber: idx + 1,
        beforeRaw: row[targetCol],
        newValue,
        reason,
        isEstimated,
      });
    }
  }

  const filledCount = patches.length;
  const remainingMissingCount = Math.max(0, missingCount - filledCount);
  const estimatedCount = patches.filter((p) => p.isEstimated).length;
  const deterministicCount = filledCount - estimatedCount;
  const strategyLabel =
    strategy === 'smart_lookup'
      ? 'Peer Lookup Only (Deterministic)'
      : strategy === 'smart'
        ? 'Auto-Fit Estimate (Context + Before/After)'
        : strategy === 'interpolate'
          ? 'Linear Step Estimate'
          : strategy === 'ffill'
            ? 'Forward Fill (Row Above)'
            : strategy === 'bfill'
              ? 'Backward Fill (Row Below)'
              : strategy === 'mode'
                ? 'Most Common Value'
                : strategy === 'mean'
                  ? 'Column Average'
                  : strategy === 'median'
                    ? 'Column Median'
                    : strategy === 'zero'
                      ? '0'
                      : `"${customValue}"`;

  return {
    strategy,
    totalRows: rows.length,
    missingCount,
    filledCount,
    remainingMissingCount,
    deterministicCount,
    estimatedCount,
    hasEstimatedPatches: estimatedCount > 0,
    patches,
    summary:
      filledCount > 0
        ? `Filled ${filledCount} missing ${filledCount === 1 ? 'value' : 'values'} in "${targetCol}" using ${strategyLabel}.`
        : strategy === 'smart_lookup'
          ? `No strict peer-column matches found for "${targetCol}". Try Forward Fill, Custom Value, or Isolate Incomplete Rows.`
          : `No fillable missing values found in "${targetCol}".`,
  };
}

function rowVal(v: unknown): string | number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'bigint') return Number(v);
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v).trim();
  return s === '' ? null : s;
}
