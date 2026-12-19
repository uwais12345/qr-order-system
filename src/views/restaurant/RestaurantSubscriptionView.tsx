import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  CreditCard,
  Loader2,
  ReceiptText,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  computeSubscriptionValidity,
  formatCurrency,
  getEffectiveSubscriptionAmount,
  getPlanConfig,
} from '../../domain/serveqrLogic';
import type { Restaurant, SubscriptionPaymentStatus } from '../../domain/types';
import { useServeQR } from '../../store/ServeQRStore';
import { isBackendApiEnabled, isRouteNotFoundError, serveqrApi } from '../../services/apiClient';
import { openRazorpayCheckout } from '../../services/razorpayCheckout';
import type {
  BillingInvoiceDto,
  TenantBillingSummaryDto,
} from '../../services/subscriptionInvoice';
import { StatusLabel } from '../../components/StatusText';
import { SubscriptionInvoiceModal } from '../../components/SubscriptionInvoiceModal';
import { useConfirm } from '../../components/common/ConfirmDialog';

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
  const { state, refreshFromBackend } = useServeQR();
  const { confirm } = useConfirm();
  const backendMode = isBackendApiEnabled();

  const [billingSummary, setBillingSummary] = useState<TenantBillingSummaryDto | null>(null);
  const [billingApiUnavailable, setBillingApiUnavailable] = useState(false);
  const [loadingBilling, setLoadingBilling] = useState(false);
  const [selectedCycle, setSelectedCycle] = useState<'MONTHLY' | 'ANNUAL'>(
    restaurant.billingCycle === 'Annual' ? 'ANNUAL' : 'MONTHLY'
  );
  const [paying, setPaying] = useState(false);
  const [authorizingMandate, setAuthorizingMandate] = useState(false);
  const [syncingMandate, setSyncingMandate] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const [activeInvoice, setActiveInvoice] = useState<BillingInvoiceDto | null>(null);
  const [invoiceLoading, setInvoiceLoading] = useState(false);
  const [invoiceError, setInvoiceError] = useState<string | null>(null);

  const loadBillingSummary = useCallback(async () => {
    if (!backendMode || !restaurant.id) {
      setBillingSummary(null);
      setBillingApiUnavailable(false);
      return;
    }
    setLoadingBilling(true);
    try {
      const data = await serveqrApi.billing.getTenantBilling(restaurant.id);
      setBillingSummary(data);
      setBillingApiUnavailable(false);
      setActionError(null);
      if (data.currentSubscription?.billingCycle === 'ANNUAL') {
        setSelectedCycle('ANNUAL');
      } else if (data.currentSubscription?.billingCycle === 'MONTHLY') {
        setSelectedCycle('MONTHLY');
      }
    } catch (err) {
      if (isRouteNotFoundError(err)) {
        // Older backend builds do not mount /restaurants/:id/billing yet; fall back cleanly
        // to the hydrated workspace subscription fields without surfacing a route-not-found error.
        setBillingSummary(null);
        setBillingApiUnavailable(true);
        setActionError(null);
        return;
      }
      setActionError(
        err instanceof Error ? err.message : 'Unable to load subscription billing summary.'
      );
    } finally {
      setLoadingBilling(false);
    }
  }, [backendMode, restaurant.id]);

  useEffect(() => {
    void loadBillingSummary();
  }, [loadBillingSummary]);

  const planConfig = getPlanConfig(restaurant.subscriptionPlan, state.planCatalog);
  const now = new Date();
  const validity = computeSubscriptionValidity(
    restaurant.subscriptionStatus,
    restaurant.subscriptionExpiryDate,
    now
  );
  const fallbackPricing = getEffectiveSubscriptionAmount(restaurant);

  const subInfo = billingSummary?.currentSubscription;
  const gatewayInfo = billingSummary?.gateway;
  const nextPayInfo = billingSummary?.nextPayment;

  const monthlyRate = subInfo?.monthlyRateInr ?? restaurant.customMonthlyPriceInr ?? fallbackPricing.amountInr;
  const annualRate = subInfo?.annualRateInr ?? restaurant.customAnnualPriceInr ?? monthlyRate * 10;
  const payableAmountInr = selectedCycle === 'ANNUAL' ? annualRate : monthlyRate;
  const nextBillingDateStr =
    subInfo?.nextBillingAt?.slice(0, 10) ||
    nextPayInfo?.dueDate?.slice(0, 10) ||
    restaurant.subscriptionExpiryDate;
  const paymentMethodOnFile =
    subInfo?.paymentMethodLabel ||
    (gatewayInfo?.onlinePaymentAvailable ? 'Razorpay (UPI / Card / NetBanking)' : 'Managed Billing');
  const cancelAtPeriodEnd = Boolean(subInfo?.cancelAtPeriodEnd);

  const startMs = parseDateValue(restaurant.subscriptionStartDate);
  const expiryMs = parseDateValue(restaurant.subscriptionExpiryDate);
  const totalDays =
    startMs !== null && expiryMs !== null && expiryMs > startMs
      ? Math.max(1, Math.round((expiryMs - startMs) / (24 * 60 * 60 * 1000)))
      : 1;
  const remainingPct = validity.isExpired
    ? 0
    : Math.max(0, Math.min(100, Math.round((validity.daysRemaining / totalDays) * 100)));

  const handleOpenInvoice = async (invoiceNumber: string) => {
    setActiveInvoice(null);
    setInvoiceError(null);
    if (!backendMode) {
      setInvoiceError('Downloadable tax invoices require live backend mode.');
      return;
    }
    setInvoiceLoading(true);
    try {
      const inv = await serveqrApi.billing.getTenantInvoice(restaurant.id, invoiceNumber);
      setActiveInvoice(inv);
    } catch (err) {
      if (isRouteNotFoundError(err)) {
        setBillingApiUnavailable(true);
        setInvoiceError('Downloadable tax invoices will activate once the billing backend is updated.');
        return;
      }
      setInvoiceError(err instanceof Error ? err.message : 'Unable to load invoice details.');
    } finally {
      setInvoiceLoading(false);
    }
  };

  const handleMissingBillingRoute = (err: unknown, message: string): boolean => {
    if (!isRouteNotFoundError(err)) return false;
    setBillingSummary(null);
    setBillingApiUnavailable(true);
    setActionError(message);
    return true;
  };

  const handlePaySubscription = async () => {
    if (paying || !backendMode) return;
    setActionError(null);
    setActionNotice(null);
    setPaying(true);

    let createdOrderId: string | undefined;
    try {
      const orderSession = await serveqrApi.billing.createCheckoutOrder(restaurant.id, {
        billingCycle: selectedCycle,
      });
      createdOrderId = orderSession.providerOrderId;

      const checkoutResult = await openRazorpayCheckout({
        keyId: orderSession.keyId,
        amountPaise: orderSession.amountPaise,
        currency: orderSession.currency,
        restaurantName: orderSession.receiverName || 'Buffet QR Platform Billing',
        orderNumber: orderSession.invoiceNumber,
        providerOrderId: orderSession.providerOrderId,
        customerName: orderSession.prefill.name || restaurant.ownerName,
        customerPhone: orderSession.prefill.contact || restaurant.ownerPhone,
        customerEmail: orderSession.prefill.email || restaurant.ownerEmail,
        description: `Buffet QR ${orderSession.planName} (${
          selectedCycle === 'ANNUAL' ? 'Annual' : 'Monthly'
        }) Subscription`,
      });

      const verified = await serveqrApi.billing.verifyCheckoutPayment(restaurant.id, {
        razorpayOrderId: checkoutResult.razorpayOrderId,
        razorpayPaymentId: checkoutResult.razorpayPaymentId,
        razorpaySignature: checkoutResult.razorpaySignature,
      });

      setActionNotice(
        `Payment verified (${verified.payment.invoiceNumber}). Your subscription is active through ${
          verified.subscription?.endsAt?.slice(0, 10) || 'the new billing cycle'
        }.`
      );
      await Promise.all([loadBillingSummary(), refreshFromBackend()]);
    } catch (err) {
      if (
        handleMissingBillingRoute(
          err,
          'Online subscription checkout is pending backend deployment on this server.'
        )
      ) {
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Subscription payment was not completed.';
      if (createdOrderId) {
        void serveqrApi.billing
          .recordPaymentFailure(restaurant.id, {
            razorpayOrderId: createdOrderId,
            failureReason: message,
          })
          .then(() => loadBillingSummary())
          .catch(() => {});
      }
      setActionError(message);
    } finally {
      setPaying(false);
    }
  };

  const handleEnableAutoPayMandate = async () => {
    if (authorizingMandate || paying || !backendMode) return;
    setActionError(null);
    setActionNotice(null);
    setAuthorizingMandate(true);

    let createdSubId: string | undefined;
    try {
      const subSession = await serveqrApi.billing.createRecurringSubscription(restaurant.id, {
        billingCycle: selectedCycle,
      });
      createdSubId = subSession.providerSubscriptionId;

      const checkoutResult = await openRazorpayCheckout({
        keyId: subSession.keyId,
        amountPaise: subSession.amountPaise,
        currency: subSession.currency,
        restaurantName: subSession.receiverName || 'Buffet QR Platform Billing',
        orderNumber: subSession.invoiceNumber,
        subscriptionId: subSession.providerSubscriptionId,
        customerName: subSession.prefill.name || restaurant.ownerName,
        customerPhone: subSession.prefill.contact || restaurant.ownerPhone,
        customerEmail: subSession.prefill.email || restaurant.ownerEmail,
        description: `Buffet QR ${subSession.planName} (${
          selectedCycle === 'ANNUAL' ? 'Annual' : 'Monthly'
        }) Auto-Pay`,
      });

      const verified = await serveqrApi.billing.verifySubscriptionMandate(restaurant.id, {
        razorpaySubscriptionId:
          checkoutResult.razorpaySubscriptionId || subSession.providerSubscriptionId,
        razorpayPaymentId: checkoutResult.razorpayPaymentId,
        razorpaySignature: checkoutResult.razorpaySignature,
      });

      setActionNotice(
        `Auto-Pay mandate enabled (${verified.payment.invoiceNumber}). Recurring renewal is active through ${
          verified.subscription?.endsAt?.slice(0, 10) || 'the active term'
        }.`
      );
      await Promise.all([loadBillingSummary(), refreshFromBackend()]);
    } catch (err) {
      if (
        handleMissingBillingRoute(
          err,
          'Auto-Pay mandate authorization is pending backend deployment.'
        )
      ) {
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Auto-Pay mandate authorization did not complete.';
      if (createdSubId) {
        void serveqrApi.billing
          .recordPaymentFailure(restaurant.id, {
            razorpaySubscriptionId: createdSubId,
            failureReason: message,
          })
          .then(() => loadBillingSummary())
          .catch(() => {});
      }
      setActionError(message);
    } finally {
      setAuthorizingMandate(false);
    }
  };

  const handleSyncMandateStatus = async () => {
    const subIdentifier = subInfo?.providerSubscriptionId || subInfo?.id;
    if (!subIdentifier || syncingMandate || !backendMode) return;
    setSyncingMandate(true);
    setActionError(null);
    try {
      const status = await serveqrApi.billing.getSubscriptionStatus(restaurant.id, subIdentifier);
      setActionNotice(
        `Subscription mandate synced: ${status.mandateStatus || status.status}${
          status.nextBillingAt ? ` · Next renewal ${status.nextBillingAt.slice(0, 10)}` : ''
        }.`
      );
      await Promise.all([loadBillingSummary(), refreshFromBackend()]);
    } catch (err) {
      if (
        handleMissingBillingRoute(
          err,
          'Mandate status sync is pending backend deployment.'
        )
      ) {
        return;
      }
      setActionError(
        err instanceof Error ? err.message : 'Unable to refresh subscription mandate status.'
      );
    } finally {
      setSyncingMandate(false);
    }
  };

  const handleCancelOrResume = async (action: 'CANCEL_AT_PERIOD_END' | 'RESUME') => {
    if (cancelling || !backendMode) return;
    if (action === 'CANCEL_AT_PERIOD_END') {
      const confirmed = await confirm({
        title: 'Cancel Auto-Renewal?',
        description: `Your ${restaurant.subscriptionPlan} plan will remain active until ${nextBillingDateStr} and will not auto-renew afterward.`,
        variant: 'warning',
        confirmLabel: 'Schedule Cancellation',
        cancelLabel: 'Keep Subscription',
      });
      if (!confirmed) return;
    }

    setCancelling(true);
    setActionError(null);
    setActionNotice(null);
    try {
      await serveqrApi.billing.cancelOrResumeSubscription(restaurant.id, {
        action,
        reason:
          action === 'CANCEL_AT_PERIOD_END'
            ? 'Requested by Restaurant Owner via My Subscription'
            : undefined,
      });
      setActionNotice(
        action === 'CANCEL_AT_PERIOD_END'
          ? `Subscription cancellation scheduled for ${nextBillingDateStr}.`
          : 'Auto-renewal has been resumed for your workspace.'
      );
      await loadBillingSummary();
    } catch (err) {
      if (
        handleMissingBillingRoute(
          err,
          'Self-service subscription renewal updates require the updated billing backend.'
        )
      ) {
        return;
      }
      setActionError(
        err instanceof Error ? err.message : 'Unable to update subscription renewal setting.'
      );
    } finally {
      setCancelling(false);
    }
  };

  const canUseOnlineBilling = backendMode && !billingApiUnavailable && billingSummary !== null;

  const paymentRows =
    billingSummary?.paymentHistory && billingSummary.paymentHistory.length > 0
      ? billingSummary.paymentHistory
      : restaurant.subscriptionBillingHistory.map((inv) => ({
          invoiceNumber: inv.id,
          planCode: restaurant.subscriptionPlan.toUpperCase(),
          planName: restaurant.subscriptionPlan,
          billingCycle: inv.billingCycle.toUpperCase(),
          amountInr: inv.amountInr,
          currency: 'INR',
          status: (inv.status === 'Paid' ? 'SUCCEEDED' : inv.status === 'Overdue' ? 'FAILED' : 'PENDING') as
            | 'SUCCEEDED'
            | 'FAILED'
            | 'PENDING',
          paymentMethod: 'PLATFORM_BILLED',
          methodSummary: inv.description,
          providerOrderRef: null,
          providerPaymentRef: null,
          failureReason: inv.status === 'Overdue' ? 'Payment overdue' : null,
          periodStart: null,
          periodEnd: null,
          paidAt: inv.date,
          failedAt: null,
          createdAt: inv.date,
        }));

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <nav aria-label="Breadcrumb" className="mb-1.5">
            <ol className="flex min-w-0 items-center gap-2 text-xs text-slate-500">
              <li className="max-w-[200px] truncate">{restaurant.name}</li>
              <li aria-hidden="true" className="text-slate-300">/</li>
              <li aria-current="page" className="font-medium text-slate-700">My Subscription</li>
            </ol>
          </nav>
          <h2 className="font-display text-2xl font-bold text-[#172B4D]">
            My Subscription &amp; Billing
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            View your active Buffet QR plan, next billing date, payment history, downloadable invoices,
            and make instant Razorpay subscription payments for {restaurant.name}.
          </p>
        </div>
        {gatewayInfo?.receiverName ? (
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-[#087F5B] self-start sm:self-auto whitespace-nowrap shrink-0">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            Billed by {gatewayInfo.receiverName}
          </div>
        ) : (
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-medium text-slate-600 self-start sm:self-auto whitespace-nowrap shrink-0">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-slate-400" />
            Managed by Super Admin
          </div>
        )}
      </div>

      {/* Feedback Alerts */}
      {actionError && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-red-50 border border-red-200 flex items-start gap-3 text-xs sm:text-sm text-red-900"
        >
          <XCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="font-bold">Billing Action Attention Needed</p>
            <p className="text-xs text-red-800 mt-0.5">{actionError}</p>
          </div>
        </div>
      )}

      {actionNotice && (
        <div
          role="status"
          className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-3 text-xs sm:text-sm text-emerald-950"
        >
          <CheckCircle2 className="w-5 h-5 text-[#087F5B] shrink-0 mt-0.5" />
          <p className="font-medium">{actionNotice}</p>
        </div>
      )}

      {/* Inactive / Failed Payment / Cancel Scheduled Alert */}
      {!validity.isOrderAcceptanceAllowed ? (
        <div
          role="alert"
          className="p-4 rounded-xl bg-red-50 border border-red-200 flex items-start justify-between gap-3 flex-wrap"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <div className="text-sm">
              <p className="font-bold text-red-900">
                Subscription is {validity.effectiveStatus} — New QR Ordering Paused
              </p>
              <p className="text-xs text-red-800 mt-1 leading-relaxed">
                Complete your subscription payment below to reactivate live QR ordering immediately
                across all tables.
              </p>
            </div>
          </div>
          {backendMode && gatewayInfo?.onlinePaymentAvailable && (
            <button
              type="button"
              disabled={paying}
              onClick={() => void handlePaySubscription()}
              className="px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:control-inverse-muted rounded-lg cursor-pointer shrink-0"
            >
              {paying ? 'Opening Checkout...' : `Pay ${formatCurrency(payableAmountInr)} Now`}
            </button>
          )}
        </div>
      ) : nextPayInfo?.latestFailedInvoice && (
        <div
          role="status"
          className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start justify-between gap-3 flex-wrap"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-sm">
              <p className="font-bold text-amber-950">
                Last Payment Attempt Failed ({nextPayInfo.latestFailedInvoice.invoiceNumber})
              </p>
              <p className="text-xs text-amber-900 mt-1">
                {nextPayInfo.latestFailedInvoice.failureReason ||
                  'Your most recent renewal charge failed. Retry payment with Razorpay to avoid service interruption.'}
              </p>
            </div>
          </div>
          {backendMode && gatewayInfo?.onlinePaymentAvailable && (
            <button
              type="button"
              disabled={paying}
              onClick={() => void handlePaySubscription()}
              className="px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 disabled:control-inverse-muted rounded-lg cursor-pointer shrink-0"
            >
              {paying ? 'Retrying...' : 'Retry Payment'}
            </button>
          )}
        </div>
      )}

      {/* Membership & Payment Action Card */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="bg-[#172B4D] text-white px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                My Plan
              </span>
              <StatusLabel status={validity.effectiveStatus} badge />
              {(subInfo?.hasCustomPricing ?? restaurant.hasCustomPricing) && (
                <span className="px-2 py-0.5 text-[11px] font-semibold rounded bg-white/15 text-white">
                  Custom Rate
                </span>
              )}
              {cancelAtPeriodEnd && (
                <span className="px-2 py-0.5 text-[11px] font-semibold rounded bg-amber-400/20 text-amber-200 border border-amber-300/30">
                  Cancels on {formatSubscriptionDate(nextBillingDateStr)}
                </span>
              )}
            </div>
            <h3 className="font-display text-2xl font-bold mt-1.5">
              Buffet QR {subInfo?.planName ?? restaurant.subscriptionPlan}
            </h3>
            <p className="text-xs text-slate-300 mt-0.5">{planConfig.audience}</p>
          </div>

          <div className="sm:text-right">
            <p className="text-xs text-slate-300">
              {selectedCycle === 'ANNUAL' ? 'Annual' : 'Monthly'} Subscription Rate
            </p>
            <p className="font-mono text-3xl font-bold text-white tabular-nums mt-0.5">
              {formatCurrency(payableAmountInr)}
              <span className="text-xs font-sans font-normal text-emerald-300">
                {selectedCycle === 'ANNUAL' ? '/year' : '/month'}
              </span>
            </p>
            <p className="text-[11px] text-slate-300 mt-0.5">
              Current Status: <span className="font-semibold text-white">{restaurant.subscriptionPaymentStatus}</span>
            </p>
          </div>
        </div>

        <div className="p-4 sm:p-6 space-y-5">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
              <p className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                Next Billing Date
              </p>
              <p className="font-mono font-bold text-sm text-[#172B4D] mt-1 tabular-nums">
                {nextBillingDateStr}
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
              <p className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5 text-slate-400" />
                Payment Method
              </p>
              <p className="font-semibold text-xs sm:text-sm text-[#172B4D] mt-1 truncate">
                {paymentMethodOnFile}
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
              <p className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                Current Term Start
              </p>
              <p className="font-mono font-bold text-sm text-[#172B4D] mt-1 tabular-nums">
                {subInfo?.startsAt?.slice(0, 10) || restaurant.subscriptionStartDate}
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
              <p className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-slate-400" />
                Remaining
              </p>
              <p
                className={`font-mono font-bold text-sm mt-1 tabular-nums ${
                  validity.isOrderAcceptanceAllowed ? 'text-[#087F5B]' : 'text-red-700'
                }`}
              >
                {validity.validitySummary}
              </p>
            </div>
          </div>

          {/* Validity Progress Bar */}
          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="font-medium text-slate-600">Current Billing Term Validity</span>
              <span className="font-mono font-semibold text-[#172B4D] tabular-nums">
                {remainingPct}% remaining
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  !validity.isOrderAcceptanceAllowed
                    ? 'bg-red-500'
                    : validity.effectiveStatus === 'EXPIRING SOON'
                    ? 'bg-amber-500'
                    : 'bg-[#087F5B]'
                }`}
                style={{ width: `${remainingPct}%` }}
              />
            </div>
          </div>

          {/* Payment Sender Actions (Pay via Razorpay & Cancel/Resume) */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-bold text-[#172B4D]">
                Pay or Renew Subscription via Razorpay
              </p>
              <p className="text-[11px] text-slate-600">
                Choose billing frequency to pay with UPI, Card, or NetBanking directly to{' '}
                <strong>{gatewayInfo?.receiverName || 'Buffet QR Platform Billing'}</strong>.
              </p>
            </div>

            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="inline-flex p-1 bg-white border border-slate-200 rounded-lg">
                {(['MONTHLY', 'ANNUAL'] as const).map((cycle) => (
                  <button
                    key={cycle}
                    type="button"
                    onClick={() => setSelectedCycle(cycle)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                      selectedCycle === cycle
                        ? 'bg-[#172B4D] text-white'
                        : 'text-slate-600 hover:text-[#172B4D]'
                    }`}
                  >
                    {cycle === 'MONTHLY'
                      ? `Monthly (${formatCurrency(monthlyRate)})`
                      : `Annual (${formatCurrency(annualRate)})`}
                  </button>
                ))}
              </div>

              {canUseOnlineBilling ? (
                <>
                  <button
                    type="button"
                    disabled={paying || authorizingMandate || loadingBilling || !gatewayInfo?.onlinePaymentAvailable}
                    onClick={() => void handlePaySubscription()}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] disabled:control-inverse-muted rounded-lg cursor-pointer"
                  >
                    {paying ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Opening Razorpay...</span>
                      </>
                    ) : (
                      <>
                        <CreditCard className="w-4 h-4" />
                        <span>Pay {formatCurrency(payableAmountInr)} Now</span>
                      </>
                    )}
                  </button>

                  {!(subInfo?.mandateStatus === 'ACTIVE' && !cancelAtPeriodEnd) && (
                    <button
                      type="button"
                      disabled={paying || authorizingMandate || loadingBilling || !gatewayInfo?.onlinePaymentAvailable}
                      onClick={() => void handleEnableAutoPayMandate()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[42px] text-xs font-semibold text-[#172B4D] bg-white border border-slate-300 hover:bg-slate-100 disabled:control-muted rounded-lg cursor-pointer"
                    >
                      {authorizingMandate ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Authorizing Auto-Pay...</span>
                        </>
                      ) : (
                        <>
                          <RotateCcw className="w-4 h-4" />
                          <span>Enable Auto-Pay</span>
                        </>
                      )}
                    </button>
                  )}

                  {subInfo?.providerSubscriptionId && (
                    <button
                      type="button"
                      disabled={syncingMandate}
                      onClick={() => void handleSyncMandateStatus()}
                      className="inline-flex items-center gap-1.5 px-3 py-2.5 min-h-[42px] text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 disabled:control-muted rounded-lg cursor-pointer"
                      title={`Razorpay Subscription: ${subInfo.providerSubscriptionId}`}
                    >
                      {syncingMandate ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="w-3.5 h-3.5 text-[#087F5B]" />
                      )}
                      <span>
                        {subInfo.mandateStatus === 'ACTIVE'
                          ? 'Auto-Pay Active'
                          : subInfo.mandateStatus === 'PENDING_AUTH'
                          ? 'Mandate Pending'
                          : 'Sync Mandate'}
                      </span>
                    </button>
                  )}
                </>
              ) : (
                <span className="text-xs text-slate-500 font-medium">
                  {loadingBilling
                    ? 'Checking live billing availability...'
                    : billingApiUnavailable
                    ? 'Managed by Super Admin · Online checkout activates after backend update'
                    : 'Connect live backend for Razorpay Checkout'}
                </span>
              )}

              {canUseOnlineBilling && gatewayInfo?.allowSelfCancel && subInfo && (
                cancelAtPeriodEnd ? (
                  <button
                    type="button"
                    disabled={cancelling}
                    onClick={() => void handleCancelOrResume('RESUME')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[42px] text-xs font-semibold text-[#087F5B] bg-white border border-emerald-300 hover:bg-emerald-50 rounded-lg cursor-pointer disabled:control-muted"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Resume Auto-Renew
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={cancelling}
                    onClick={() => void handleCancelOrResume('CANCEL_AT_PERIOD_END')}
                    className="px-3.5 py-2.5 min-h-[42px] text-xs font-semibold text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-lg cursor-pointer disabled:control-muted"
                  >
                    Cancel Subscription
                  </button>
                )
              )}
            </div>
          </div>

          {/* Included Plan Features */}
          <div className="pt-4 border-t border-slate-100">
            <h4 className="font-display text-sm font-bold text-[#172B4D] mb-3">
              Included in {subInfo?.planName ?? restaurant.subscriptionPlan} Plan
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {planConfig.features.map((feature) => (
                <div
                  key={feature}
                  className="flex items-start gap-2 text-xs sm:text-sm text-slate-700"
                >
                  <CheckCircle2 className="w-4 h-4 text-[#087F5B] shrink-0 mt-0.5" />
                  <span>{feature}</span>
                </div>
              ))}
            </div>
            <p className="mt-4 text-xs text-slate-500 font-mono">
              Plan Limits: Up to {planConfig.maxBranches} branch
              {planConfig.maxBranches > 1 ? 'es' : ''} · {planConfig.maxTables} QR dining tables
            </p>
          </div>
        </div>
      </section>

      {/* Payment History & Invoices */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ReceiptText className="w-4 h-4 text-[#087F5B]" />
            <h3 className="font-display text-base font-bold text-[#172B4D]">
              Payment History &amp; Invoices
            </h3>
          </div>
          <span className="text-xs text-slate-500">
            {paymentRows.length} record{paymentRows.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-100 text-xs font-semibold text-slate-500">
                <th className="py-3 px-6">Invoice ID</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Plan &amp; Method</th>
                <th className="py-3 px-4 text-right">Amount</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-6 text-right">Invoice</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paymentRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-xs text-slate-500">
                    No subscription invoices recorded yet.
                  </td>
                </tr>
              ) : (
                paymentRows.map((inv) => (
                  <tr key={inv.invoiceNumber}>
                    <td className="py-3 px-6 font-mono text-xs font-semibold text-[#172B4D] whitespace-nowrap">
                      {inv.invoiceNumber}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap tabular-nums">
                      {(inv.paidAt || inv.failedAt || inv.createdAt).slice(0, 10)}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">
                      <p className="font-semibold text-[#172B4D]">
                        {inv.planName} ({inv.billingCycle === 'ANNUAL' ? 'Annual' : 'Monthly'})
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {inv.methodSummary || inv.paymentMethod}
                        {inv.providerPaymentRef ? ` · ${inv.providerPaymentRef}` : ''}
                      </p>
                      {inv.failureReason && (
                        <p className="text-[11px] text-red-600 mt-0.5">{inv.failureReason}</p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs font-bold text-[#172B4D] whitespace-nowrap tabular-nums">
                      {formatCurrency(inv.amountInr)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                          inv.status === 'SUCCEEDED'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : inv.status === 'FAILED'
                            ? 'bg-red-50 text-red-700 border-red-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {inv.status === 'SUCCEEDED' ? 'Paid' : inv.status}
                      </span>
                    </td>
                    <td className="py-3 px-6 text-right whitespace-nowrap">
                      {canUseOnlineBilling ? (
                        <button
                          type="button"
                          onClick={() => void handleOpenInvoice(inv.invoiceNumber)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#087F5B] bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg cursor-pointer"
                        >
                          <ReceiptText className="w-3.5 h-3.5" />
                          Download
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">Managed record</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="block md:hidden divide-y divide-slate-100">
          {paymentRows.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              No subscription invoices recorded yet.
            </div>
          ) : (
            paymentRows.map((inv) => (
              <div key={inv.invoiceNumber} className="p-4 space-y-2 bg-white">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-[#172B4D]">
                    {inv.invoiceNumber}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                      inv.status === 'SUCCEEDED'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : inv.status === 'FAILED'
                        ? 'bg-red-50 text-red-700 border-red-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    {inv.status === 'SUCCEEDED' ? 'Paid' : inv.status}
                  </span>
                </div>
                <div className="text-xs font-medium text-slate-800">
                  {inv.planName} ({inv.billingCycle}) · {inv.methodSummary || inv.paymentMethod}
                </div>
                {inv.failureReason && <p className="text-xs text-red-600">{inv.failureReason}</p>}
                <div className="flex items-center justify-between text-xs pt-1">
                  <span className="font-mono text-sm font-bold text-[#172B4D]">
                    {formatCurrency(inv.amountInr)}
                  </span>
                  {canUseOnlineBilling ? (
                    <button
                      type="button"
                      onClick={() => void handleOpenInvoice(inv.invoiceNumber)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#087F5B] bg-emerald-50 border border-emerald-200 rounded-lg cursor-pointer"
                    >
                      <ReceiptText className="w-3.5 h-3.5" />
                      Invoice
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-400">Managed record</span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      <div className="px-4 py-3.5 rounded-xl bg-slate-100 border border-slate-200 text-xs text-slate-600 leading-relaxed">
        <strong>Questions about custom enterprise rates or invoices?</strong> Contact{' '}
        <span className="font-mono text-[#172B4D]">
          {gatewayInfo?.supportEmail || 'billing@serveqr.io'}
        </span>{' '}
        with your Restaurant ID{' '}
        <span className="font-mono font-semibold text-[#172B4D]">
          {billingSummary?.restaurantId || restaurant.publicId || restaurant.id}
        </span>
        .
      </div>

      <SubscriptionInvoiceModal
        invoice={activeInvoice}
        loading={invoiceLoading}
        error={invoiceError}
        onClose={() => {
          setActiveInvoice(null);
          setInvoiceError(null);
        }}
      />
    </div>
  );
};
