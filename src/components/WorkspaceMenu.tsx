import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Bug,
  ChevronDown,
  ExternalLink,
  HardDrive,
  History,
  Loader2,
  Monitor,
  Moon,
  Settings,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { APP_CONFIG } from '../engine/appConfig.ts';
import type { ThemePreference } from '../utils/theme.ts';
import type { TrustTabId } from './TrustCenterModal.tsx';

interface WorkspaceMenuProps {
  savingWorkspace: boolean;
  snapshotsCount: number;
  themePreference: ThemePreference;
  onSetThemePreference: (pref: ThemePreference) => void;
  onOpenSnapshots: () => void;
  onOpenSettings: () => void;
  onOpenTrust: (tab: TrustTabId) => void;
}

/**
 * Unified single-row topbar dropdown consolidating workspace actions,
 * theme selection, privacy controls, documentation, changelog, and GitHub links.
 */
export function WorkspaceMenu({
  savingWorkspace,
  snapshotsCount,
  themePreference,
  onSetThemePreference,
  onOpenSnapshots,
  onOpenSettings,
  onOpenTrust,
}: WorkspaceMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [open]);

  const act = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`cursor-pointer h-9 px-3 rounded-lg border text-[12.5px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
          open
            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
            : 'border-[var(--border-strong)] bg-[var(--bg)] text-[var(--fg)] hover:border-[var(--accent)]'
        }`}
      >
        {savingWorkspace ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />
        ) : (
          <HardDrive className="w-3.5 h-3.5 text-[var(--muted)]" />
        )}
        <span>Workspace</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[var(--muted)] transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="menu"
          className="menu-pop origin-top-right absolute right-0 mt-2 w-64 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xl py-1.5 z-50 text-[13px]"
        >
          {/* Workspace Operations */}
          <div className="px-2 py-1 space-y-0.5">

            <button
              type="button"
              role="menuitem"
              onClick={() => act(onOpenSnapshots)}
              className="cursor-pointer w-full px-2.5 py-2 rounded-lg text-left text-[var(--fg)] hover:bg-[var(--surface-alt)] flex items-center justify-between gap-2"
            >
              <span className="flex items-center gap-2.5">
                <HardDrive className="w-3.5 h-3.5 text-[var(--muted)]" />
                <span>Local Save &amp; Snapshots</span>
              </span>
              {snapshotsCount > 0 && (
                <span className="font-mono text-[11px] text-[var(--muted)] tabular-nums">
                  {snapshotsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => act(onOpenSettings)}
              className="cursor-pointer w-full px-2.5 py-2 rounded-lg text-left text-[var(--fg)] hover:bg-[var(--surface-alt)] flex items-center gap-2.5"
            >
              <Settings className="w-3.5 h-3.5 text-[var(--muted)]" />
              <span>Settings &amp; SQL Dialect</span>
            </button>
          </div>

          <div className="my-1.5 border-t border-[var(--border)]" />

          {/* Theme Switcher */}
          <div className="px-3.5 py-1.5 space-y-1.5">
            <div className="text-[11px] font-medium text-[var(--muted)] uppercase tracking-wider">
              Appearance
            </div>
            <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-[var(--bg)] border border-[var(--border)]">
              {(
                [
                  { id: 'light', label: 'Light', Icon: Sun },
                  { id: 'dark', label: 'Dark', Icon: Moon },
                  { id: 'system', label: 'Auto', Icon: Monitor },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = themePreference === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onSetThemePreference(id)}
                    className={`cursor-pointer py-1.5 rounded-md text-[11.5px] font-medium inline-flex items-center justify-center gap-1 transition-colors ${
                      active
                        ? 'bg-[var(--surface)] text-[var(--accent-text)] border border-[var(--border)]'
                        : 'text-[var(--muted)] hover:text-[var(--fg)]'
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="my-1.5 border-t border-[var(--border)]" />

          {/* Transparency, Docs & Support */}
          <div className="px-2 py-1 space-y-0.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => act(() => onOpenTrust('privacy'))}
              className="cursor-pointer w-full px-2.5 py-2 rounded-lg text-left text-[var(--fg)] hover:bg-[var(--surface-alt)] flex items-center gap-2.5"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--muted)]" />
              <span>Privacy &amp; Verification</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => act(() => onOpenTrust('docs'))}
              className="cursor-pointer w-full px-2.5 py-2 rounded-lg text-left text-[var(--fg)] hover:bg-[var(--surface-alt)] flex items-center gap-2.5"
            >
              <BookOpen className="w-3.5 h-3.5 text-[var(--muted)]" />
              <span>Docs &amp; Architecture</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => act(() => onOpenTrust('changelog'))}
              className="cursor-pointer w-full px-2.5 py-2 rounded-lg text-left text-[var(--fg)] hover:bg-[var(--surface-alt)] flex items-center justify-between gap-2"
            >
              <span className="flex items-center gap-2.5">
                <History className="w-3.5 h-3.5 text-[var(--muted)]" />
                <span>Changelog</span>
              </span>
              <span className="font-mono text-[11px] text-[var(--muted)] tabular-nums">
                v{APP_CONFIG.version}
              </span>
            </button>
          </div>

          <div className="my-1.5 border-t border-[var(--border)]" />

          {/* Open-Source GitHub Links */}
          <div className="px-2 py-1 space-y-0.5">
            <a
              href={APP_CONFIG.repoUrl}
              target="_blank"
              rel="noopener noreferrer"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="w-full px-2.5 py-2 rounded-lg text-[var(--fg)] hover:bg-[var(--surface-alt)] flex items-center justify-between gap-2"
            >
              <span>GitHub (MIT Source)</span>
              <ExternalLink className="w-3 h-3 text-[var(--muted)]" />
            </a>

            <a
              href={APP_CONFIG.issuesUrl}
              target="_blank"
              rel="noopener noreferrer"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="w-full px-2.5 py-2 rounded-lg text-[var(--fg)] hover:bg-[var(--surface-alt)] flex items-center justify-between gap-2"
            >
              <span className="flex items-center gap-2">
                <Bug className="w-3.5 h-3.5 text-[var(--muted)]" />
                <span>Report Issue</span>
              </span>
              <ExternalLink className="w-3 h-3 text-[var(--muted)]" />
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
