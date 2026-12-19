import type { AggOp, ChartKind, ParsedSchema, SqlDialect } from './types.ts';
import type {
  CleaningStepRecord,
  CrossFilterPredicate,
  GridFilterRule,
  JoinBlendKind,
  JoinDuplicateMode,
  JoinKeyPair,
  JoinMatchStrategy,
  VisualQuerySpec,
} from './workbenchEngine.ts';

/* ============================================================================
 * LOCAL-FIRST INDEXEDDB PERSISTENCE ENGINE (ZERO NETWORK / ZERO CONSOLE LEAKS)
 * Stores active auto-saved workspace + named local snapshots safely in browser
 * ============================================================================ */

export type StudioTabId = 'explore' | 'visuals' | 'diff' | 'mix' | 'sql';

export interface PersistedVisualCardSpec {
  id: string;
  chartKind: ChartKind;
  xColumn: string;
  yColumn: string;
  agg: AggOp;
  groupByColumn: string;
  sortBy: 'value-desc' | 'value-asc' | 'label-asc';
  /** 0 means "All groups", positive number means "Top N" */
  limit: number;
  title?: string;
  /** 12-column grid span: 4 (1/3), 6 (1/2), 8 (2/3), or 12 (full) */
  colSpan?: 4 | 6 | 8 | 12;
  /** Chart plot height in pixels (240 - 640) */
  heightPx?: number;
}

export interface PersistedGlobalFilter {
  id: string;
  column: string;
  value: string;
}

export interface PersistedTableVisualState {
  cards: PersistedVisualCardSpec[];
  globalFilters: PersistedGlobalFilter[];
  crossFilters: CrossFilterPredicate[];
  kpiMeasureCol: string;
}

export interface PersistedTableExploreState {
  mode: 'grid' | 'pivot' | 'audit';
  search: string;
  filters: GridFilterRule[];
  sortCol?: string;
  sortDir: 'ASC' | 'DESC';
  pageSize: number;
  pivotRowDim: string;
  pivotColDim: string;
  pivotValCol: string;
  pivotAgg: AggOp;
  pivotShowPct: boolean;
  sandboxUnlocked?: boolean;
  appliedSteps?: CleaningStepRecord[];
}

export interface PersistedDiffState {
  tableAName: string;
  tableBName: string;
  keyColA: string;
  keyColB: string;
  normalizeKey: boolean;
  statusFilter: 'discrepancies' | 'all' | 'added' | 'removed' | 'modified' | 'unchanged';
}

export interface PersistedMixState {
  subView: 'blend' | 'map';
  leftTable: string;
  rightTable: string;
  leftKey: string;
  rightKey: string;
  extraKeys: JoinKeyPair[];
  joinKind: JoinBlendKind;
  matchStrategy: JoinMatchStrategy;
  duplicateMode: JoinDuplicateMode;
  ifNotFound: string;
  normalizeKey: boolean;
  selectedLeftCols: string[];
  selectedRightCols: string[];
  saveTableName: string;
}

export interface SavedSqlSnippet {
  id: string;
  name: string;
  sql: string;
  dialect: SqlDialect;
  createdAt: number;
  updatedAt: number;
}

export interface SqlHistoryEntry {
  id: string;
  sql: string;
  dialect: SqlDialect;
  executedAt: number;
  elapsedMs: number;
  rowCount: number;
  status: 'ok' | 'error';
  errorMessage?: string;
}

export interface PersistedQueryLabState {
  sqlText: string;
  manualSqlOverride: boolean;
  spec: VisualQuerySpec;
  joinEnabled: boolean;
  resultView: 'table' | 'chart';
  leftRailTab: 'schema' | 'builder' | 'snippets';
  snippets: SavedSqlSnippet[];
  history: SqlHistoryEntry[];
}

export interface PersistedWorkspacePayload {
  version: 1;
  updatedAt: number;
  parsedSchema: ParsedSchema | null;
  tableCsvs: Record<string, string>;
  activeTable: string;
  activeTab: StudioTabId;
  dialect: SqlDialect;
  visualsByTable: Record<string, PersistedTableVisualState>;
  exploreByTable: Record<string, PersistedTableExploreState>;
  diffState: PersistedDiffState | null;
  mixState: PersistedMixState | null;
  queryLabState: PersistedQueryLabState | null;
}

export interface WorkspaceSnapshotRecord {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  tableCount: number;
  rowCount: number;
  sizeBytes: number;
  payload: PersistedWorkspacePayload;
}

export interface WorkspaceSnapshotMeta {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  tableCount: number;
  rowCount: number;
  sizeBytes: number;
}

const DB_NAME = 'schemabrief_local_v1';
const DB_VERSION = 1;
const STORE_ACTIVE = 'active_workspace';
const STORE_SNAPSHOTS = 'snapshots';
const ACTIVE_KEY = 'current';
const DISMISSED_TIPS_KEY = 'schemabrief-dismissed-tips-v1';

// In-memory fallback for environments where IndexedDB is unavailable (e.g., Node Vitest)
const memoryActive = new Map<string, PersistedWorkspacePayload>();
const memorySnapshots = new Map<string, WorkspaceSnapshotRecord>();

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openWorkspaceDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_ACTIVE)) {
        db.createObjectStore(STORE_ACTIVE);
      }
      if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
        db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Unable to open local workspace database.'));
  });
}

export function estimatePayloadBytes(payload: unknown): number {
  try {
    return new Blob([JSON.stringify(payload)]).size;
  } catch {
    try {
      return JSON.stringify(payload).length * 2;
    } catch {
      return 0;
    }
  }
}

export function formatByteSize(bytes: number): string {
  if (bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function saveActiveWorkspace(payload: PersistedWorkspacePayload): Promise<number> {
  const stamped: PersistedWorkspacePayload = {
    ...payload,
    version: 1,
    updatedAt: Date.now(),
  };
  const bytes = estimatePayloadBytes(stamped);

  if (!hasIndexedDb()) {
    memoryActive.set(ACTIVE_KEY, stamped);
    return bytes;
  }

  const db = await openWorkspaceDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_ACTIVE, 'readwrite');
      tx.objectStore(STORE_ACTIVE).put(stamped, ACTIVE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to auto-save workspace.'));
      tx.onabort = () => reject(tx.error ?? new Error('Auto-save transaction aborted.'));
    });
  } finally {
    db.close();
  }
  return bytes;
}

export async function loadActiveWorkspace(): Promise<PersistedWorkspacePayload | null> {
  if (!hasIndexedDb()) {
    return memoryActive.get(ACTIVE_KEY) ?? null;
  }

  const db = await openWorkspaceDb();
  try {
    return await new Promise<PersistedWorkspacePayload | null>((resolve, reject) => {
      const tx = db.transaction(STORE_ACTIVE, 'readonly');
      const req = tx.objectStore(STORE_ACTIVE).get(ACTIVE_KEY);
      req.onsuccess = () => {
        const val = req.result as PersistedWorkspacePayload | undefined;
        resolve(val && val.version === 1 ? val : null);
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to load saved workspace.'));
    });
  } finally {
    db.close();
  }
}

export async function clearActiveWorkspaceOnly(): Promise<void> {
  memoryActive.delete(ACTIVE_KEY);
  if (!hasIndexedDb()) return;
  const db = await openWorkspaceDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_ACTIVE, 'readwrite');
      tx.objectStore(STORE_ACTIVE).delete(ACTIVE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to clear active workspace.'));
    });
  } finally {
    db.close();
  }
}

export async function createNamedSnapshot(
  name: string,
  payload: PersistedWorkspacePayload,
): Promise<WorkspaceSnapshotMeta> {
  const cleanName = name.trim().slice(0, 80) || 'Untitled Snapshot';
  const now = Date.now();
  const tableCount = payload.parsedSchema?.tables.length ?? 0;
  const rowCount = (payload.parsedSchema?.tables || []).reduce(
    (sum, t) => sum + (t.rowCountHint ?? 0),
    0,
  );
  const record: WorkspaceSnapshotRecord = {
    id: `snap_${now}_${Math.random().toString(36).slice(2, 7)}`,
    name: cleanName,
    createdAt: now,
    updatedAt: now,
    tableCount,
    rowCount,
    sizeBytes: estimatePayloadBytes(payload),
    payload: { ...payload, version: 1, updatedAt: now },
  };

  if (!hasIndexedDb()) {
    memorySnapshots.set(record.id, record);
  } else {
    const db = await openWorkspaceDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
        tx.objectStore(STORE_SNAPSHOTS).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed to save snapshot.'));
      });
    } finally {
      db.close();
    }
  }

  return {
    id: record.id,
    name: record.name,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    tableCount: record.tableCount,
    rowCount: record.rowCount,
    sizeBytes: record.sizeBytes,
  };
}

export async function listNamedSnapshots(): Promise<WorkspaceSnapshotMeta[]> {
  if (!hasIndexedDb()) {
    return Array.from(memorySnapshots.values())
      .map((s) => ({
        id: s.id,
        name: s.name,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt,
        tableCount: s.tableCount,
        rowCount: s.rowCount,
        sizeBytes: s.sizeBytes,
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  const db = await openWorkspaceDb();
  try {
    return await new Promise<WorkspaceSnapshotMeta[]>((resolve, reject) => {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
      const req = tx.objectStore(STORE_SNAPSHOTS).getAll();
      req.onsuccess = () => {
        const all = (req.result as WorkspaceSnapshotRecord[] | undefined) || [];
        resolve(
          all
            .map((s) => ({
              id: s.id,
              name: s.name,
              createdAt: s.createdAt,
              updatedAt: s.updatedAt,
              tableCount: s.tableCount,
              rowCount: s.rowCount,
              sizeBytes: s.sizeBytes,
            }))
            .sort((a, b) => b.updatedAt - a.updatedAt),
        );
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to list snapshots.'));
    });
  } finally {
    db.close();
  }
}

export async function loadNamedSnapshot(id: string): Promise<WorkspaceSnapshotRecord | null> {
  if (!hasIndexedDb()) {
    return memorySnapshots.get(id) ?? null;
  }

  const db = await openWorkspaceDb();
  try {
    return await new Promise<WorkspaceSnapshotRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
      const req = tx.objectStore(STORE_SNAPSHOTS).get(id);
      req.onsuccess = () => resolve((req.result as WorkspaceSnapshotRecord | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('Failed to load snapshot.'));
    });
  } finally {
    db.close();
  }
}

export async function renameNamedSnapshot(id: string, nextName: string): Promise<void> {
  const cleanName = nextName.trim().slice(0, 80);
  if (!cleanName) return;

  const existing = await loadNamedSnapshot(id);
  if (!existing) return;
  const updated: WorkspaceSnapshotRecord = {
    ...existing,
    name: cleanName,
    updatedAt: Date.now(),
  };

  if (!hasIndexedDb()) {
    memorySnapshots.set(id, updated);
    return;
  }

  const db = await openWorkspaceDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
      tx.objectStore(STORE_SNAPSHOTS).put(updated);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to rename snapshot.'));
    });
  } finally {
    db.close();
  }
}

export async function deleteNamedSnapshot(id: string): Promise<void> {
  memorySnapshots.delete(id);
  if (!hasIndexedDb()) return;

  const db = await openWorkspaceDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
      tx.objectStore(STORE_SNAPSHOTS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to delete snapshot.'));
    });
  } finally {
    db.close();
  }
}

/**
 * Completely wipes all local SchemaBrief files, auto-saved workspaces, named snapshots,
 * and local preferences from the browser.
 */
export async function wipeAllLocalSchemaBriefData(): Promise<void> {
  memoryActive.clear();
  memorySnapshots.clear();

  if (typeof localStorage !== 'undefined') {
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('schemabrief-')) {
          toRemove.push(k);
        }
      }
      for (const k of toRemove) localStorage.removeItem(k);
    } catch {
      // Ignore storage access restrictions
    }
  }

  if (!hasIndexedDb()) return;

  try {
    const db = await openWorkspaceDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([STORE_ACTIVE, STORE_SNAPSHOTS], 'readwrite');
        tx.objectStore(STORE_ACTIVE).clear();
        tx.objectStore(STORE_SNAPSHOTS).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed to wipe local IndexedDB stores.'));
      });
    } finally {
      db.close();
    }
  } catch {
    // Fallback: attempt deleteDatabase directly
    try {
      await new Promise<void>((resolve) => {
        const del = indexedDB.deleteDatabase(DB_NAME);
        del.onsuccess = () => resolve();
        del.onerror = () => resolve();
        del.onblocked = () => resolve();
      });
    } catch {
      // Ignore
    }
  }
}

/* ---------- Dismissible Per-Tab Explainer Preferences (localStorage) ---------- */

export function loadDismissedTabTips(): Record<StudioTabId, boolean> {
  const defaults: Record<StudioTabId, boolean> = {
    explore: false,
    visuals: false,
    diff: false,
    mix: false,
    sql: false,
  };
  if (typeof localStorage === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(DISMISSED_TIPS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<Record<StudioTabId, boolean>>;
    return { ...defaults, ...parsed };
  } catch {
    return defaults;
  }
}

export function saveDismissedTabTips(tips: Record<StudioTabId, boolean>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(DISMISSED_TIPS_KEY, JSON.stringify(tips));
  } catch {
    // Ignore quota errors
  }
}
