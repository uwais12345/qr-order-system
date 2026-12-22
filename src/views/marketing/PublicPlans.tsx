import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check } from 'lucide-react';
import { MARKETING_DURATIONS, MARKETING_EASE } from './marketingMotion';
import { resolveBackendOrigin, serveqrApi, type PublicPlanDto, type PublicPlanCatalogDto } from '../../services/apiClient';
import { describePlanFeatures } from './marketingContent';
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
export function PublicPlansProvider({ children }: { children: ReactNode }) {
  // A marketing-only build can read the public catalogue when its API URL is configured.
  const catalogueAvailable = !marketingOnly || resolveBackendOrigin() !== null;
  const [catalogue, set] = useState<Catalogue>({ status: catalogueAvailable ? 'loading' : 'unavailable', plans: [] });
  const fetching = useRef(false);
  const invalidated = useRef(false);
  const retryTimer = useRef<number | undefined>(undefined);
  const retryCount = useRef(0);
  const refresh = useCallback(async () => {
    if (!catalogueAvailable || fetching.current) return;
    fetching.current = true;
    set(prev => prev.status === 'error' ? { status: 'loading', plans: [] } : prev);
    try {
      const data = await serveqrApi.saas.getPublicPlans();
      if (!validCatalogue(data)) throw new Error('Invalid plan catalogue');
      retryCount.current = 0;
      set({ status: 'ready', plans: data.plans, trialDays: data.trialDays });
    } catch {
      set(previous => previous.status === 'ready' && previous.plans.length
        ? previous : { status: 'error', plans: [] });
      if (retryCount.current < 2 && retryTimer.current === undefined) {
        const delay = [2000, 5000][retryCount.current++];
        retryTimer.current = window.setTimeout(() => {
          retryTimer.current = undefined;
          if (!document.hidden) void refresh();
        }, delay);
      }
    } finally {
      fetching.current = false;
      if (invalidated.current) {
        invalidated.current = false;
        void refresh();
      }
    }
  }, [catalogueAvailable]);
  useEffect(() => {
    if (!catalogueAvailable) return;
    const check = () => { if (!document.hidden) void refresh(); };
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
    void refresh();
    return () => {
      window.clearInterval(timer);
      if (retryTimer.current !== undefined) window.clearTimeout(retryTimer.current);
      channel?.close();
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, [catalogueAvailable, refresh]);
  return <Context.Provider value={{ ...catalogue, refresh }}>{children}</Context.Provider>;
}

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 });
export function rates(plan: PublicPlanDto) {
  return [
    plan.monthlyPriceInr !== null && currency.format(plan.monthlyPriceInr) + '/month',
    plan.annualPriceInr !== null && currency.format(plan.annualPriceInr) + '/year',
  ].filter(Boolean).join(' · ');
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
      const features = plan.displayFeatures ?? [...new Set([...describePlanFeatures(plan.featureConfig, true), ...plan.features])];
      const list = <ul>{features.map(feature => <li key={feature}>{compact && <Check size={15} aria-hidden />}{feature}</li>)}</ul>;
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
        {features.length > 0 && (compact ? <details><summary>Included features and limits</summary>{list}</details> : list)}
        {onSelect && <button type="button" aria-pressed={compact ? plan.code === selected : undefined}
          onClick={() => onSelect(plan.code)} aria-label={(compact ? 'Select ' : 'Book a demo for ') + plan.name}>
          {compact ? plan.code === selected ? 'Selected' : 'Select plan' : 'Book a demo'}
        </button>}
      </div>;
    })}
  </div>;
}
