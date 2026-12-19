import { Info, X } from 'lucide-react';

interface TabExplainerBannerProps {
  title: string;
  description: string;
  dismissed: boolean;
  onDismiss: () => void;
}

export function TabExplainerBanner({
  title,
  description,
  dismissed,
  onDismiss,
}: TabExplainerBannerProps) {
  if (dismissed) return null;

  return (
    <div
      role="note"
      className="flex items-start sm:items-center justify-between gap-3 px-3.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[12.5px] text-[var(--muted)]"
    >
      <div className="flex items-start sm:items-center gap-2 min-w-0">
        <Info className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0 mt-0.5 sm:mt-0" />
        <p className="leading-snug">
          <span className="font-semibold text-[var(--fg)] mr-1.5">{title}:</span>
          <span>{description}</span>
        </p>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label={`Dismiss ${title} description`}
        title="Hide this tip"
        className="cursor-pointer p-1 rounded-md text-[var(--muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-alt)] shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
