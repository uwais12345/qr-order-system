import { useCallback, useEffect, useRef, useState } from 'react';
import {
  isBackendApiEnabled,
  serveqrApi,
  subscribeSubscriptionRequired,
  type SubscriptionAccessDto,
} from '../services/apiClient';

import {
  SUBSCRIPTION_REFRESH_INTERVAL_MS,
  createSubscriptionAccessController,
} from './subscriptionAccessSync';

/**
 * Tenant subscription access state (FREE_TRIAL / ACTIVE / EXPIRED ...), sourced from the backend.
 * Re-checks periodically, on window focus (throttled), and whenever any API call reports SUBSCRIPTION_REQUIRED.
 * The backend remains the enforcement point; this only drives redirects and banners.
 */
export function useSubscriptionAccess(restaurantId: string | null | undefined) {
  const enabled = isBackendApiEnabled() && Boolean(restaurantId);
  const [access, setAccess] = useState<SubscriptionAccessDto | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<ReturnType<typeof createSubscriptionAccessController> | null>(null);

  useEffect(() => {
    setAccess(null);
    setError(null);
    if (!enabled || !restaurantId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    const controller = createSubscriptionAccessController({
      enabled,
      restaurantId,
      fetchAccess: (id, signal) => serveqrApi.saas.getSubscriptionAccess(id, { signal }),
      onAccess: setAccess,
      onLoading: setLoading,
      onError: setError,
    });
    controllerRef.current = controller;

    void controller.refresh({ force: true });
    const interval = window.setInterval(
      () => void controller.refresh(),
      SUBSCRIPTION_REFRESH_INTERVAL_MS
    );
    const onFocus = () => void controller.refresh();
    window.addEventListener('focus', onFocus);
    const unsubscribe = subscribeSubscriptionRequired(() => void controller.refresh({ force: true }));
    return () => {
      controllerRef.current = null;
      controller.dispose();
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      unsubscribe();
    };
  }, [enabled, restaurantId]);

  const refresh = useCallback(async () => {
    await controllerRef.current?.refresh({ force: true });
  }, []);

  return { access, loading, error, refresh, enabled };
}

export function formatAccessDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(d);
}
