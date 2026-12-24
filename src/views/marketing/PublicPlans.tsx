import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check } from 'lucide-react';
import { MARKETING_DURATIONS, MARKETING_EASE } from './marketingMotion';
import { resolveBackendOrigin, serveqrApi, type PublicPlanDto } from '../../services/apiClient';
import { marketingOnly } from '../../config/frontendMode';
import {
  PUBLIC_PLANS_POLL_MS,
  createPublicPlansController,
  type PublicPlansCatalogueState,
} from './publicPlansSync';
import './publicPlans.css';
import { formatPublicPlanText } from './publicPlanText';

type Catalogue = PublicPlansCatalogueState;
const Context = createContext<(Catalogue & { refresh: () => void }) | null>(null);
export function usePublicPlans() {
  const value = useContext(Context);
  if (!value) throw new Error('Missing public catalogue');
  return value;
}

// One in-memory catalogue per marketing site. Never use tenant or demo store prices.

export function PublicPlansProvider({ children }: { children: ReactNode }) {
  // A marketing-only build can read the public catalogue when its API URL is configured.
  const catalogueAvailable = !marketingOnly || resolveBackendOrigin() !== null;
  const [catalogue, set] = useState<Catalogue>({ status: catalogueAvailable ? 'loading' : 'unavailable', plans: [] });
  const controllerRef = useRef<ReturnType<typeof createPublicPlansController> | null>(null);

  useEffect(() => {
    if (!catalogueAvailable) return;
    const controller = createPublicPlansController({
      catalogueAvailable,
      fetchPlans: (signal) => serveqrApi.saas.getPublicPlans({ signal }),
      onState: set,
    });
    controllerRef.current = controller;

    const checkPassive = () => {
      if (!document.hidden) void controller.refresh();
    };
    const timer = window.setInterval(checkPassive, PUBLIC_PLANS_POLL_MS);
    let channel: BroadcastChannel | undefined;
    try {
      channel = new BroadcastChannel('buffetqr-public-plans');
      channel.onmessage = () => {
        void controller.refresh({ force: true });
      };
    } catch {
      // Restricted browser contexts still revalidate on the timer and focus.
    }
    document.addEventListener('visibilitychange', checkPassive);
    window.addEventListener('focus', checkPassive);
    window.addEventListener('pageshow', checkPassive);
    void controller.refresh({ force: true });

    return () => {
      controllerRef.current = null;
      controller.dispose();
      window.clearInterval(timer);
      channel?.close();
      document.removeEventListener('visibilitychange', checkPassive);
      window.removeEventListener('focus', checkPassive);
      window.removeEventListener('pageshow', checkPassive);
    };
  }, [catalogueAvailable]);

  const manualRefresh = useCallback(() => {
    void controllerRef.current?.refresh({ manual: true });
  }, []);

  return <Context.Provider value={{ ...catalogue, refresh: manualRefresh }}>{children}</Context.Provider>;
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
  const { status, plans, rateLimited, refresh } = usePublicPlans();
  const reduced = useReducedMotion();
  if (status === 'unavailable') return <div className="catalogue-state" role="status">Current plans are temporarily unavailable.</div>;
  if (status === 'loading') return <div className="catalogue-state" role="status">Loading plans…</div>;
  if (status === 'error' || !plans.length) return (
    <div className="catalogue-state" role="status">
      {status === 'error'
        ? rateLimited
          ? 'Pricing is temporarily busy. Please wait a moment and try again.'
          : 'We couldn’t load current prices.'
        : 'No public plans are available right now.'}
      <button type="button" onClick={refresh}>Refresh plans</button>
    </div>
  );
  return <div className={compact ? 'public-plans compact' : 'public-plans'}>
    {plans.map(plan => {
      const features = plan.displayFeatures ?? plan.features;
      const labels = [...new Set(features.map(formatPublicPlanText).filter(Boolean))];
      const description = formatPublicPlanText(plan.description);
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
        {description && <div>{description}</div>}
        {labels.length > 0 && (compact ? <details><summary>Included features and limits</summary>{list}</details> : list)}
        {onSelect && <button type="button" aria-pressed={compact ? plan.code === selected : undefined}
          onClick={() => onSelect(plan.code)} aria-label={(compact ? 'Select ' : 'Book a demo for ') + plan.name}>
          {compact ? plan.code === selected ? 'Selected' : 'Select plan' : 'Book a demo'}
        </button>}
      </div>;
    })}
  </div>;
}
