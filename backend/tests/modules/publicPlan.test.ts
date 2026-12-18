import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { toPublicPlan, publicListing } from '../../src/modules/demo/publicPlan.js';

const plan = {
  code: 'BASIC', name: 'Basic', price: new Prisma.Decimal('100.25'),
  annualPrice: null, billingPeriod: 'MONTHLY', featureConfig: {},
};

describe('Public subscription plan projection', () => {
  it('requires opt-in outside standard tiers and never publishes the internal trial', () => {
    expect(toPublicPlan({ ...plan, code: 'CUSTOM' })).toBeNull();
    const published = { ...plan, code: 'CUSTOM', featureConfig: { publicListing: { visible: true } } };
    expect(toPublicPlan(published)?.code).toBe('CUSTOM');
    expect(toPublicPlan({ ...published, code: 'FREE_TRIAL' })).toBeNull();
    for (const visible of [false, 'true', 1]) {
      expect(publicListing({ ...plan, featureConfig: { publicListing: { visible } } }).visible).toBe(false);
    }
  });

  it('allows only explicitly supported marketing fields and numeric usage caps', () => {
    const result = toPublicPlan({ ...plan, featureConfig: {
      maxTables: 12, maxBranches: -1, kdsAccess: true, customBranding: 'private',
      negotiatedRate: 123, analytics: 'sensitive content', token: 'private',
      publicListing: { visible: true, description: 'For teams', features: ['Training'] },
    } });
    expect(result).toEqual({
      code: 'BASIC', name: 'Basic', monthlyPriceInr: 100.25, annualPriceInr: null,
      featureConfig: { maxTables: 12, kdsAccess: true }, description: 'For teams', features: ['Training'],
    });
  });

  it('never estimates unavailable periods or rounds decimal rates', () => {
    expect(toPublicPlan({ ...plan, billingPeriod: 'ANNUAL' })).toMatchObject({
      monthlyPriceInr: null, annualPriceInr: 100.25,
    });
    expect(toPublicPlan({ ...plan, annualPrice: new Prisma.Decimal('1095.95') })).toMatchObject({
      monthlyPriceInr: 100.25, annualPriceInr: 1095.95,
    });
    expect(toPublicPlan({ ...plan, billingPeriod: 'CUSTOM' })).toBeNull();
  });
});
