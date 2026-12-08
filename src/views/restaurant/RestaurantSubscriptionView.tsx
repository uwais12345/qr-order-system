import React from 'react';
import { AlertTriangle, CalendarDays, Check, CreditCard, LockKeyhole, ReceiptText } from 'lucide-react';
import {
  computeSubscriptionValidity,
  formatCurrency,
  getEffectiveSubscriptionAmount,
  getPlanConfig,
} from '../../domain/serveqrLogic';
import type { Restaurant, SubscriptionPaymentStatus } from '../../domain/types';
import { useServeQR } from '../../store/ServeQRStore';
import { StatusLabel } from '../../components/StatusText';

interface RestaurantSubscriptionViewProps {
  restaurant: Restaurant;
}

const PAYMENT_STATUS_DOT: Record<SubscriptionPaymentStatus, string> = {
  Paid: 'bg-emerald-600',
  Pending: 'bg-amber-500',
  Overdue: 'bg-rose-600',
};

function parseDateValue(value: string): number | null {
  if (!value) return null;
  const timestamp = new Date(`${value.slice(0, 10)}T00:00:00Z`).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
}

function formatSubscriptionDate(value: string): string {
  const timestamp = parseDateValue(value);
  if (timestamp === null) return value || '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(timestamp);
}

const PaymentStatus: React.FC<{ status: SubscriptionPaymentStatus; dark?: boolean }> = ({
  status,
  dark = false,
}) => (
  <span
    className={`inline-flex items-center gap-2 whitespace-nowrap text-xs font-medium ${
      dark ? 'text-stone-300' : 'text-slate-700'
    }`}
  >
    <span aria-hidden="true" className={`h-2 w-2 rounded-full ${PAYMENT_STATUS_DOT[status]}`} />
    {status}
  </span>
);

export const RestaurantSubscriptionView: React.FC<RestaurantSubscriptionViewProps> = ({
  restaurant,
}) => {
  const { state } = useServeQR();
  const planConfig = getPlanConfig(restaurant.subscriptionPlan, state.planCatalog);
  const now = new Date();
  const validity = computeSubscriptionValidity(
    restaurant.subscriptionStatus,
    restaurant.subscriptionExpiryDate,
    now
  );
  const pricing = getEffectiveSubscriptionAmount(restaurant);
  const startMs = parseDateValue(restaurant.subscriptionStartDate);
  const expiryMs = parseDateValue(restaurant.subscriptionExpiryDate);
  const hasValidTimeline = startMs !== null && expiryMs !== null && expiryMs > startMs;
  const elapsedPct = hasValidTimeline
    ? Math.max(0, Math.min(100, Math.round(((now.getTime() - startMs) / (expiryMs - startMs)) * 100)))
    : null;
  const remainingPct = elapsedPct === null ? null : 100 - elapsedPct;
  const invoices = restaurant.subscriptionBillingHistory;

  return (
    <div className="mx-auto w-full max-w-7xl space-y-7 rounded-2xl border border-stone-200 p-4 text-[#202938] sm:p-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <nav aria-label="Breadcrumb" className="mb-2">
            <ol className="flex min-w-0 items-center gap-2 text-xs text-slate-500">
              <li className="max-w-[200px] truncate">{restaurant.name}</li>
              <li aria-hidden="true" className="text-slate-300">/</li>
              <li aria-current="page" className="font-medium text-slate-700">My Plan</li>
            </ol>
          </nav>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#161412] sm:text-[30px]">
            My Plan
          </h1>
          <p className="mt-1 text-sm leading-6 text-slate-600">
            Manage your restaurant subscription and billing information.
          </p>
        </div>
        <span
          aria-label="Subscription is read-only and managed by Super Admin"
          className="inline-flex w-fit shrink-0 items-center gap-2 rounded-full border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600"
        >
          <LockKeyhole className="h-3.5 w-3.5 text-slate-500" />
          Managed by Super Admin
        </span>
      </header>

      {!validity.isOrderAcceptanceAllowed ? (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-3.5 text-sm"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
          <div>
            <p className="font-semibold text-rose-950">
              Subscription is {validity.effectiveStatus} — new QR ordering is paused
            </p>
            <p className="mt-1 text-xs leading-5 text-rose-900">
              Your dashboard, historical orders, and reports remain accessible. Customer QR ordering
              resumes when ServeQR Super Admin reactivates your subscription.
            </p>
          </div>
        </div>
      ) : validity.effectiveStatus === 'EXPIRING SOON' ? (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3.5 text-sm"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div>
            <p className="font-semibold text-amber-950">
              Subscription expiring soon · {validity.validitySummary}
            </p>
            <p className="mt-1 text-xs leading-5 text-amber-900">
              Contact your account administrator before{' '}
              <span className="font-medium">{formatSubscriptionDate(restaurant.subscriptionExpiryDate)}</span>{' '}
              to avoid an interruption to customer ordering.
            </p>
          </div>
        </div>
      ) : null}

      <section
        aria-labelledby="subscription-overview-title"
        className="overflow-hidden rounded-2xl border border-[#383531] bg-[#161412] shadow-sm shadow-stone-900/[0.12]"
      >
        <div className="grid gap-7 px-5 py-6 sm:px-7 sm:py-7 md:grid-cols-[minmax(0,1fr)_minmax(250px,0.65fr)] md:gap-10">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-stone-400">
                Current subscription
              </p>
              <StatusLabel colorScheme="restaurant" status={validity.effectiveStatus} badge className="rounded-full" />
              {restaurant.hasCustomPricing && (
                <span className="rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-stone-300">
                  Custom rate
                </span>
              )}
            </div>
            <h2
              id="subscription-overview-title"
              className="mt-3 font-display text-3xl font-semibold tracking-tight text-stone-50 sm:text-4xl"
            >
              {restaurant.subscriptionPlan}
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-stone-300">{planConfig.audience}</p>
          </div>

          <div className="border-t border-white/10 pt-5 md:border-l md:border-t-0 md:pl-8 md:pt-0 md:text-right">
            <p className="text-xs font-medium text-stone-400">Assigned subscription price</p>
            <p className="mt-1 font-display text-3xl font-semibold tracking-tight text-stone-50 tabular-nums">
              {formatCurrency(pricing.amountInr)}
              <span className="ml-1 text-sm font-medium text-stone-400">{pricing.periodLabel}</span>
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs md:justify-end">
              <span className="inline-flex items-center gap-1.5 text-stone-300">
                <CreditCard className="h-3.5 w-3.5 text-stone-500" />
                {restaurant.billingCycle} billing
              </span>
              <PaymentStatus status={restaurant.subscriptionPaymentStatus} dark />
            </div>
          </div>
        </div>

        <dl className="grid grid-cols-1 border-t border-white/10 sm:grid-cols-3">
          <div className="border-b border-white/10 px-5 py-4 sm:border-b-0 sm:px-7">
            <dt className="text-xs text-stone-400">Subscription start</dt>
            <dd className="mt-1.5 inline-flex items-center gap-2 text-sm font-medium text-stone-100">
              <CalendarDays className="h-4 w-4 shrink-0 text-stone-500" />
              {formatSubscriptionDate(restaurant.subscriptionStartDate)}
            </dd>
          </div>
          <div className="border-b border-white/10 px-5 py-4 sm:border-b-0 sm:border-l sm:border-white/10 sm:px-7">
            <dt className="text-xs text-stone-400">Renewal / expiry</dt>
            <dd className="mt-1.5 inline-flex items-center gap-2 text-sm font-medium text-stone-100">
              <CalendarDays className="h-4 w-4 shrink-0 text-stone-500" />
              {formatSubscriptionDate(restaurant.subscriptionExpiryDate)}
            </dd>
          </div>
          <div className="px-5 py-4 sm:border-l sm:border-white/10 sm:px-7">
            <dt className="text-xs text-stone-400">Validity remaining</dt>
            <dd
              className={`mt-1.5 text-sm font-semibold ${
                validity.isOrderAcceptanceAllowed ? 'text-emerald-400' : 'text-rose-300'
              }`}
            >
              {validity.validitySummary}
            </dd>
          </div>
        </dl>

        <div className="border-t border-white/10 px-5 py-5 sm:px-7 sm:py-6">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-stone-100">Subscription timeline</h3>
              <p className="mt-1 text-xs text-stone-400">Current billing term</p>
            </div>
            <p className="text-xs font-semibold text-emerald-400">
              {remainingPct === null ? 'Timeline unavailable' : `${remainingPct}% remaining`}
            </p>
          </div>
          {remainingPct === null ? (
            <p className="text-xs text-stone-400">
              Valid start and expiry dates are needed to display the billing timeline.
            </p>
          ) : (
            <>
              <div
                role="img"
                aria-label={`Subscription term: ${remainingPct}% remaining. Today is ${formatSubscriptionDate(
                  now.toISOString().slice(0, 10)
                )}.`}
                className="relative h-2 rounded-full bg-white/10"
              >
                <div
                  className="absolute inset-y-0 left-0 rounded-full bg-[#087F5B] transition-[width] duration-700 ease-out"
                  style={{ width: `${elapsedPct}%` }}
                />
                <span
                  aria-hidden="true"
                  className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white bg-[#087F5B] shadow-sm"
                  style={{ left: `${elapsedPct}%` }}
                />
              </div>
              <div className="mt-3 grid grid-cols-3 text-xs">
                <div>
                  <p className="font-medium text-stone-300">Start</p>
                  <p className="mt-1 text-stone-400">{formatSubscriptionDate(restaurant.subscriptionStartDate)}</p>
                </div>
                <div className="text-center">
                  <p className="font-medium text-emerald-400">Today</p>
                  <p className="mt-1 text-stone-400">
                    {formatSubscriptionDate(now.toISOString().slice(0, 10))}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-medium text-stone-300">Expiry</p>
                  <p className="mt-1 text-stone-400">{formatSubscriptionDate(restaurant.subscriptionExpiryDate)}</p>
                </div>
              </div>
            </>
          )}
        </div>
      </section>

      <section
        aria-labelledby="plan-features-title"
        className="rounded-xl border border-stone-200 bg-white px-5 py-5 sm:px-7 sm:py-6"
      >
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
              Plan details
            </p>
            <h2 id="plan-features-title" className="mt-1 font-display text-lg font-semibold text-[#161412]">
              Included with {restaurant.subscriptionPlan}
            </h2>
          </div>
          <p className="text-xs text-slate-500">Capabilities from your assigned plan</p>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
          {planConfig.features.map((feature) => (
            <div key={feature} className="flex min-w-0 items-start gap-2.5 text-sm leading-5 text-slate-700">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#087F5B]" />
              <span>{feature}</span>
            </div>
          ))}
        </div>

        <dl className="mt-6 grid grid-cols-2 border-t border-stone-200 pt-4 sm:max-w-lg sm:grid-cols-2 sm:gap-8">
          <div>
            <dt className="text-xs text-slate-500">Branch limit</dt>
            <dd className="mt-1 text-sm font-semibold text-[#161412]">
              {planConfig.maxBranches.toLocaleString('en-IN')}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">QR table limit</dt>
            <dd className="mt-1 text-sm font-semibold text-[#161412]">
              {planConfig.maxTables.toLocaleString('en-IN')}
            </dd>
          </div>
        </dl>
      </section>

      <section
        aria-labelledby="billing-history-title"
        className="overflow-hidden rounded-xl border border-stone-200 bg-white"
      >
        <header className="flex flex-wrap items-end justify-between gap-3 border-b border-stone-200 px-5 py-4 sm:px-7">
          <div className="flex items-start gap-3">
            <ReceiptText className="mt-0.5 h-4 w-4 shrink-0 text-[#087F5B]" />
            <div>
              <h2 id="billing-history-title" className="font-display text-base font-semibold text-[#161412]">
                Billing history
              </h2>
              <p className="mt-1 text-xs text-slate-500">Invoices associated with this subscription</p>
            </div>
          </div>
          <span className="text-xs text-slate-500">
            {invoices.length} record{invoices.length === 1 ? '' : 's'}
          </span>
        </header>

        {invoices.length === 0 ? (
          <div role="status" className="px-5 py-12 text-center sm:px-7">
            <p className="text-sm font-medium text-slate-700">No billing records yet</p>
            <p className="mt-1 text-xs text-slate-500">Subscription invoices will appear here when available.</p>
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full table-fixed text-left">
                <thead className="bg-stone-50 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                  <tr>
                    <th scope="col" className="w-[18%] px-5 py-3 font-semibold sm:px-7">Invoice ID</th>
                    <th scope="col" className="w-[14%] px-4 py-3 font-semibold">Billing date</th>
                    <th scope="col" className="w-[30%] px-4 py-3 font-semibold">Description</th>
                    <th scope="col" className="w-[13%] px-4 py-3 font-semibold">Cycle</th>
                    <th scope="col" className="w-[13%] px-4 py-3 text-right font-semibold">Amount</th>
                    <th scope="col" className="w-[12%] px-5 py-3 text-right font-semibold sm:px-7">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {invoices.map((invoice) => (
                    <tr key={invoice.id} className="transition-colors hover:bg-stone-50/70">
                      <td className="px-5 py-4 sm:px-7">
                        <span
                          title={invoice.id}
                          className="block max-w-[190px] truncate font-mono text-xs font-medium text-[#161412]"
                        >
                          {invoice.id}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-xs tabular-nums text-slate-600">
                        {formatSubscriptionDate(invoice.date)}
                      </td>
                      <td className="px-4 py-4 text-xs leading-5 text-slate-700">
                        <span title={invoice.description} className="line-clamp-2">
                          {invoice.description}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-xs text-slate-600">
                        {invoice.billingCycle}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-right text-xs font-semibold tabular-nums text-[#161412]">
                        {formatCurrency(invoice.amountInr)}
                      </td>
                      <td className="px-5 py-4 text-right sm:px-7">
                        <PaymentStatus status={invoice.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="divide-y divide-stone-100 lg:hidden">
              {invoices.map((invoice) => (
                <article key={invoice.id} className="space-y-3 px-5 py-4 transition-colors hover:bg-stone-50/70 sm:px-7">
                  <div className="flex min-w-0 items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Invoice
                      </p>
                      <p
                        title={invoice.id}
                        className="mt-1 break-all font-mono text-xs font-medium text-[#161412]"
                      >
                        {invoice.id}
                      </p>
                    </div>
                    <PaymentStatus status={invoice.status} />
                  </div>
                  <p className="text-sm leading-5 text-slate-700">{invoice.description}</p>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-stone-100 pt-3">
                    <div>
                      <dt className="text-[10px] font-medium uppercase tracking-wide text-slate-500">Billing date</dt>
                      <dd className="mt-1 text-xs tabular-nums text-slate-700">
                        {formatSubscriptionDate(invoice.date)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10px] font-medium uppercase tracking-wide text-slate-500">Billing cycle</dt>
                      <dd className="mt-1 text-xs text-slate-700">{invoice.billingCycle}</dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-[10px] font-medium uppercase tracking-wide text-slate-500">Amount</dt>
                      <dd className="mt-1 text-sm font-semibold tabular-nums text-[#161412]">
                        {formatCurrency(invoice.amountInr)}
                      </dd>
                    </div>
                  </dl>
                </article>
              ))}
            </div>
          </>
        )}
      </section>

      <footer className="flex items-start gap-2.5 border-t border-stone-200 pt-4 text-xs leading-5 text-slate-600">
        <LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
        <p>
          Plan, billing cycle, and custom pricing are managed by ServeQR Super Admin. For assistance,
          contact <a className="font-medium text-[#161412] underline decoration-stone-300 underline-offset-2" href="mailto:billing@serveqr.io">billing@serveqr.io</a>{' '}
          with Restaurant ID <span className="font-mono font-medium text-[#161412]">{restaurant.id}</span>.
        </p>
      </footer>
    </div>
  );
};
