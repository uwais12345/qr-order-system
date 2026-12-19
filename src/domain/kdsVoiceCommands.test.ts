import test from 'node:test';
import assert from 'node:assert/strict';
import { appendKdsVoiceTranscript, parseKdsVoiceCommand } from './kdsVoiceCommands';
import type { Order } from './types';

function makeOrder(overrides: Partial<Order>): Order {
  return {
    id: 'ord-1',
    orderNumber: 'SQ-1037',
    restaurantId: 'rest-1',
    branchId: 'br-1',
    tableId: 'tbl-1',
    tableNumber: 'T01',
    customerName: 'Guest',
    customerPhone: '9876543210',
    customerSessionId: 'sess-1',
    items: [],
    subtotal: 100,
    taxRatePercent: 5,
    taxAmount: 5,
    totalAmount: 105,
    status: 'Preparing',
    paymentStatus: 'Pending',
    estimatedPrepMinutes: 15,
    createdAt: '2026-12-06T10:00:00.000Z',
    updatedAt: '2026-12-06T10:00:00.000Z',
    ...overrides,
  };
}

const getDisplayId = (o: Order) => o.orderNumber || o.id;

test('parseKdsVoiceCommand matches order number and transitions Preparing -> Ready', () => {
  const orders = [
    makeOrder({ id: 'ord-1', orderNumber: 'SQ-1037', status: 'Preparing' }),
  ];
  const res = parseKdsVoiceCommand('Ready order 1037', orders, getDisplayId);
  assert.equal(res.matched, true);
  if (res.matched) {
    assert.equal(res.order.id, 'ord-1');
    assert.equal(res.nextStatus, 'Ready');
  }
});

test('parseKdsVoiceCommand matches normalized table numbers like "table 1" -> "T01"', () => {
  const orders = [
    makeOrder({ id: 'ord-2', orderNumber: 'SQ-1038', tableNumber: 'T01', status: 'Pending' }),
  ];
  const res = parseKdsVoiceCommand('Accept table 1', orders, getDisplayId);
  assert.equal(res.matched, true);
  if (res.matched) {
    assert.equal(res.order.id, 'ord-2');
    assert.equal(res.nextStatus, 'Accepted');
  }
});

test('parseKdsVoiceCommand blocks cancellation commands for kitchen safety', () => {
  const orders = [
    makeOrder({ id: 'ord-1', orderNumber: 'SQ-1037', status: 'Pending' }),
  ];
  const res = parseKdsVoiceCommand('Cancel order 1037', orders, getDisplayId);
  assert.equal(res.matched, false);
  if (!res.matched) {
    assert.equal(res.reason, 'blocked_destructive');
  }
});

test('parseKdsVoiceCommand rejects invalid status jumps and supports NEXT', () => {
  const orders = [
    makeOrder({ id: 'ord-1', orderNumber: 'SQ-1037', status: 'Pending' }),
  ];
  const jump = parseKdsVoiceCommand('Ready order 1037', orders, getDisplayId);
  assert.equal(jump.matched, false);
  if (!jump.matched) {
    assert.equal(jump.reason, 'invalid_transition');
  }

  const next = parseKdsVoiceCommand('Next order 1037', orders, getDisplayId);
  assert.equal(next.matched, true);
  if (next.matched) {
    assert.equal(next.nextStatus, 'Accepted');
  }
});

test('parseKdsVoiceCommand supports Tamil commands and blocks Tamil cancel commands', () => {
  const orders = [
    makeOrder({ id: 'ord-1', orderNumber: 'SQ-1037', tableNumber: 'T01', status: 'Preparing' }),
    makeOrder({ id: 'ord-2', orderNumber: 'SQ-1038', tableNumber: 'T02', status: 'Pending' }),
  ];

  const tamilReady = parseKdsVoiceCommand('ஆர்டர் 1037 ரெடி', orders, getDisplayId);
  assert.equal(tamilReady.matched, true);
  if (tamilReady.matched) {
    assert.equal(tamilReady.order.id, 'ord-1');
    assert.equal(tamilReady.nextStatus, 'Ready');
  }

  const tamilAccept = parseKdsVoiceCommand('டேபிள் 2 அக்செப்ட்', orders, getDisplayId);
  assert.equal(tamilAccept.matched, true);
  if (tamilAccept.matched) {
    assert.equal(tamilAccept.order.id, 'ord-2');
    assert.equal(tamilAccept.nextStatus, 'Accepted');
  }

  const tamilCancel = parseKdsVoiceCommand('ஆர்டர் 1037 கேன்சல்', orders, getDisplayId);
  assert.equal(tamilCancel.matched, false);
  if (!tamilCancel.matched) {
    assert.equal(tamilCancel.reason, 'blocked_destructive');
  }
});

test('parseKdsVoiceCommand supports Tanglish commands and mixed order+table phrasing', () => {
  const orders = [
    makeOrder({ id: 'ord-1', orderNumber: 'SQ-1037', tableNumber: 'T01', status: 'Preparing' }),
    makeOrder({ id: 'ord-2', orderNumber: 'SQ-1038', tableNumber: 'T02', status: 'Accepted' }),
    makeOrder({ id: 'ord-3', orderNumber: 'SQ-1039', tableNumber: 'T03', status: 'Ready' }),
  ];

  const r1 = parseKdsVoiceCommand('1037 ready aaythu in table 1', orders, getDisplayId);
  assert.equal(r1.matched, true);
  if (r1.matched) {
    assert.equal(r1.order.id, 'ord-1');
    assert.equal(r1.nextStatus, 'Ready');
  }

  const r2 = parseKdsVoiceCommand('table 2 samayal arambi', orders, getDisplayId);
  assert.equal(r2.matched, true);
  if (r2.matched) {
    assert.equal(r2.order.id, 'ord-2');
    assert.equal(r2.nextStatus, 'Preparing');
  }

  const r3 = parseKdsVoiceCommand('1039 parimaru', orders, getDisplayId);
  assert.equal(r3.matched, true);
  if (r3.matched) {
    assert.equal(r3.order.id, 'ord-3');
    assert.equal(r3.nextStatus, 'Served');
  }

  const r4 = parseKdsVoiceCommand('1037 vendam', orders, getDisplayId);
  assert.equal(r4.matched, false);
  if (!r4.matched) {
    assert.equal(r4.reason, 'blocked_destructive');
  }

  // Google Speech often formats 4-digit numbers as time ("10:37")
  const r5 = parseKdsVoiceCommand('10:37 ready aayiduchi', orders, getDisplayId);
  assert.equal(r5.matched, true);
  if (r5.matched) {
    assert.equal(r5.order.id, 'ord-1');
    assert.equal(r5.nextStatus, 'Ready');
  }

  // Simple order numbers (Order 1, Order 2, ...)
  const simpleOrders = [
    makeOrder({ id: 'ord-s1', orderNumber: 'Order 1', tableNumber: 'T01', status: 'Preparing' }),
    makeOrder({ id: 'ord-s2', orderNumber: 'Order 2', tableNumber: 'T02', status: 'Pending' }),
  ];
  const r6 = parseKdsVoiceCommand('1 ready aayiduchi', simpleOrders, getDisplayId);
  assert.equal(r6.matched, true);
  if (r6.matched) {
    assert.equal(r6.order.id, 'ord-s1');
    assert.equal(r6.nextStatus, 'Ready');
  }

  // Spoken "order to accept" / "order two accept" -> Order 2
  const r7 = parseKdsVoiceCommand('order to accept', simpleOrders, getDisplayId);
  assert.equal(r7.matched, true);
  if (r7.matched) {
    assert.equal(r7.order.id, 'ord-s2');
    assert.equal(r7.nextStatus, 'Accepted');
  }
});

test('parseKdsVoiceCommand supports natural command word order and Tanglish', () => {
  const pendingOrder = makeOrder({
    id: 'order-1',
    orderNumber: 'Order 1',
    status: 'Pending',
  });
  for (const phrase of [
    'Order 1 accept',
    'Order 1 accepted',
    'Accept order 1',
    'Order 1 ah accept pannu',
  ]) {
    const result = parseKdsVoiceCommand(phrase, [pendingOrder], getDisplayId);
    assert.equal(result.matched, true, phrase);
    if (result.matched) {
      assert.equal(result.order.id, pendingOrder.id);
      assert.equal(result.nextStatus, 'Accepted');
    }
  }

  const acceptedOrder = makeOrder({
    id: 'order-1',
    orderNumber: 'Order 1',
    status: 'Accepted',
  });
  const preparing = parseKdsVoiceCommand(
    'Order 1 start preparing',
    [acceptedOrder],
    getDisplayId
  );
  assert.equal(preparing.matched, true);
  if (preparing.matched) assert.equal(preparing.nextStatus, 'Preparing');

  const ready = parseKdsVoiceCommand(
    'Order 1 ready pannu',
    [makeOrder({ id: 'order-1', orderNumber: 'Order 1', status: 'Preparing' })],
    getDisplayId
  );
  assert.equal(ready.matched, true);
  if (ready.matched) assert.equal(ready.nextStatus, 'Ready');
});

test('parseKdsVoiceCommand supports explicit rejection and rejects incomplete or unsafe targets', () => {
  const pending = makeOrder({
    id: 'order-1',
    orderNumber: 'Order 1',
    status: 'Pending',
  });
  const rejected = parseKdsVoiceCommand('Reject order 1', [pending], getDisplayId);
  assert.equal(rejected.matched, true);
  if (rejected.matched) assert.equal(rejected.nextStatus, 'Cancelled');

  const bareOrder = parseKdsVoiceCommand('Order 1', [pending], getDisplayId);
  assert.equal(bareOrder.matched, false);
  if (!bareOrder.matched) assert.equal(bareOrder.reason, 'no_action');

  const unknown = parseKdsVoiceCommand('Accept order 99', [pending], getDisplayId);
  assert.equal(unknown.matched, false);
  if (!unknown.matched) assert.equal(unknown.reason, 'order_not_found');

  const negated = parseKdsVoiceCommand("Do not accept order 1", [pending], getDisplayId);
  assert.equal(negated.matched, false);

  const alreadyAccepted = parseKdsVoiceCommand(
    'Order 1 accepted',
    [makeOrder({ id: 'order-1', orderNumber: 'Order 1', status: 'Accepted' })],
    getDisplayId
  );
  assert.equal(alreadyAccepted.matched, false);
  if (!alreadyAccepted.matched) assert.match(alreadyAccepted.message, /already accepted/i);
});

test('parseKdsVoiceCommand refuses duplicate display IDs and distinguishes similar IDs exactly', () => {
  const duplicate = parseKdsVoiceCommand(
    'Accept order 1',
    [
      makeOrder({ id: 'order-a', orderNumber: 'Order 1', status: 'Pending' }),
      makeOrder({ id: 'order-b', orderNumber: 'SQ-1', status: 'Pending' }),
    ],
    getDisplayId
  );
  assert.equal(duplicate.matched, false);
  if (!duplicate.matched) assert.equal(duplicate.reason, 'ambiguous_target');

  const exact = parseKdsVoiceCommand(
    'Accept order 101',
    [
      makeOrder({ id: 'order-a', orderNumber: 'SQ-101', status: 'Pending' }),
      makeOrder({ id: 'order-b', orderNumber: 'SQ-1101', status: 'Pending' }),
    ],
    getDisplayId
  );
  assert.equal(exact.matched, true);
  if (exact.matched) assert.equal(exact.order.id, 'order-a');
});

test('final speech segments can be assembled without treating partial speech as a command', () => {
  const transcript = appendKdsVoiceTranscript('Order 1', 'accepted');
  const result = parseKdsVoiceCommand(
    transcript,
    [makeOrder({ id: 'order-1', orderNumber: 'Order 1', status: 'Pending' })],
    getDisplayId
  );
  assert.equal(result.matched, true);
  if (result.matched) assert.equal(result.nextStatus, 'Accepted');
});

test('spoken digit sequences normalize in English, Tamil, and Tanglish without changing the order ID', () => {
  const pending = makeOrder({ id: 'database-id-1', orderNumber: 'SQ-1037', status: 'Pending' });
  for (const phrase of [
    'Accept order one zero three seven',
    'ஆர்டர் ஒன்று பூஜ்ஜியம் மூன்று ஏழு அக்செப்ட்',
    'ஆர்டர் ௧௦௩௭ அக்செப்ட்',
    'order onnu zero moonu ezhu accept',
  ]) {
    const result = parseKdsVoiceCommand(phrase, [pending], getDisplayId);
    assert.equal(result.matched, true, phrase);
    if (result.matched) {
      assert.equal(result.order.id, 'database-id-1');
      assert.equal(result.nextStatus, 'Accepted');
    }
  }
});

test('supports start-preparing and serve phrasing at the valid status transitions', () => {
  const preparing = parseKdsVoiceCommand(
    'Start preparing order 1',
    [makeOrder({ id: 'order-1', orderNumber: 'Order 1', status: 'Accepted' })],
    getDisplayId
  );
  assert.equal(preparing.matched, true);
  if (preparing.matched) assert.equal(preparing.nextStatus, 'Preparing');

  const served = parseKdsVoiceCommand(
    'Serve order 1',
    [makeOrder({ id: 'order-1', orderNumber: 'Order 1', status: 'Ready' })],
    getDisplayId
  );
  assert.equal(served.matched, true);
  if (served.matched) assert.equal(served.nextStatus, 'Served');
});

test('unclear spoken number scales never degrade to a shorter order number', () => {
  const result = parseKdsVoiceCommand(
    'Accept order one thousand one',
    [makeOrder({ id: 'order-1', orderNumber: 'Order 1', status: 'Pending' })],
    getDisplayId
  );
  assert.equal(result.matched, false);
  if (!result.matched) assert.equal(result.reason, 'unclear_target');
});

test('table commands update all eligible orders and skip orders in other statuses', () => {
  const result = parseKdsVoiceCommand(
    'Accept table T01',
    [
      makeOrder({ id: 'pending-1', orderNumber: 'Order 1', tableNumber: 'T01', status: 'Pending' }),
      makeOrder({ id: 'pending-2', orderNumber: 'Order 2', tableNumber: 'T01', status: 'Pending' }),
      makeOrder({ id: 'accepted-1', orderNumber: 'Order 3', tableNumber: 'T01', status: 'Accepted' }),
      makeOrder({ id: 'other-table', orderNumber: 'Order 4', tableNumber: 'T02', status: 'Pending' }),
    ],
    getDisplayId
  );

  assert.equal(result.matched, true);
  if (result.matched) {
    assert.deepEqual(result.targets.map(({ order }) => order.id), ['pending-1', 'pending-2']);
    assert.ok(result.targets.every(({ nextStatus }) => nextStatus === 'Accepted'));
  }
});

test('table commands report when no orders are eligible for the requested transition', () => {
  const result = parseKdsVoiceCommand(
    'Accept table T01',
    [makeOrder({ id: 'accepted-1', orderNumber: 'Order 1', tableNumber: 'T01', status: 'Accepted' })],
    getDisplayId
  );

  assert.equal(result.matched, false);
  if (!result.matched) assert.equal(result.reason, 'invalid_transition');
});

test('supports Tamil-script English commands including the screenshot case "ஆர்டர் ஒன் ஸ்டார்ட் பிரிப்பரிங்"', () => {
  const acceptedOrder = makeOrder({
    id: 'order-1',
    orderNumber: 'Order 1',
    tableNumber: 'T01',
    status: 'Accepted',
  });

  for (const phrase of [
    'ஆர்டர் ஒன் ஸ்டார்ட் பிரிப்பரிங்',
    'ஆர்டர் ஒன் ஸ்டார்ட் பிரிபரிங்',
    'Start preparing order 1',
    'Order 1 start preparing',
    'Order one start preparing',
    'Order 1 prepare pannu',
  ]) {
    const res = parseKdsVoiceCommand(phrase, [acceptedOrder], getDisplayId);
    assert.equal(res.matched, true, phrase);
    if (res.matched) {
      assert.equal(res.order.id, 'order-1');
      assert.equal(res.nextStatus, 'Preparing');
    }
  }

  const pendingOrder = makeOrder({
    id: 'order-1',
    orderNumber: 'Order 1',
    tableNumber: 'T01',
    status: 'Pending',
  });
  for (const phrase of [
    'Order one accepted',
    'ஆர்டர் ஒன் அக்செப்ட்',
    'ஆர்டர் ஒன் அக்செப்டட்',
    'Order 1 ah accept pannu',
  ]) {
    const res = parseKdsVoiceCommand(phrase, [pendingOrder], getDisplayId);
    assert.equal(res.matched, true, phrase);
    if (res.matched) {
      assert.equal(res.order.id, 'order-1');
      assert.equal(res.nextStatus, 'Accepted');
    }
  }

  const preparingOrder = makeOrder({
    id: 'order-1',
    orderNumber: 'Order 1',
    tableNumber: 'T01',
    status: 'Preparing',
  });
  for (const phrase of [
    'Order 1 ready',
    'Mark order 1 as ready',
    'Order one ready pannu',
    'ஆர்டர் ஒன் ரெடி',
  ]) {
    const res = parseKdsVoiceCommand(phrase, [preparingOrder], getDisplayId);
    assert.equal(res.matched, true, phrase);
    if (res.matched) {
      assert.equal(res.order.id, 'order-1');
      assert.equal(res.nextStatus, 'Ready');
    }
  }
});

test('supports Tamil-script English number words 2-10 and clean error messages', () => {
  const orders = [
    makeOrder({ id: 'ord-2', orderNumber: 'Order 2', status: 'Pending' }),
    makeOrder({ id: 'ord-5', orderNumber: 'Order 5', status: 'Accepted' }),
    makeOrder({ id: 'ord-10', orderNumber: 'Order 10', status: 'Preparing' }),
  ];

  const two = parseKdsVoiceCommand('ஆர்டர் டூ அக்செப்ட்', orders, getDisplayId);
  assert.equal(two.matched, true);
  if (two.matched) assert.equal(two.order.id, 'ord-2');

  const five = parseKdsVoiceCommand('ஆர்டர் ஃபைவ் ஸ்டார்ட் பிரிபரிங்', orders, getDisplayId);
  assert.equal(five.matched, true);
  if (five.matched) assert.equal(five.order.id, 'ord-5');

  const ten = parseKdsVoiceCommand('ஆர்டர் டென் ரெடி', orders, getDisplayId);
  assert.equal(ten.matched, true);
  if (ten.matched) assert.equal(ten.order.id, 'ord-10');

  const unclear = parseKdsVoiceCommand('ஆர்டர் ஒன்', orders, getDisplayId);
  assert.equal(unclear.matched, false);
  if (!unclear.matched) {
    assert.equal(unclear.reason, 'no_action');
    assert.equal(unclear.message, 'Command unclear — please repeat.');
  }

  const missing = parseKdsVoiceCommand('Accept order 99', orders, getDisplayId);
  assert.equal(missing.matched, false);
  if (!missing.matched) {
    assert.equal(missing.reason, 'order_not_found');
    assert.equal(missing.message, 'Order 99 not found.');
  }
});
