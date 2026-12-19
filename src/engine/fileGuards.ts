/**
 * Pre-flight ingestion guards, format magic-byte sniffing, and safe export sanitizers.
 * Ensures large, malformed, or disguised files fail gracefully instead of crashing the browser tab.
 */

export const FILE_GUARD_LIMITS = {
  /** Soft warning threshold: file loads, but user is advised of memory usage. */
  softFileSizeBytes: 50 * 1024 * 1024,
  /** Hard guard threshold for direct browser-local load (suggests sampling or splitting). */
  hardFileSizeBytes: 250 * 1024 * 1024,
  /** Recommended safe maximum columns before horizontal grid virtualization degrades. */
  maxRecommendedColumns: 500,
  /** Default query execution timeout in milliseconds inside DuckDB-Wasm. */
  defaultQueryTimeoutMs: 30_000,
} as const;

export type SupportedFileKind =
  | 'csv'
  | 'tsv'
  | 'json'
  | 'excel'
  | 'parquet'
  | 'duckdb'
  | 'sqlite'
  | 'sql';

export type FileGuardSeverity = 'ok' | 'warn' | 'block';

export interface FileGuardResult {
  ok: boolean;
  severity: FileGuardSeverity;
  code:
    | 'OK'
    | 'EMPTY_FILE'
    | 'UNSUPPORTED_EXT'
    | 'LARGE_FILE_WARN'
    | 'FILE_TOO_LARGE'
    | 'CORRUPT_HEADER';
  detectedFormat: SupportedFileKind | null;
  message: string;
  suggestion?: string;
}

const EXTENSION_FORMAT_MAP: Record<string, SupportedFileKind> = {
  csv: 'csv',
  tsv: 'tsv',
  txt: 'csv',
  json: 'json',
  ndjson: 'json',
  jsonl: 'json',
  xlsx: 'excel',
  xls: 'excel',
  xlsm: 'excel',
  xlsb: 'excel',
  parquet: 'parquet',
  duckdb: 'duckdb',
  db: 'sqlite',
  sqlite: 'sqlite',
  sqlite3: 'sqlite',
  sql: 'sql',
  ddl: 'sql',
};

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function detectFileFormat(filename: string): SupportedFileKind | null {
  const parts = filename.trim().toLowerCase().split('.');
  if (parts.length < 2) return null;
  const ext = parts[parts.length - 1];
  return EXTENSION_FORMAT_MAP[ext] ?? null;
}

export function validateFileMetadata(
  name: string,
  sizeBytes: number,
  options?: { allowLargeOverride?: boolean },
): FileGuardResult {
  if (sizeBytes <= 0) {
    return {
      ok: false,
      severity: 'block',
      code: 'EMPTY_FILE',
      detectedFormat: detectFileFormat(name),
      message: `"${name}" is empty (0 bytes).`,
      suggestion: 'Export or save the file with at least one header row and try again.',
    };
  }

  const format = detectFileFormat(name);
  if (!format) {
    return {
      ok: false,
      severity: 'block',
      code: 'UNSUPPORTED_EXT',
      detectedFormat: null,
      message: `"${name}" has an unsupported file extension.`,
      suggestion: 'Supported formats: CSV, TSV, Excel (.xlsx/.xls), JSON, Parquet, DuckDB, SQLite, and SQL DDL.',
    };
  }

  if (sizeBytes > FILE_GUARD_LIMITS.hardFileSizeBytes && !options?.allowLargeOverride) {
    return {
      ok: false,
      severity: 'block',
      code: 'FILE_TOO_LARGE',
      detectedFormat: format,
      message: `"${name}" is ${formatByteSize(sizeBytes)}, exceeding the ${formatByteSize(FILE_GUARD_LIMITS.hardFileSizeBytes)} safe browser-RAM limit.`,
      suggestion: 'Split the file into smaller chunks or convert it to compressed Parquet before opening locally.',
    };
  }

  if (sizeBytes > FILE_GUARD_LIMITS.softFileSizeBytes) {
    return {
      ok: true,
      severity: 'warn',
      code: 'LARGE_FILE_WARN',
      detectedFormat: format,
      message: `"${name}" is ${formatByteSize(sizeBytes)}. Large files stay 100% local in browser RAM and may take several seconds to parse.`,
      suggestion: 'Close unused browser tabs if ingestion feels slow.',
    };
  }

  return {
    ok: true,
    severity: 'ok',
    code: 'OK',
    detectedFormat: format,
    message: 'File ready for local ingestion.',
  };
}

/**
 * Verifies binary format magic bytes to catch truncated, renamed, or corrupted files
 * before handing them to Excel/Parquet/SQLite parsers.
 */
export function validateMagicBytes(
  format: SupportedFileKind,
  headerBytes: Uint8Array,
  filename: string,
): FileGuardResult {
  if (headerBytes.length === 0) {
    return {
      ok: false,
      severity: 'block',
      code: 'EMPTY_FILE',
      detectedFormat: format,
      message: `"${filename}" could not be read or contains no data.`,
    };
  }

  if (format === 'parquet') {
    const ascii = String.fromCharCode(...headerBytes.slice(0, 4));
    if (ascii !== 'PAR1') {
      return {
        ok: false,
        severity: 'block',
        code: 'CORRUPT_HEADER',
        detectedFormat: format,
        message: `"${filename}" does not start with a valid Parquet signature (PAR1).`,
        suggestion: 'Re-export the Parquet file or check if it was accidentally renamed from CSV/JSON.',
      };
    }
  }

  if (format === 'sqlite') {
    const prefix = String.fromCharCode(...headerBytes.slice(0, 15));
    if (prefix !== 'SQLite format 3') {
      return {
        ok: false,
        severity: 'block',
        code: 'CORRUPT_HEADER',
        detectedFormat: format,
        message: `"${filename}" is not a valid SQLite 3 database header.`,
        suggestion: 'Verify the database is not corrupted or encrypted before opening.',
      };
    }
  }

  if (format === 'excel') {
    const lower = filename.toLowerCase();
    const isZip = headerBytes[0] === 0x50 && headerBytes[1] === 0x4b; // PK
    const isOle =
      headerBytes[0] === 0xd0 &&
      headerBytes[1] === 0xcf &&
      headerBytes[2] === 0x11 &&
      headerBytes[3] === 0xe0;
    if ((lower.endsWith('.xlsx') || lower.endsWith('.xlsm') || lower.endsWith('.xlsb')) && !isZip) {
      return {
        ok: false,
        severity: 'block',
        code: 'CORRUPT_HEADER',
        detectedFormat: format,
        message: `"${filename}" does not have a valid Office Open XML (ZIP) header.`,
        suggestion: 'It may be a tab-separated or HTML table saved with an .xlsx extension. Try renaming to .csv or re-saving in Excel.',
      };
    }
    if (lower.endsWith('.xls') && !isOle && !isZip) {
      // Allow text-based .xls fallback only with warning
      return {
        ok: true,
        severity: 'warn',
        code: 'CORRUPT_HEADER',
        detectedFormat: format,
        message: `"${filename}" is not a classic binary .xls workbook. SchemaBrief will attempt text/XML parsing.`,
      };
    }
  }

  return {
    ok: true,
    severity: 'ok',
    code: 'OK',
    detectedFormat: format,
    message: 'Header signature verified.',
  };
}

export async function validateIngestFile(file: File): Promise<FileGuardResult> {
  const metaCheck = validateFileMetadata(file.name, file.size);
  if (!metaCheck.ok || !metaCheck.detectedFormat) {
    return metaCheck;
  }
  const binaryFormats: SupportedFileKind[] = ['parquet', 'sqlite', 'excel'];
  if (!binaryFormats.includes(metaCheck.detectedFormat)) {
    return metaCheck;
  }
  try {
    const slice = await file.slice(0, 32).arrayBuffer();
    const magic = validateMagicBytes(metaCheck.detectedFormat, new Uint8Array(slice), file.name);
    if (!magic.ok) return magic;
    if (metaCheck.severity === 'warn') return metaCheck;
    return magic;
  } catch {
    return {
      ok: false,
      severity: 'block',
      code: 'CORRUPT_HEADER',
      detectedFormat: metaCheck.detectedFormat,
      message: `Unable to read "${file.name}". The file may be locked or removed.`,
    };
  }
}

/**
 * Neutralizes spreadsheet formula injection when exporting CSV or Excel cells.
 * Prefixing dangerous leading characters with a single quote keeps Excel/Sheets
 * from interpreting exported untrusted text as an executable formula.
 */
export function neutralizeSpreadsheetFormula(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  if (value.length === 0) return value;
  const first = value[0];
  if (first === '=' || first === '+' || first === '-' || first === '@' || first === '\t' || first === '\r') {
    // Allow genuine negative numbers like -42.5 or -100 to stay numeric in exports
    if (first === '-' && /^-\d+(\.\d+)?$/.test(value.trim())) return value;
    return `'${value}`;
  }
  return value;
}

/**
 * Sanitizes an arbitrary filename or sheet label into a safe SQL identifier.
 */
export function sanitizeSqlIdentifier(raw: string, fallback = 'table_1'): string {
  const cleaned = raw
    .replace(/\.[^.]+$/, '')
    .trim()
    .replace(/[^a-zA-Z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 63);
  if (!cleaned) return fallback;
  return /^[0-9]/.test(cleaned) ? `t_${cleaned}`.slice(0, 63) : cleaned;
}
