import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONSENT_KEY, isAnalyticsPublicPath, readAnalyticsChoice, saveAnalyticsChoice,
} from './marketingAnalytics';

test('analytics is limited to public marketing paths', () => {
  for (const path of ['/', '/about', '/pricing/', '/book-demo', '/book-demo/success']) {
    assert.equal(isAnalyticsPublicPath(path), true, path);
  }
  for (const path of ['/restaurant/login', '/super-admin', '/menu/restaurant', '/subscription', '/unknown']) {
    assert.equal(isAnalyticsPublicPath(path), false, path);
  }
});

test('only a valid versioned choice is accepted', () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  try {
    assert.equal(readAnalyticsChoice(), null);
    values.set(CONSENT_KEY, JSON.stringify({ version: 0, choice: 'accepted' }));
    assert.equal(readAnalyticsChoice(), null);
    values.set(CONSENT_KEY, 'invalid');
    assert.equal(readAnalyticsChoice(), null);
    assert.equal(saveAnalyticsChoice('accepted'), true);
    assert.equal(readAnalyticsChoice(), 'accepted');
    assert.equal(saveAnalyticsChoice('declined'), true);
    assert.equal(readAnalyticsChoice(), 'declined');
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});
