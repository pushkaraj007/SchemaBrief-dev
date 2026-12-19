import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BookmarkPlus,
  Check,
  Edit3,
  HardDrive,
  History,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatByteSize,
  type WorkspaceSnapshotMeta,
} from '../../engine/localWorkspaceStore.ts';

interface LocalSnapshotsPopoverProps {
  open: boolean;
  onClose: () => void;
  hasWorkspace: boolean;
  autoSaveBytes: number;
  lastSavedAt: number | null;
  saving: boolean;
  snapshots: WorkspaceSnapshotMeta[];
  onCreateSnapshot: (name: string) => Promise<void>;
  onRestoreSnapshot: (id: string) => Promise<void>;
  onRenameSnapshot: (id: string, nextName: string) => Promise<void>;
  onDeleteSnapshot: (id: string) => Promise<void>;
  onWipeAllLocalData: () => Promise<void>;
}

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 15) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(ts).toLocaleDateString();
}

export function LocalSnapshotsPopover({
  open,
  onClose,
  hasWorkspace,
  autoSaveBytes,
  lastSavedAt,
  saving,
  snapshots,
  onCreateSnapshot,
  onRestoreSnapshot,
  onRenameSnapshot,
  onDeleteSnapshot,
  onWipeAllLocalData,
}: LocalSnapshotsPopoverProps) {
  const [snapName, setSnapName] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [confirmWipe, setConfirmWipe] = useState(false);

  useEffect(() => {
    if (!open) {
      setConfirmWipe(false);
      setEditingId(null);
    }
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const totalSnapshotBytes = snapshots.reduce((sum, s) => sum + s.sizeBytes, 0);

  const handleSaveSnapshot = async () => {
    if (!hasWorkspace) return;
    const label = snapName.trim() || `Snapshot ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    setBusyId('create');
    try {
      await onCreateSnapshot(label);
      setSnapName('');
    } finally {
      setBusyId(null);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Local Storage and Workspace Snapshots"
    >
      <div
        className="modal-backdrop fixed inset-0 bg-black/45 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative z-10 w-full sm:max-w-lg max-h-[90dvh] flex flex-col rounded-t-2xl sm:rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] shadow-xl overflow-hidden sheet-up">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <HardDrive className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-[15px] font-semibold text-[var(--fg)] leading-tight">
                Local Workspace &amp; Snapshots
              </h3>
              <p className="text-[12px] text-[var(--muted)] truncate">
                Saved privately inside this browser&apos;s IndexedDB · 0 bytes uploaded
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close snapshots panel"
            className="cursor-pointer h-8 w-8 inline-flex items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-alt)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1 min-h-0">
          {/* Auto-Save Summary */}
          <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-[var(--fg)]">
                  {saving
                    ? 'Auto-saving workspace locally…'
                    : hasWorkspace
                      ? 'Active workspace auto-saved'
                      : 'No active workspace loaded'}
                </div>
                <div className="text-[11.5px] font-mono text-[var(--muted)] tabular-nums mt-0.5">
                  {lastSavedAt ? `Updated ${formatRelativeTime(lastSavedAt)} · ` : ''}
                  {formatByteSize(autoSaveBytes + totalSnapshotBytes)} total local storage
                </div>
              </div>
            </div>
            {saving && <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)] shrink-0" />}
          </div>

          {/* Create Named Snapshot */}
          <div className="space-y-2">
            <label className="text-[12px] font-semibold text-[var(--fg)] block">
              Save Named Snapshot
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={snapName}
                onChange={(e) => setSnapName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && hasWorkspace) void handleSaveSnapshot();
                }}
                disabled={!hasWorkspace}
                placeholder="e.g. Q1 Cleaned + Revenue Dashboard"
                className="flex-1 h-10 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[13px] text-[var(--fg)] placeholder:text-[var(--muted)] disabled:opacity-50"
              />
              <button
                type="button"
                disabled={!hasWorkspace || busyId === 'create'}
                onClick={() => void handleSaveSnapshot()}
                className="cursor-pointer h-10 px-3.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[12.5px] font-semibold hover:brightness-105 disabled:opacity-45 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                {busyId === 'create' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <BookmarkPlus className="w-3.5 h-3.5" />
                )}
                <span>Save</span>
              </button>
            </div>
          </div>

          {/* Saved Snapshots List */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold text-[var(--fg)] inline-flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-[var(--muted)]" />
                <span>Saved Snapshots ({snapshots.length})</span>
              </span>
            </div>

            {snapshots.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--bg)]/50 p-5 text-center text-[12.5px] text-[var(--muted)]">
                No named snapshots yet. Save a snapshot anytime to checkpoint your tables, cleaning edits, visuals, and SQL queries.
              </div>
            ) : (
              <div className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-xl overflow-hidden bg-[var(--bg)]">
                {snapshots.map((snap) => {
                  const isEditing = editingId === snap.id;
                  const isBusy = busyId === snap.id;
                  return (
                    <div key={snap.id} className="p-3 flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        {isEditing ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={editingName}
                              onChange={(e) => setEditingName(e.target.value)}
                              onKeyDown={async (e) => {
                                if (e.key === 'Enter' && editingName.trim()) {
                                  await onRenameSnapshot(snap.id, editingName.trim());
                                  setEditingId(null);
                                }
                              }}
                              autoFocus
                              className="flex-1 h-8 px-2 rounded border border-[var(--accent)] bg-[var(--surface)] text-[12.5px] text-[var(--fg)]"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                if (editingName.trim()) {
                                  await onRenameSnapshot(snap.id, editingName.trim());
                                }
                                setEditingId(null);
                              }}
                              aria-label="Save snapshot name"
                              className="cursor-pointer h-8 w-8 inline-flex items-center justify-center rounded bg-[var(--accent)] text-[var(--accent-fg)]"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="text-[13px] font-semibold text-[var(--fg)] truncate">
                            {snap.name}
                          </div>
                        )}
                        <div className="text-[11px] font-mono text-[var(--muted)] tabular-nums mt-0.5">
                          {snap.tableCount} tables · {snap.rowCount.toLocaleString()} rows ·{' '}
                          {formatByteSize(snap.sizeBytes)} · {formatRelativeTime(snap.updatedAt)}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            setBusyId(snap.id);
                            try {
                              await onRestoreSnapshot(snap.id);
                              onClose();
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="cursor-pointer h-8 px-2.5 rounded-md border border-[var(--border-strong)] bg-[var(--surface)] text-[12px] font-medium text-[var(--fg)] hover:border-[var(--accent)] hover:text-[var(--accent-text)] inline-flex items-center gap-1"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <RotateCcw className="w-3 h-3" />
                          )}
                          <span>Restore</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(snap.id);
                            setEditingName(snap.name);
                          }}
                          aria-label={`Rename ${snap.name}`}
                          className="cursor-pointer h-8 w-8 inline-flex items-center justify-center rounded-md text-[var(--muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-alt)]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            setBusyId(snap.id);
                            try {
                              await onDeleteSnapshot(snap.id);
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          aria-label={`Delete ${snap.name}`}
                          className="cursor-pointer h-8 w-8 inline-flex items-center justify-center rounded-md text-[var(--muted)] hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer: Clear Local Cache & Wipe All Data */}
        <div className="px-5 py-3.5 border-t border-[var(--border)] bg-[var(--surface-alt)]/50 flex flex-wrap items-center justify-between gap-3">
          {!confirmWipe ? (
            <>
              <span className="text-[11.5px] text-[var(--muted)]">
                Clearing browser cache removes all stored files &amp; snapshots.
              </span>
              <button
                type="button"
                onClick={() => setConfirmWipe(true)}
                className="cursor-pointer h-9 px-3 rounded-lg border border-rose-300 dark:border-rose-800/70 bg-rose-50/70 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-[12px] font-semibold hover:bg-rose-100 dark:hover:bg-rose-950/50 inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Local Cache</span>
              </button>
            </>
          ) : (
            <div className="w-full flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-rose-700 dark:text-rose-300">
                Wipe all uploaded files, edits, and snapshots from this browser?
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmWipe(false)}
                  className="cursor-pointer h-8 px-3 rounded-md border border-[var(--border-strong)] bg-[var(--surface)] text-[12px] font-medium text-[var(--fg)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busyId === 'wipe'}
                  onClick={async () => {
                    setBusyId('wipe');
                    try {
                      await onWipeAllLocalData();
                      setConfirmWipe(false);
                      onClose();
                    } finally {
                      setBusyId(null);
                    }
                  }}
                  className="cursor-pointer h-8 px-3 rounded-md bg-rose-600 text-white text-[12px] font-semibold hover:brightness-105 inline-flex items-center gap-1.5"
                >
                  {busyId === 'wipe' && <Loader2 className="w-3 h-3 animate-spin" />}
                  <span>Confirm Wipe</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
