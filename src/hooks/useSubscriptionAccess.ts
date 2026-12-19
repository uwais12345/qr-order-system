import { useCallback, useEffect, useRef, useState } from 'react';
import {
  isBackendApiEnabled,
  serveqrApi,
  subscribeSubscriptionRequired,
  type SubscriptionAccessDto,
} from '../services/apiClient';

const REFRESH_INTERVAL_MS = 5 * 60 * 1000;

/**
 * Tenant subscription access state (FREE_TRIAL / ACTIVE / EXPIRED ...), sourced from the backend.
 * Re-checks periodically, on window focus and whenever any API call reports SUBSCRIPTION_REQUIRED.
 * The backend remains the enforcement point; this only drives redirects and banners.
 */
export function useSubscriptionAccess(restaurantId: string | null | undefined) {
  const enabled = isBackendApiEnabled() && Boolean(restaurantId);
  const [access, setAccess] = useState<SubscriptionAccessDto | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (!enabled || !restaurantId || inFlight.current) return;
    inFlight.current = true;
    try {
      const data = await serveqrApi.saas.getSubscriptionAccess(restaurantId);
      setAccess(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load subscription status.');
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, [enabled, restaurantId]);

  useEffect(() => {
    if (!enabled) {
      setAccess(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    void refresh();
    const interval = window.setInterval(() => void refresh(), REFRESH_INTERVAL_MS);
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    const unsubscribe = subscribeSubscriptionRequired(() => void refresh());
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      unsubscribe();
    };
  }, [enabled, refresh]);

  return { access, loading, error, refresh, enabled };
}

export function formatAccessDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(d);
}
