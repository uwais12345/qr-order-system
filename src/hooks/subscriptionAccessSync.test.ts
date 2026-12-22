import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SUBSCRIPTION_FOCUS_COOLDOWN_MS,
  createSubscriptionAccessController,
} from './subscriptionAccessSync.ts';
import type { SubscriptionAccessDto } from '../services/apiClient.ts';

function sampleAccess(status: 'ACTIVE' | 'EXPIRED'): SubscriptionAccessDto {
  return {
    restaurantId: 'rst-1',
    restaurantPublicId: 'SR001',
    restaurantName: 'Test Restaurant',
    status,
    rawStatus: status,
    accessAllowed: status === 'ACTIVE',
    isTrial: false,
    planCode: 'BASIC',
    planName: 'Basic',
    billingCycle: 'MONTHLY',
    startsAt: null,
    endsAt: null,
    trialStartsAt: null,
    trialEndsAt: null,
    daysRemaining: status === 'ACTIVE' ? 30 : 0,
    autoRenew: false,
    showReminder: false,
    trialDurationDays: 30,
    canManageBilling: true,
  };
}

test('SubscriptionAccessController: deduplicates focus bursts within 30s cooldown while allowing forced 402 rechecks', async () => {
  let clock = 1_000_000;
  let fetchCount = 0;
  let access: SubscriptionAccessDto | null = null;
  let loading = true;
  let error: string | null = null;

  const ctrl = createSubscriptionAccessController({
    enabled: true,
    restaurantId: 'rst-1',
    now: () => clock,
    fetchAccess: async () => {
      fetchCount += 1;
      return sampleAccess('ACTIVE');
    },
    onAccess: (a) => { access = a; },
    onLoading: (l) => { loading = l; },
    onError: (e) => { error = e; },
  });

  await ctrl.refresh({ force: true });
  assert.equal(fetchCount, 1);
  assert.equal(loading, false);
  assert.equal(error, null);
  assert.equal((access as SubscriptionAccessDto | null)?.accessAllowed, true);

  // Focus burst within 30s cooldown -> 0 extra fetches
  clock += SUBSCRIPTION_FOCUS_COOLDOWN_MS - 1;
  await ctrl.refresh();
  await ctrl.refresh();
  assert.equal(fetchCount, 1);

  // Forced 402 SUBSCRIPTION_REQUIRED recheck bypasses cooldown
  await ctrl.refresh({ force: true });
  assert.equal(fetchCount, 2);

  ctrl.dispose();
});

test('SubscriptionAccessController: tenant/user switch aborts previous in-flight request and drops stale response', async () => {
  let aborted = false;
  let resolveA: ((v: SubscriptionAccessDto) => void) | null = null;
  let accessA: SubscriptionAccessDto | null = null;

  const ctrlA = createSubscriptionAccessController({
    enabled: true,
    restaurantId: 'rst-A',
    fetchAccess: (_id, signal) => {
      signal.addEventListener('abort', () => {
        aborted = true;
      });
      return new Promise((resolve) => {
        resolveA = resolve;
      });
    },
    onAccess: (a) => { accessA = a; },
    onLoading: () => {},
    onError: () => {},
  });

  const pA = ctrlA.refresh({ force: true });
  // Simulate switching user/tenant: dispose ctrlA before its response resolves
  ctrlA.dispose();
  assert.equal(aborted, true);

  resolveA!(sampleAccess('ACTIVE'));
  await pA;
  assert.equal(accessA, null);
});
