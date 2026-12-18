import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  ChefHat,
  ChevronDown,
  Clock3,
  Mail,
  MapPin,
  MessageSquareText,
  Phone,
  QrCode,
  Sparkles,
} from 'lucide-react';
import { isBackendApiEnabled, serveqrApi, type PublicPlanDto } from '../../services/apiClient';
import { useServeQR } from '../../store/ServeQRStore';
import {
  BENEFITS,
  CONTACT_DETAILS,
  FAQS,
  FEATURES,
  HOW_IT_WORKS,
  USE_CASES,
  describePlanFeatures,
} from './marketingContent';
import { MarketingLink, PrimaryCta, type NavigateFn } from './MarketingLayout';

// ---------------------------------------------------------------------------
// Shared primitives
// ---------------------------------------------------------------------------

export const Reveal: React.FC<{ children: React.ReactNode; delay?: number; className?: string }> = ({
  children,
  delay = 0,
  className,
}) => (
  <motion.div
    initial={{ opacity: 0, y: 18 }}
    whileInView={{ opacity: 1, y: 0 }}
    viewport={{ once: true, margin: '-60px' }}
    transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1], delay }}
    className={className}
  >
    {children}
  </motion.div>
);

const SectionHeading: React.FC<{
  eyebrow: string;
  title: string;
  description?: string;
  id?: string;
  align?: 'center' | 'left';
  as?: 'h1' | 'h2';
}> = ({ eyebrow, title, description, id, align = 'center', as = 'h2' }) => {
  const Heading = as;
  return (
    <Reveal className={`${align === 'center' ? 'mx-auto text-center' : ''} max-w-3xl`}>
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#087F5B]">{eyebrow}</p>
      <Heading id={id} className="mt-3 font-display font-extrabold tracking-tight text-[#121614] text-3xl sm:text-4xl">
        {title}
      </Heading>
      {description && <p className="mt-4 text-base sm:text-lg leading-relaxed text-slate-600">{description}</p>}
    </Reveal>
  );
};

function formatInr(value: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(value);
}

// ---------------------------------------------------------------------------
// Hero
// ---------------------------------------------------------------------------

const HeroMockup: React.FC = () => (
  <div className="relative mx-auto w-full max-w-xl" aria-hidden="true">
    <div className="absolute -inset-6 rounded-[2.5rem] bg-gradient-to-tr from-emerald-200/60 via-teal-100/40 to-amber-100/50 blur-2xl" />
    {/* Dashboard card */}
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.7, delay: 0.15 }}
      className="relative rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_30px_80px_-30px_rgba(15,23,42,0.45)]"
    >
      <div className="flex items-center justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Live orders</p>
          <p className="font-display text-lg font-bold text-[#121614]">Kitchen Display</p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" /> Live
        </span>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2.5">
        {[
          { table: 'T-04', status: 'New', items: ['Paneer Tikka ×2', 'Masala Chaas ×2'], tone: 'bg-amber-50 text-amber-700 border-amber-200' },
          { table: 'T-11', status: 'Preparing', items: ['Veg Biryani ×1', 'Raita ×1'], tone: 'bg-sky-50 text-sky-700 border-sky-200' },
          { table: 'T-07', status: 'Ready', items: ['Live Dosa ×3'], tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
        ].map((o) => (
          <div key={o.table} className="rounded-xl border border-slate-200 bg-slate-50/60 p-2.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] font-semibold text-slate-700">{o.table}</span>
              <span className={`rounded-md border px-1.5 py-0.5 text-[9px] font-bold ${o.tone}`}>{o.status}</span>
            </div>
            <ul className="mt-2 space-y-1">
              {o.items.map((i) => (
                <li key={i} className="truncate text-[10px] text-slate-600">
                  {i}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2.5">
        {[
          { k: "Today's orders", v: '128' },
          { k: 'Avg. prep time', v: '11 min' },
          { k: 'Tables active', v: '18 / 24' },
        ].map((s) => (
          <div key={s.k} className="rounded-xl border border-slate-200 p-2.5">
            <p className="text-[10px] text-slate-500">{s.k}</p>
            <p className="font-display text-base font-bold text-[#121614]">{s.v}</p>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[10px] text-slate-400">Illustrative preview</p>
    </motion.div>

    {/* Phone */}
    <motion.div
      initial={{ opacity: 0, y: 30, rotate: 4 }}
      animate={{ opacity: 1, y: 0, rotate: 4 }}
      transition={{ duration: 0.7, delay: 0.35 }}
      className="absolute -bottom-10 -left-4 hidden w-44 rounded-[1.6rem] border-[6px] border-[#121614] bg-white p-3 shadow-2xl sm:block"
    >
      <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-slate-200" />
      <p className="text-[10px] font-semibold text-slate-500">Table T-04 · Menu</p>
      {['Paneer Tikka', 'Veg Biryani', 'Masala Chaas'].map((d, i) => (
        <div key={d} className="mt-2 flex items-center justify-between rounded-lg border border-slate-200 p-1.5">
          <span className="flex items-center gap-1 text-[10px] font-medium text-slate-700">
            <span className="h-2 w-2 rounded-sm border border-emerald-600 p-[1px]">
              <span className="block h-full w-full rounded-full bg-emerald-600" />
            </span>
            {d}
          </span>
          <span className={`rounded-md px-1.5 py-0.5 text-[9px] font-bold ${i === 0 ? 'bg-[#087F5B] text-white' : 'border border-[#087F5B] text-[#087F5B]'}`}>
            {i === 0 ? '2' : 'ADD'}
          </span>
        </div>
      ))}
      <div className="mt-3 rounded-lg bg-[#087F5B] py-1.5 text-center text-[10px] font-bold text-white">Place order</div>
    </motion.div>

    <motion.div
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.5, delay: 0.6 }}
      className="absolute -right-3 -top-5 flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-lg"
    >
      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50">
        <QrCode className="h-4 w-4 text-[#087F5B]" />
      </span>
      <span className="text-[11px] font-semibold text-slate-700">Scanned at T-04</span>
    </motion.div>
  </div>
);

export const HeroSection: React.FC<{ onNavigate: NavigateFn }> = ({ onNavigate }) => (
  <section className="relative overflow-hidden" aria-labelledby="hero-heading">
    <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(8,127,91,0.10),transparent_55%),radial-gradient(ellipse_at_bottom_right,rgba(245,158,11,0.08),transparent_50%)]" />
    <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgba(15,23,42,0.04)_1px,transparent_1px),linear-gradient(to_bottom,rgba(15,23,42,0.04)_1px,transparent_1px)] bg-[size:48px_48px] [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]" />
    <div className="relative mx-auto grid max-w-7xl items-center gap-14 px-4 pb-24 pt-14 sm:px-6 md:pt-20 lg:grid-cols-2 lg:px-8 lg:pb-28">
      <div>
        <motion.p
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50/80 px-3 py-1 text-xs font-semibold text-emerald-800"
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> 30-day free trial · No app for guests
        </motion.p>
        <motion.h1
          id="hero-heading"
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.05 }}
          className="mt-5 font-display font-extrabold tracking-tight text-[#121614] text-4xl leading-[1.08] sm:text-5xl lg:text-[3.6rem]"
        >
          Turn every table into a{' '}
          <span className="bg-gradient-to-r from-[#087F5B] to-[#0EA37A] bg-clip-text text-transparent">
            self-ordering counter
          </span>
        </motion.h1>
        <motion.p
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.12 }}
          className="mt-6 max-w-xl text-lg leading-relaxed text-slate-600"
        >
          Buffet QR is the digital ordering platform for restaurants. Guests scan a table QR code, order from a live
          menu on their phone, and your kitchen sees it instantly — with billing, taxes and reports built in.
        </motion.p>
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.2 }}
          className="mt-8 flex flex-col gap-3 sm:flex-row"
        >
          <PrimaryCta onNavigate={onNavigate} size="lg" />
          <MarketingLink
            to="/how-it-works"
            onNavigate={onNavigate}
            className="inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-6 py-3.5 text-base font-semibold text-slate-800 transition-colors hover:border-slate-400 hover:bg-slate-50"
          >
            See how it works
          </MarketingLink>
        </motion.div>
        <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-600">
          {['Set up in a day', 'Works on any phone', 'Your data stays yours'].map((t) => (
            <li key={t} className="inline-flex items-center gap-1.5">
              <Check className="h-4 w-4 text-[#087F5B]" aria-hidden="true" /> {t}
            </li>
          ))}
        </ul>
      </div>
      <HeroMockup />
    </div>
  </section>
);

// ---------------------------------------------------------------------------
// Intro / value
// ---------------------------------------------------------------------------

export const IntroSection: React.FC = () => (
  <section className="border-y border-slate-200 bg-[#F7FAF9]" aria-label="Why Buffet QR">
    <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
      <div className="grid gap-10 lg:grid-cols-5 lg:items-center">
        <Reveal className="lg:col-span-2">
          <h2 className="font-display text-2xl font-extrabold tracking-tight text-[#121614] sm:text-3xl">
            Less waiting. Fewer errors. Happier guests.
          </h2>
          <p className="mt-3 text-slate-600 leading-relaxed">
            Paper menus and manual order-taking slow down service and lead to mistakes. Buffet QR puts your menu on every
            guest's phone and sends orders straight to the kitchen — so your team can focus on hospitality.
          </p>
        </Reveal>
        <dl className="grid grid-cols-2 gap-4 lg:col-span-3 sm:grid-cols-4">
          {BENEFITS.map((b, i) => (
            <Reveal key={b.label} delay={i * 0.06}>
              <div className="h-full rounded-2xl border border-slate-200 bg-white p-5">
                <dt className="sr-only">{b.label}</dt>
                <dd className="font-display text-2xl font-extrabold text-[#087F5B]">{b.value}</dd>
                <dd className="mt-1 text-sm text-slate-600">{b.label}</dd>
              </div>
            </Reveal>
          ))}
        </dl>
      </div>
    </div>
  </section>
);

// ---------------------------------------------------------------------------
// Features
// ---------------------------------------------------------------------------

export const FeaturesSection: React.FC<{ asPageHeading?: boolean }> = ({ asPageHeading = false }) => (
  <section className="py-20 sm:py-24" aria-labelledby="features-heading">
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      <SectionHeading
        id="features-heading"
        as={asPageHeading ? 'h1' : 'h2'}
        eyebrow="Features"
        title="Everything you need to run digital dine-in ordering"
        description="From the first scan to the final bill, Buffet QR connects your guests, kitchen and front desk in real time."
      />
      <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {FEATURES.map((f, i) => (
          <Reveal key={f.title} delay={(i % 4) * 0.06}>
            <article className="group h-full rounded-2xl border border-slate-200 bg-white p-6 transition-all duration-300 hover:-translate-y-1 hover:border-emerald-200 hover:shadow-[0_20px_40px_-24px_rgba(8,127,91,0.45)]">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-[#087F5B] transition-colors group-hover:bg-[#087F5B] group-hover:text-white">
                <f.icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <h3 className="mt-5 font-display text-lg font-bold text-[#121614]">{f.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{f.description}</p>
            </article>
          </Reveal>
        ))}
      </div>
    </div>
  </section>
);

// ---------------------------------------------------------------------------
// How it works
// ---------------------------------------------------------------------------

export const HowItWorksSection: React.FC<{ asPageHeading?: boolean }> = ({ asPageHeading = false }) => (
  <section className="bg-[#0F1412] py-20 text-white sm:py-24" aria-labelledby="how-heading">
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      <Reveal className="mx-auto max-w-3xl text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-400">How it works</p>
        {React.createElement(
          asPageHeading ? 'h1' : 'h2',
          { id: 'how-heading', className: 'mt-3 font-display text-3xl font-extrabold tracking-tight sm:text-4xl' },
          'From demo to first order in four steps'
        )}
        <p className="mt-4 text-lg text-slate-400">
          No hardware to buy and nothing for your guests to install. If you have a phone and a printer, you are ready.
        </p>
      </Reveal>
      <ol className="relative mt-14 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
        {HOW_IT_WORKS.map((step, i) => (
          <Reveal key={step.title} delay={i * 0.08}>
            <li className="relative h-full list-none rounded-2xl border border-white/10 bg-white/[0.04] p-6">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
                  <step.icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="font-mono text-sm font-semibold text-emerald-400">Step {i + 1}</span>
              </div>
              <h3 className="mt-5 font-display text-lg font-bold">{step.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">{step.description}</p>
            </li>
          </Reveal>
        ))}
      </ol>
    </div>
  </section>
);

// ---------------------------------------------------------------------------
// Use cases
// ---------------------------------------------------------------------------

export const UseCasesSection: React.FC = () => (
  <section className="py-20 sm:py-24" aria-labelledby="usecases-heading">
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      <SectionHeading
        id="usecases-heading"
        eyebrow="Built for every format"
        title="Made for the way your restaurant works"
        description="Whether you run one buffet or a growing chain, Buffet QR adapts to your service style."
      />
      <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {USE_CASES.map((u, i) => (
          <Reveal key={u.title} delay={(i % 3) * 0.06}>
            <article className="flex h-full gap-4 rounded-2xl border border-slate-200 bg-[#FBFCFC] p-6">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                <u.icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h3 className="font-display text-base font-bold text-[#121614]">{u.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{u.description}</p>
              </div>
            </article>
          </Reveal>
        ))}
      </div>
    </div>
  </section>
);

// ---------------------------------------------------------------------------
// Pricing (configurable: loaded from the plan catalogue in the database)
// ---------------------------------------------------------------------------

interface MarketingPlan extends PublicPlanDto {
  /** Explicit feature bullets (demo-mode catalogue); otherwise derived from featureConfig. */
  features?: string[];
}

type PlansStatus = 'loading' | 'ready' | 'error';

/**
 * Pricing always reflects the plans configured by the Super Admin — never hard-coded prices.
 * Backend mode: ACTIVE rows of `subscription_plans` via `/public/plans`.
 * Demo (no-backend) mode: the plan catalogue edited in Super Admin → Subscription Mgmt.
 */
function usePublicPlans() {
  const backendMode = isBackendApiEnabled();
  const { state: storeState } = useServeQR();
  const [remote, setRemote] = useState<{ plans: MarketingPlan[]; trialDays: number; status: PlansStatus }>({
    plans: [],
    trialDays: 30,
    status: 'loading',
  });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    if (!backendMode) return;
    let active = true;
    setRemote((s) => ({ ...s, status: 'loading' }));
    serveqrApi.saas
      .getPublicPlans()
      .then((data) => {
        if (!active) return;
        setRemote({ plans: data.plans, trialDays: data.trialDays || 30, status: 'ready' });
      })
      .catch(() => active && setRemote((s) => ({ ...s, status: 'error' })));
    return () => {
      active = false;
    };
  }, [backendMode, attempt]);

  const localPlans = useMemo<MarketingPlan[]>(
    () =>
      backendMode
        ? []
        : [...storeState.planCatalog]
            .sort((a, b) => a.monthlyPriceInr - b.monthlyPriceInr)
            .map((p) => ({
              code: p.name.toUpperCase(),
              name: p.name,
              monthlyPriceInr: p.monthlyPriceInr,
              annualPriceInr: p.annualPriceInr,
              featureConfig: { maxTables: p.maxTables, maxBranches: p.maxBranches },
              features: [
                `Up to ${p.maxTables} tables with QR codes`,
                `Up to ${p.maxBranches} branch${p.maxBranches === 1 ? '' : 'es'}`,
                ...p.features,
              ],
            })),
    [backendMode, storeState.planCatalog]
  );

  if (!backendMode) return { plans: localPlans, trialDays: 30, status: 'ready' as PlansStatus, retry };
  return { ...remote, retry };
}

export const PricingSection: React.FC<{ onNavigate: NavigateFn; asPageHeading?: boolean }> = ({
  onNavigate,
  asPageHeading = false,
}) => {
  const { plans, trialDays, status, retry } = usePublicPlans();
  const loading = status === 'loading';
  const [cycle, setCycle] = useState<'MONTHLY' | 'ANNUAL'>('MONTHLY');
  const featuredIndex = useMemo(() => {
    const pro = plans.findIndex((p) => p.code === 'PROFESSIONAL');
    if (pro !== -1) return pro;
    return plans.length >= 3 ? Math.floor(plans.length / 2) : -1;
  }, [plans]);
  const maxSavings = useMemo(() => {
    const pct = plans.map((p) =>
      p.monthlyPriceInr > 0 ? Math.round((1 - p.annualPriceInr / (p.monthlyPriceInr * 12)) * 100) : 0
    );
    return Math.max(0, ...pct);
  }, [plans]);

  return (
    <section className="bg-[#F7FAF9] py-20 sm:py-24" aria-labelledby="pricing-heading">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionHeading
          id="pricing-heading"
          as={asPageHeading ? 'h1' : 'h2'}
          eyebrow="Pricing"
          title="Simple plans that grow with you"
          description={`Start with a ${trialDays}-day free trial with full access. Choose a plan when you are ready — no setup fees.`}
        />

        <div className="mt-10 flex justify-center">
          <div role="radiogroup" aria-label="Billing period" className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-1">
            {(['MONTHLY', 'ANNUAL'] as const).map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={cycle === c}
                onClick={() => setCycle(c)}
                className={`relative rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
                  cycle === c ? 'bg-[#121614] text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {c === 'MONTHLY' ? 'Monthly' : 'Yearly'}
                {c === 'ANNUAL' && maxSavings > 0 && (
                  <span className={`ml-2 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${cycle === c ? 'bg-emerald-400 text-[#121614]' : 'bg-emerald-50 text-emerald-700'}`}>
                    Save up to {maxSavings}%
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        {loading && (
          <div className="mt-10 grid gap-6 lg:grid-cols-3" aria-busy="true" aria-label="Loading plans">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-[420px] animate-pulse rounded-3xl border border-slate-200 bg-white p-7">
                <div className="h-5 w-28 rounded bg-slate-200" />
                <div className="mt-6 h-9 w-40 rounded bg-slate-200" />
                <div className="mt-8 space-y-3">
                  {[0, 1, 2, 3, 4].map((j) => (
                    <div key={j} className="h-4 w-full rounded bg-slate-100" />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {status === 'error' && (
          <div role="alert" className="mx-auto mt-10 max-w-xl rounded-2xl border border-slate-200 bg-white p-6 text-center">
            <p className="font-semibold text-[#121614]">We couldn't load our current plans.</p>
            <p className="mt-1 text-sm text-slate-600">Please try again, or book a free demo and we'll share pricing for your restaurant.</p>
            <div className="mt-4 flex justify-center gap-3">
              <button
                type="button"
                onClick={retry}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                Retry
              </button>
              <MarketingLink
                to="/book-demo"
                onNavigate={onNavigate}
                className="rounded-xl bg-[#087F5B] px-4 py-2 text-sm font-semibold text-white hover:bg-[#06674A]"
              >
                Book a Free Demo
              </MarketingLink>
            </div>
          </div>
        )}

        {status === 'ready' && plans.length === 0 && (
          <div className="mx-auto mt-10 max-w-xl rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600">
            Plans are being updated. Book a free demo and we'll share pricing for your restaurant.
          </div>
        )}

        {status === 'ready' && plans.length > 0 && (
        <div className={`mt-10 grid gap-6 ${plans.length >= 3 ? 'lg:grid-cols-3' : 'md:grid-cols-2'}`}>
          {plans.map((plan, i) => {
            const featured = i === featuredIndex;
            const price = cycle === 'MONTHLY' ? plan.monthlyPriceInr : plan.annualPriceInr;
            return (
              <Reveal key={plan.code} delay={i * 0.06}>
                <article
                  className={`relative flex h-full flex-col rounded-3xl border p-7 ${
                    featured
                      ? 'border-[#087F5B] bg-white shadow-[0_30px_60px_-30px_rgba(8,127,91,0.55)] ring-1 ring-[#087F5B]'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  {featured && (
                    <span className="absolute -top-3 left-7 rounded-full bg-[#087F5B] px-3 py-1 text-xs font-bold text-white">
                      Recommended
                    </span>
                  )}
                  <h3 className="font-display text-xl font-bold text-[#121614]">{plan.name}</h3>
                  <p className="mt-4 flex items-baseline gap-1">
                    <span className="font-display text-4xl font-extrabold tracking-tight text-[#121614]">{formatInr(price)}</span>
                    <span className="text-sm text-slate-500">/{cycle === 'MONTHLY' ? 'month' : 'year'}</span>
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {cycle === 'ANNUAL'
                      ? `Equivalent to ${formatInr(Math.round(plan.annualPriceInr / 12))}/month, billed yearly`
                      : 'Billed monthly · GST extra as applicable'}
                  </p>
                  <ul className="mt-6 flex-1 space-y-3 text-sm">
                    {(plan.features ?? describePlanFeatures(plan.featureConfig)).map((feat) => (
                      <li key={feat} className="flex gap-2.5 text-slate-700">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#087F5B]" aria-hidden="true" /> {feat}
                      </li>
                    ))}
                  </ul>
                  <MarketingLink
                    to="/book-demo"
                    onNavigate={onNavigate}
                    className={`mt-8 block rounded-xl px-4 py-3 text-center text-sm font-semibold transition-colors ${
                      featured ? 'bg-[#087F5B] text-white hover:bg-[#06674A]' : 'border border-slate-300 text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    Start {trialDays}-day free trial
                  </MarketingLink>
                </article>
              </Reveal>
            );
          })}
        </div>
        )}
        <p className="mt-8 text-center text-sm text-slate-500">
          Already a customer?{' '}
          <MarketingLink to="/subscription" onNavigate={onNavigate} className="font-semibold text-[#087F5B] hover:underline">
            Manage your subscription
          </MarketingLink>
        </p>
      </div>
    </section>
  );
};

// ---------------------------------------------------------------------------
// FAQ
// ---------------------------------------------------------------------------

export const FAQ_JSON_LD = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: FAQS.map((f) => ({
    '@type': 'Question',
    name: f.question,
    acceptedAnswer: { '@type': 'Answer', text: f.answer },
  })),
};

export const FaqSection: React.FC = () => {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <section className="py-20 sm:py-24" aria-labelledby="faq-heading">
      <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
        <SectionHeading id="faq-heading" eyebrow="FAQ" title="Frequently asked questions" />
        <div className="mt-12 divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
          {FAQS.map((f, i) => {
            const isOpen = open === i;
            const panelId = `faq-panel-${i}`;
            const buttonId = `faq-button-${i}`;
            return (
              <div key={f.question}>
                <h3>
                  <button
                    id={buttonId}
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => setOpen(isOpen ? null : i)}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-base font-semibold text-[#121614] hover:bg-slate-50"
                  >
                    {f.question}
                    <ChevronDown
                      className={`h-5 w-5 shrink-0 text-slate-500 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                      aria-hidden="true"
                    />
                  </button>
                </h3>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      id={panelId}
                      role="region"
                      aria-labelledby={buttonId}
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.22 }}
                      className="overflow-hidden"
                    >
                      <p className="px-5 pb-5 text-sm leading-relaxed text-slate-600">{f.answer}</p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};

// ---------------------------------------------------------------------------
// Contact
// ---------------------------------------------------------------------------

export const ContactSection: React.FC<{ onNavigate: NavigateFn; asPageHeading?: boolean }> = ({
  onNavigate,
  asPageHeading = false,
}) => {
  const hasDirectContact = Boolean(CONTACT_DETAILS.email || CONTACT_DETAILS.phone || CONTACT_DETAILS.address);
  return (
    <section className="bg-[#F7FAF9] py-20 sm:py-24" aria-labelledby="contact-heading">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 sm:px-6 lg:grid-cols-2 lg:px-8">
        <SectionHeading
          id="contact-heading"
          as={asPageHeading ? 'h1' : 'h2'}
          align="left"
          eyebrow="Contact"
          title="Talk to the Buffet QR team"
          description="Have questions about features, pricing or onboarding? Book a free demo and our team will get back to you within one business day."
        />
        <Reveal>
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-6">
              <div className="flex items-start gap-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-[#087F5B]">
                  <MessageSquareText className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="flex-1">
                  <h3 className="font-display text-lg font-bold text-[#121614]">Book a free demo</h3>
                  <p className="mt-1 text-sm text-slate-600">
                    Share a few details about your restaurant. We will walk you through Buffet QR and set up your 30-day free trial.
                  </p>
                  <PrimaryCta onNavigate={onNavigate} className="mt-4" />
                </div>
              </div>
            </div>
            {hasDirectContact && (
              <ul className="grid gap-3 sm:grid-cols-2">
                {CONTACT_DETAILS.email && (
                  <li className="rounded-2xl border border-slate-200 bg-white p-5">
                    <Mail className="h-5 w-5 text-[#087F5B]" aria-hidden="true" />
                    <p className="mt-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Email</p>
                    <a href={`mailto:${CONTACT_DETAILS.email}`} className="mt-1 block break-all font-semibold text-[#121614] hover:text-[#087F5B]">
                      {CONTACT_DETAILS.email}
                    </a>
                  </li>
                )}
                {CONTACT_DETAILS.phone && (
                  <li className="rounded-2xl border border-slate-200 bg-white p-5">
                    <Phone className="h-5 w-5 text-[#087F5B]" aria-hidden="true" />
                    <p className="mt-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Phone</p>
                    <a href={`tel:${CONTACT_DETAILS.phone.replace(/\s+/g, '')}`} className="mt-1 block font-semibold text-[#121614] hover:text-[#087F5B]">
                      {CONTACT_DETAILS.phone}
                    </a>
                  </li>
                )}
                {CONTACT_DETAILS.address && (
                  <li className="rounded-2xl border border-slate-200 bg-white p-5 sm:col-span-2">
                    <MapPin className="h-5 w-5 text-[#087F5B]" aria-hidden="true" />
                    <p className="mt-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Office</p>
                    <address className="mt-1 not-italic font-semibold text-[#121614]">{CONTACT_DETAILS.address}</address>
                  </li>
                )}
              </ul>
            )}
            <p className="flex items-center gap-2 text-sm text-slate-500">
              <Clock3 className="h-4 w-4" aria-hidden="true" /> We respond to demo requests within one business day.
            </p>
          </div>
        </Reveal>
      </div>
    </section>
  );
};

// ---------------------------------------------------------------------------
// About
// ---------------------------------------------------------------------------

export const AboutSection: React.FC = () => (
  <section className="py-20 sm:py-24" aria-labelledby="about-heading">
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      <SectionHeading
        id="about-heading"
        as="h1"
        eyebrow="About us"
        title="We help restaurants serve faster with technology that stays out of the way"
        description="Buffet QR started with a simple observation: guests are ready to order long before a server reaches the table. We built a platform that lets diners order the moment they are ready, while giving restaurant teams the live visibility they need to deliver great hospitality."
      />
      <div className="mt-14 grid gap-6 md:grid-cols-3">
        {[
          {
            icon: Sparkles,
            title: 'Our mission',
            body: 'Make digital ordering simple and affordable for every restaurant — from a single café to a multi-branch buffet chain.',
          },
          {
            icon: ChefHat,
            title: 'Built with restaurants',
            body: 'Every workflow, from the kitchen display to cashier settlement, is designed around how real restaurant teams work during a rush.',
          },
          {
            icon: Check,
            title: 'What we value',
            body: 'Reliability during service hours, transparent pricing, and keeping your restaurant data private and secure.',
          },
        ].map((v, i) => (
          <Reveal key={v.title} delay={i * 0.06}>
            <article className="h-full rounded-2xl border border-slate-200 bg-white p-6">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-[#087F5B]">
                <v.icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <h2 className="mt-5 font-display text-lg font-bold text-[#121614]">{v.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{v.body}</p>
            </article>
          </Reveal>
        ))}
      </div>
    </div>
  </section>
);

// ---------------------------------------------------------------------------
// Final CTA
// ---------------------------------------------------------------------------

export const FinalCtaSection: React.FC<{ onNavigate: NavigateFn }> = ({ onNavigate }) => (
  <section className="px-4 py-20 sm:px-6 lg:px-8" aria-labelledby="cta-heading">
    <Reveal>
      <div className="relative mx-auto max-w-6xl overflow-hidden rounded-3xl bg-gradient-to-br from-[#087F5B] via-[#077353] to-[#0B4F3B] px-6 py-14 text-center text-white sm:px-12">
        <div className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full bg-white/10 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-10 h-72 w-72 rounded-full bg-emerald-300/20 blur-2xl" />
        <h2 id="cta-heading" className="relative font-display text-3xl font-extrabold tracking-tight sm:text-4xl">
          Ready to modernise your dining experience?
        </h2>
        <p className="relative mx-auto mt-4 max-w-2xl text-lg text-emerald-50/90">
          Book a free demo today and get 30 days of full access to Buffet QR.
        </p>
        <div className="relative mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <MarketingLink
            to="/book-demo"
            onNavigate={onNavigate}
            className="inline-flex items-center justify-center rounded-xl bg-white px-6 py-3.5 text-base font-semibold text-[#0B4F3B] shadow-lg transition-transform hover:-translate-y-0.5"
          >
            Book a Free Demo
          </MarketingLink>
          <MarketingLink
            to="/pricing"
            onNavigate={onNavigate}
            className="inline-flex items-center justify-center rounded-xl border border-white/40 px-6 py-3.5 text-base font-semibold text-white hover:bg-white/10"
          >
            View pricing
          </MarketingLink>
        </div>
      </div>
    </Reveal>
  </section>
);
