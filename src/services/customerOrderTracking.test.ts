import assert from 'node:assert/strict';
import test from 'node:test';
import type { Order } from '../domain/types';
import {
  CUSTOMER_PROGRESS_STAGES,
  buildOrderStatusNotification,
  createRealtimeTrackingState,
  getCustomerOrderStatusPresentation,
  getOrderStageTimestamps,
  getOrderTypeLabel,
  processCustomerRealtimeOrderEvent,
  reconcileHydratedOrdersSnapshot,
} from './customerOrderTracking';

function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: 'ord-1',
    orderNumber: 'Order 101',
    restaurantId: 'rst-1',
    restaurantName: 'Royal Spice Kitchen',
    branchId: 'br-1',
    tableId: 'tbl-1',
    tableNumber: 'T01',
    customerSessionId: 'gs-1',
    customerName: 'Aarav',
    items: [
      {
        id: 'oi-1',
        menuItemId: 'mi-1',
        name: 'Butter Chicken',
        basePrice: 360,
        unitPrice: 360,
        quantity: 2,
        isVeg: false,
        selectedCustomizations: [],
        specialInstructions: '',
      },
    ],
    subtotal: 720,
    discountAmount: 0,
    taxRatePercent: 5,
    taxAmount: 36,
    totalAmount: 756,
    status: 'Pending',
    backendStatus: 'PENDING',
    statusHistory: [
      {
        fromStatus: null,
        toStatus: 'PENDING',
        createdAt: '2026-12-08T10:00:00.000Z',
      },
    ],
    paymentStatus: 'Paid',
    orderPaymentMethod: 'Online Payment',
    estimatedPrepMinutes: 18,
    hasExplicitPrepEstimate: true,
    createdAt: '2026-12-08T10:00:00.000Z',
    updatedAt: '2026-12-08T10:00:00.000Z',
    ...overrides,
  };
}

test('supported statuses and progress stage mapping align with ServeQR backend states', () => {
  assert.equal(CUSTOMER_PROGRESS_STAGES.length, 5);
  assert.deepEqual(
    CUSTOMER_PROGRESS_STAGES.map((s) => s.backendStatus),
    ['PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'SERVED']
  );

  const preparing = getCustomerOrderStatusPresentation(
    makeOrder({ status: 'Preparing', backendStatus: 'PREPARING' })
  );
  assert.equal(preparing.stepIndex, 2);
  assert.equal(preparing.isTerminal, false);
  assert.equal(preparing.headline, 'Your food is being prepared');

  const ready = getCustomerOrderStatusPresentation(
    makeOrder({ status: 'Ready', backendStatus: 'READY' })
  );
  assert.equal(ready.stepIndex, 3);
  assert.equal(ready.headline, 'Your order is ready');

  const served = getCustomerOrderStatusPresentation(
    makeOrder({ status: 'Served', backendStatus: 'SERVED' })
  );
  assert.equal(served.stepIndex, 4);
  assert.equal(served.isTerminal, true);
  assert.equal(served.isCancelledOrRejected, false);
});

test('terminal states distinguish REJECTED, CANCELLED, AWAITING_PAYMENT, and failed payment cleanly', () => {
  const cancelled = getCustomerOrderStatusPresentation(
    makeOrder({
      status: 'Cancelled',
      backendStatus: 'CANCELLED',
      cancellationReason: 'Guest requested cancellation',
    })
  );
  assert.equal(cancelled.stepIndex, -1);
  assert.equal(cancelled.isTerminal, true);
  assert.equal(cancelled.isCancelledOrRejected, true);
  assert.equal(cancelled.badgeLabel, 'Cancelled');
  assert.equal(cancelled.headline, 'Order cancelled');

  const rejected = getCustomerOrderStatusPresentation(
    makeOrder({
      status: 'Cancelled',
      backendStatus: 'REJECTED',
      cancellationReason: 'Sold out today',
    })
  );
  assert.equal(rejected.stepIndex, -1);
  assert.equal(rejected.isTerminal, true);
  assert.equal(rejected.isCancelledOrRejected, true);
  assert.equal(rejected.badgeLabel, 'Declined');
  assert.equal(rejected.headline, 'Order declined by restaurant');

  const awaiting = getCustomerOrderStatusPresentation(
    makeOrder({
      status: 'Awaiting Payment',
      backendStatus: 'AWAITING_PAYMENT',
      paymentStatus: 'Pending',
      hasFailedPayment: false,
    })
  );
  assert.equal(awaiting.stepIndex, -1);
  assert.equal(awaiting.isAwaitingPayment, true);
  assert.equal(awaiting.isFailedPayment, false);

  const failedPay = getCustomerOrderStatusPresentation(
    makeOrder({
      status: 'Awaiting Payment',
      backendStatus: 'AWAITING_PAYMENT',
      paymentStatus: 'Pending',
      hasFailedPayment: true,
    })
  );
  assert.equal(failedPay.isAwaitingPayment, true);
  assert.equal(failedPay.isFailedPayment, true);
  assert.equal(failedPay.badgeLabel, 'Payment Failed');
});

test('getOrderStageTimestamps extracts only real persisted timestamps without inventing future steps', () => {
  const order = makeOrder({
    status: 'Preparing',
    backendStatus: 'PREPARING',
    statusHistory: [
      { fromStatus: null, toStatus: 'PENDING', createdAt: '2026-12-08T10:00:00.000Z' },
      { fromStatus: 'PENDING', toStatus: 'ACCEPTED', createdAt: '2026-12-08T10:02:00.000Z' },
      { fromStatus: 'ACCEPTED', toStatus: 'PREPARING', createdAt: '2026-12-08T10:05:00.000Z' },
    ],
  });

  const ts = getOrderStageTimestamps(order);
  assert.equal(ts.PENDING, '2026-12-08T10:00:00.000Z');
  assert.equal(ts.ACCEPTED, '2026-12-08T10:02:00.000Z');
  assert.equal(ts.PREPARING, '2026-12-08T10:05:00.000Z');
  assert.equal(ts.READY, undefined);
  assert.equal(ts.SERVED, undefined);
});

test('getOrderTypeLabel identifies table-bound QR orders strictly as Dine-In', () => {
  assert.equal(getOrderTypeLabel(makeOrder({ tableNumber: 'T04' })), 'Dine-In · Table T04');
});

test('processCustomerRealtimeOrderEvent updates matching order, isolates others, and emits notification', () => {
  const order1 = makeOrder({ id: 'ord-1', orderNumber: 'Order 101', status: 'Pending', backendStatus: 'PENDING' });
  const order2 = makeOrder({ id: 'ord-2', orderNumber: 'Order 102', status: 'Accepted', backendStatus: 'ACCEPTED' });
  let tracker = createRealtimeTrackingState();

  const res = processCustomerRealtimeOrderEvent({
    orders: [order1, order2],
    trackerState: tracker,
    activeRestaurantId: 'rst-1',
    event: {
      eventType: 'order:status_updated',
      timestamp: '2026-12-08T10:03:00.000Z',
      resource: { id: 'ord-1', restaurantId: 'rst-1', branchId: 'br-1', orderNumber: 'Order 101' },
      payload: {
        fromStatus: 'PENDING',
        toStatus: 'PREPARING',
        estimatedPrepMinutes: 14,
      },
    },
  });

  assert.equal(res.applied, true);
  assert.equal(res.orders[0].status, 'Preparing');
  assert.equal(res.orders[0].backendStatus, 'PREPARING');
  assert.equal(res.orders[0].estimatedPrepMinutes, 14);
  assert.equal(res.orders[0].statusHistory?.at(-1)?.toStatus, 'PREPARING');
  // Order 2 remains untouched and reference-equal
  assert.equal(res.orders[1], order2);
  assert.equal(res.orders[1].status, 'Accepted');

  assert.ok(res.notification);
  assert.equal(res.notification.orderId, 'ord-1');
  assert.equal(res.notification.orderDisplayId, 'Order 101');
  assert.equal(res.notification.title, 'Your food is being prepared');
});

test('processCustomerRealtimeOrderEvent blocks duplicates, unchanged status, invalid status, out-of-order timestamps, regressions, and foreign orders', () => {
  const order1 = makeOrder({ id: 'ord-1', status: 'Preparing', backendStatus: 'PREPARING' });
  let tracker = createRealtimeTrackingState();

  // First valid event -> PREPARING (same status, new timestamp -> no notification)
  const unchanged = processCustomerRealtimeOrderEvent({
    orders: [order1],
    trackerState: tracker,
    activeRestaurantId: 'rst-1',
    event: {
      eventId: 'evt-1',
      eventType: 'order:status_updated',
      timestamp: '2026-12-08T10:05:00.000Z',
      resource: { id: 'ord-1', restaurantId: 'rst-1' },
      payload: { toStatus: 'PREPARING' },
    },
  });
  assert.equal(unchanged.applied, true);
  assert.equal(unchanged.notification, null);
  tracker = unchanged.trackerState;

  // Duplicate eventId blocked
  const dup = processCustomerRealtimeOrderEvent({
    orders: unchanged.orders,
    trackerState: tracker,
    activeRestaurantId: 'rst-1',
    event: {
      eventId: 'evt-1',
      eventType: 'order:status_updated',
      timestamp: '2026-12-08T10:05:05.000Z',
      resource: { id: 'ord-1', restaurantId: 'rst-1' },
      payload: { toStatus: 'READY' },
    },
  });
  assert.equal(dup.applied, false);
  assert.equal(dup.reason, 'duplicate');

  // Out-of-order older timestamp blocked
  const stale = processCustomerRealtimeOrderEvent({
    orders: unchanged.orders,
    trackerState: tracker,
    activeRestaurantId: 'rst-1',
    event: {
      eventId: 'evt-old',
      eventType: 'order:status_updated',
      timestamp: '2026-12-08T10:01:00.000Z',
      resource: { id: 'ord-1', restaurantId: 'rst-1' },
      payload: { toStatus: 'READY' },
    },
  });
  assert.equal(stale.applied, false);
  assert.equal(stale.reason, 'stale_timestamp');

  // Status regression (PREPARING -> ACCEPTED) blocked even with newer timestamp
  const regression = processCustomerRealtimeOrderEvent({
    orders: unchanged.orders,
    trackerState: tracker,
    activeRestaurantId: 'rst-1',
    event: {
      eventId: 'evt-reg',
      eventType: 'order:status_updated',
      timestamp: '2026-12-08T10:06:00.000Z',
      resource: { id: 'ord-1', restaurantId: 'rst-1' },
      payload: { toStatus: 'ACCEPTED' },
    },
  });
  assert.equal(regression.applied, false);
  assert.equal(regression.reason, 'regression_blocked');

  // Invalid backend status blocked
  const invalidStatus = processCustomerRealtimeOrderEvent({
    orders: unchanged.orders,
    trackerState: tracker,
    activeRestaurantId: 'rst-1',
    event: {
      eventType: 'order:status_updated',
      timestamp: '2026-12-08T10:06:00.000Z',
      resource: { id: 'ord-1', restaurantId: 'rst-1' },
      payload: { toStatus: 'OUT_FOR_DELIVERY' },
    },
  });
  assert.equal(invalidStatus.applied, false);
  assert.equal(invalidStatus.reason, 'invalid_status');

  // Unauthorized / other restaurant blocked
  const wrongRest = processCustomerRealtimeOrderEvent({
    orders: unchanged.orders,
    trackerState: tracker,
    activeRestaurantId: 'rst-1',
    event: {
      eventType: 'order:status_updated',
      timestamp: '2026-12-08T10:06:00.000Z',
      resource: { id: 'ord-1', restaurantId: 'rst-other' },
      payload: { toStatus: 'READY' },
    },
  });
  assert.equal(wrongRest.applied, false);
  assert.equal(wrongRest.reason, 'unauthorized_restaurant');

  // Unknown order blocked
  const unknownOrder = processCustomerRealtimeOrderEvent({
    orders: unchanged.orders,
    trackerState: tracker,
    activeRestaurantId: 'rst-1',
    event: {
      eventType: 'order:status_updated',
      timestamp: '2026-12-08T10:06:00.000Z',
      resource: { id: 'ord-999', restaurantId: 'rst-1' },
      payload: { toStatus: 'READY' },
    },
  });
  assert.equal(unknownOrder.applied, false);
  assert.equal(unknownOrder.reason, 'unknown_order');
});

test('estimate and payment socket events update order silently without spurious status notifications', () => {
  const order = makeOrder({ id: 'ord-1', estimatedPrepMinutes: 15, paymentStatus: 'Pending' });
  let tracker = createRealtimeTrackingState();

  const est = processCustomerRealtimeOrderEvent({
    orders: [order],
    trackerState: tracker,
    activeRestaurantId: 'rst-1',
    event: {
      eventType: 'order:estimate_updated',
      timestamp: '2026-12-08T10:04:00.000Z',
      resource: { id: 'ord-1', restaurantId: 'rst-1' },
      payload: { estimatedPrepMinutes: 25 },
    },
  });
  assert.equal(est.applied, true);
  assert.equal(est.orders[0].estimatedPrepMinutes, 25);
  assert.equal(est.notification, null);
  tracker = est.trackerState;

  const pay = processCustomerRealtimeOrderEvent({
    orders: est.orders,
    trackerState: tracker,
    activeRestaurantId: 'rst-1',
    event: {
      eventType: 'payment:updated',
      timestamp: '2026-12-08T10:05:00.000Z',
      resource: { id: 'ord-1', restaurantId: 'rst-1' },
      payload: {
        status: 'SUCCEEDED',
        paymentSummary: {
          paymentStatus: 'PAID',
          paidAmount: '756.00',
          remainingBalance: '0.00',
          refundedAmount: '0.00',
          hasReconciliationExcess: false,
        },
      },
    },
  });
  assert.equal(pay.applied, true);
  assert.equal(pay.orders[0].paymentStatus, 'Paid');
  assert.equal(pay.orders[0].paidAmount, 756);
  assert.equal(pay.notification, null);
});

test('reconcileHydratedOrdersSnapshot stays silent on initial and reconnect sync, and notifies only when notifyOnDiff is enabled', () => {
  const initialOrders = [makeOrder({ id: 'ord-1', status: 'Pending', backendStatus: 'PENDING' })];
  let tracker = createRealtimeTrackingState();

  // Initial load -> silent
  const initSync = reconcileHydratedOrdersSnapshot(tracker, initialOrders, { notifyOnDiff: false });
  assert.equal(initSync.notifications.length, 0);
  tracker = initSync.trackerState;

  // Reconnect load where order jumped to Ready -> still silent
  const reconnectSync = reconcileHydratedOrdersSnapshot(
    tracker,
    [makeOrder({ id: 'ord-1', status: 'Ready', backendStatus: 'READY', updatedAt: '2026-12-08T10:15:00.000Z' })],
    { notifyOnDiff: false }
  );
  assert.equal(reconnectSync.notifications.length, 0);
  tracker = reconnectSync.trackerState;

  // Local mode diff when enabled -> produces clean notification
  const localDiff = reconcileHydratedOrdersSnapshot(
    tracker,
    [makeOrder({ id: 'ord-1', status: 'Served', backendStatus: 'SERVED', updatedAt: '2026-12-08T10:20:00.000Z' })],
    { notifyOnDiff: true }
  );
  assert.equal(localDiff.notifications.length, 1);
  assert.equal(localDiff.notifications[0].uiStatus, 'Served');
});

test('buildOrderStatusNotification skips AWAITING_PAYMENT and produces customer-friendly copy for kitchen stages', () => {
  const order = makeOrder();
  assert.equal(
    buildOrderStatusNotification(order, 'AWAITING_PAYMENT', '2026-12-08T10:00:00.000Z'),
    null
  );
  const readyNotif = buildOrderStatusNotification(order, 'READY', '2026-12-08T10:10:00.000Z');
  assert.ok(readyNotif);
  assert.equal(readyNotif.title, 'Your order is ready');
  assert.equal(readyNotif.orderDisplayId, 'Order 101');
});
