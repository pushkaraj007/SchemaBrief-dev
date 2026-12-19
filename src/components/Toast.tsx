import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export interface ToastMessage {
  id: string;
  text: string;
  type: 'success' | 'error' | 'info';
}

interface ToastContextType {
  toast: (text: string, type?: 'success' | 'error' | 'info') => void;
}

const ToastContext = createContext<ToastContextType>({
  toast: () => {},
});

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const toast = useCallback((text: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => {
      const deduped = prev.filter((item) => item.text !== text);
      return [...deduped.slice(-2), { id, text, type }];
    });
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const ctxValue = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={ctxValue}>
      {children}
      <aside
        aria-live="polite"
        aria-label="Notifications"
        className="fixed bottom-20 md:bottom-5 right-4 sm:right-5 z-[60] flex flex-col gap-2 max-w-[420px] w-[calc(100vw-32px)] pointer-events-none"
      >
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} onDismiss={() => removeToast(t.id)} />
        ))}
      </aside>
    </ToastContext.Provider>
  );
}

function ToastItem({
  toast,
  onDismiss,
}: {
  toast: ToastMessage;
  onDismiss: () => void;
}) {
  useEffect(() => {
    const timer = window.setTimeout(onDismiss, 3400);
    return () => window.clearTimeout(timer);
  }, [onDismiss]);

  const Icon =
    toast.type === 'error'
      ? AlertCircle
      : toast.type === 'success'
        ? CheckCircle2
        : Info;

  const iconColor =
    toast.type === 'error'
      ? 'text-rose-600 dark:text-rose-400'
      : toast.type === 'success'
        ? 'text-emerald-600 dark:text-emerald-400'
        : 'text-[var(--accent-text)]';

  return (
    <div
      role="status"
      className="toast-in pointer-events-auto flex items-center justify-between gap-3 px-4 py-3 min-h-[44px] rounded-xl bg-[var(--surface)] text-[var(--fg)] border border-[var(--border-strong)] shadow-lg text-[13px] font-sans"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <Icon className={`w-4 h-4 shrink-0 ${iconColor}`} />
        <span className="truncate">{toast.text}</span>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="cursor-pointer text-[var(--muted)] hover:text-[var(--fg)] w-7 h-7 rounded-md hover:bg-[var(--surface-alt)] flex items-center justify-center shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
