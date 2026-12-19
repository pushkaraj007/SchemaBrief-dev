import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, Loader2, Lock, Pencil, Plus, ShieldCheck, Trash2, Unlock, X } from 'lucide-react';
import type { ExactColumnProfile } from '../../engine/workbenchEngine.ts';
import { formatCellValue } from '../../engine/workbenchEngine.ts';

interface EditCellModalProps {
  open: boolean;
  tableName: string;
  rowNumber: number;
  column: ExactColumnProfile | null;
  initialValue: unknown;
  busy: boolean;
  readOnly?: boolean;
  onClose: () => void;
  onUnlockSandbox?: () => void;
  onDuplicateAndEdit?: () => Promise<void>;
  onSaveCell: (nextVal: string, setNull: boolean) => Promise<void>;
  onDeleteRow: () => Promise<void>;
}

export function EditCellModal({
  open,
  tableName,
  rowNumber,
  column,
  initialValue,
  busy,
  readOnly = false,
  onClose,
  onUnlockSandbox,
  onDuplicateAndEdit,
  onSaveCell,
  onDeleteRow,
}: EditCellModalProps) {
  const [draft, setDraft] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copiedVal, setCopiedVal] = useState(false);

  useEffect(() => {
    if (!open) return;
    setConfirmDelete(false);
    setCopiedVal(false);
    if (initialValue === null || initialValue === undefined) {
      setDraft('');
    } else if (column?.isDate) {
      const formatted = formatCellValue(initialValue, { isDate: true });
      setDraft(formatted === '—' ? '' : formatted.slice(0, 10));
    } else {
      setDraft(String(initialValue));
    }
  }, [open, initialValue, column?.name, column?.isDate, rowNumber]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, busy, onClose]);

  if (!open || !column || typeof document === 'undefined') return null;

  const displayRaw =
    initialValue === null || initialValue === undefined || initialValue === ''
      ? 'NULL'
      : column.isDate
        ? formatCellValue(initialValue, { isDate: true })
        : String(initialValue);

  const handleCopyCell = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(displayRaw).then(() => {
        setCopiedVal(true);
        window.setTimeout(() => setCopiedVal(false), 1400);
      });
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[105] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`${readOnly ? 'Inspect' : 'Edit'} ${column.displayLabel} cell`}
    >
      <div
        className="modal-backdrop fixed inset-0 bg-black/55 backdrop-blur-[1px]"
        onClick={() => !busy && onClose()}
        aria-hidden="true"
      />

      <div className="relative z-10 w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] shadow-xl sheet-up overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="h-8 w-8 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)] inline-flex items-center justify-center shrink-0">
              {readOnly ? <Lock className="w-4 h-4" /> : <Pencil className="w-4 h-4" />}
            </span>
            <div className="min-w-0">
              <h3 className="text-[15px] font-semibold text-[var(--fg)] truncate">
                {readOnly ? 'Cell Inspector (Source Locked)' : `Edit Cell · ${column.displayLabel}`}
              </h3>
              <p className="text-[12px] text-[var(--muted)] font-mono truncate">
                {tableName} · Row #{rowNumber} · {column.rawType.replace(/\(.+\)/, '')}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close cell dialog"
            className="cursor-pointer min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-alt)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {readOnly ? (
          <div className="p-5 space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[12px] text-[var(--muted)]">
                <span className="font-medium">{column.displayLabel}</span>
                <button
                  type="button"
                  onClick={handleCopyCell}
                  className="cursor-pointer inline-flex items-center gap-1 text-[var(--accent-text)] hover:underline"
                >
                  <Copy className="w-3 h-3" />
                  <span>{copiedVal ? 'Copied' : 'Copy value'}</span>
                </button>
              </div>
              <div className="p-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] font-mono text-[13px] text-[var(--fg)] break-words max-h-40 overflow-y-auto">
                {displayRaw}
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-alt)]/55 p-3 flex items-start gap-2.5 text-[12px] text-[var(--muted)]">
              <ShieldCheck className="w-4 h-4 text-[var(--accent-text)] shrink-0 mt-0.5" />
              <span>
                Source rows are protected from accidental edits. To test changes or fix records, work on a duplicate copy or unlock Sandbox Edit Mode.
              </span>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2 border-t border-[var(--border)]">
              {onDuplicateAndEdit && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onDuplicateAndEdit()}
                  className="cursor-pointer min-h-[42px] px-3.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] text-[12.5px] font-medium text-[var(--fg)] hover:border-[var(--accent)] inline-flex items-center justify-center gap-1.5"
                >
                  {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Duplicate Working Copy</span>
                </button>
              )}
              {onUnlockSandbox && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onUnlockSandbox}
                  className="cursor-pointer min-h-[42px] px-4 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[12.5px] font-semibold hover:brightness-105 inline-flex items-center justify-center gap-1.5"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>Unlock Sandbox Edit</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void onSaveCell(draft, false);
            }}
            className="p-5 space-y-4"
          >
            <div className="space-y-1.5">
              <label className="text-[12px] font-medium text-[var(--muted)] block">
                Sandbox value (original baseline remains restorable)
              </label>
              <input
                type={column.isDate ? 'date' : column.isNumeric ? 'number' : 'text'}
                step={column.isNumeric ? 'any' : undefined}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                autoFocus
                placeholder={column.isDate ? 'YYYY-MM-DD' : 'Enter value…'}
                className="w-full min-h-[44px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[14px] font-mono text-[var(--fg)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              {!confirmDelete ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmDelete(true)}
                  className="cursor-pointer min-h-[40px] px-3 rounded-lg border border-rose-500/35 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-[12.5px] font-medium inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Row</span>
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onDeleteRow()}
                    className="cursor-pointer min-h-[40px] px-3 rounded-lg bg-rose-600 text-white text-[12.5px] font-semibold hover:brightness-105"
                  >
                    Confirm Delete Row #{rowNumber}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmDelete(false)}
                    className="cursor-pointer min-h-[40px] px-2.5 text-[12px] text-[var(--muted)] hover:text-[var(--fg)]"
                  >
                    Cancel
                  </button>
                </div>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={() => void onSaveCell('', true)}
                className="cursor-pointer min-h-[40px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[12.5px] font-medium text-[var(--muted)] hover:text-[var(--fg)]"
              >
                Set NULL
              </button>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--border)]">
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="cursor-pointer min-h-[42px] px-4 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] text-[13px] font-medium text-[var(--fg)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="cursor-pointer min-h-[42px] px-5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[13px] font-semibold hover:brightness-105 disabled:opacity-45 inline-flex items-center gap-1.5"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Save Change</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}

interface AddRowModalProps {
  open: boolean;
  tableName: string;
  columns: ExactColumnProfile[];
  busy: boolean;
  onClose: () => void;
  onAddRow: (values: Record<string, string | null>) => Promise<void>;
}

export function AddRowModal({
  open,
  tableName,
  columns,
  busy,
  onClose,
  onAddRow,
}: AddRowModalProps) {
  const [values, setValues] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    const init: Record<string, string> = {};
    for (const c of columns) init[c.name] = '';
    setValues(init);
  }, [open, columns]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, busy, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[105] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Add local row to ${tableName}`}
    >
      <div
        className="modal-backdrop fixed inset-0 bg-black/55 backdrop-blur-[1px]"
        onClick={() => !busy && onClose()}
        aria-hidden="true"
      />

      <div className="relative z-10 w-full h-[92dvh] sm:h-auto sm:max-w-xl sm:max-h-[88dvh] flex flex-col rounded-t-2xl sm:rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] shadow-xl sheet-up overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="h-8 w-8 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)] inline-flex items-center justify-center shrink-0">
              <Plus className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h3 className="text-[15px] font-semibold text-[var(--fg)] truncate">
                Add Row to {tableName}
              </h3>
              <p className="text-[12px] text-[var(--muted)] truncate">
                Leave fields blank for NULL · Saves locally with instant Undo
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close add row dialog"
            className="cursor-pointer min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-alt)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const out: Record<string, string | null> = {};
            for (const c of columns) {
              const v = (values[c.name] ?? '').trim();
              out[c.name] = v === '' ? null : v;
            }
            void onAddRow(out);
          }}
          className="flex flex-col flex-1 min-h-0"
        >
          <div className="p-4 sm:p-5 space-y-3 overflow-y-auto overscroll-contain flex-1 min-h-0">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {columns.map((c) => {
                const sampleHint = c.bins[0]?.filterValue || (c.isDate ? '2025-05-01' : '');
                return (
                  <div key={c.name} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11.5px]">
                      <label className="font-semibold text-[var(--fg)] truncate">
                        {c.displayLabel}
                      </label>
                      <span className="font-mono text-[var(--muted)] shrink-0">
                        {c.rawType.replace(/\(.+\)/, '')}
                      </span>
                    </div>
                    <input
                      type={c.isDate ? 'date' : c.isNumeric ? 'number' : 'text'}
                      step={c.isNumeric ? 'any' : undefined}
                      value={values[c.name] ?? ''}
                      onChange={(e) =>
                        setValues((prev) => ({ ...prev, [c.name]: e.target.value }))
                      }
                      placeholder={sampleHint ? `e.g. ${sampleHint}` : 'NULL if blank'}
                      className="w-full min-h-[42px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] font-mono text-[12.5px] text-[var(--fg)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>
                );
              })}
            </div>
          </div>

          <div className="px-5 py-3.5 border-t border-[var(--border)] bg-[var(--surface-alt)]/50 flex items-center justify-end gap-2 shrink-0 pb-safe">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="cursor-pointer min-h-[42px] px-4 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] text-[13px] font-medium text-[var(--fg)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="cursor-pointer min-h-[42px] px-5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[13px] font-semibold hover:brightness-105 disabled:opacity-45 inline-flex items-center gap-1.5"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              <span>Add Row Locally</span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
