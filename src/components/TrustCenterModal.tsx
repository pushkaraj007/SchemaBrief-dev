import { useEffect, useState } from 'react';
import {
  BookOpen,
  Bug,
  ExternalLink,
  FileText,
  History,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  isAnalyticsOptedOut,
  setAnalyticsOptOut,
} from '../engine/analyticsPreference.ts';
import { APP_CONFIG } from '../engine/appConfig.ts';

export type TrustTabId = 'privacy' | 'terms' | 'docs' | 'changelog' | 'support';

interface TrustCenterModalProps {
  open: boolean;
  initialTab: TrustTabId;
  onClose: () => void;
  onToast?: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const TRUST_TABS: Array<{ id: TrustTabId; label: string; icon: typeof ShieldCheck }> = [
  { id: 'privacy', label: 'Privacy', icon: ShieldCheck },
  { id: 'terms', label: 'Terms', icon: FileText },
  { id: 'docs', label: 'Docs', icon: BookOpen },
  { id: 'changelog', label: 'Changelog', icon: History },
  { id: 'support', label: 'Support', icon: Bug },
];

export function TrustCenterModal({
  open,
  initialTab,
  onClose,
  onToast,
}: TrustCenterModalProps) {
  const [tab, setTab] = useState<TrustTabId>(initialTab);
  const [optedOut, setOptedOut] = useState<boolean>(() => isAnalyticsOptedOut());

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, open]);

  useEffect(() => {
    if (!open) return;
    setOptedOut(isAnalyticsOptedOut());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleToggleOptOut = () => {
    const next = !optedOut;
    setAnalyticsOptOut(next);
    setOptedOut(next);
    onToast?.(
      next
        ? 'Analytics disabled. Reload to unload the tag completely.'
        : 'Anonymous route-view analytics enabled.',
      'info',
    );
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="SchemaBrief Trust, Docs & Transparency"
    >
      <div
        className="modal-backdrop fixed inset-0 bg-black/50 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="modal-pop relative z-10 w-full max-w-2xl max-h-[85vh] flex flex-col border border-[var(--border)] bg-[var(--surface)] rounded-xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between gap-3">
          <div>
            <h2 className="text-[16px] font-semibold text-[var(--fg)] tracking-tight">
              Transparency, Docs &amp; Governance
            </h2>
            <p className="text-[12px] text-[var(--muted)] font-mono tabular-nums mt-0.5">
              v{APP_CONFIG.version} · {APP_CONFIG.license} License · 100% browser-local execution
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="cursor-pointer h-8 w-8 rounded-lg inline-flex items-center justify-center text-[var(--muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-alt)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Bar */}
        <div className="px-5 border-b border-[var(--border)] flex items-center gap-5 overflow-x-auto no-scrollbar bg-[var(--bg)]">
          {TRUST_TABS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`cursor-pointer relative py-2.5 inline-flex items-center gap-1.5 text-[13px] whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'text-[var(--fg)] font-semibold'
                    : 'text-[var(--muted)] hover:text-[var(--fg)]'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-[var(--accent-text)]' : ''}`} />
                <span>{item.label}</span>
                {active && (
                  <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-[var(--accent)]" />
                )}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto sidebar-scroll space-y-5 text-[13.5px] leading-relaxed text-[var(--muted)]">
          {tab === 'privacy' && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <h3 className="text-[15px] font-semibold text-[var(--fg)]">
                  Zero-Upload Data Processing
                </h3>
                <p>
                  Every CSV, Excel, JSON, Parquet, SQLite, DuckDB, and SQL DDL file you open is
                  parsed and queried strictly inside your browser tab via DuckDB-Wasm. Auto-saved
                  workspaces and named snapshots reside only in local IndexedDB storage on this
                  device. SchemaBrief has no backend database, no user accounts, and no server-side
                  AI pipeline that receives your spreadsheets.
                </p>
              </div>

              <div className="border-t border-[var(--border)] pt-4 space-y-2">
                <h3 className="text-[14.5px] font-semibold text-[var(--fg)]">
                  Anonymous Route-View Analytics Disclosure
                </h3>
                <p>
                  By default, SchemaBrief loads a Google Tag Manager container (
                  <code className="font-mono text-[12px] text-[var(--fg)]">GTM-MCB2R32R</code>)
                  solely to count anonymous page-route visits (for example{' '}
                  <code className="font-mono text-[12px] text-[var(--fg)]">/clean-csv</code>). File
                  names, table schemas, row values, SQL queries, and exports are never transmitted.
                </p>
                <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border border-[var(--border)] bg-[var(--bg)] rounded-lg px-4 py-3">
                  <div>
                    <div className="text-[13px] font-medium text-[var(--fg)]">
                      Anonymous analytics {optedOut ? 'disabled' : 'enabled'}
                    </div>
                    <div className="text-[12px] text-[var(--muted)]">
                      Saved locally as{' '}
                      <code className="font-mono text-[11px]">schemabrief-analytics-opt-out</code>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleOptOut}
                    className={`cursor-pointer h-8 px-3 rounded-lg text-[12.5px] font-semibold border transition-colors ${
                      optedOut
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                        : 'border-[var(--border-strong)] bg-[var(--surface)] text-[var(--fg)] hover:border-[var(--accent)]'
                    }`}
                  >
                    {optedOut ? 'Enable Analytics' : 'Opt Out'}
                  </button>
                </div>
              </div>

              <div className="border-t border-[var(--border)] pt-4 flex flex-wrap items-center gap-4 text-[12.5px]">
                <a
                  href={APP_CONFIG.privacyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--accent-text)] hover:underline inline-flex items-center gap-1"
                >
                  <span>Full PRIVACY.md on GitHub</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
                <a
                  href={APP_CONFIG.securityUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--accent-text)] hover:underline inline-flex items-center gap-1"
                >
                  <span>SECURITY.md</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          )}

          {tab === 'terms' && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <h3 className="text-[15px] font-semibold text-[var(--fg)]">
                  MIT Open-Source License
                </h3>
                <p>
                  SchemaBrief is free, non-monetized open-source software released under the MIT
                  License. You may inspect, audit, self-host, modify, and use it for personal or
                  commercial work without fees or attribution gates.
                </p>
              </div>
              <div className="space-y-1.5 border-t border-[var(--border)] pt-4">
                <h3 className="text-[14.5px] font-semibold text-[var(--fg)]">
                  Warranty &amp; Local Responsibility
                </h3>
                <p>
                  The software is provided &ldquo;as is&rdquo;, without warranty of any kind. Always
                  keep backups of critical source files before overwriting exports, and verify
                  financial or compliance outputs independently. Because storage lives locally in
                  your browser, clearing site data permanently removes unsaved snapshots.
                </p>
              </div>
              <div className="border-t border-[var(--border)] pt-4">
                <a
                  href={APP_CONFIG.licenseUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[12.5px] text-[var(--accent-text)] hover:underline inline-flex items-center gap-1"
                >
                  <span>View MIT License on GitHub</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          )}

          {tab === 'docs' && (
            <div className="space-y-5">
              <div className="space-y-1.5">
                <h3 className="text-[15px] font-semibold text-[var(--fg)]">
                  Architecture &amp; Engineering Write-Ups
                </h3>
                <p>
                  Deep technical notes on how SchemaBrief executes DuckDB-Wasm locally, prevents
                  join fan-out mistakes, and maintains source-locked cleaning audit trails.
                </p>
              </div>

              <div className="divide-y divide-[var(--border)] border-t border-b border-[var(--border)]">
                {APP_CONFIG.writeUps.map((post) => (
                  <a
                    key={post.url}
                    href={post.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="py-3.5 block group"
                  >
                    <div className="text-[13.5px] font-semibold text-[var(--fg)] group-hover:text-[var(--accent-text)] inline-flex items-center gap-1.5">
                      <span>{post.title}</span>
                      <ExternalLink className="w-3.5 h-3.5 opacity-70" />
                    </div>
                    <p className="text-[12.5px] text-[var(--muted)] mt-1">{post.summary}</p>
                  </a>
                ))}
              </div>

              <div className="space-y-2 text-[12.5px]">
                <div className="font-semibold text-[var(--fg)]">File Guard Limits (Local RAM)</div>
                <ul className="space-y-1 list-disc list-inside">
                  <li>Soft memory warning above <span className="font-mono text-[var(--fg)]">50 MB</span></li>
                  <li>Direct load safety guard at <span className="font-mono text-[var(--fg)]">250 MB</span></li>
                  <li>Automatic query timeout &amp; worker recovery at <span className="font-mono text-[var(--fg)]">30s</span></li>
                  <li>Spreadsheet formula injection neutralized automatically on CSV/XLSX export</li>
                </ul>
              </div>
            </div>
          )}

          {tab === 'changelog' && (
            <div className="space-y-5">
              {APP_CONFIG.changelog.map((rel) => (
                <article
                  key={rel.version}
                  className="pb-5 border-b border-[var(--border)] last:border-b-0 last:pb-0 space-y-2"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-[14.5px] font-semibold text-[var(--fg)]">
                      v{rel.version} — {rel.title}
                    </h3>
                    <span className="font-mono text-[11.5px] text-[var(--muted)] tabular-nums">
                      {rel.date}
                    </span>
                  </div>
                  <ul className="space-y-1.5 list-disc list-inside text-[13px]">
                    {rel.items.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </article>
              ))}
              <a
                href={APP_CONFIG.changelogUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[12.5px] text-[var(--accent-text)] hover:underline inline-flex items-center gap-1"
              >
                <span>View full CHANGELOG.md on GitHub</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}

          {tab === 'support' && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <h3 className="text-[15px] font-semibold text-[var(--fg)]">
                  Community Support &amp; Issue Tracker
                </h3>
                <p>
                  SchemaBrief is maintained in the open. Report bugs with reproduction steps,
                  propose features, or inspect the source code directly on GitHub.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <a
                  href={APP_CONFIG.newBugUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="border border-[var(--border)] hover:border-[var(--accent)] bg-[var(--bg)] rounded-lg p-3.5 transition-colors space-y-1"
                >
                  <div className="text-[13.5px] font-semibold text-[var(--fg)] inline-flex items-center gap-1.5">
                    <span>Report a Bug</span>
                    <ExternalLink className="w-3.5 h-3.5 text-[var(--muted)]" />
                  </div>
                  <p className="text-[12px] text-[var(--muted)]">
                    Open a structured issue template on GitHub.
                  </p>
                </a>
                <a
                  href={APP_CONFIG.newFeatureUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="border border-[var(--border)] hover:border-[var(--accent)] bg-[var(--bg)] rounded-lg p-3.5 transition-colors space-y-1"
                >
                  <div className="text-[13.5px] font-semibold text-[var(--fg)] inline-flex items-center gap-1.5">
                    <span>Request a Feature</span>
                    <ExternalLink className="w-3.5 h-3.5 text-[var(--muted)]" />
                  </div>
                  <p className="text-[12px] text-[var(--muted)]">
                    Suggest improvements or new data formats.
                  </p>
                </a>
                <a
                  href={APP_CONFIG.repoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="border border-[var(--border)] hover:border-[var(--accent)] bg-[var(--bg)] rounded-lg p-3.5 transition-colors space-y-1"
                >
                  <div className="text-[13.5px] font-semibold text-[var(--fg)] inline-flex items-center gap-1.5">
                    <span>Inspect Source Code</span>
                    <ExternalLink className="w-3.5 h-3.5 text-[var(--muted)]" />
                  </div>
                  <p className="text-[12px] text-[var(--muted)]">
                    Verify zero-upload processing on GitHub.
                  </p>
                </a>
                <a
                  href={APP_CONFIG.creator.portfolioUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="border border-[var(--border)] hover:border-[var(--accent)] bg-[var(--bg)] rounded-lg p-3.5 transition-colors space-y-1"
                >
                  <div className="text-[13.5px] font-semibold text-[var(--fg)] inline-flex items-center gap-1.5">
                    <span>Maintainer: {APP_CONFIG.creator.name}</span>
                    <ExternalLink className="w-3.5 h-3.5 text-[var(--muted)]" />
                  </div>
                  <p className="text-[12px] text-[var(--muted)]">
                    Portfolio, writing, and contact links.
                  </p>
                </a>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
