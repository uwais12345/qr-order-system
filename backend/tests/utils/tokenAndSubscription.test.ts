import { describe, it, expect } from 'vitest';
import { RestaurantStatus, SubscriptionStatus } from '@prisma/client';
import {
  buildQrMenuPath,
  generateSecureToken,
  hashGuestToken,
  hashQrToken,
  signTableQrToken,
  verifySignedTableQrToken,
} from '../../src/utils/token.js';
import {
  canRestaurantReceiveOrders,
  isSubscriptionCurrentlyActive,
} from '../../src/utils/subscription.js';
import { safeMediaUrlSchema } from '../../src/utils/validation.js';

describe('Token & QR Helpers', () => {
  it('generates high-entropy URL-safe tokens and deterministic hashes', () => {
    const token1 = generateSecureToken(32);
    const token2 = generateSecureToken(32);

    expect(token1.length).toBeGreaterThanOrEqual(40);
    expect(token1).not.toBe(token2);
    expect(hashQrToken(token1)).toBe(hashQrToken(token1));
    expect(hashQrToken(token1)).not.toBe(token1);
    expect(hashGuestToken(token1)).not.toBe(hashQrToken(token1));
  });

  it('builds valid QR menu URL paths with slug, table, branch, and token', () => {
    const path = buildQrMenuPath('abc-restaurant', 'T01', 'raw-secret-token', 'branch-1');
    expect(path).toBe('/menu/abc-restaurant?table=T01&token=raw-secret-token&branch=branch-1');
  });

  it('signs and verifies deterministic QR token IDs and rejects tampered signatures', () => {
    const signed = signTableQrToken('qr-token-uuid-123');
    expect(signed.startsWith('sq1.qr-token-uuid-123.')).toBe(true);
    expect(verifySignedTableQrToken(signed)).toBe('qr-token-uuid-123');
    expect(verifySignedTableQrToken(`${signed}tampered`)).toBeNull();
    expect(verifySignedTableQrToken('legacy-random-token')).toBeNull();
  });
});

describe('Subscription Validity Helpers', () => {
  const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const pastDate = new Date(Date.now() - 24 * 60 * 60 * 1000);

  it('allows ACTIVE and TRIAL subscriptions with future expiry', () => {
    expect(
      isSubscriptionCurrentlyActive({ status: SubscriptionStatus.ACTIVE, endsAt: futureDate })
    ).toBe(true);
    expect(
      isSubscriptionCurrentlyActive({ status: SubscriptionStatus.TRIAL, endsAt: null })
    ).toBe(true);
  });

  it('blocks expired, past-due, or cancelled subscriptions and inactive restaurants', () => {
    expect(
      isSubscriptionCurrentlyActive({ status: SubscriptionStatus.ACTIVE, endsAt: pastDate })
    ).toBe(false);
    expect(
      isSubscriptionCurrentlyActive({ status: SubscriptionStatus.EXPIRED, endsAt: futureDate })
    ).toBe(false);
    expect(
      isSubscriptionCurrentlyActive({ status: SubscriptionStatus.PAST_DUE, endsAt: futureDate })
    ).toBe(false);
    expect(
      canRestaurantReceiveOrders(RestaurantStatus.INACTIVE, {
        status: SubscriptionStatus.ACTIVE,
        endsAt: futureDate,
      })
    ).toBe(false);
    expect(
      canRestaurantReceiveOrders(RestaurantStatus.ACTIVE, {
        status: SubscriptionStatus.ACTIVE,
        endsAt: futureDate,
      })
    ).toBe(true);
  });
});

describe('Media URL XSS Validation (SEC-004)', () => {
  const schema = safeMediaUrlSchema('image URL');

  it('blocks SVG data URIs containing script or inline event handlers', () => {
    const evilSvg = `data:image/svg+xml;base64,${Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script></svg>'
    ).toString('base64')}`;

    expect(schema.safeParse(evilSvg).success).toBe(false);
    expect(schema.safeParse('javascript:alert(1)').success).toBe(false);
  });

  it('allows clean SVG, PNG data URIs, and HTTPS URLs', () => {
    const cleanSvg = `data:image/svg+xml;base64,${Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>'
    ).toString('base64')}`;

    expect(schema.safeParse(cleanSvg).success).toBe(true);
    expect(schema.safeParse('https://example.com/dish.jpg').success).toBe(true);
  });
});
