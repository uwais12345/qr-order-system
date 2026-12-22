import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { toPublicPlan, publicListing, publicPlanPreview } from '../../src/modules/demo/publicPlan.js';
import { updatePlanSchema } from '../../src/modules/super-admin/superAdmin.schema.js';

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
      displayFeatures: ['Training'],
    });
  });

  it('uses only saved listing copy for Professional', () => {
    const legacy = { ...plan, code: 'PROFESSIONAL' };
    expect(publicListing(legacy)).toEqual({ visible: true, description: '', features: [] });
    expect(publicListing({ ...legacy, featureConfig: { publicListing: { visible: true, description: '', features: [] } } }))
      .toEqual({ visible: true, description: '', features: [] });
  });

  it('never substitutes entitlement labels for an empty saved website feature list', () => {
    const result = publicPlanPreview({ ...plan, featureConfig: {
      maxTables: 30, kdsAccess: true, analytics: 'advanced',
      publicListing: { visible: true, description: 'Saved description', features: [] },
    } });
    expect(result).toMatchObject({ description: 'Saved description', features: [], displayFeatures: [] });
    expect(result?.featureConfig).toMatchObject({ maxTables: 30, kdsAccess: true });
  });

  it('previews hidden plans without publishing them or leaking private configuration', () => {
    const hidden = { ...plan, code: 'CUSTOM', featureConfig: {
      privateToken: 'secret', maxBranches: 2, publicListing: { visible: false, features: ['Support'] },
    } };
    expect(toPublicPlan(hidden)).toBeNull();
    expect(publicPlanPreview(hidden)).toMatchObject({
      featureConfig: { maxBranches: 2 }, displayFeatures: ['Support'],
    });
    expect(JSON.stringify(publicPlanPreview(hidden))).not.toContain('secret');
  });

  it('accepts only supported feature patches and rejects conflicting updates', () => {
    expect(updatePlanSchema.safeParse({ featureConfigPatch: { maxTables: 20, analytics: null } }).success).toBe(true);
    expect(updatePlanSchema.safeParse({ featureConfigPatch: { privateToken: 'x' } }).success).toBe(false);
    expect(updatePlanSchema.safeParse({ featureConfigPatch: { maxTables: 0 } }).success).toBe(false);
    expect(updatePlanSchema.safeParse({ featureConfig: {}, featureConfigPatch: {} }).success).toBe(false);
    expect(updatePlanSchema.safeParse({ annualPrice: null }).success).toBe(true);
    expect(updatePlanSchema.safeParse({ price: 249.5 }).success).toBe(true);
    expect(updatePlanSchema.safeParse({ price: 100000000 }).success).toBe(false);
    expect(updatePlanSchema.safeParse({ price: 0.001 }).success).toBe(false);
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
