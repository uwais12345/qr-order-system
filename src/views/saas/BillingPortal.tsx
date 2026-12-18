import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock3,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { ServeQRLogo } from '../../components/ServeQRLogo';
import { AdminWorkspaceSkeleton } from '../../components/common/PortalSkeletons';
import type { BillingPortalView } from '../../domain/portalRoutes';
import { formatAccessDate, useSubscriptionAccess } from '../../hooks/useSubscriptionAccess';
import { ApiError, isBackendApiEnabled, serveqrApi } from '../../services/apiClient';
import { openRazorpayCheckout } from '../../services/razorpayCheckout';
import type { TenantBillingSummaryDto } from '../../services/subscriptionInvoice';
import { useServeQR } from '../../store/ServeQRStore';
import { MarketingLink, type NavigateFn } from '../marketing/MarketingLayout';
import { describePlanFeatures } from '../marketing/marketingContent';
import { usePageMeta } from '../marketing/usePageMeta';

const FAILURE_REASON_KEY = 'buffetqr_payment_failure_reason';

interface PlanOption {
  code: string;
  name: string;
  monthlyPriceInr: number;
  annualPriceInr: number;
  featureConfig: Record<string, unknown>;
}

function toPlanOptions(raw: TenantBillingSummaryDto['availablePlans']): PlanOption[] {
  return (raw ?? [])
    .filter((p: any) => (p?.status ?? 'ACTIVE') === 'ACTIVE' && p?.code)
    .map((p: any) => {
      const price = Number(p.price) || 0;
      const isAnnual = String(p.billingPeriod || '').toUpperCase() === 'ANNUAL';
      const monthly = isAnnual ? Math.round(price / 12) : price;
      const annual = p.annualPrice != null && Number.isFinite(Number(p.annualPrice)) ? Number(p.annualPrice) : isAnnual ? price : price * 10;
      return {
        code: String(p.code),
        name: String(p.name),
        monthlyPriceInr: monthly,
        annualPriceInr: annual,
        featureConfig: (p.featureConfig ?? {}) as Record<string, unknown>,
      };
    })
    .filter((p) => p.monthlyPriceInr > 0);
}

function formatInr(value: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(value);
}

const STATUS_STYLE: Record<string, { label: string; tone: string }> = {
  FREE_TRIAL: { label: 'Free Trial', tone: 'bg-sky-50 text-sky-700 ring-sky-200' },
  ACTIVE: { label: 'Active', tone: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  PAST_DUE: { label: 'Payment Due', tone: 'bg-amber-50 text-amber-700 ring-amber-200' },
  EXPIRED: { label: 'Expired', tone: 'bg-rose-50 text-rose-700 ring-rose-200' },
  CANCELLED: { label: 'Cancelled', tone: 'bg-slate-100 text-slate-700 ring-slate-200' },
  SUSPENDED: { label: 'Suspended', tone: 'bg-rose-50 text-rose-700 ring-rose-200' },
  NONE: { label: 'No subscription', tone: 'bg-slate-100 text-slate-700 ring-slate-200' },
};

interface BillingPortalProps {
  view: BillingPortalView;
  search: string;
  onNavigate: NavigateFn;
}

/**
 * Standalone (outside the dashboard shell) so it stays reachable after the trial expires.
 * Payment activation happens only on the server after Razorpay signature verification.
 */
export const BillingPortal: React.FC<BillingPortalProps> = ({ view, search, onNavigate }) => {
  const { auth, authChecking, logoutRestaurantOwner } = useServeQR();
  const restaurantId = auth.restaurantOwnerLoggedIn ? auth.restaurantId : null;
  const { access, loading: accessLoading, refresh: refreshAccess } = useSubscriptionAccess(restaurantId);

  usePageMeta({
    title:
      view === 'expired'
        ? 'Subscription Expired'
        : view === 'success'
        ? 'Payment Successful'
        : view === 'failed'
        ? 'Payment Failed'
        : 'Subscription',
    description: 'Manage your Buffet QR subscription.',
    path: view === 'expired' ? '/subscription-expired' : view === 'success' ? '/payment-success' : view === 'failed' ? '/payment-failed' : '/subscription',
    noindex: true,
  });

  // Not signed in as a restaurant user → login first (the restaurant module redirects back here when locked).
  useEffect(() => {
    if (authChecking) return;
    if (auth.superAdminLoggedIn && !auth.restaurantOwnerLoggedIn) {
      onNavigate('/super-admin/subscriptions', { replace: true });
      return;
    }
    if (!auth.restaurantOwnerLoggedIn) {
      onNavigate('/restaurant/login', { replace: true });
    }
  }, [auth.restaurantOwnerLoggedIn, auth.superAdminLoggedIn, authChecking, onNavigate]);

  // An active tenant landing on /subscription-expired is sent to the normal subscription page.
  useEffect(() => {
    if (view === 'expired' && access?.accessAllowed) {
      onNavigate('/subscription', { replace: true });
    }
  }, [access?.accessAllowed, view, onNavigate]);

  if (authChecking || !restaurantId) {
    return <AdminWorkspaceSkeleton colorScheme="restaurant" />;
  }

  if (!isBackendApiEnabled()) {
    return (
      <PortalShell onNavigate={onNavigate} onLogout={() => { logoutRestaurantOwner(); onNavigate('/'); }} accessAllowed>
        <p className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800">
          Subscription payments require the Buffet QR backend (VITE_USE_BACKEND_API=true).
        </p>
      </PortalShell>
    );
  }

  const handleLogout = () => {
    logoutRestaurantOwner();
    onNavigate('/', { replace: true });
  };

  return (
    <PortalShell onNavigate={onNavigate} onLogout={handleLogout} accessAllowed={Boolean(access?.accessAllowed)}>
      {view === 'success' ? (
        <PaymentSuccessView search={search} onNavigate={onNavigate} access={access} refreshAccess={refreshAccess} />
      ) : view === 'failed' ? (
        <PaymentFailedView onNavigate={onNavigate} />
      ) : (
        <SubscriptionPlansView
          restaurantId={restaurantId}
          expiredView={view === 'expired'}
          access={access}
          accessLoading={accessLoading}
          onNavigate={onNavigate}
        />
      )}
    </PortalShell>
  );
};

const PortalShell: React.FC<{
  children: React.ReactNode;
  onNavigate: NavigateFn;
  onLogout: () => void;
  accessAllowed: boolean;
}> = ({ children, onNavigate, onLogout, accessAllowed }) => (
  <div className="min-h-screen bg-[#F5F7F6]">
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <MarketingLink to="/" onNavigate={onNavigate} aria-label="Buffet QR home" className="rounded-lg">
          <ServeQRLogo size="sm" darkColor="#161412" />
        </MarketingLink>
        <div className="flex items-center gap-2">
          {accessAllowed && (
            <MarketingLink
              to="/restaurant/dashboard"
              onNavigate={onNavigate}
              className="hidden items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 sm:inline-flex"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Dashboard
            </MarketingLink>
          )}
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" /> Sign out
          </button>
        </div>
      </div>
    </header>
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">{children}</main>
  </div>
);

// ---------------------------------------------------------------------------
// Plans & checkout
// ---------------------------------------------------------------------------

const SubscriptionPlansView: React.FC<{
  restaurantId: string;
  expiredView: boolean;
  access: ReturnType<typeof useSubscriptionAccess>['access'];
  accessLoading: boolean;
  onNavigate: NavigateFn;
}> = ({ restaurantId, expiredView, access, accessLoading, onNavigate }) => {
  const [summary, setSummary] = useState<TenantBillingSummaryDto | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(true);
  const [cycle, setCycle] = useState<'MONTHLY' | 'ANNUAL'>('MONTHLY');
  const [selected, setSelected] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    setLoadingSummary(true);
    try {
      const data = await serveqrApi.billing.getTenantBilling(restaurantId);
      setSummary(data);
      setSummaryError(null);
    } catch (err) {
      setSummaryError(
        err instanceof ApiError && err.statusCode === 403
          ? 'Only the restaurant owner can manage the subscription. Please ask the owner to sign in.'
          : err instanceof Error
          ? err.message
          : 'Unable to load subscription details.'
      );
    } finally {
      setLoadingSummary(false);
    }
  }, [restaurantId]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const plans = useMemo(() => toPlanOptions(summary?.availablePlans ?? []), [summary]);

  useEffect(() => {
    if (!plans.length || selected) return;
    const current = summary?.currentSubscription?.planCode;
    const preferred = plans.find((p) => p.code === current) ?? plans[Math.min(1, plans.length - 1)];
    setSelected(preferred.code);
  }, [plans, selected, summary?.currentSubscription?.planCode]);

  const isLocked = access ? !access.accessAllowed : expiredView;
  const canManage = access?.canManageBilling !== false && !summaryError?.startsWith('Only the restaurant owner');
  const onlineAvailable = Boolean(summary?.gateway.onlinePaymentAvailable);
  const status = access?.status ?? 'NONE';
  const statusStyle = STATUS_STYLE[status] ?? STATUS_STYLE.NONE;
  const selectedPlan = plans.find((p) => p.code === selected) ?? null;

  const handleSubscribe = async () => {
    if (!selectedPlan || paying) return;
    setPayError(null);
    setPaying(true);
    let providerOrderId: string | undefined;
    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto ? `sub_chk_${crypto.randomUUID()}` : undefined;
      const order = await serveqrApi.billing.createCheckoutOrder(restaurantId, {
        planCode: selectedPlan.code,
        billingCycle: cycle,
        idempotencyKey,
      });
      providerOrderId = order.providerOrderId;
      const result = await openRazorpayCheckout({
        keyId: order.keyId,
        amountPaise: order.amountPaise,
        currency: order.currency,
        restaurantName: order.receiverName || 'Buffet QR Platform Billing',
        orderNumber: order.invoiceNumber,
        providerOrderId: order.providerOrderId,
        customerName: order.prefill.name,
        customerPhone: order.prefill.contact,
        customerEmail: order.prefill.email,
        description: `Buffet QR ${order.planName} (${cycle === 'ANNUAL' ? 'Yearly' : 'Monthly'}) Subscription`,
      });
      // Activation happens only after the server verifies the Razorpay signature.
      const verified = await serveqrApi.billing.verifyCheckoutPayment(restaurantId, {
        razorpayOrderId: result.razorpayOrderId,
        razorpayPaymentId: result.razorpayPaymentId,
        razorpaySignature: result.razorpaySignature,
      });
      onNavigate(`/payment-success?invoice=${encodeURIComponent(verified.payment.invoiceNumber)}`, { replace: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Payment was not completed.';
      if (providerOrderId) {
        void serveqrApi.billing
          .recordPaymentFailure(restaurantId, { razorpayOrderId: providerOrderId, failureReason: message })
          .catch(() => undefined);
      }
      if (/cancelled by user/i.test(message)) {
        setPayError('Payment was cancelled. You can try again whenever you are ready.');
      } else {
        try {
          window.sessionStorage.setItem(FAILURE_REASON_KEY, message);
        } catch {
          // ignore
        }
        onNavigate('/payment-failed', { replace: true });
      }
    } finally {
      setPaying(false);
    }
  };

  if (accessLoading && !access) {
    return (
      <div className="flex items-center justify-center gap-3 py-24 text-sm text-slate-600" role="status">
        <Loader2 className="h-5 w-5 animate-spin text-[#087F5B]" aria-hidden="true" /> Loading your subscription…
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {isLocked ? (
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="overflow-hidden rounded-3xl border border-rose-200 bg-gradient-to-br from-rose-50 to-white p-6 sm:p-8"
          aria-labelledby="expired-heading"
        >
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-rose-100">
              <Lock className="h-7 w-7 text-rose-600" aria-hidden="true" />
            </span>
            <div>
              <h1 id="expired-heading" className="font-display text-2xl font-extrabold text-[#121614] sm:text-3xl">
                {access?.isTrial || access?.planCode === 'FREE_TRIAL'
                  ? 'Your free trial has expired'
                  : access?.status === 'SUSPENDED'
                  ? 'Your workspace is suspended'
                  : 'Your subscription is not active'}
              </h1>
              <p className="mt-2 max-w-2xl text-slate-600">
                {access?.endsAt ? <>It ended on <strong>{formatAccessDate(access.endsAt)}</strong>. </> : null}
                Dashboard operations and customer QR ordering for <strong>{access?.restaurantName ?? 'your restaurant'}</strong> are
                paused. <strong>Your menus, tables, orders and settings are safe</strong> — subscribe to any plan below and full
                access is restored immediately after payment.
              </p>
            </div>
          </div>
        </motion.section>
      ) : (
        <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#087F5B]">Subscription</p>
            <h1 className="mt-1 font-display text-2xl font-extrabold text-[#121614] sm:text-3xl">Plans & billing</h1>
            <p className="mt-1 text-slate-600">{access?.restaurantName}</p>
          </div>
        </section>
      )}

      {access && (
        <section className="grid gap-4 sm:grid-cols-3" aria-label="Current subscription">
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Status</p>
            <span className={`mt-2 inline-flex rounded-full px-2.5 py-1 text-xs font-bold ring-1 ${statusStyle.tone}`}>{statusStyle.label}</span>
            <p className="mt-2 text-sm text-slate-600">{access.planName ?? '—'}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">{access.isTrial ? 'Trial ends' : 'Valid until'}</p>
            <p className="mt-2 flex items-center gap-2 font-display text-lg font-bold text-[#121614]">
              <CalendarClock className="h-5 w-5 text-slate-400" aria-hidden="true" /> {formatAccessDate(access.endsAt)}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Days remaining</p>
            <p className={`mt-2 flex items-center gap-2 font-display text-lg font-bold ${access.accessAllowed ? 'text-[#121614]' : 'text-rose-600'}`}>
              <Clock3 className="h-5 w-5 text-slate-400" aria-hidden="true" /> {access.daysRemaining ?? '—'}
            </p>
          </div>
        </section>
      )}

      {summaryError ? (
        <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800">
          {summaryError}
          {canManage && (
            <button type="button" onClick={() => void loadSummary()} className="ml-3 inline-flex items-center gap-1 font-semibold underline">
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Retry
            </button>
          )}
        </div>
      ) : (
        <section aria-labelledby="choose-plan-heading" className={loadingSummary ? 'opacity-60' : ''} aria-busy={loadingSummary}>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <h2 id="choose-plan-heading" className="font-display text-xl font-bold text-[#121614]">
              Choose your plan
            </h2>
            <div role="radiogroup" aria-label="Billing period" className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
              {(['MONTHLY', 'ANNUAL'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={cycle === c}
                  onClick={() => setCycle(c)}
                  className={`rounded-lg px-4 py-2 text-sm font-semibold ${cycle === c ? 'bg-[#121614] text-white' : 'text-slate-600'}`}
                >
                  {c === 'MONTHLY' ? 'Monthly' : 'Yearly'}
                </button>
              ))}
            </div>
          </div>

          <div role="radiogroup" aria-label="Plans" className={`mt-5 grid gap-4 ${plans.length >= 3 ? 'lg:grid-cols-3' : 'md:grid-cols-2'}`}>
            {plans.map((plan) => {
              const isSelected = plan.code === selected;
              const price = cycle === 'MONTHLY' ? plan.monthlyPriceInr : plan.annualPriceInr;
              return (
                <button
                  key={plan.code}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => setSelected(plan.code)}
                  className={`flex h-full flex-col rounded-2xl border bg-white p-6 text-left transition-all ${
                    isSelected ? 'border-[#087F5B] ring-2 ring-[#087F5B]/30 shadow-[0_20px_40px_-28px_rgba(8,127,91,0.7)]' : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="font-display text-lg font-bold text-[#121614]">{plan.name}</span>
                    <span
                      className={`flex h-5 w-5 items-center justify-center rounded-full border-2 ${isSelected ? 'border-[#087F5B] bg-[#087F5B]' : 'border-slate-300'}`}
                      aria-hidden="true"
                    >
                      {isSelected && <Check className="h-3 w-3 text-white" />}
                    </span>
                  </div>
                  <p className="mt-3">
                    <span className="font-display text-3xl font-extrabold text-[#121614]">{formatInr(price)}</span>
                    <span className="text-sm text-slate-500">/{cycle === 'MONTHLY' ? 'month' : 'year'}</span>
                  </p>
                  <ul className="mt-4 space-y-2 text-sm">
                    {describePlanFeatures(plan.featureConfig).map((f) => (
                      <li key={f} className="flex gap-2 text-slate-700">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#087F5B]" aria-hidden="true" /> {f}
                      </li>
                    ))}
                  </ul>
                </button>
              );
            })}
            {!loadingSummary && plans.length === 0 && (
              <p className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
                No subscription plans are available right now. Please contact Buffet QR support.
              </p>
            )}
          </div>

          {payError && (
            <div role="alert" className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              {payError}
            </div>
          )}

          <div className="mt-6 flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3 text-sm text-slate-600">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#087F5B]" aria-hidden="true" />
              <p>
                Secure payment via Razorpay (UPI, cards, net banking). Your plan is activated only after the payment is verified.
                The final amount, including any custom pricing, is confirmed at checkout. GST invoice available after payment.
              </p>
            </div>
            {onlineAvailable ? (
              <button
                type="button"
                onClick={() => void handleSubscribe()}
                disabled={!selectedPlan || paying || !canManage}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#087F5B] px-6 py-3 text-sm font-semibold text-white hover:bg-[#06674A] disabled:opacity-60"
              >
                {paying && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                {paying ? 'Processing…' : 'Subscribe Now'}
              </button>
            ) : (
              <p className="shrink-0 text-sm font-medium text-amber-700">
                Online payment is currently unavailable.
                {summary?.gateway.supportEmail ? (
                  <>
                    {' '}
                    Contact{' '}
                    <a className="underline" href={`mailto:${summary.gateway.supportEmail}`}>
                      {summary.gateway.supportEmail}
                    </a>
                  </>
                ) : null}
              </p>
            )}
          </div>
        </section>
      )}

      {summary && summary.paymentHistory.length > 0 && (
        <section aria-labelledby="history-heading" className="rounded-2xl border border-slate-200 bg-white">
          <h2 id="history-heading" className="border-b border-slate-200 px-5 py-4 font-display text-base font-bold text-[#121614]">
            Payment history
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wider text-slate-500">
                <tr>
                  <th scope="col" className="px-5 py-3 font-semibold">Invoice</th>
                  <th scope="col" className="px-5 py-3 font-semibold">Date</th>
                  <th scope="col" className="px-5 py-3 font-semibold">Plan</th>
                  <th scope="col" className="px-5 py-3 font-semibold">Amount</th>
                  <th scope="col" className="px-5 py-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summary.paymentHistory.slice(0, 12).map((p: any) => (
                  <tr key={p.invoiceNumber}>
                    <td className="px-5 py-3 font-mono text-xs">{p.invoiceNumber}</td>
                    <td className="px-5 py-3">{formatAccessDate(p.paidAt ?? p.createdAt ?? p.issuedAt)}</td>
                    <td className="px-5 py-3">{p.planName ?? p.planCode ?? '—'}</td>
                    <td className="px-5 py-3">{formatInr(Number(p.amountInr ?? p.amount ?? 0))}</td>
                    <td className="px-5 py-3 text-xs font-semibold">{p.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Payment result pages
// ---------------------------------------------------------------------------

const PaymentSuccessView: React.FC<{
  search: string;
  onNavigate: NavigateFn;
  access: ReturnType<typeof useSubscriptionAccess>['access'];
  refreshAccess: () => Promise<void>;
}> = ({ search, onNavigate, access, refreshAccess }) => {
  const invoice = new URLSearchParams(search).get('invoice');
  const { refreshFromBackend } = useServeQR();

  // Re-read server state: the subscription is ACTIVE only once verification has been recorded.
  useEffect(() => {
    void refreshAccess();
    void refreshFromBackend();
    const t1 = window.setTimeout(() => void refreshAccess(), 2500);
    const t2 = window.setTimeout(() => void refreshAccess(), 6000);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const active = Boolean(access?.accessAllowed);

  return (
    <motion.section
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      className="mx-auto max-w-lg rounded-3xl border border-slate-200 bg-white p-8 text-center"
    >
      <CheckCircle2 className="mx-auto h-14 w-14 text-[#087F5B]" aria-hidden="true" />
      <h1 className="mt-5 font-display text-2xl font-extrabold text-[#121614]">Payment successful</h1>
      <p className="mt-2 text-slate-600">
        {active ? (
          <>
            Your <strong>{access?.planName}</strong> subscription is <strong>active</strong> until{' '}
            <strong>{formatAccessDate(access?.endsAt)}</strong>. A confirmation email is on its way.
          </>
        ) : (
          'We are confirming your payment with the gateway. This usually takes a few seconds.'
        )}
      </p>
      {invoice && (
        <p className="mt-4 text-sm text-slate-500">
          Invoice <span className="font-mono font-semibold text-slate-700">{invoice}</span>
        </p>
      )}
      <div className="mt-7 flex flex-col gap-2 sm:flex-row sm:justify-center">
        <button
          type="button"
          disabled={!active}
          onClick={() => onNavigate('/restaurant/dashboard', { replace: true })}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#087F5B] px-6 py-3 text-sm font-semibold text-white hover:bg-[#06674A] disabled:opacity-60"
        >
          {!active && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          Go to dashboard
        </button>
        <MarketingLink
          to="/subscription"
          onNavigate={onNavigate}
          className="rounded-xl border border-slate-300 px-6 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          View subscription
        </MarketingLink>
      </div>
    </motion.section>
  );
};

const PaymentFailedView: React.FC<{ onNavigate: NavigateFn }> = ({ onNavigate }) => {
  const [reason] = useState<string | null>(() => {
    try {
      const r = window.sessionStorage.getItem(FAILURE_REASON_KEY);
      window.sessionStorage.removeItem(FAILURE_REASON_KEY);
      return r;
    } catch {
      return null;
    }
  });

  return (
    <motion.section
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      className="mx-auto max-w-lg rounded-3xl border border-slate-200 bg-white p-8 text-center"
      role="alert"
    >
      <XCircle className="mx-auto h-14 w-14 text-rose-500" aria-hidden="true" />
      <h1 className="mt-5 font-display text-2xl font-extrabold text-[#121614]">Payment failed</h1>
      <p className="mt-2 text-slate-600">
        Your payment could not be completed and your subscription has not been changed. No amount is captured for failed
        payments; if money was debited, it is refunded automatically by your bank.
      </p>
      {reason && (
        <p className="mt-4 flex items-start justify-center gap-2 rounded-xl bg-rose-50 p-3 text-left text-sm text-rose-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {reason}
        </p>
      )}
      <button
        type="button"
        onClick={() => onNavigate('/subscription', { replace: true })}
        className="mt-7 inline-flex items-center justify-center gap-2 rounded-xl bg-[#087F5B] px-6 py-3 text-sm font-semibold text-white hover:bg-[#06674A]"
      >
        <RefreshCw className="h-4 w-4" aria-hidden="true" /> Try again
      </button>
    </motion.section>
  );
};

export default BillingPortal;
