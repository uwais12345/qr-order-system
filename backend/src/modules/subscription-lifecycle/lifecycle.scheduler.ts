import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';
import { subscriptionLifecycleService } from './lifecycle.service.js';

const INITIAL_DELAY_MS = 30_000;

/**
 * In-process background job for the subscription lifecycle:
 *  - TRIAL/ACTIVE subscriptions past `ends_at` → EXPIRED (+ trial-expired email)
 *  - trial expiry and renewal reminder emails
 *  - payment confirmation emails for verified payments
 *
 * Each step is idempotent (conditional updates + email dedupe keys), so overlapping or
 * repeated runs — including on more than one instance — never double-process.
 * Access control does not depend on this job: the tenant guard already treats a lapsed
 * `ends_at` as inactive in real time.
 */
export function startSubscriptionScheduler(): () => void {
  if (!env.ARE_SUBSCRIPTION_JOBS_ENABLED) {
    logger.info('Subscription lifecycle scheduler disabled (ENABLE_SUBSCRIPTION_JOBS=false)');
    return () => undefined;
  }

  let running = false;
  const intervalMs = env.SUBSCRIPTION_JOB_INTERVAL_MINUTES * 60 * 1000;

  const tick = async () => {
    if (running) return;
    running = true;
    const startedAt = Date.now();
    try {
      const result = await subscriptionLifecycleService.runSweep();
      logger.info({ ...result, durationMs: Date.now() - startedAt }, 'Subscription lifecycle sweep completed');
    } catch (err) {
      logger.error({ err: err instanceof Error ? err.message : err }, 'Subscription lifecycle sweep failed');
    } finally {
      running = false;
    }
  };

  const initial = setTimeout(() => void tick(), INITIAL_DELAY_MS);
  const interval = setInterval(() => void tick(), intervalMs);
  initial.unref();
  interval.unref();

  logger.info(
    { intervalMinutes: env.SUBSCRIPTION_JOB_INTERVAL_MINUTES },
    'Subscription lifecycle scheduler started'
  );

  return () => {
    clearTimeout(initial);
    clearInterval(interval);
  };
}
