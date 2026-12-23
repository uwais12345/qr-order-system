import test from 'node:test';
import assert from 'node:assert/strict';
import { formatPublicPlanText } from './publicPlanText.ts';

test('removes saved list markers from all public plan descriptions and features', () => {
  for (const [saved, expected] of [
    ['1. Up to 30 QR-enabled tables', 'Up to 30 QR-enabled tables'],
    ['  1) Up to 10 QR-enabled tables  ', 'Up to 10 QR-enabled tables'],
    ['1. Up to 100 QR-enabled tables', 'Up to 100 QR-enabled tables'],
    ['2. Digital menu & QR ordering', 'Digital menu & QR ordering'],
    ['• ✓ Custom branding', 'Custom branding'],
    ['', ''],
  ]) assert.equal(formatPublicPlanText(saved), expected);
});

test('preserves meaningful numbers and punctuation', () => {
  for (const value of ['30 QR-enabled tables', '24/7 support', '1.5 hours of onboarding', 'GST at 5%']) {
    assert.equal(formatPublicPlanText(value), value);
  }
});
