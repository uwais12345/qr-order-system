import type { SubscriptionAccessDto } from '../services/apiClient';

export const SUBSCRIPTION_REFRESH_INTERVAL_MS = 5 * 60 * 1000;
export const SUBSCRIPTION_FOCUS_COOLDOWN_MS = 30_000;

export interface SubscriptionAccessControllerDeps {
  enabled: boolean;
  restaurantId: string | null | undefined;
  fetchAccess: (restaurantId: string, signal: AbortSignal) => Promise<SubscriptionAccessDto>;
  onAccess: (access: SubscriptionAccessDto | null) => void;
  onLoading: (loading: boolean) => void;
  onError: (error: string | null) => void;
  now?: () => number;
}

export function createSubscriptionAccessController(deps: SubscriptionAccessControllerDeps) {
  const now = deps.now ?? (() => Date.now());
  let inFlight = false;
  let lastFetchedAt = 0;
  let requestSeq = 0;
  let activeController: AbortController | null = null;
  let disposed = false;

  async function refresh(options?: { force?: boolean }): Promise<void> {
    if (disposed || !deps.enabled || !deps.restaurantId) return;
    const force = Boolean(options?.force);

    if (inFlight) return;
    if (!force && lastFetchedAt > 0 && now() - lastFetchedAt < SUBSCRIPTION_FOCUS_COOLDOWN_MS) {
      return;
    }

    const targetRestaurantId = deps.restaurantId;
    const seq = ++requestSeq;
    inFlight = true;
    const controller = new AbortController();
    activeController = controller;

    try {
      const data = await deps.fetchAccess(targetRestaurantId, controller.signal);
      if (disposed || controller.signal.aborted || seq !== requestSeq) return;
      lastFetchedAt = now();
      deps.onAccess(data);
      deps.onError(null);
    } catch (err) {
      if (disposed || controller.signal.aborted || seq !== requestSeq) return;
      deps.onError(err instanceof Error ? err.message : 'Unable to load subscription status.');
    } finally {
      if (activeController === controller) {
        activeController = null;
      }
      if (seq === requestSeq) {
        inFlight = false;
        if (!disposed) {
          deps.onLoading(false);
        }
      }
    }
  }

  function dispose() {
    disposed = true;
    requestSeq += 1;
    inFlight = false;
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
  }

  return {
    refresh,
    dispose,
    getLastFetchedAt: () => lastFetchedAt,
  };
}
