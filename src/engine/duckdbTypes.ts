export interface DuckDbBundleInfo {
  mainModule: string;
  mainWorker: string | null;
  pthreadWorker?: string | null;
}

export interface DuckDbArrowRow {
  toJSON?: () => Record<string, unknown>;
  [key: string]: unknown;
}

export interface DuckDbArrowField {
  name: string;
  type?: { toString?: () => string; typeId?: number; unit?: number } | string;
  typeId?: number;
}

export interface DuckDbArrowTable {
  schema: {
    fields: DuckDbArrowField[];
  };
  toArray(): DuckDbArrowRow[];
}

export interface AsyncDuckDBConnection {
  query(sql: string): Promise<DuckDbArrowTable>;
  close(): Promise<void>;
}

export interface AsyncDuckDB {
  instantiate(mainModule: string, pthreadWorker?: string | null): Promise<void>;
  connect(): Promise<AsyncDuckDBConnection>;
  registerFileText(name: string, text: string): Promise<void>;
  registerFileBuffer(name: string, buffer: Uint8Array): Promise<void>;
  copyFileToBuffer?(name: string): Promise<Uint8Array>;
  dropFile?(name: string): Promise<void>;
  terminate(): Promise<void>;
}

export interface DuckDbLogger {
  log(entry: unknown): void;
}

export interface DuckDbModule {
  getJsDelivrBundles(): unknown;
  selectBundle(bundles: unknown): Promise<DuckDbBundleInfo>;
  ConsoleLogger: new (level: number) => DuckDbLogger;
  VoidLogger: new () => DuckDbLogger;
  LogLevel: {
    WARNING: number;
  };
  AsyncDuckDB: new (logger: DuckDbLogger, worker: Worker) => AsyncDuckDB;
}

const DUCKDB_ESM_URL = 'https://cdn.jsdelivr.net/npm/@duckdb/duckdb-wasm@1.33.1-dev57.0/+esm';

let duckDbModulePromise: Promise<DuckDbModule> | null = null;

export function loadDuckDbWasmModule(): Promise<DuckDbModule> {
  if (!duckDbModulePromise) {
    duckDbModulePromise = import(/* @vite-ignore */ DUCKDB_ESM_URL)
      .then((mod) => mod as unknown as DuckDbModule)
      .catch((err) => {
        duckDbModulePromise = null;
        throw err;
      });
  }
  return duckDbModulePromise;
}
