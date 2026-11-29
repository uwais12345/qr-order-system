import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGuestContextKey,
  clearGuestAccessTokenForContext,
  isGuestSessionExpired,
  loadGuestSessionRecord,
  saveGuestSessionRecord,
  shouldReuseStoredAccessToken,
  type StorageLike,
} from './guestSessionPersistence';

function createMemoryStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

test('Scenario 1 & 4: QR menu entry and activeTab persist across refresh', () => {
  const storage = createMemoryStorage();
  const futureIso = new Date(Date.now() + 60 * 60 * 1000).toISOString();

  saveGuestSessionRecord(
    'abc-restaurant',
    'T01',
    {
      qrToken: 'qr_tok_1',
      accessToken: 'guest_tok_1',
      expiresAt: futureIso,
      enteredMenu: true,
      activeTab: 'cart',
    },
    storage
  );

  const restored = loadGuestSessionRecord('abc-restaurant', 't01', storage);
  assert.ok(restored);
  assert.equal(restored.enteredMenu, true);
  assert.equal(restored.activeTab, 'cart');
  assert.equal(restored.accessToken, 'guest_tok_1');
});

test('Scenario 3: Reopening customer URL without qrToken in URL still reuses valid stored session', () => {
  const storage = createMemoryStorage();
  const futureIso = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();

  saveGuestSessionRecord(
    'abc-restaurant',
    'T01',
    {
      qrToken: 'qr_tok_1',
      accessToken: 'guest_tok_valid',
      expiresAt: futureIso,
      enteredMenu: true,
      activeTab: 'menu',
    },
    storage
  );

  const restored = loadGuestSessionRecord('abc-restaurant', 'T01', storage);
  assert.equal(shouldReuseStoredAccessToken(restored, undefined), true);
  assert.equal(shouldReuseStoredAccessToken(restored, 'qr_tok_1'), true);
});

test('Scenario 5: Expired session is not extended and requires QR rescan', () => {
  const storage = createMemoryStorage();
  const pastIso = new Date(Date.now() - 60 * 1000).toISOString();

  saveGuestSessionRecord(
    'abc-restaurant',
    'T01',
    {
      qrToken: 'qr_tok_1',
      accessToken: 'guest_tok_expired',
      expiresAt: pastIso,
      enteredMenu: true,
      activeTab: 'cart',
    },
    storage
  );

  const restored = loadGuestSessionRecord('abc-restaurant', 'T01', storage);
  assert.ok(restored);
  assert.equal(isGuestSessionExpired(restored), true);
  assert.equal(shouldReuseStoredAccessToken(restored, undefined), false);
  assert.equal(shouldReuseStoredAccessToken(restored, 'qr_tok_1'), false);

  clearGuestAccessTokenForContext('abc-restaurant', 'T01', storage);
  const afterClear = loadGuestSessionRecord('abc-restaurant', 'T01', storage);
  assert.equal(afterClear?.accessToken, undefined);
  assert.equal(afterClear?.expiresAt, undefined);
});

test('Scenario 6: Rotated/different incoming qrToken invalidates reuse of old accessToken', () => {
  const storage = createMemoryStorage();
  const futureIso = new Date(Date.now() + 60 * 60 * 1000).toISOString();

  saveGuestSessionRecord(
    'abc-restaurant',
    'T01',
    {
      qrToken: 'qr_tok_old',
      accessToken: 'guest_tok_old',
      expiresAt: futureIso,
      enteredMenu: true,
      activeTab: 'menu',
    },
    storage
  );

  const restored = loadGuestSessionRecord('abc-restaurant', 'T01', storage);
  assert.equal(shouldReuseStoredAccessToken(restored, 'qr_tok_new_rotated'), false);
});

test('Scenario 7: Different restaurant or different table QR never reuses another session', () => {
  const storage = createMemoryStorage();
  const futureIso = new Date(Date.now() + 60 * 60 * 1000).toISOString();

  saveGuestSessionRecord(
    'restaurant-alpha',
    'T01',
    {
      qrToken: 'qr_alpha_t01',
      accessToken: 'guest_alpha_t01',
      expiresAt: futureIso,
      enteredMenu: true,
      activeTab: 'cart',
    },
    storage
  );

  assert.equal(buildGuestContextKey('restaurant-alpha', 't01'), 'restaurant-alpha::T01');
  assert.equal(loadGuestSessionRecord('restaurant-beta', 'T01', storage), null);
  assert.equal(loadGuestSessionRecord('restaurant-alpha', 'T02', storage), null);
});

test('Scenario 8: Checkout confirmation state & orders tab persist across refresh', () => {
  const storage = createMemoryStorage();
  const futureIso = new Date(Date.now() + 60 * 60 * 1000).toISOString();

  saveGuestSessionRecord(
    'abc-restaurant',
    'T01',
    {
      accessToken: 'guest_tok_1',
      expiresAt: futureIso,
      enteredMenu: true,
      activeTab: 'orders',
      confirmedOrderId: 'ORD-9912',
    },
    storage
  );

  const restored = loadGuestSessionRecord('abc-restaurant', 'T01', storage);
  assert.equal(restored?.activeTab, 'orders');
  assert.equal(restored?.confirmedOrderId, 'ORD-9912');
});
