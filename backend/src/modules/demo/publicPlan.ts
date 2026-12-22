import type { SubscriptionPlan } from '@prisma/client';
import { z } from 'zod';

export const listingSchema = z.object({
  visible: z.boolean(),
  description: z.string().trim().max(300).default(''),
  features: z.array(z.string().trim().min(1).max(120)).max(12).default([]),
}).strict();

type Plan = Pick<SubscriptionPlan, 'code' | 'name' | 'price' | 'annualPrice' | 'billingPeriod' | 'featureConfig'>;

// Only the original website tiers are public by default. Custom tiers require opt-in.
export function publicListing(plan: Pick<Plan, 'code' | 'featureConfig'>) {
  const config = plan.featureConfig;
  const raw = config && typeof config === 'object' && !Array.isArray(config) ? config.publicListing : undefined;
  const parsed = listingSchema.safeParse(raw);
  return {
    visible: plan.code !== 'FREE_TRIAL' && (raw === undefined
      ? ['BASIC', 'PROFESSIONAL', 'ENTERPRISE'].includes(plan.code)
      : parsed.data?.visible === true),
    description: parsed.data?.description ?? '',
    features: parsed.data?.features ?? [],
  };
}

// Both the public API and the administrator preview use this projection.
// Keep private entitlement settings out of the public response.
export function publicPlanPreview(plan: Plan) {
  const listing = publicListing(plan);
  if (!['MONTHLY', 'ANNUAL'].includes(plan.billingPeriod)) return null;
  const config = plan.featureConfig;
  const source = config && typeof config === 'object' && !Array.isArray(config) ? config : {};
  const featureConfig: Record<string, boolean | number | string> = {};
  for (const key of ['maxTables', 'maxBranches']) {
    const n = source[key];
    if (typeof n === 'number' && Number.isSafeInteger(n) && n > 0) featureConfig[key] = n;
  }
  for (const key of ['digitalMenu', 'orderTracking', 'billing', 'kdsAccess', 'customBranding', 'multiBranch']) {
    if (source[key] === true) featureConfig[key] = true;
  }
  const analytics = source.analytics;
  if (typeof analytics === 'string' && ['basic', 'advanced', 'comprehensive'].includes(analytics)) {
    featureConfig.analytics = analytics;
  }
  const annualOnly = plan.billingPeriod === 'ANNUAL';
  return {
    code: plan.code,
    name: plan.name,
    description: listing.description,
    features: listing.features,
    displayFeatures: [...new Set(listing.features)],
    monthlyPriceInr: annualOnly ? null : Number(plan.price),
    annualPriceInr: plan.annualPrice != null ? Number(plan.annualPrice) : annualOnly ? Number(plan.price) : null,
    featureConfig,
  };
}

export function toPublicPlan(plan: Plan) {
  return publicListing(plan).visible ? publicPlanPreview(plan) : null;
}
