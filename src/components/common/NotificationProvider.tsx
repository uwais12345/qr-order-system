import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export type NotificationType = 'error' | 'warning' | 'success' | 'info';

export interface NotificationOptions {
  type?: NotificationType;
  message: string;
  description?: string;
  durationMs?: number;
  dedupeKey?: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface ActiveNotification extends Required<Pick<NotificationOptions, 'type' | 'message'>> {
  id: string;
  description?: string;
  dedupeKey: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface NotificationContextValue {
  notify: (options: NotificationOptions) => string;
  dismiss: (id: string) => void;
  clearAll: () => void;
}

const DEFAULT_DURATION_MS: Record<NotificationType, number> = {
  error: 5000,
  warning: 4500,
  success: 3500,
  info: 4000,
};

const MAX_VISIBLE_NOTIFICATIONS = 3;
const DUPLICATE_COOLDOWN_MS = 2500;

const TECHNICAL_PATTERNS = [
  /prisma/i,
  /econnrefused/i,
  /enotfound/i,
  /etimedout/i,
  /stack:/i,
  /syntaxerror/i,
  /typeerror/i,
  /sql/i,
  /jwt/i,
];

export function normalizeNotificationMessage(
  rawMessage: string,
  fallback = 'Something went wrong. Please try again.'
): string {
  const trimmed = rawMessage.trim();
  if (!trimmed) return fallback;

  const lower = trimmed.toLowerCase();
  if (lower.includes('not-allowed') || lower.includes('permission denied')) {
    return 'Microphone permission denied. Allow microphone access in your browser settings.';
  }
  if (lower.includes('audio-capture') || lower.includes('microphone unavailable')) {
    return 'Microphone unavailable. Check your device and try again.';
  }
  if (lower.includes('network') || lower.includes('failed to fetch') || lower.includes('offline')) {
    return 'Network connection lost. Please check your connection.';
  }
  if (lower.includes('timeout') || lower.includes('timed out')) {
    return 'Request timed out. Please try again.';
  }
  if (lower.includes('502') || lower.includes('503') || lower.includes('server unavailable')) {
    return 'Service is temporarily unavailable. Please try again shortly.';
  }
  if (lower.includes('401') || lower.includes('session expired') || lower.includes('unauthorized')) {
    return 'Your session has expired. Please sign in again.';
  }
  if (TECHNICAL_PATTERNS.some((pattern) => pattern.test(trimmed)) || trimmed.length > 180) {
    return fallback;
  }
  return trimmed;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

export const useNotification = (): NotificationContextValue => {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    return {
      notify: () => '',
      dismiss: () => {},
      clearAll: () => {},
    };
  }
  return ctx;
};

interface NotificationProviderProps {
  children: React.ReactNode;
  enabled?: boolean;
}

export const NotificationProvider: React.FC<NotificationProviderProps> = ({
  children,
  enabled = true,
}) => {
  const [items, setItems] = useState<ActiveNotification[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());
  const recentKeysRef = useRef<Map<string, number>>(new Map());

  const dismiss = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clearAll = useCallback(() => {
    timersRef.current.forEach((timer) => window.clearTimeout(timer));
    timersRef.current.clear();
    setItems([]);
  }, []);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((timer) => window.clearTimeout(timer));
      timersRef.current.clear();
    };
  }, []);

  const notify = useCallback(
    (options: NotificationOptions): string => {
      if (!enabled) return '';
      const type: NotificationType = options.type ?? 'info';
      const message =
        type === 'error' || type === 'warning'
          ? normalizeNotificationMessage(options.message)
          : options.message.trim();
      if (!message) return '';

      const dedupeKey = options.dedupeKey ?? `${type}:${message.toLowerCase()}`;
      const now = Date.now();
      const lastShownAt = recentKeysRef.current.get(dedupeKey);
      if (lastShownAt && now - lastShownAt < DUPLICATE_COOLDOWN_MS) {
        return '';
      }
      recentKeysRef.current.set(dedupeKey, now);

      const id = `notif-${now}-${Math.random().toString(36).slice(2, 7)}`;
      const durationMs = options.durationMs ?? DEFAULT_DURATION_MS[type];

      setItems((prev) => {
        const filtered = prev.filter((item) => item.dedupeKey !== dedupeKey);
        const next: ActiveNotification[] = [
          ...filtered,
          {
            id,
            type,
            message,
            description: options.description?.trim() || undefined,
            dedupeKey,
            actionLabel: options.actionLabel,
            onAction: options.onAction,
          },
        ];
        return next.slice(-MAX_VISIBLE_NOTIFICATIONS);
      });

      if (durationMs > 0) {
        const timer = window.setTimeout(() => {
          dismiss(id);
        }, durationMs);
        timersRef.current.set(id, timer);
      }

      return id;
    },
    [dismiss, enabled]
  );

  const value = useMemo<NotificationContextValue>(
    () => ({ notify, dismiss, clearAll }),
    [notify, dismiss, clearAll]
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}
      {enabled && (
        <div
          aria-live="polite"
          aria-atomic="false"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[120] flex w-[calc(100vw-2rem)] max-w-md flex-col gap-2 pointer-events-none"
        >
          <AnimatePresence initial={false}>
            {items.map((item) => {
              const isAlert = item.type === 'error' || item.type === 'warning';
              return (
                <motion.div
                  key={item.id}
                  role={isAlert ? 'alert' : 'status'}
                  initial={{ opacity: 0, y: -12, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -8, scale: 0.97 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="pointer-events-auto flex items-start gap-3 rounded-2xl border border-slate-200/90 bg-white/95 px-4 py-3 text-sm text-slate-800 shadow-lg shadow-slate-900/10 backdrop-blur-xl"
                >
                  <span
                    className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                      isAlert
                        ? 'bg-amber-50 text-amber-600'
                        : item.type === 'success'
                          ? 'bg-emerald-50 text-emerald-600'
                          : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {isAlert ? (
                      <AlertTriangle className="h-3.5 w-3.5" />
                    ) : item.type === 'success' ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <Info className="h-3.5 w-3.5" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium leading-snug text-slate-900 break-words">
                      {item.message}
                    </p>
                    {item.description && (
                      <p className="mt-0.5 text-xs leading-relaxed text-slate-500 break-words">
                        {item.description}
                      </p>
                    )}
                    {item.actionLabel && item.onAction && (
                      <button
                        type="button"
                        onClick={() => {
                          item.onAction?.();
                          dismiss(item.id);
                        }}
                        className="mt-1.5 text-xs font-semibold text-[#087F5B] hover:underline cursor-pointer"
                      >
                        {item.actionLabel}
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => dismiss(item.id)}
                    aria-label="Dismiss notification"
                    className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}
    </NotificationContext.Provider>
  );
};
