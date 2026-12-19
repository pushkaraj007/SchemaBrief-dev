import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

export interface ActionDropdownItem {
  id: string;
  label: string;
  description?: string;
  icon?: ReactNode;
  badge?: string;
  active?: boolean;
  danger?: boolean;
  disabled?: boolean;
  dividerBefore?: boolean;
  onSelect: () => void;
}

interface ActionDropdownProps {
  label: string;
  icon?: ReactNode;
  badge?: string;
  items: ActionDropdownItem[];
  variant?: 'secondary' | 'primary';
  size?: 'sm' | 'md';
  align?: 'left' | 'right';
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
}

/**
 * Standardized toolbar dropdown used across studios to group related actions
 * with consistent height, keyboard support (Escape), and clear labels.
 */
export function ActionDropdown({
  label,
  icon,
  badge,
  items,
  variant = 'secondary',
  size = 'md',
  align = 'right',
  ariaLabel,
  disabled = false,
  className = '',
}: ActionDropdownProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const heightCls = size === 'sm' ? 'h-8 px-2.5 text-[12px]' : 'h-9 px-3 text-[12.5px]';
  const variantCls =
    variant === 'primary'
      ? 'bg-[var(--accent)] text-[var(--accent-fg)] border border-transparent hover:brightness-105'
      : open
        ? 'border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
        : 'border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--fg)] hover:border-[var(--accent)]';

  return (
    <div ref={rootRef} className={`relative inline-flex shrink-0 ${className}`}>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={ariaLabel || label}
        onClick={() => setOpen((v) => !v)}
        className={`cursor-pointer ${heightCls} rounded-lg font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-45 ${variantCls}`}
      >
        {icon && <span className="inline-flex items-center shrink-0">{icon}</span>}
        <span>{label}</span>
        {badge && (
          <span
            className={`font-mono text-[10.5px] tabular-nums leading-none px-1.5 py-0.5 rounded ${
              variant === 'primary'
                ? 'bg-black/15 text-[var(--accent-fg)]'
                : 'bg-[var(--surface-alt)] text-[var(--accent-text)]'
            }`}
          >
            {badge}
          </span>
        )}
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 opacity-75 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          role="menu"
          className={`menu-pop absolute top-full mt-1.5 ${
            align === 'left' ? 'left-0 origin-top-left' : 'right-0 origin-top-right'
          } min-w-[232px] max-w-[288px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] shadow-xl py-1.5 z-50`}
        >
          {items.map((item) => (
            <div key={item.id}>
              {item.dividerBefore && <div className="my-1 border-t border-[var(--border)]" />}
              <button
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  if (item.disabled) return;
                  setOpen(false);
                  item.onSelect();
                }}
                className={`cursor-pointer w-full px-3 py-2 text-left flex items-start gap-2.5 transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                  item.danger
                    ? 'text-rose-600 dark:text-rose-400 hover:bg-rose-500/10'
                    : item.active
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'text-[var(--fg)] hover:bg-[var(--surface-alt)]'
                }`}
              >
                {item.icon && (
                  <span className="mt-0.5 inline-flex items-center shrink-0 opacity-85">
                    {item.icon}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-medium truncate">{item.label}</span>
                    {item.badge && (
                      <span className="font-mono text-[10.5px] text-[var(--muted)] tabular-nums shrink-0">
                        {item.badge}
                      </span>
                    )}
                  </div>
                  {item.description && (
                    <div className="text-[11px] text-[var(--muted)] leading-snug mt-0.5">
                      {item.description}
                    </div>
                  )}
                </div>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
