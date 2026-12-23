import test from 'node:test';
import assert from 'node:assert/strict';
import { readRestaurantOrderPages, readUnpaidOrderPages } from './restaurantOrderPages';

test('keeps older active tickets alongside recent history and deduplicates them', async () => {
  const calls: string[] = [];
  const recent = Array.from({ length: 100 }, (_, i) => ({ id: `recent-${i}`, createdAt: `2026-12-21T00:${String(i % 60).padStart(2, '0')}:00Z` }));
  const old = { id: 'old-active', createdAt: '2026-12-20T00:00:00Z' };
  const result = await readRestaurantOrderPages(async (active, offset) => {
    calls.push(`${active}:${offset}`);
    return active ? { items: [old, recent[0]], total: 2 } : { items: recent, total: 150 };
  }, 1);
  assert.deepEqual(calls.sort(), ['false:0', 'true:0']);
  assert.equal(result.items.length, 101);
  assert.ok(result.items.some(order => order.id === old.id));
  assert.equal(result.hasOlderOrders, true);
  assert.equal(result.activeQueueTruncated, false);
});

test('loads additional history and active pages, and flags an oversized queue', async () => {
  const calls: string[] = [];
  const result = await readRestaurantOrderPages(async (active, offset) => {
    calls.push(`${active}:${offset}`);
    return { items: [], total: active ? 2001 : 350 };
  }, 3);
  assert.ok(calls.includes('false:200'));
  assert.ok(calls.includes('true:1900'));
  assert.equal(result.hasOlderOrders, true);
  assert.equal(result.activeQueueTruncated, true);
});

test('requires an explicit unpaid filter and loads only the requested unpaid pages', async () => {
  const legacy = await readUnpaidOrderPages(async () => ({ items: [], total: 500 }), 1);
  assert.equal(legacy.supported, false);
  const offsets: number[] = [];
  const result = await readUnpaidOrderPages(async offset => {
    offsets.push(offset);
    return { filter: 'unpaid', total: 230, items: [{ id: String(offset), createdAt: '2026-12-21T00:00:00Z' }] };
  }, 2);
  assert.deepEqual(offsets, [0, 100]);
  assert.equal(result.items.length, 2);
  assert.equal(result.hasMore, true);
});
