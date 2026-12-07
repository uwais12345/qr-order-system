import test from 'node:test';
import assert from 'node:assert/strict';
import { parseKdsVoiceCommand } from './kdsVoiceCommands';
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

test('parseKdsVoiceCommand blocks destructive reject/cancel commands for kitchen safety', () => {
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
