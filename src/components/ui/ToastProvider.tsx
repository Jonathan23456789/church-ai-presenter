import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastVariant = 'success' | 'info' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  message: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  pushToast: (message: string, variant?: ToastVariant) => void;
}

const ToastContext = createContext<ToastContextValue>({
  pushToast: () => {},
});

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());
  const prefersReduced = useReducedMotion();

  const dismiss = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, variant: ToastVariant = 'success') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => {
        if (prev.length >= 4) {
          const evicted = prev.slice(0, prev.length - 3);
          for (const old of evicted) {
            const oldTimer = timersRef.current.get(old.id);
            if (oldTimer !== undefined) {
              window.clearTimeout(oldTimer);
              timersRef.current.delete(old.id);
            }
          }
        }
        return [...prev.slice(-3), { id, message, variant }];
      });
      const timeoutId = window.setTimeout(() => dismiss(id), 3400);
      timersRef.current.set(id, timeoutId);
    },
    [dismiss]
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timerId) => window.clearTimeout(timerId));
      timers.clear();
    };
  }, []);

  const isAr =
    typeof document !== 'undefined' && document.documentElement.lang === 'ar';

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="fixed bottom-18 lg:bottom-4 end-4 z-[70] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
      >
        <AnimatePresence initial={false}>
          {toasts.map((toast) => {
            const Icon =
              toast.variant === 'error'
                ? AlertCircle
                : toast.variant === 'info'
                ? Info
                : CheckCircle2;
            const accentColor =
              toast.variant === 'error'
                ? 'text-[var(--semantic-danger)]'
                : toast.variant === 'warning'
                ? 'text-[var(--semantic-warning)]'
                : toast.variant === 'info'
                ? 'text-[var(--semantic-info)]'
                : 'text-[var(--accent-secondary)]';
            const borderStripe =
              toast.variant === 'error'
                ? 'border-s-[var(--semantic-danger)]'
                : toast.variant === 'warning'
                ? 'border-s-[var(--accent-orange)]'
                : toast.variant === 'info'
                ? 'border-s-[var(--accent-primary)]'
                : 'border-s-[var(--accent-turquoise)]';

            return (
              <motion.div
                key={toast.id}
                layout={!prefersReduced}
                initial={prefersReduced ? false : { opacity: 0, y: 12, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.97 }}
                transition={{ duration: prefersReduced ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
                className={`pointer-events-auto flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] border-s-[3px] ${borderStripe} shadow-[var(--shadow-modal)] text-xs text-[var(--text-primary)]`}
                role="status"
              >
                <Icon className={`w-4 h-4 shrink-0 ${accentColor}`} />
                <span className="flex-1 font-medium leading-snug">{toast.message}</span>
                <button
                  type="button"
                  onClick={() => dismiss(toast.id)}
                  aria-label={isAr ? 'إغلاق الإشعار' : 'Dismiss notification'}
                  className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
};

export function useToast() {
  return useContext(ToastContext);
}
