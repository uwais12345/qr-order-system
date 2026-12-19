import assert from 'node:assert/strict';
import test from 'node:test';
import type { CustomerOrderNotificationPayload } from '../../services/customerOrderTracking';
import {
  ORDER_NOTIFICATION_DURATION_MS,
  advanceOrderNotificationQueue,
  createNotificationQueueState,
  enqueueOrderNotification,
} from './CustomerOrderNotificationBanner';

function makeNotification(
  id: string,
  status: 'Accepted' | 'Preparing' | 'Ready' | 'Served' = 'Preparing'
): CustomerOrderNotificationPayload {
  return {
    id,
    dedupeKey: `dedupe:${id}`,
    orderId: 'ord-1',
    orderDisplayId: 'Order 101',
    backendStatus: status.toUpperCase(),
    uiStatus: status,
    title: `Status: ${status}`,
    description: 'Order updated.',
    tone: 'emerald',
    timestamp: '2026-12-08T10:05:00.000Z',
  };
}

test('notification auto-dismiss duration is strictly 3000ms and queue prevents overlapping popups', () => {
  assert.equal(ORDER_NOTIFICATION_DURATION_MS, 3000);

  let q = createNotificationQueueState();
  assert.equal(q.active, null);
  assert.equal(q.queue.length, 0);

  const n1 = makeNotification('1', 'Accepted');
  const n2 = makeNotification('2', 'Preparing');
  const n3 = makeNotification('3', 'Ready');

  q = enqueueOrderNotification(q, n1);
  assert.equal(q.active?.id, '1');
  assert.equal(q.queue.length, 0);

  // Rapid updates queue behind active notification instead of overlapping
  q = enqueueOrderNotification(q, n2);
  q = enqueueOrderNotification(q, n3);
  assert.equal(q.active?.id, '1');
  assert.deepEqual(
    q.queue.map((i) => i.id),
    ['2', '3']
  );

  // Duplicate dedupeKey is ignored
  q = enqueueOrderNotification(q, { ...n2, id: '2-dup' });
  assert.equal(q.queue.length, 2);

  // Advancing dismisses active and promotes queued next
  q = advanceOrderNotificationQueue(q, '1');
  assert.equal(q.active?.id, '2');
  assert.deepEqual(
    q.queue.map((i) => i.id),
    ['3']
  );

  q = advanceOrderNotificationQueue(q, '2');
  assert.equal(q.active?.id, '3');
  assert.equal(q.queue.length, 0);

  q = advanceOrderNotificationQueue(q, '3');
  assert.equal(q.active, null);
});
