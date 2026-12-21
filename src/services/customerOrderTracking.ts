import {
  formatCustomerCancellationNotice,
  formatOrderDisplayId,
  getCustomerTrackingStepIndex,
} from '../domain/serveqrLogic';
import type { Order, OrderStatus, OrderStatusHistoryEntry, PaymentStatus } from '../domain/types';
import {
  mapBackendOrderStatusToUi,
  mapUiOrderStatusToBackend,
  type BackendOrderStatus,
} from './mappers';

export const CUSTOMER_PROGRESS_STAGES: ReadonlyArray<{
  backendStatus: BackendOrderStatus;
  uiStatus: OrderStatus;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    backendStatus: 'PENDING',
    uiStatus: 'Pending',
    label: 'Order Placed',
    shortLabel: 'Placed',
    description: 'Order received and queued for the kitchen',
  },
  {
    backendStatus: 'ACCEPTED',
    uiStatus: 'Accepted',
    label: 'Order Accepted',
    shortLabel: 'Accepted',
    description: 'Restaurant accepted your order',
  },
  {
    backendStatus: 'PREPARING',
    uiStatus: 'Preparing',
    label: 'Preparing',
    shortLabel: 'Preparing',
    description: 'Your food is being freshly prepared',
  },
  {
    backendStatus: 'READY',
    uiStatus: 'Ready',
    label: 'Ready',
    shortLabel: 'Ready',
    description: 'Your order is ready and plated',
  },
  {
    backendStatus: 'SERVED',
    uiStatus: 'Served',
    label: 'Served',
    shortLabel: 'Served',
    description: 'Delivered to your dining table',
  },
];

export const VALID_BACKEND_ORDER_STATUSES = new Set<string>([
  'AWAITING_PAYMENT',
  'PENDING',
  'ACCEPTED',
  'PREPARING',
  'READY',
  'SERVED',
  'REJECTED',
  'CANCELLED',
]);

export type CustomerStatusTone = 'emerald' | 'navy' | 'amber' | 'rose' | 'slate';

export interface CustomerOrderStatusPresentation {
  backendStatus: string;
  uiStatus: OrderStatus;
  headline: string;
  badgeLabel: string;
  description: string;
  tone: CustomerStatusTone;
  stepIndex: number;
  isTerminal: boolean;
  isCancelledOrRejected: boolean;
  isAwaitingPayment: boolean;
  isFailedPayment: boolean;
}

export interface CustomerOrderNotificationPayload {
  id: string;
  dedupeKey: string;
  orderId: string;
  orderDisplayId: string;
  backendStatus: string;
  uiStatus: OrderStatus;
  title: string;
  description: string;
  tone: CustomerStatusTone;
  timestamp: string;
}

export interface RealtimeOrderTrackingState {
  processedEventKeys: string[];
  lastTimestampByOrderEvent: Record<string, number>;
  lastKnownStatusByOrderId: Record<string, { uiStatus: OrderStatus; backendStatus: string; updatedAtMs: number }>;
}

const MAX_PROCESSED_EVENT_KEYS = 250;

export function createRealtimeTrackingState(): RealtimeOrderTrackingState {
  return {
    processedEventKeys: [],
    lastTimestampByOrderEvent: {},
    lastKnownStatusByOrderId: {},
  };
}

export function resolveBackendOrderStatus(order: Pick<Order, 'status' | 'backendStatus'>): string {
  const raw = order.backendStatus?.trim().toUpperCase();
  if (raw && VALID_BACKEND_ORDER_STATUSES.has(raw)) {
    return raw;
  }
  return mapUiOrderStatusToBackend(order.status);
}

export function isTerminalOrderStatus(order: Pick<Order, 'status' | 'backendStatus'>): boolean {
  const backendStatus = resolveBackendOrderStatus(order);
  return (
    backendStatus === 'SERVED' ||
    backendStatus === 'CANCELLED' ||
    backendStatus === 'REJECTED' ||
    order.status === 'Served' ||
    order.status === 'Completed' ||
    order.status === 'Cancelled'
  );
}

export function getCustomerOrderStatusPresentation(
  order: Pick<
    Order,
    'status' | 'backendStatus' | 'hasFailedPayment' | 'cancellationReason' | 'paymentStatus' | 'orderPaymentMethod'
  >
): CustomerOrderStatusPresentation {
  const backendStatus = resolveBackendOrderStatus(order);
  const stepIndex = getCustomerTrackingStepIndex(order.status);

  if (order.status === 'Awaiting Payment' || backendStatus === 'AWAITING_PAYMENT') {
    const failed = Boolean(order.hasFailedPayment);
    return {
      backendStatus: 'AWAITING_PAYMENT',
      uiStatus: 'Awaiting Payment',
      headline: failed ? 'Online payment was not completed' : 'Awaiting online payment',
      badgeLabel: failed ? 'Payment Failed' : 'Awaiting Payment',
      description: failed
        ? 'Your previous payment attempt did not succeed. Retry online payment to send this order to the kitchen.'
        : 'Your order has not entered the kitchen yet. Complete your online payment to start preparation.',
      tone: failed ? 'rose' : 'amber',
      stepIndex: -1,
      isTerminal: false,
      isCancelledOrRejected: false,
      isAwaitingPayment: true,
      isFailedPayment: failed,
    };
  }

  if (order.status === 'Cancelled' || backendStatus === 'CANCELLED' || backendStatus === 'REJECTED') {
    const isRejected = backendStatus === 'REJECTED';
    const notice = formatCustomerCancellationNotice(order);
    return {
      backendStatus: isRejected ? 'REJECTED' : 'CANCELLED',
      uiStatus: 'Cancelled',
      headline: isRejected ? 'Order declined by restaurant' : 'Order cancelled',
      badgeLabel: isRejected ? 'Declined' : 'Cancelled',
      description: notice.reasonText,
      tone: 'rose',
      stepIndex: -1,
      isTerminal: true,
      isCancelledOrRejected: true,
      isAwaitingPayment: false,
      isFailedPayment: false,
    };
  }

  switch (order.status) {
    case 'Accepted':
      return {
        backendStatus: 'ACCEPTED',
        uiStatus: 'Accepted',
        headline: 'Restaurant accepted your order',
        badgeLabel: 'Accepted',
        description: 'Confirmed by the kitchen team and queued for preparation.',
        tone: 'navy',
        stepIndex: 1,
        isTerminal: false,
        isCancelledOrRejected: false,
        isAwaitingPayment: false,
        isFailedPayment: false,
      };
    case 'Preparing':
      return {
        backendStatus: 'PREPARING',
        uiStatus: 'Preparing',
        headline: 'Your food is being prepared',
        badgeLabel: 'Preparing',
        description: 'Our chefs are freshly cooking your dishes.',
        tone: 'amber',
        stepIndex: 2,
        isTerminal: false,
        isCancelledOrRejected: false,
        isAwaitingPayment: false,
        isFailedPayment: false,
      };
    case 'Ready':
      return {
        backendStatus: 'READY',
        uiStatus: 'Ready',
        headline: 'Your order is ready',
        badgeLabel: 'Ready',
        description: 'Plated and ready for table service.',
        tone: 'emerald',
        stepIndex: 3,
        isTerminal: false,
        isCancelledOrRejected: false,
        isAwaitingPayment: false,
        isFailedPayment: false,
      };
    case 'Served':
    case 'Completed':
      return {
        backendStatus: 'SERVED',
        uiStatus: order.status,
        headline: order.status === 'Completed' ? 'Order completed' : 'Your order has been served',
        badgeLabel: order.status,
        description: 'Served to your dining table. Enjoy your meal!',
        tone: 'emerald',
        stepIndex: 4,
        isTerminal: true,
        isCancelledOrRejected: false,
        isAwaitingPayment: false,
        isFailedPayment: false,
      };
    case 'Pending':
    default:
      return {
        backendStatus: 'PENDING',
        uiStatus: 'Pending',
        headline: 'Order placed successfully',
        badgeLabel: 'Order Placed',
        description: 'Sent to the restaurant kitchen and awaiting confirmation.',
        tone: 'amber',
        stepIndex: Math.max(0, stepIndex),
        isTerminal: false,
        isCancelledOrRejected: false,
        isAwaitingPayment: false,
        isFailedPayment: false,
      };
  }
}

/**
 * Extracts real per-stage ISO timestamps from persisted `statusHistory` entries.
 * Returns null for stages that have not occurred or lack real timestamps (never invents timestamps).
 */
export function getOrderStageTimestamps(
  order: Pick<Order, 'status' | 'statusHistory' | 'createdAt'>
): Partial<Record<BackendOrderStatus, string>> {
  const result: Partial<Record<BackendOrderStatus, string>> = {};
  const history = Array.isArray(order.statusHistory) ? order.statusHistory : [];

  for (const entry of history) {
    const to = entry?.toStatus?.trim().toUpperCase() as BackendOrderStatus | undefined;
    if (!to || !VALID_BACKEND_ORDER_STATUSES.has(to)) continue;
    const ts = entry.createdAt?.trim();
    if (!ts || Number.isNaN(Date.parse(ts))) continue;
    if (!result[to]) {
      result[to] = ts;
    }
  }

  // Only populate PENDING fallback from real order creation time when order was placed immediately (not awaiting payment)
  if (!result.PENDING && order.status !== 'Awaiting Payment' && order.status !== 'Cancelled') {
    if (order.createdAt && !Number.isNaN(Date.parse(order.createdAt)) && history.length === 0) {
      result.PENDING = order.createdAt;
    }
  }

  return result;
}

export function formatTrackingTime(isoString: string | null | undefined): string | null {
  if (!isoString) return null;
  const ms = Date.parse(isoString);
  if (!Number.isFinite(ms)) return null;
  return new Intl.DateTimeFormat('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(ms));
}

export function formatOrderPlacedDateTime(isoString: string | null | undefined): string | null {
  if (!isoString) return null;
  const ms = Date.parse(isoString);
  if (!Number.isFinite(ms)) return null;
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(ms));
}

export function getOrderTypeLabel(order: Pick<Order, 'tableNumber'>): string {
  return order.tableNumber ? `Dine-In · Table ${order.tableNumber}` : 'Dine-In';
}

export function buildOrderStatusNotification(
  order: Pick<
    Order,
    'id' | 'orderNumber' | 'status' | 'backendStatus' | 'cancellationReason' | 'paymentStatus' | 'orderPaymentMethod'
  >,
  nextBackendStatus: string,
  timestamp: string,
  dedupeKey?: string
): CustomerOrderNotificationPayload | null {
  const normalizedBackend = nextBackendStatus.trim().toUpperCase();
  if (!VALID_BACKEND_ORDER_STATUSES.has(normalizedBackend)) return null;
  if (normalizedBackend === 'AWAITING_PAYMENT') return null;

  const uiStatus = mapBackendOrderStatusToUi(normalizedBackend);
  const presentation = getCustomerOrderStatusPresentation({
    status: uiStatus,
    backendStatus: normalizedBackend,
    cancellationReason: order.cancellationReason,
    paymentStatus: order.paymentStatus,
    orderPaymentMethod: order.orderPaymentMethod,
  });

  const orderDisplayId = formatOrderDisplayId(order);

  const shortTitleByBackend: Record<string, string> = {
    PENDING: 'Order placed successfully',
    ACCEPTED: 'Order accepted',
    PREPARING: 'Your food is being prepared',
    READY: 'Your order is ready',
    SERVED: 'Order served',
    REJECTED: 'Order declined',
    CANCELLED: 'Order cancelled',
  };

  return {
    id: `ord-notif-${order.id}-${normalizedBackend}-${Date.parse(timestamp) || Date.now()}`,
    dedupeKey: dedupeKey ?? `status:${order.id}:${normalizedBackend}:${timestamp}`,
    orderId: order.id,
    orderDisplayId,
    backendStatus: normalizedBackend,
    uiStatus,
    title: shortTitleByBackend[normalizedBackend] ?? presentation.headline,
    description: presentation.description,
    tone: presentation.tone,
    timestamp,
  };
}

function recordProcessedEventKey(state: RealtimeOrderTrackingState, key: string): string[] {
  const next = [...state.processedEventKeys, key];
  if (next.length > MAX_PROCESSED_EVENT_KEYS) {
    return next.slice(next.length - MAX_PROCESSED_EVENT_KEYS);
  }
  return next;
}

function isStatusTransitionAllowedChronologically(
  currentOrder: Pick<Order, 'status' | 'backendStatus'>,
  nextBackendStatus: string
): boolean {
  const currentBackend = resolveBackendOrderStatus(currentOrder);
  if (currentBackend === nextBackendStatus) return true;

  // Terminal states never regress to earlier kitchen stages
  if (currentBackend === 'SERVED' || currentBackend === 'CANCELLED' || currentBackend === 'REJECTED') {
    return false;
  }

  // Cancellations / rejections can transition from active pre-served stages
  if (nextBackendStatus === 'CANCELLED' || nextBackendStatus === 'REJECTED') {
    return true;
  }

  const nextUi = mapBackendOrderStatusToUi(nextBackendStatus);
  const currentIdx = getCustomerTrackingStepIndex(currentOrder.status);
  const nextIdx = getCustomerTrackingStepIndex(nextUi);

  // Moving from AWAITING_PAYMENT (-1) -> PENDING (0) is valid forward progress
  if (currentBackend === 'AWAITING_PAYMENT' && nextIdx >= 0) {
    return true;
  }

  return nextIdx >= currentIdx;
}

function appendHistoryEntry(
  existing: OrderStatusHistoryEntry[] | undefined,
  nextEntry: OrderStatusHistoryEntry
): OrderStatusHistoryEntry[] {
  const list = Array.isArray(existing) ? existing : [];
  const last = list[list.length - 1];
  if (
    last &&
    last.toStatus.toUpperCase() === nextEntry.toStatus.toUpperCase() &&
    last.createdAt === nextEntry.createdAt
  ) {
    return list;
  }
  return [...list, nextEntry];
}

function mapSummaryPaymentStatus(raw: string): PaymentStatus {
  const upper = raw.trim().toUpperCase();
  if (upper === 'PAID') return 'Paid';
  if (upper === 'PARTIALLY_PAID') return 'Partially Paid';
  if (upper === 'REFUNDED') return 'Refunded';
  return 'Pending';
}

export interface IncomingRealtimeEnvelope {
  eventId?: string;
  schemaVersion?: string;
  eventType: string;
  timestamp: string;
  resource?: {
    type?: string;
    id?: string;
    orderNumber?: string;
    restaurantId?: string;
    branchId?: string;
  };
  payload?: Record<string, unknown>;
}

export interface ProcessRealtimeEventResult {
  applied: boolean;
  reason?:
    | 'invalid_event'
    | 'unauthorized_restaurant'
    | 'unknown_order'
    | 'duplicate'
    | 'stale_timestamp'
    | 'invalid_status'
    | 'regression_blocked';
  orders: Order[];
  trackerState: RealtimeOrderTrackingState;
  notification: CustomerOrderNotificationPayload | null;
}

/**
 * Validates and applies an incoming Socket.IO order/payment/estimate envelope to the
 * customer's current session orders cleanly without duplicating, misrouting, or regressing state.
 */
export function processCustomerRealtimeOrderEvent(params: {
  orders: Order[];
  trackerState: RealtimeOrderTrackingState;
  event: IncomingRealtimeEnvelope | null | undefined;
  activeRestaurantId: string;
}): ProcessRealtimeEventResult {
  const { orders, trackerState, event, activeRestaurantId } = params;

  if (
    !event ||
    typeof event !== 'object' ||
    typeof event.eventType !== 'string' ||
    typeof event.timestamp !== 'string' ||
    !event.resource?.id ||
    !event.resource?.restaurantId
  ) {
    return {
      applied: false,
      reason: 'invalid_event',
      orders,
      trackerState,
      notification: null,
    };
  }

  const eventMs = Date.parse(event.timestamp);
  if (!Number.isFinite(eventMs)) {
    return {
      applied: false,
      reason: 'invalid_event',
      orders,
      trackerState,
      notification: null,
    };
  }

  // Enforce strict restaurant & guest-session order isolation on frontend as extra defense-in-depth
  if (event.resource.restaurantId !== activeRestaurantId) {
    return {
      applied: false,
      reason: 'unauthorized_restaurant',
      orders,
      trackerState,
      notification: null,
    };
  }

  const targetOrder = orders.find(
    (o) => o.id === event.resource!.id && o.restaurantId === activeRestaurantId
  );
  if (!targetOrder) {
    return {
      applied: false,
      reason: 'unknown_order',
      orders,
      trackerState,
      notification: null,
    };
  }

  const payload = (event.payload ?? {}) as Record<string, unknown>;
  const rawToStatus =
    event.eventType === 'order:status_updated'
      ? String(payload.toStatus ?? payload.status ?? '').trim().toUpperCase()
      : '';

  if (event.eventType === 'order:status_updated' && !VALID_BACKEND_ORDER_STATUSES.has(rawToStatus)) {
    return {
      applied: false,
      reason: 'invalid_status',
      orders,
      trackerState,
      notification: null,
    };
  }

  const dedupeKey =
    typeof event.eventId === 'string' && event.eventId.trim()
      ? event.eventId.trim()
      : `${event.eventType}:${targetOrder.id}:${rawToStatus || String(payload.status ?? '')}:${String(
          payload.estimatedPrepMinutes ?? ''
        )}:${event.timestamp}`;

  if (trackerState.processedEventKeys.includes(dedupeKey)) {
    return {
      applied: false,
      reason: 'duplicate',
      orders,
      trackerState,
      notification: null,
    };
  }

  const orderEventKey = `${targetOrder.id}:${event.eventType}`;
  const lastEventMs = trackerState.lastTimestampByOrderEvent[orderEventKey];
  if (lastEventMs !== undefined && eventMs < lastEventMs) {
    return {
      applied: false,
      reason: 'stale_timestamp',
      orders,
      trackerState,
      notification: null,
    };
  }

  if (event.eventType === 'order:status_updated') {
    if (!isStatusTransitionAllowedChronologically(targetOrder, rawToStatus)) {
      return {
        applied: false,
        reason: 'regression_blocked',
        orders,
        trackerState,
        notification: null,
      };
    }

    const currentBackend = resolveBackendOrderStatus(targetOrder);
    const nextUiStatus = mapBackendOrderStatusToUi(rawToStatus);
    const reasonText =
      typeof payload.reason === 'string' && payload.reason.trim() ? payload.reason.trim() : null;
    const estMinutes =
      typeof payload.estimatedPrepMinutes === 'number' &&
      Number.isFinite(payload.estimatedPrepMinutes)
        ? payload.estimatedPrepMinutes
        : targetOrder.estimatedPrepMinutes;
    const hasExplicitPrepEstimate =
      typeof payload.estimatedPrepMinutes === 'number' &&
      Number.isFinite(payload.estimatedPrepMinutes)
        ? true
        : targetOrder.hasExplicitPrepEstimate;

    const statusActuallyChanged =
      currentBackend !== rawToStatus || targetOrder.status !== nextUiStatus;

    const updatedOrder: Order = {
      ...targetOrder,
      status: nextUiStatus,
      backendStatus: rawToStatus,
      estimatedPrepMinutes: estMinutes,
      hasExplicitPrepEstimate,
      cancellationReason:
        (rawToStatus === 'CANCELLED' || rawToStatus === 'REJECTED') && reasonText
          ? reasonText
          : targetOrder.cancellationReason,
      statusHistory: appendHistoryEntry(targetOrder.statusHistory, {
        fromStatus:
          typeof payload.fromStatus === 'string' ? payload.fromStatus.toUpperCase() : currentBackend,
        toStatus: rawToStatus,
        reason: reasonText,
        createdAt: event.timestamp,
      }),
      updatedAt: event.timestamp,
    };

    const nextOrders = orders.map((o) => (o.id === targetOrder.id ? updatedOrder : o));
    const nextTrackerState: RealtimeOrderTrackingState = {
      processedEventKeys: recordProcessedEventKey(trackerState, dedupeKey),
      lastTimestampByOrderEvent: {
        ...trackerState.lastTimestampByOrderEvent,
        [orderEventKey]: eventMs,
      },
      lastKnownStatusByOrderId: {
        ...trackerState.lastKnownStatusByOrderId,
        [targetOrder.id]: {
          uiStatus: nextUiStatus,
          backendStatus: rawToStatus,
          updatedAtMs: eventMs,
        },
      },
    };

    const notification = statusActuallyChanged
      ? buildOrderStatusNotification(
          updatedOrder,
          rawToStatus,
          event.timestamp,
          `order-notif:${targetOrder.id}:${rawToStatus}:${event.timestamp}`
        )
      : null;

    return {
      applied: true,
      orders: nextOrders,
      trackerState: nextTrackerState,
      notification,
    };
  }

  if (event.eventType === 'order:estimate_updated') {
    const minutes = payload.estimatedPrepMinutes;
    if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes < 0) {
      return {
        applied: false,
        reason: 'invalid_event',
        orders,
        trackerState,
        notification: null,
      };
    }

    const nextOrders = orders.map((o) =>
      o.id === targetOrder.id
        ? {
            ...o,
            estimatedPrepMinutes: minutes,
            hasExplicitPrepEstimate: true,
            estimateUpdatedAt: event.timestamp,
            updatedAt: event.timestamp,
          }
        : o
    );

    return {
      applied: true,
      orders: nextOrders,
      trackerState: {
        ...trackerState,
        processedEventKeys: recordProcessedEventKey(trackerState, dedupeKey),
        lastTimestampByOrderEvent: {
          ...trackerState.lastTimestampByOrderEvent,
          [orderEventKey]: eventMs,
        },
      },
      notification: null,
    };
  }

  if (event.eventType === 'payment:updated') {
    const summary = payload.paymentSummary as
      | {
          paymentStatus?: string;
          paidAmount?: string;
          remainingBalance?: string;
          refundedAmount?: string;
          hasReconciliationExcess?: boolean;
        }
      | undefined;
    const rawPayStatus = String(payload.status ?? '').toUpperCase();

    const updatedOrder: Order = {
      ...targetOrder,
      ...(summary
        ? {
            paymentStatus: mapSummaryPaymentStatus(summary.paymentStatus ?? 'UNPAID'),
            paidAmount: Number(summary.paidAmount ?? targetOrder.paidAmount ?? 0),
            remainingBalance: Number(summary.remainingBalance ?? targetOrder.remainingBalance ?? 0),
            refundedAmount: Number(summary.refundedAmount ?? targetOrder.refundedAmount ?? 0),
            hasReconciliationExcess: Boolean(summary.hasReconciliationExcess),
            hasFailedPayment: false,
          }
        : rawPayStatus === 'FAILED'
          ? { hasFailedPayment: targetOrder.paymentStatus !== 'Paid' }
          : rawPayStatus === 'SUCCEEDED'
            ? { paymentStatus: 'Paid', hasFailedPayment: false }
            : rawPayStatus === 'REFUNDED'
              ? { paymentStatus: 'Refunded', hasFailedPayment: false }
              : {}),
      updatedAt: event.timestamp,
    };

    return {
      applied: true,
      orders: orders.map((o) => (o.id === targetOrder.id ? updatedOrder : o)),
      trackerState: {
        ...trackerState,
        processedEventKeys: recordProcessedEventKey(trackerState, dedupeKey),
        lastTimestampByOrderEvent: {
          ...trackerState.lastTimestampByOrderEvent,
          [orderEventKey]: eventMs,
        },
      },
      notification: null,
    };
  }

  return {
    applied: false,
    reason: 'invalid_event',
    orders,
    trackerState,
    notification: null,
  };
}

/**
 * Synchronizes tracker baseline state with an API snapshot (`initial` or `reconnect` sync).
 * When `notifyOnDiff` is false (default for initial load and reconnect), no popups are emitted.
 */
export function reconcileHydratedOrdersSnapshot(
  trackerState: RealtimeOrderTrackingState,
  orders: Order[],
  options: { notifyOnDiff?: boolean } = {}
): {
  trackerState: RealtimeOrderTrackingState;
  notifications: CustomerOrderNotificationPayload[];
} {
  const nextKnown = { ...trackerState.lastKnownStatusByOrderId };
  const notifications: CustomerOrderNotificationPayload[] = [];
  const notifyOnDiff = Boolean(options.notifyOnDiff);

  for (const order of orders) {
    const backendStatus = resolveBackendOrderStatus(order);
    const updatedMs = Date.parse(order.updatedAt) || Date.now();
    const prev = nextKnown[order.id];

    if (notifyOnDiff && prev && prev.backendStatus !== backendStatus) {
      const notif = buildOrderStatusNotification(
        order,
        backendStatus,
        order.updatedAt,
        `snapshot-diff:${order.id}:${backendStatus}:${order.updatedAt}`
      );
      if (notif) {
        notifications.push(notif);
      }
    }

    nextKnown[order.id] = {
      uiStatus: order.status,
      backendStatus,
      updatedAtMs: updatedMs,
    };
  }

  return {
    trackerState: {
      ...trackerState,
      lastKnownStatusByOrderId: nextKnown,
    },
    notifications,
  };
}
