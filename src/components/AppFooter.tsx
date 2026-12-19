import { APP_CONFIG } from '../engine/appConfig.ts';
import type { TrustTabId } from './TrustCenterModal.tsx';

interface AppFooterProps {
  compactMode: boolean;
  tableCount: number;
  activeTableName?: string;
  onOpenTrust: (tab: TrustTabId) => void;
}

/**
 * Restrained single-row editorial footer.
 * Shows trust/docs/OSS links on landing; collapses to a slim local status strip
 * inside active workspaces to maximize data canvas height.
 */
export function AppFooter({
  compactMode,
  tableCount,
  activeTableName,
  onOpenTrust,
}: AppFooterProps) {
  if (compactMode) {
    return (
      <footer className="shrink-0 border-t border-[var(--border)] bg-[var(--surface)] pb-16 md:pb-0">
        <div className="w-full px-4 sm:px-6 min-h-9 py-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11.5px] text-[var(--muted)]">
          <div className="flex items-center gap-2 min-w-0 font-mono tabular-nums">
            <span className="text-[var(--fg)] font-sans font-medium truncate">
              {activeTableName || 'Local workspace'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{tableCount} {tableCount === 1 ? 'table' : 'tables'}</span>
            <span aria-hidden="true">·</span>
            <span>0 bytes uploaded</span>
          </div>

          <div className="flex items-center gap-3.5 shrink-0">
            <button
              type="button"
              onClick={() => onOpenTrust('privacy')}
              className="cursor-pointer hover:text-[var(--fg)] transition-colors"
            >
              Privacy
            </button>
            <button
              type="button"
              onClick={() => onOpenTrust('docs')}
              className="cursor-pointer hover:text-[var(--fg)] transition-colors"
            >
              Docs
            </button>
            <button
              type="button"
              onClick={() => onOpenTrust('changelog')}
              className="cursor-pointer font-mono hover:text-[var(--fg)] transition-colors tabular-nums"
            >
              v{APP_CONFIG.version}
            </button>
            <a
              href={APP_CONFIG.issuesUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[var(--fg)] transition-colors"
            >
              Issues
            </a>
          </div>
        </div>
      </footer>
    );
  }

  return (
    <footer className="border-t border-[var(--border)] bg-[var(--surface)]">
      <div className="w-full px-4 sm:px-6 py-4 text-[12px] text-[var(--muted)]">
        {/* Single Balanced Row: Attribution + Open-Source Trust Links */}
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold text-[var(--fg)]">{APP_CONFIG.name}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">v{APP_CONFIG.version}</span>
            <span aria-hidden="true">·</span>
            <a
              href={APP_CONFIG.licenseUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[var(--fg)] transition-colors"
            >
              MIT License
            </a>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5">
              <span>Built by</span>
              <a
                href={APP_CONFIG.creator.portfolioUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[var(--fg)] hover:text-[var(--accent-text)] underline-offset-2 hover:underline transition-colors"
              >
                {APP_CONFIG.creator.name}
              </a>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <button
              type="button"
              onClick={() => onOpenTrust('privacy')}
              className="cursor-pointer hover:text-[var(--fg)] transition-colors whitespace-nowrap"
            >
              Privacy
            </button>
            <button
              type="button"
              onClick={() => onOpenTrust('terms')}
              className="cursor-pointer hover:text-[var(--fg)] transition-colors whitespace-nowrap"
            >
              Terms
            </button>
            <button
              type="button"
              onClick={() => onOpenTrust('docs')}
              className="cursor-pointer hover:text-[var(--fg)] transition-colors whitespace-nowrap"
            >
              Docs
            </button>
            <button
              type="button"
              onClick={() => onOpenTrust('changelog')}
              className="cursor-pointer hover:text-[var(--fg)] transition-colors whitespace-nowrap"
            >
              Changelog
            </button>
            <a
              href={APP_CONFIG.repoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[var(--fg)] transition-colors whitespace-nowrap"
            >
              GitHub
            </a>
            <a
              href={APP_CONFIG.issuesUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[var(--fg)] transition-colors whitespace-nowrap"
            >
              Report Issue
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
