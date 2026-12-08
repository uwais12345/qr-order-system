import React, { useEffect } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  BellRing,
  CheckCircle2,
  ChefHat,
  Clock,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import type {
  CustomerOrderNotificationPayload,
  CustomerStatusTone,
} from '../../services/customerOrderTracking';

export const ORDER_NOTIFICATION_DURATION_MS = 3000;
const MAX_NOTIFICATION_QUEUE_LENGTH = 5;

export interface NotificationQueueState {
  active: CustomerOrderNotificationPayload | null;
  queue: CustomerOrderNotificationPayload[];
}

export function createNotificationQueueState(): NotificationQueueState {
  return { active: null, queue: [] };
}

export function enqueueOrderNotification(
  state: NotificationQueueState,
  incoming: CustomerOrderNotificationPayload
): NotificationQueueState {
  if (
    state.active?.dedupeKey === incoming.dedupeKey ||
    state.queue.some((item) => item.dedupeKey === incoming.dedupeKey)
  ) {
    return state;
  }

  if (!state.active) {
    return { active: incoming, queue: state.queue };
  }

  const trimmedQueue =
    state.queue.length >= MAX_NOTIFICATION_QUEUE_LENGTH
      ? state.queue.slice(state.queue.length - (MAX_NOTIFICATION_QUEUE_LENGTH - 1))
      : state.queue;

  return {
    active: state.active,
    queue: [...trimmedQueue, incoming],
  };
}

export function advanceOrderNotificationQueue(
  state: NotificationQueueState,
  targetId?: string
): NotificationQueueState {
  if (!state.active) return state;
  if (targetId && state.active.id !== targetId) {
    return {
      active: state.active,
      queue: state.queue.filter((item) => item.id !== targetId),
    };
  }
  const [nextActive = null, ...rest] = state.queue;
  return {
    active: nextActive,
    queue: rest,
  };
}

function getToneAccentClasses(tone: CustomerStatusTone): {
  iconBg: string;
  badge: string;
} {
  switch (tone) {
    case 'emerald':
      return {
        iconBg: 'bg-emerald-50 text-[#087F5B] ring-1 ring-emerald-200/80',
        badge: 'bg-emerald-50 text-[#087F5B] border-emerald-200',
      };
    case 'navy':
      return {
        iconBg: 'bg-slate-100 text-[#172B4D] ring-1 ring-slate-200',
        badge: 'bg-slate-100 text-[#172B4D] border-slate-200',
      };
    case 'amber':
      return {
        iconBg: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200/80',
        badge: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    case 'rose':
      return {
        iconBg: 'bg-red-50 text-red-600 ring-1 ring-red-200/80',
        badge: 'bg-red-50 text-red-700 border-red-200',
      };
    case 'slate':
    default:
      return {
        iconBg: 'bg-slate-100 text-slate-600 ring-1 ring-slate-200',
        badge: 'bg-slate-100 text-slate-700 border-slate-200',
      };
  }
}

function renderStatusIcon(backendStatus: string) {
  switch (backendStatus) {
    case 'READY':
      return <BellRing className="w-4 h-4" aria-hidden="true" />;
    case 'PREPARING':
      return <ChefHat className="w-4 h-4" aria-hidden="true" />;
    case 'SERVED':
    case 'ACCEPTED':
      return <CheckCircle2 className="w-4 h-4" aria-hidden="true" />;
    case 'CANCELLED':
    case 'REJECTED':
      return <XCircle className="w-4 h-4" aria-hidden="true" />;
    case 'PENDING':
      return <Sparkles className="w-4 h-4" aria-hidden="true" />;
    default:
      return <Clock className="w-4 h-4" aria-hidden="true" />;
  }
}

interface CustomerOrderNotificationBannerProps {
  notification: CustomerOrderNotificationPayload | null;
  queuedCount?: number;
  durationMs?: number;
  onDismiss: (id: string) => void;
  onSelectOrder?: (orderId: string) => void;
}

export const CustomerOrderNotificationBanner: React.FC<CustomerOrderNotificationBannerProps> = ({
  notification,
  queuedCount = 0,
  durationMs = ORDER_NOTIFICATION_DURATION_MS,
  onDismiss,
  onSelectOrder,
}) => {
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (!notification || durationMs <= 0) return;
    const timer = window.setTimeout(() => {
      onDismiss(notification.id);
    }, durationMs);
    return () => window.clearTimeout(timer);
  }, [durationMs, notification, onDismiss]);

  useEffect(() => {
    if (!notification) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onDismiss(notification.id);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [notification, onDismiss]);

  return (
    <div
      aria-live="polite"
      aria-atomic="true"
      className="fixed top-[max(10px,env(safe-area-inset-top))] inset-x-0 z-[125] px-3 sm:px-4 flex justify-center pointer-events-none"
    >
      <AnimatePresence mode="wait">
        {notification && (
          <motion.div
            key={notification.id}
            role="status"
            initial={
              reducedMotion ? { opacity: 0 } : { opacity: 0, y: -22, scale: 0.96 }
            }
            animate={
              reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }
            }
            exit={
              reducedMotion ? { opacity: 0 } : { opacity: 0, y: -16, scale: 0.96 }
            }
            transition={{
              duration: reducedMotion ? 0.08 : 0.24,
              ease: [0.16, 1, 0.3, 1],
            }}
            className="pointer-events-auto w-full max-w-[420px] rounded-[22px] border border-black/[0.08] bg-white/95 backdrop-blur-2xl shadow-[0_14px_38px_-10px_rgba(15,23,42,0.22)] px-3.5 py-3 flex items-start gap-3"
          >
            {(() => {
              const accent = getToneAccentClasses(notification.tone);
              return (
                <>
                  <span
                    className={`w-9 h-9 rounded-full shrink-0 flex items-center justify-center mt-0.5 ${accent.iconBg}`}
                  >
                    {renderStatusIcon(notification.backendStatus)}
                  </span>

                  <button
                    type="button"
                    onClick={() => {
                      onSelectOrder?.(notification.orderId);
                      onDismiss(notification.id);
                    }}
                    className="flex-1 min-w-0 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087F5B] rounded-lg"
                  >
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono text-[11px] font-bold text-[#172B4D]">
                        {notification.orderDisplayId}
                      </span>
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-wide ${accent.badge}`}
                      >
                        {notification.uiStatus}
                      </span>
                      {queuedCount > 0 && (
                        <span className="text-[10px] font-semibold text-slate-400 tabular-nums">
                          +{queuedCount} more
                        </span>
                      )}
                    </div>
                    <p className="font-display text-[13.5px] font-bold text-[#172B4D] leading-snug mt-0.5 truncate">
                      {notification.title}
                    </p>
                    <p className="text-[12px] text-slate-600 leading-snug line-clamp-2 mt-0.5">
                      {notification.description}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => onDismiss(notification.id)}
                    aria-label="Dismiss order notification"
                    className="w-8 h-8 rounded-full shrink-0 inline-flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 active:scale-95 transition-all cursor-pointer -mr-1 -mt-0.5"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </>
              );
            })()}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
