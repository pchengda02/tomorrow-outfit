import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';

export type ToastTone = 'success' | 'error' | 'info';

interface ToastState {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastContextValue {
  showToast: (message: string, tone?: ToastTone, durationMs?: number) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timerRef = useRef<number | null>(null);
  const idRef = useRef(0);

  const showToast = useCallback(
    (message: string, tone: ToastTone = 'success', durationMs = 2600) => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      const nextId = ++idRef.current;
      setToast({ id: nextId, message, tone });
      timerRef.current = window.setTimeout(() => {
        setToast((cur) => (cur?.id === nextId ? null : cur));
      }, durationMs);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const value = useMemo(() => ({ showToast }), [showToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toast && (
        <div
          key={toast.id}
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed left-1/2 top-4 z-50 w-max max-w-[calc(100vw-2rem)] animate-toast-in safe-top"
        >
          <div
            className={`flex items-center gap-2 rounded-full border px-4 py-2.5 text-xs font-medium shadow-float backdrop-blur-xl dark:shadow-float-dark ${
              toast.tone === 'error'
                ? 'border-red-200/80 bg-red-600/95 text-white dark:border-red-400/30 dark:bg-red-600/95'
                : toast.tone === 'info'
                  ? 'border-cream-200 bg-ink-900/92 text-cream-50 dark:border-night-border dark:bg-night-elevated/95 dark:text-ink-50'
                  : 'border-mint-200/50 bg-ink-900/92 text-cream-50 dark:border-mint-500/30 dark:bg-night-elevated/95 dark:text-ink-50'
            }`}
          >
            {toast.tone === 'success' && (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-mint-300" />
            )}
            {toast.tone === 'error' && (
              <AlertCircle className="h-4 w-4 shrink-0 text-red-100" />
            )}
            {toast.tone === 'info' && (
              <Info className="h-4 w-4 shrink-0 text-warm-300" />
            )}
            <span className="leading-snug">{toast.message}</span>
          </div>
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast 必须在 ToastProvider 内部使用');
  }
  return ctx;
}
