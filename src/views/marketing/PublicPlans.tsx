import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check } from 'lucide-react';
import { MARKETING_DURATIONS, MARKETING_EASE } from './marketingMotion';
import { resolveBackendOrigin, serveqrApi, type PublicPlanDto, type PublicPlanCatalogDto } from '../../services/apiClient';
import { marketingOnly } from '../../config/frontendMode';
import './publicPlans.css';

type Catalogue = {
  status: 'loading' | 'ready' | 'error' | 'unavailable';
  plans: PublicPlanDto[];
  trialDays?: number;
};
const Context = createContext<(Catalogue & { refresh: () => void }) | null>(null);
export function usePublicPlans() {
  const value = useContext(Context);
  if (!value) throw new Error('Missing public catalogue');
  return value;
}

function validCatalogue(data: PublicPlanCatalogDto) {
  return data?.currency === 'INR' && Array.isArray(data.plans) && data.plans.every(plan => {
    const prices = [plan.monthlyPriceInr, plan.annualPriceInr];
    return typeof plan.code === 'string' && typeof plan.name === 'string' &&
      prices.some(p => p !== null) && prices.every(p => p === null || (Number.isFinite(p) && p >= 0)) &&
      typeof plan.description === 'string' && Array.isArray(plan.features) &&
      plan.features.every(f => typeof f === 'string') &&
      (plan.displayFeatures === undefined || (Array.isArray(plan.displayFeatures) && plan.displayFeatures.every(f => typeof f === 'string')));
  });
}

// One in-memory catalogue per marketing site. Never use tenant or demo store prices.
const RETRY_DELAYS_MS = [2000, 5000] as const;

export function PublicPlansProvider({ children }: { children: ReactNode }) {
  // A marketing-only build can read the public catalogue when its API URL is configured.
  const catalogueAvailable = !marketingOnly || resolveBackendOrigin() !== null;
  const [catalogue, set] = useState<Catalogue>({ status: catalogueAvailable ? 'loading' : 'unavailable', plans: [] });
  const fetching = useRef(false);
  const invalidated = useRef(false);
  const hasLoadedPlans = useRef(false);
  const retryAttempt = useRef(0);
  const retryTimer = useRef<number | undefined>(undefined);
  const mounted = useRef(true);

  const clearRetryTimer = useCallback(() => {
    if (retryTimer.current !== undefined) {
      window.clearTimeout(retryTimer.current);
      retryTimer.current = undefined;
    }
  }, []);

  const refresh = useCallback(async (options?: { manual?: boolean }) => {
    if (!catalogueAvailable) return;
    if (options?.manual) {
      retryAttempt.current = 0;
      clearRetryTimer();
    }
    if (fetching.current) {
      invalidated.current = true;
      return;
    }
    fetching.current = true;
    clearRetryTimer();
    set(prev => prev.status === 'error' ? { status: 'loading', plans: [] } : prev);
    try {
      const data = await serveqrApi.saas.getPublicPlans();
      if (!validCatalogue(data)) throw new Error('Invalid plan catalogue');
      hasLoadedPlans.current = data.plans.length > 0;
      retryAttempt.current = 0;
      if (mounted.current) {
        set({ status: 'ready', plans: data.plans, trialDays: data.trialDays });
      }
    } catch {
      if (mounted.current) {
        if (hasLoadedPlans.current) {
          // Keep previously loaded live plans visible if a background refresh transiently fails.
          set(prev => prev.status === 'ready' && prev.plans.length > 0 ? prev : { status: 'error', plans: [] });
        } else {
          set({ status: 'error', plans: [] });
          if (retryAttempt.current < RETRY_DELAYS_MS.length) {
            const delay = RETRY_DELAYS_MS[retryAttempt.current++];
            retryTimer.current = window.setTimeout(() => {
              retryTimer.current = undefined;
              if (mounted.current && !document.hidden) void refresh();
            }, delay);
          }
        }
      }
    } finally {
      fetching.current = false;
      if (mounted.current && invalidated.current) {
        invalidated.current = false;
        void refresh();
      }
    }
  }, [catalogueAvailable, clearRetryTimer]);

  useEffect(() => {
    if (!catalogueAvailable) return;
    mounted.current = true;
    const check = () => { if (!document.hidden) void refresh(); };
    const onPageShow = () => { void refresh(); };
    const timer = window.setInterval(check, 30000);
    let channel: BroadcastChannel | undefined;
    try {
      channel = new BroadcastChannel('buffetqr-public-plans');
      channel.onmessage = () => {
        if (fetching.current) invalidated.current = true;
        else check();
      };
    } catch {
      // Restricted browser contexts still revalidate on the timer and focus.
    }
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    window.addEventListener('pageshow', onPageShow);
    void refresh();
    return () => {
      mounted.current = false;
      clearRetryTimer();
      window.clearInterval(timer);
      channel?.close();
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [catalogueAvailable, clearRetryTimer, refresh]);

  const manualRefresh = useCallback(() => {
    void refresh({ manual: true });
  }, [refresh]);

  return <Context.Provider value={{ ...catalogue, refresh: manualRefresh }}>{children}</Context.Provider>;
}

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 });
export function rates(plan: PublicPlanDto) {
  return [
    plan.monthlyPriceInr !== null && currency.format(plan.monthlyPriceInr) + '/month',
    plan.annualPriceInr !== null && currency.format(plan.annualPriceInr) + '/year',
  ].filter(Boolean).join(' · ');
}

// Older saved listings may contain numbering entered by an administrator.
export function featureLabel(feature: string) {
  return feature.trim().replace(/^(?:(?:\d+[.)]|[•✓✔])\s+)+/, '').trim();
}

export function PublicPlans({ compact = false, onSelect, selected }: {
  compact?: boolean;
  onSelect?: (code: string) => void;
  selected?: string;
}) {
  const { status, plans, refresh } = usePublicPlans();
  const reduced = useReducedMotion();
  if (status === 'unavailable') return <div className="catalogue-state" role="status">Current plans are temporarily unavailable.</div>;
  if (status === 'loading') return <div className="catalogue-state" role="status">Loading plans…</div>;
  if (status === 'error' || !plans.length) return (
    <div className="catalogue-state" role="status">
      {status === 'error' ? 'We couldn’t load current prices.' : 'No public plans are available right now.'}
      <button type="button" onClick={refresh}>Refresh plans</button>
    </div>
  );
  return <div className={compact ? 'public-plans compact' : 'public-plans'}>
    {plans.map(plan => {
      const features = plan.displayFeatures ?? plan.features;
      const labels = [...new Set(features.map(featureLabel).filter(Boolean))];
      const list = <ul className="plan-features">{labels.map(feature => <li key={feature}>
        <Check size={16} strokeWidth={2.5} aria-hidden="true" /><span>{feature}</span>
      </li>)}</ul>;
      return <div className="public-plan" key={plan.code} data-selected={plan.code === selected}>
        <strong>{plan.name}</strong>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={rates(plan)}
            className="plan-rate"
            initial={reduced ? false : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? undefined : { opacity: 0, y: -4 }}
            transition={{ duration: reduced ? 0 : MARKETING_DURATIONS.hover, ease: MARKETING_EASE }}
          >
            {compact ? rates(plan) : <>
              {plan.monthlyPriceInr !== null && <span className="rate-main">{currency.format(plan.monthlyPriceInr)}<small> / month</small></span>}
              {plan.annualPriceInr !== null && <span className={plan.monthlyPriceInr === null ? 'rate-main' : 'rate-annual'}>
                {currency.format(plan.annualPriceInr)}<small> / year</small>
              </span>}
            </>}
          </motion.div>
        </AnimatePresence>
        {plan.description && <div>{plan.description}</div>}
        {labels.length > 0 && (compact ? <details><summary>Included features and limits</summary>{list}</details> : list)}
        {onSelect && <button type="button" aria-pressed={compact ? plan.code === selected : undefined}
          onClick={() => onSelect(plan.code)} aria-label={(compact ? 'Select ' : 'Book a demo for ') + plan.name}>
          {compact ? plan.code === selected ? 'Selected' : 'Select plan' : 'Book a demo'}
        </button>}
      </div>;
    })}
  </div>;
}
