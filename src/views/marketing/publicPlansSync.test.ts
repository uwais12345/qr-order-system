import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PUBLIC_PLANS_FRESHNESS_MS,
  createPublicPlansController,
  type PublicPlansCatalogueState,
} from './publicPlansSync.ts';
import type { PublicPlanCatalogDto } from '../../services/apiClient.ts';

function sampleCatalogue(price = 1999): PublicPlanCatalogDto {
  return {
    trialDays: 30,
    currency: 'INR',
    restaurantTypes: ['Cafe'],
    plans: [
      {
        code: 'BASIC',
        name: 'Basic',
        description: 'Starter plan',
        features: ['QR Menu'],
        displayFeatures: ['QR Menu'],
        monthlyPriceInr: price,
        annualPriceInr: price * 10,
        featureConfig: { maxTables: 10 },
      },
    ],
  };
}

test('PublicPlansController: initial fetch, deduplicates concurrent/burst passive refreshes, and respects 60s freshness window', async () => {
  let clock = 1_000_000;
  let fetchCount = 0;
  let resolveFetch: ((v: PublicPlanCatalogDto) => void) | null = null;
  let state: PublicPlansCatalogueState = { status: 'loading', plans: [] };

  const ctrl = createPublicPlansController({
    catalogueAvailable: true,
    now: () => clock,
    fetchPlans: () => {
      fetchCount += 1;
      return new Promise((resolve) => {
        resolveFetch = resolve;
      });
    },
    onState: (u) => {
      state = typeof u === 'function' ? u(state) : u;
    },
  });

  // Initial fetch + concurrent passive focus/visibility burst -> only 1 fetch, no queued follow-up
  const p1 = ctrl.refresh({ force: true });
  void ctrl.refresh();
  void ctrl.refresh();
  assert.equal(fetchCount, 1);

  resolveFetch!(sampleCatalogue(1999));
  await p1;
  assert.equal(state.status, 'ready');
  assert.equal(state.plans[0].monthlyPriceInr, 1999);
  assert.equal(fetchCount, 1);

  // Passive focus/visibility burst within 60s freshness window -> 0 extra fetches
  clock += PUBLIC_PLANS_FRESHNESS_MS - 1;
  await ctrl.refresh();
  await ctrl.refresh();
  assert.equal(fetchCount, 1);

  // After 60s freshness window expires, passive refresh fetches once
  clock += 2;
  const p2 = ctrl.refresh();
  assert.equal(fetchCount, 2);
  resolveFetch!(sampleCatalogue(2499));
  await p2;
  assert.equal(state.plans[0].monthlyPriceInr, 2499);

  ctrl.dispose();
});

test('PublicPlansController: explicit pricing invalidation queues follow-up when in flight and bypasses freshness window', async () => {
  let clock = 2_000_000;
  let fetchCount = 0;
  const resolvers: Array<(v: PublicPlanCatalogDto) => void> = [];
  let state: PublicPlansCatalogueState = { status: 'loading', plans: [] };

  const ctrl = createPublicPlansController({
    catalogueAvailable: true,
    now: () => clock,
    fetchPlans: () => {
      fetchCount += 1;
      return new Promise((resolve) => {
        resolvers.push(resolve);
      });
    },
    onState: (u) => {
      state = typeof u === 'function' ? u(state) : u;
    },
  });

  const first = ctrl.refresh({ force: true });
  // Explicit BroadcastChannel invalidation while in-flight queues 1 follow-up
  void ctrl.refresh({ force: true });
  assert.equal(fetchCount, 1);
  resolvers[0](sampleCatalogue(1999));
  await first;

  // Follow-up fetch starts automatically
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(fetchCount, 2);
  resolvers[1](sampleCatalogue(2999));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(state.plans[0].monthlyPriceInr, 2999);

  ctrl.dispose();
});

test('PublicPlansController: preserves loaded plans on transient network error, bounds retries, skips hidden-tab retry, and aborts on dispose', async () => {
  let clock = 3_000_000;
  let hidden = false;
  let fetchCount = 0;
  let shouldFail = true;
  const scheduled: Array<{ fn: () => void; ms: number }> = [];
  let state: PublicPlansCatalogueState = { status: 'loading', plans: [] };

  const ctrl = createPublicPlansController({
    catalogueAvailable: true,
    now: () => clock,
    isHidden: () => hidden,
    setTimer: (fn, ms) => {
      scheduled.push({ fn, ms });
      return scheduled.length;
    },
    clearTimer: () => {},
    fetchPlans: async () => {
      fetchCount += 1;
      if (shouldFail) throw new Error('Network down');
      return sampleCatalogue(1999);
    },
    onState: (u) => {
      state = typeof u === 'function' ? u(state) : u;
    },
  });

  // Initial failure -> error state + bounded retry scheduled
  await ctrl.refresh({ force: true });
  assert.equal(state.status, 'error');
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].ms, 2000);

  // Hidden tab suppresses retry execution
  hidden = true;
  scheduled[0].fn();
  assert.equal(fetchCount, 1);

  // Recovery when visible + manual refresh succeeds
  hidden = false;
  shouldFail = false;
  await ctrl.refresh({ manual: true });
  assert.equal(state.status, 'ready');
  assert.equal(state.plans[0].monthlyPriceInr, 1999);

  // Subsequent background failure preserves last successfully loaded pricing
  shouldFail = true;
  clock += PUBLIC_PLANS_FRESHNESS_MS + 1;
  await ctrl.refresh();
  assert.equal(state.status, 'ready');
  assert.equal(state.plans[0].monthlyPriceInr, 1999);

  ctrl.dispose();
});

test('PublicPlansController: aborts in-flight fetch on unmount/dispose and ignores late responses', async () => {
  let aborted = false;
  let stateUpdates = 0;
  let resolveFetch: ((v: PublicPlanCatalogDto) => void) | null = null;
  let state: PublicPlansCatalogueState = { status: 'loading', plans: [] };

  const ctrl = createPublicPlansController({
    catalogueAvailable: true,
    fetchPlans: (signal) => {
      signal.addEventListener('abort', () => {
        aborted = true;
      });
      return new Promise((resolve) => {
        resolveFetch = resolve;
      });
    },
    onState: (u) => {
      stateUpdates += 1;
      state = typeof u === 'function' ? u(state) : u;
    },
  });

  const p = ctrl.refresh({ force: true });
  const updatesBeforeDispose = stateUpdates;
  ctrl.dispose();
  assert.equal(aborted, true);

  resolveFetch!(sampleCatalogue(1999));
  await p;
  assert.equal(stateUpdates, updatesBeforeDispose);
  assert.equal(state.status, 'loading');
});

test('PublicPlansController: honors HTTP 429 Retry-After without firing rapid 2s/5s retry storm', async () => {
  let clock = 4_000_000;
  let fetchCount = 0;
  let shouldRateLimit = true;
  const scheduled: Array<{ fn: () => void; ms: number }> = [];
  let state: PublicPlansCatalogueState = { status: 'loading', plans: [] };

  const ctrl = createPublicPlansController({
    catalogueAvailable: true,
    now: () => clock,
    isHidden: () => false,
    setTimer: (fn, ms) => {
      scheduled.push({ fn, ms });
      return scheduled.length;
    },
    clearTimer: () => {},
    fetchPlans: async () => {
      fetchCount += 1;
      if (shouldRateLimit) {
        const err = Object.assign(new Error('Too many requests'), {
          statusCode: 429,
          retryAfterMs: 45_000,
        });
        throw err;
      }
      return sampleCatalogue(1499);
    },
    onState: (u) => {
      state = typeof u === 'function' ? u(state) : u;
    },
  });

  await ctrl.refresh({ force: true });
  assert.equal(fetchCount, 1);
  assert.equal(state.status, 'error');
  assert.equal(state.rateLimited, true);
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].ms, 45_000);

  // Passive focus/visibility/poll bursts during cooldown must NOT hit the backend.
  clock += 10_000;
  await ctrl.refresh();
  await ctrl.refresh({ force: true });
  assert.equal(fetchCount, 1);

  // After cooldown elapses, scheduled retry runs once and recovers cleanly.
  clock += 35_000;
  shouldRateLimit = false;
  scheduled[0].fn();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(fetchCount, 2);
  assert.equal(state.status, 'ready');
  assert.equal(state.rateLimited, false);
  assert.equal(state.plans[0].monthlyPriceInr, 1499);

  ctrl.dispose();
});
