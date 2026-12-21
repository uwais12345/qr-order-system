import type { SubscriptionPlan } from '@prisma/client';
import { z } from 'zod';

export const listingSchema = z.object({
  visible: z.boolean(),
  description: z.string().trim().max(300).default(''),
  features: z.array(z.string().trim().min(1).max(120)).max(12).default([]),
}).strict();

type Plan = Pick<SubscriptionPlan, 'code' | 'name' | 'price' | 'annualPrice' | 'billingPeriod' | 'featureConfig'>;

// Preserve the former Super Admin card's copy until an administrator saves a listing.
const legacyProfessionalListing = {
  description: 'For busy full-service restaurants',
  features: [
    'Real-time Kitchen Display System (KDS)',
    'Individual & combined table billing',
    'Detailed item, table, and payment analytics',
    'Custom restaurant logo & QR branding',
  ],
};

// Only the original website tiers are public by default. Custom tiers require opt-in.
export function publicListing(plan: Pick<Plan, 'code' | 'featureConfig'>) {
  const config = plan.featureConfig;
  const raw = config && typeof config === 'object' && !Array.isArray(config) ? config.publicListing : undefined;
  const parsed = listingSchema.safeParse(raw);
  const legacy = raw === undefined && plan.code === 'PROFESSIONAL' ? legacyProfessionalListing : null;
  return {
    visible: plan.code !== 'FREE_TRIAL' && (raw === undefined
      ? ['BASIC', 'PROFESSIONAL', 'ENTERPRISE'].includes(plan.code)
      : parsed.data?.visible === true),
    description: parsed.data?.description ?? legacy?.description ?? '',
    features: parsed.data?.features ?? legacy?.features ?? [],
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
  const displayFeatures: string[] = [];
  if (typeof featureConfig.maxTables === 'number') displayFeatures.push(`Up to ${featureConfig.maxTables} tables with QR codes`);
  if (featureConfig.digitalMenu) displayFeatures.push('Live digital menu & QR ordering');
  if (featureConfig.kdsAccess) displayFeatures.push('Kitchen display system');
  if (featureConfig.orderTracking) displayFeatures.push('Real-time order tracking');
  if (featureConfig.billing) displayFeatures.push('Billing with GST-ready taxes');
  if (typeof featureConfig.analytics === 'string') {
    displayFeatures.push(`${featureConfig.analytics[0].toUpperCase()}${featureConfig.analytics.slice(1)} reports & analytics`);
  }
  if (featureConfig.customBranding) displayFeatures.push('Custom restaurant branding');
  if (featureConfig.multiBranch) displayFeatures.push('Multi-branch management');
  if (typeof featureConfig.maxBranches === 'number') {
    displayFeatures.push(`Up to ${featureConfig.maxBranches} branch${featureConfig.maxBranches === 1 ? '' : 'es'}`);
  }
  return {
    code: plan.code,
    name: plan.name,
    description: listing.description,
    features: listing.features,
    displayFeatures: [...new Set([...displayFeatures, ...listing.features])],
    monthlyPriceInr: annualOnly ? null : Number(plan.price),
    annualPriceInr: plan.annualPrice != null ? Number(plan.annualPrice) : annualOnly ? Number(plan.price) : null,
    featureConfig,
  };
}

export function toPublicPlan(plan: Plan) {
  return publicListing(plan).visible ? publicPlanPreview(plan) : null;
}
