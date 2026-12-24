import type { PublicPlanCatalogDto, PublicPlanDto } from '../../services/apiClient';

export const PUBLIC_PLANS_FRESHNESS_MS = 60_000;
export const PUBLIC_PLANS_POLL_MS = 120_000;
export const PUBLIC_PLANS_RETRY_DELAYS_MS = [2000, 5000] as const;
export const PUBLIC_PLANS_RATE_LIMIT_DEFAULT_MS = 60_000;
export const PUBLIC_PLANS_RATE_LIMIT_MIN_MS = 15_000;
export const PUBLIC_PLANS_RATE_LIMIT_MAX_MS = 120_000;

export type PublicPlansCatalogueState = {
  status: 'loading' | 'ready' | 'error' | 'unavailable';
  plans: PublicPlanDto[];
  trialDays?: number;
  rateLimited?: boolean;
};

export function isValidPublicPlanCatalogue(data: PublicPlanCatalogDto): boolean {
  return (
    data?.currency === 'INR' &&
    Array.isArray(data.plans) &&
    data.plans.every((plan) => {
      const prices = [plan.monthlyPriceInr, plan.annualPriceInr];
      return (
        typeof plan.code === 'string' &&
        typeof plan.name === 'string' &&
        prices.some((p) => p !== null) &&
        prices.every((p) => p === null || (Number.isFinite(p) && p >= 0)) &&
        typeof plan.description === 'string' &&
        Array.isArray(plan.features) &&
        plan.features.every((f) => typeof f === 'string') &&
        (plan.displayFeatures === undefined ||
          (Array.isArray(plan.displayFeatures) && plan.displayFeatures.every((f) => typeof f === 'string')))
      );
    })
  );
}

function readRateLimitInfo(err: unknown): { isRateLimited: boolean; retryAfterMs: number } {
  if (!err || typeof err !== 'object') {
    return { isRateLimited: false, retryAfterMs: 0 };
  }
  const statusCode = (err as { statusCode?: unknown }).statusCode;
  if (statusCode !== 429) {
    return { isRateLimited: false, retryAfterMs: 0 };
  }
  const rawRetry = (err as { retryAfterMs?: unknown }).retryAfterMs;
  const parsed =
    typeof rawRetry === 'number' && Number.isFinite(rawRetry) && rawRetry > 0
      ? rawRetry
      : PUBLIC_PLANS_RATE_LIMIT_DEFAULT_MS;
  const retryAfterMs = Math.min(
    Math.max(parsed, PUBLIC_PLANS_RATE_LIMIT_MIN_MS),
    PUBLIC_PLANS_RATE_LIMIT_MAX_MS
  );
  return { isRateLimited: true, retryAfterMs };
}

export interface PublicPlansControllerDeps {
  catalogueAvailable: boolean;
  fetchPlans: (signal: AbortSignal) => Promise<PublicPlanCatalogDto>;
  onState: (
    updater:
      | PublicPlansCatalogueState
      | ((prev: PublicPlansCatalogueState) => PublicPlansCatalogueState)
  ) => void;
  now?: () => number;
  isHidden?: () => boolean;
  setTimer?: (fn: () => void, ms: number) => number;
  clearTimer?: (id: number) => void;
}

export function createPublicPlansController(deps: PublicPlansControllerDeps) {
  const now = deps.now ?? (() => Date.now());
  const isHidden = deps.isHidden ?? (() => (typeof document !== 'undefined' ? document.hidden : false));
  const setTimer = deps.setTimer ?? ((fn, ms) => window.setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((id) => window.clearTimeout(id));

  let fetching = false;
  let invalidated = false;
  let hasLoadedPlans = false;
  let lastFetchedAt = 0;
  let rateLimitedUntil = 0;
  let retryAttempt = 0;
  let retryTimerId: number | undefined;
  let activeController: AbortController | null = null;
  let disposed = false;

  function clearRetryTimer() {
    if (retryTimerId !== undefined) {
      clearTimer(retryTimerId);
      retryTimerId = undefined;
    }
  }

  async function refresh(options?: { force?: boolean; manual?: boolean }): Promise<void> {
    if (!deps.catalogueAvailable || disposed) return;

    const currentTime = now();
    const force = Boolean(options?.force || options?.manual);

    // Respect active HTTP 429 cooldown for passive polls/focus events and retries
    // so the browser never contributes to a rate-limit storm.
    if (!options?.manual && rateLimitedUntil > currentTime) {
      return;
    }

    if (options?.manual) {
      retryAttempt = 0;
      clearRetryTimer();
    }

    if (fetching) {
      // Only explicit invalidations (BroadcastChannel / manual refresh) queue a follow-up fetch.
      // Passive focus/visibility/poll bursts are deduplicated without queueing.
      if (force) {
        invalidated = true;
      }
      return;
    }

    if (!force && lastFetchedAt > 0 && currentTime - lastFetchedAt < PUBLIC_PLANS_FRESHNESS_MS) {
      return;
    }

    fetching = true;
    clearRetryTimer();
    const controller = new AbortController();
    activeController = controller;

    deps.onState((prev) => (prev.status === 'error' ? { status: 'loading', plans: [] } : prev));

    try {
      const data = await deps.fetchPlans(controller.signal);
      if (disposed || controller.signal.aborted) return;
      if (!isValidPublicPlanCatalogue(data)) throw new Error('Invalid plan catalogue');

      hasLoadedPlans = data.plans.length > 0;
      lastFetchedAt = now();
      rateLimitedUntil = 0;
      retryAttempt = 0;
      deps.onState({ status: 'ready', plans: data.plans, trialDays: data.trialDays, rateLimited: false });
    } catch (err) {
      if (disposed || controller.signal.aborted) return;

      const { isRateLimited, retryAfterMs } = readRateLimitInfo(err);
      if (isRateLimited) {
        rateLimitedUntil = now() + retryAfterMs;
        invalidated = false;
      }

      if (hasLoadedPlans) {
        deps.onState((prev) =>
          prev.status === 'ready' && prev.plans.length > 0
            ? prev
            : { status: 'error', plans: [], rateLimited: isRateLimited }
        );
        return;
      }

      deps.onState({ status: 'error', plans: [], rateLimited: isRateLimited });

      if (isRateLimited) {
        // Schedule exactly one backoff retry after the server's Retry-After window.
        retryTimerId = setTimer(() => {
          retryTimerId = undefined;
          if (!disposed && !isHidden()) {
            void refresh({ force: true });
          }
        }, retryAfterMs);
      } else if (retryAttempt < PUBLIC_PLANS_RETRY_DELAYS_MS.length) {
        const delay = PUBLIC_PLANS_RETRY_DELAYS_MS[retryAttempt++];
        retryTimerId = setTimer(() => {
          retryTimerId = undefined;
          if (!disposed && !isHidden()) {
            void refresh({ force: true });
          }
        }, delay);
      }
    } finally {
      if (activeController === controller) {
        activeController = null;
      }
      fetching = false;
      if (!disposed && invalidated && now() >= rateLimitedUntil) {
        invalidated = false;
        void refresh({ force: true });
      }
    }
  }

  function dispose() {
    disposed = true;
    clearRetryTimer();
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
  }

  return {
    refresh,
    dispose,
    getLastFetchedAt: () => lastFetchedAt,
    getRateLimitedUntil: () => rateLimitedUntil,
    isFetching: () => fetching,
  };
}
