import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isOrderSoundMuted,
  playOrderUpdateChime,
  resetPlayedOrderSoundKeysForTest,
  setOrderSoundMuted,
  type StorageLike,
} from './orderNotificationSound';

function createMemoryStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, val) => {
      store.set(key, val);
    },
  };
}

test('mute preference persists reliably in storage and defaults to unmuted', () => {
  const storage = createMemoryStorage();
  assert.equal(isOrderSoundMuted(storage), false);
  setOrderSoundMuted(true, storage);
  assert.equal(isOrderSoundMuted(storage), true);
  setOrderSoundMuted(false, storage);
  assert.equal(isOrderSoundMuted(storage), false);
});

test('playOrderUpdateChime respects muted preference and handles headless/missing Web Audio safely', async () => {
  resetPlayedOrderSoundKeysForTest();

  const mutedRes = await playOrderUpdateChime({ eventKey: 'evt-muted', muted: true });
  assert.deepEqual(mutedRes, { played: false, reason: 'muted' });

  // Node test environment has no window.AudioContext — must not throw
  const unsupportedRes = await playOrderUpdateChime({ eventKey: 'evt-no-audio', muted: false });
  assert.deepEqual(unsupportedRes, { played: false, reason: 'unsupported' });
});
