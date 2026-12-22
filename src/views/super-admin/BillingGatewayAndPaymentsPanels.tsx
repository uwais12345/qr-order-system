import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  CreditCard,
  KeyRound,
  Plus,
  ReceiptText,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { formatCurrency } from '../../domain/serveqrLogic';
import { resolveBackendOrigin, serveqrApi } from '../../services/apiClient';
import type {
  BillingGatewayStatusDto,
  SubscriptionPaymentRecordDto,
} from '../../services/subscriptionInvoice';

interface SuperAdminGatewayReceiverPanelProps {
  gateway: BillingGatewayStatusDto | null;
  loading: boolean;
  onUpdated: () => Promise<void> | void;
}

export const SuperAdminGatewayReceiverPanel: React.FC<SuperAdminGatewayReceiverPanelProps> = ({
  gateway,
  loading,
  onUpdated,
}) => {
  const [receiverName, setReceiverName] = useState(
    gateway?.receiverName || 'Buffet QR Platform Billing'
  );
  const [supportEmail, setSupportEmail] = useState(
    gateway?.supportEmail || 'billing@serveqr.io'
  );
  const [gstin, setGstin] = useState(gateway?.gstin || '');
  const [allowOnlinePay, setAllowOnlinePay] = useState(
    gateway?.allowRestaurantOnlinePay ?? true
  );
  const [allowSelfCancel, setAllowSelfCancel] = useState(
    gateway?.allowRestaurantSelfCancel ?? true
  );
  const [razorpayKeyId, setRazorpayKeyId] = useState('');
  const [razorpayKeySecret, setRazorpayKeySecret] = useState('');
  const [razorpayWebhookSecret, setRazorpayWebhookSecret] = useState('');
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  React.useEffect(() => {
    if (!gateway) return;
    setReceiverName(gateway.receiverName || 'Buffet QR Platform Billing');
    setSupportEmail(gateway.supportEmail || 'billing@serveqr.io');
    setGstin(gateway.gstin || '');
    setAllowOnlinePay(gateway.allowRestaurantOnlinePay);
    setAllowSelfCancel(gateway.allowRestaurantSelfCancel);
  }, [gateway]);

  const backendOrigin =
    resolveBackendOrigin() ?? (typeof window !== 'undefined' ? window.location.origin : '');
  const webhookUrl = backendOrigin
    ? `${backendOrigin}/api/v1/billing/webhooks/razorpay`
    : '/api/v1/billing/webhooks/razorpay';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await serveqrApi.billing.updateAdminGateway({
        billingReceiverName: receiverName.trim(),
        billingSupportEmail: supportEmail.trim(),
        billingGstin: gstin.trim() ? gstin.trim().toUpperCase() : null,
        allowRestaurantOnlinePay: allowOnlinePay,
        allowRestaurantSelfCancel: allowSelfCancel,
        ...(razorpayKeyId.trim() && razorpayKeySecret.trim()
          ? {
              razorpayKeyId: razorpayKeyId.trim(),
              razorpayKeySecret: razorpayKeySecret.trim(),
            }
          : {}),
        ...(razorpayWebhookSecret.trim()
          ? { razorpayWebhookSecret: razorpayWebhookSecret.trim() }
          : {}),
      });
      setRazorpayKeyId('');
      setRazorpayKeySecret('');
      setRazorpayWebhookSecret('');
      setNotice('Receiver configuration saved and encrypted safely.');
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save receiver configuration.');
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyConnection = async () => {
    if (verifying) return;
    setVerifying(true);
    setError(null);
    setNotice(null);
    try {
      const verified = await serveqrApi.billing.verifyAdminGateway();
      setNotice(
        `Verified Razorpay Receiver (${verified.mode} · ${verified.keyIdMasked || 'Connected'}).`
      );
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Razorpay receiver verification failed.');
    } finally {
      setVerifying(false);
    }
  };

  const handleRevertCustomKeys = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await serveqrApi.billing.updateAdminGateway({ clearCustomCredentials: true });
      setNotice('Cleared custom DB credentials. Using server environment Razorpay keys.');
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to clear stored gateway keys.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Live Receiver Status Header */}
      <div className="bg-white border border-slate-400/90 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.05)] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <ShieldCheck className="w-5 h-5 text-[#087F5B]" />
            <h3 className="font-display text-base font-bold text-[#161412]">
              Super Admin Razorpay Payment Receiver
            </h3>
            {gateway?.configured ? (
              <span
                className={`px-2.5 py-0.5 text-[11px] font-bold rounded-full border ${
                  gateway.mode === 'LIVE'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                {gateway.mode === 'LIVE' ? 'LIVE RECEIVER ACTIVE' : 'TEST MODE ACTIVE'}
              </span>
            ) : (
              <span className="px-2.5 py-0.5 text-[11px] font-bold rounded-full bg-red-50 text-red-700 border border-red-200">
                UNCONFIGURED
              </span>
            )}
          </div>
          <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
            All Restaurant Admin monthly &amp; annual subscription payments collected from{' '}
            <strong>My Subscription / Billing</strong> settle directly into this Razorpay account.
            Customer dine-in order payments remain isolated on each restaurant&apos;s own Razorpay
            Route account.
          </p>
          <div className="flex items-center gap-4 text-xs font-mono text-slate-600 pt-1 flex-wrap">
            <span>Key ID: {gateway?.keyIdMasked || 'Not set'}</span>
            <span>Source: {gateway?.source || 'NONE'}</span>
            <span>Webhook Secret: {gateway?.webhookSecretConfigured ? 'Configured' : 'Missing'}</span>
            {gateway?.lastVerifiedAt && (
              <span>Verified: {gateway.lastVerifiedAt.slice(0, 16).replace('T', ' ')}</span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
          <button
            type="button"
            disabled={verifying || loading || !gateway?.configured}
            onClick={() => void handleVerifyConnection()}
            className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[42px] text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] disabled:control-inverse-muted rounded-lg cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
            {verifying ? 'Verifying with Razorpay...' : 'Test Razorpay Connection'}
          </button>
        </div>
      </div>

      {/* Webhook Endpoint Helper */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold text-[#161412]">
            Subscription Webhook Endpoint (Razorpay Dashboard)
          </p>
          <p className="text-[11px] text-slate-600 mt-0.5">
            Subscribe events <code className="font-mono">payment.captured</code>,{' '}
            <code className="font-mono">order.paid</code>, and{' '}
            <code className="font-mono">payment.failed</code> on your Super Admin Razorpay account.
          </p>
          <p className="font-mono text-xs text-[#087F5B] mt-1 break-all">{webhookUrl}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(webhookUrl).catch(() => {});
            setCopiedWebhook(true);
            setTimeout(() => setCopiedWebhook(false), 2000);
          }}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#161412] bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer self-start sm:self-center shrink-0"
        >
          <Copy className="w-3.5 h-3.5" />
          {copiedWebhook ? 'Copied URL' : 'Copy Webhook URL'}
        </button>
      </div>

      {/* Receiver Settings & Encrypted Key Rotation Form */}
      <form
        onSubmit={handleSave}
        className="bg-white border border-slate-400/90 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.05)] p-5 space-y-5"
      >
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h4 className="font-display text-sm font-bold text-[#161412] flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#087F5B]" />
            Receiver Identity, Billing Policies &amp; Encrypted Credentials
          </h4>
          {gateway?.source === 'DATABASE' && (
            <button
              type="button"
              onClick={() => void handleRevertCustomKeys()}
              className="text-xs font-semibold text-amber-700 hover:text-amber-900 underline cursor-pointer"
            >
              Revert to Server Env Keys
            </button>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="gw-rec-name" className="block text-xs font-semibold text-slate-700 mb-1">
              Receiver Legal / Brand Name
            </label>
            <input
              id="gw-rec-name"
              type="text"
              required
              value={receiverName}
              onChange={(e) => setReceiverName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label htmlFor="gw-sup-email" className="block text-xs font-semibold text-slate-700 mb-1">
              Billing Support Email
            </label>
            <input
              id="gw-sup-email"
              type="email"
              required
              value={supportEmail}
              onChange={(e) => setSupportEmail(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label htmlFor="gw-gstin" className="block text-xs font-semibold text-slate-700 mb-1">
              Platform GSTIN (Optional)
            </label>
            <input
              id="gw-gstin"
              type="text"
              maxLength={15}
              value={gstin}
              onChange={(e) => setGstin(e.target.value.toUpperCase())}
              placeholder="29ABCDE1234F1Z5"
              className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <label className="flex items-start gap-2.5 p-3 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={allowOnlinePay}
              onChange={(e) => setAllowOnlinePay(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-[#087F5B]"
            />
            <div className="text-xs">
              <p className="font-semibold text-[#161412]">Allow Self-Service Razorpay Payments</p>
              <p className="text-slate-500 mt-0.5">
                Restaurant Owners can pay &amp; renew subscriptions online via Razorpay Checkout.
              </p>
            </div>
          </label>

          <label className="flex items-start gap-2.5 p-3 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={allowSelfCancel}
              onChange={(e) => setAllowSelfCancel(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-[#087F5B]"
            />
            <div className="text-xs">
              <p className="font-semibold text-[#161412]">Allow Restaurant Self-Cancellation</p>
              <p className="text-slate-500 mt-0.5">
                Permits Restaurant Owners to schedule cancellation at period end.
              </p>
            </div>
          </label>
        </div>

        <div className="pt-3 border-t border-slate-100 space-y-3">
          <p className="text-xs font-semibold text-slate-600">
            Update / Rotate Razorpay Receiver Keys (Optional · encrypted AES-256-GCM at rest)
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="gw-key-id" className="block text-xs font-semibold text-slate-700 mb-1">
                New Razorpay Key ID
              </label>
              <input
                id="gw-key-id"
                type="text"
                value={razorpayKeyId}
                onChange={(e) => setRazorpayKeyId(e.target.value)}
                placeholder="rzp_live_..."
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="gw-key-sec" className="block text-xs font-semibold text-slate-700 mb-1">
                New Razorpay Key Secret
              </label>
              <input
                id="gw-key-sec"
                type="password"
                autoComplete="new-password"
                value={razorpayKeySecret}
                onChange={(e) => setRazorpayKeySecret(e.target.value)}
                placeholder="Leave blank to keep existing"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="gw-wh-sec" className="block text-xs font-semibold text-slate-700 mb-1">
                Webhook Secret
              </label>
              <input
                id="gw-wh-sec"
                type="password"
                autoComplete="new-password"
                value={razorpayWebhookSecret}
                onChange={(e) => setRazorpayWebhookSecret(e.target.value)}
                placeholder="Optional webhook HMAC secret"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 min-h-[42px] text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] disabled:control-inverse-muted rounded-lg cursor-pointer"
          >
            {saving ? 'Saving Gateway Settings...' : 'Save Receiver Settings'}
          </button>
        </div>
      </form>
    </div>
  );
};

interface SuperAdminPaymentsLedgerPanelProps {
  payments: SubscriptionPaymentRecordDto[];
  statusFilter: 'ALL' | 'SUCCEEDED' | 'FAILED' | 'PENDING';
  onStatusFilterChange: (next: 'ALL' | 'SUCCEEDED' | 'FAILED' | 'PENDING') => void;
  onViewInvoice: (invoiceNumber: string) => void;
  onOpenRecordManual: () => void;
}

export const SuperAdminPaymentsLedgerPanel: React.FC<SuperAdminPaymentsLedgerPanelProps> = ({
  payments,
  statusFilter,
  onStatusFilterChange,
  onViewInvoice,
  onOpenRecordManual,
}) => {
  const [search, setSearch] = useState('');

  const visiblePayments = payments.filter((p) => {
    if (statusFilter !== 'ALL' && p.status !== statusFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      p.invoiceNumber.toLowerCase().includes(q) ||
      (p.restaurantName || '').toLowerCase().includes(q) ||
      (p.restaurantId || '').toLowerCase().includes(q) ||
      (p.providerPaymentRef || '').toLowerCase().includes(q)
    );
  });

  return (
    <section className="bg-white border border-slate-400/90 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.05)] overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-300 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-bold text-[#161412]">
            All Subscription Payments &amp; Failed Charge Log
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Unified billing ledger across all onboarded restaurants with Razorpay payment references
            and downloadable invoices.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="inline-flex p-1 bg-slate-100 rounded-lg">
            {(['ALL', 'SUCCEEDED', 'FAILED', 'PENDING'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => onStatusFilterChange(tab)}
                className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                  statusFilter === tab
                    ? 'bg-white text-[#161412] shadow-xs'
                    : 'text-slate-600 hover:text-[#161412]'
                }`}
              >
                {tab === 'ALL'
                  ? 'All'
                  : tab === 'SUCCEEDED'
                  ? 'Paid'
                  : tab === 'FAILED'
                  ? 'Failed'
                  : 'Pending'}
              </button>
            ))}
          </div>

          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search SR ID / invoice..."
            aria-label="Filter payments"
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg w-44 sm:w-52"
          />

          <button
            type="button"
            onClick={onOpenRecordManual}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] rounded-lg cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Record Payment
          </button>
        </div>
      </div>

      <div className="hidden xl:block overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm [&_th]:border-r [&_th]:border-slate-400 [&_th:last-child]:border-r-0 [&_td]:border-r [&_td]:border-slate-300 [&_td:last-child]:border-r-0">
          <thead>
            <tr className="bg-slate-200 border-b-2 border-slate-500/80 text-[11px] uppercase tracking-wider font-bold text-[#161412]">
              <th className="py-3 px-5">Invoice</th>
              <th className="py-3 px-4">Restaurant</th>
              <th className="py-3 px-4">Plan &amp; Method</th>
              <th className="py-3 px-4">Date</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Amount</th>
              <th className="py-3 px-5 text-right">Receipt</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            {visiblePayments.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-slate-500">
                  No subscription payments match the current filter.
                </td>
              </tr>
            ) : (
              visiblePayments.map((p) => (
                <tr key={p.invoiceNumber} className="hover:bg-slate-50/70">
                  <td className="py-3.5 px-5 font-mono font-semibold text-[#161412] whitespace-nowrap">
                    {p.invoiceNumber}
                  </td>
                  <td className="py-3.5 px-4">
                    <p className="font-semibold text-[#161412]">{p.restaurantName || 'Tenant'}</p>
                    <p className="font-mono text-[11px] text-slate-500">{p.restaurantId}</p>
                  </td>
                  <td className="py-3.5 px-4">
                    <p className="font-medium text-slate-800">
                      {p.planName} ({p.billingCycle === 'ANNUAL' ? 'Annual' : 'Monthly'})
                    </p>
                    <p className="text-[11px] text-slate-500 truncate max-w-[220px]">
                      {p.methodSummary || p.paymentMethod}
                      {p.providerPaymentRef ? ` · ${p.providerPaymentRef}` : ''}
                    </p>
                    {p.failureReason && (
                      <p className="text-[11px] text-red-600 mt-0.5">{p.failureReason}</p>
                    )}
                  </td>
                  <td className="py-3.5 px-4 font-mono text-slate-600 whitespace-nowrap">
                    {(p.paidAt || p.failedAt || p.createdAt).slice(0, 10)}
                  </td>
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    <span
                      className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                        p.status === 'SUCCEEDED'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : p.status === 'FAILED'
                          ? 'bg-red-50 text-red-700 border-red-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}
                    >
                      {p.status === 'SUCCEEDED'
                        ? 'Paid'
                        : p.status === 'FAILED'
                        ? 'Failed'
                        : p.status}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono font-bold text-[#161412] whitespace-nowrap">
                    {formatCurrency(p.amountInr)}
                  </td>
                  <td className="py-3.5 px-5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onViewInvoice(p.invoiceNumber)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#087F5B] bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg cursor-pointer"
                    >
                      <ReceiptText className="w-3.5 h-3.5" />
                      Invoice
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="block xl:hidden divide-y divide-slate-300">
        {visiblePayments.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">
            No subscription payments match the current filter.
          </p>
        ) : (
          visiblePayments.map((p) => (
            <div key={p.invoiceNumber} className="p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-bold text-[#161412]">{p.invoiceNumber}</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                    p.status === 'SUCCEEDED'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : p.status === 'FAILED'
                      ? 'bg-red-50 text-red-700 border-red-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}
                >
                  {p.status === 'SUCCEEDED' ? 'Paid' : p.status}
                </span>
              </div>
              <p className="font-semibold text-slate-800">
                {p.restaurantName} ({p.restaurantId})
              </p>
              <p className="text-slate-600">
                {p.planName} · {p.methodSummary || p.paymentMethod}
              </p>
              {p.failureReason && <p className="text-red-600">{p.failureReason}</p>}
              <div className="flex items-center justify-between pt-1">
                <span className="font-mono font-bold text-sm text-[#161412]">
                  {formatCurrency(p.amountInr)}
                </span>
                <button
                  type="button"
                  onClick={() => onViewInvoice(p.invoiceNumber)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-[#087F5B] bg-emerald-50 border border-emerald-200 rounded-lg cursor-pointer"
                >
                  <ReceiptText className="w-3.5 h-3.5" />
                  Invoice
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
};

export const SuperAdminCreatePlanModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onCreated: () => Promise<void> | void;
}> = ({ open, onClose, onCreated }) => {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [price, setPrice] = useState('2999');
  const [maxTables, setMaxTables] = useState('25');
  const [maxBranches, setMaxBranches] = useState('2');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const normalizedCode = (code.trim() || name.trim().replace(/[^a-z0-9]+/gi, '_')).toUpperCase();
      await serveqrApi.billing.createAdminPlan({
        name: name.trim(),
        code: normalizedCode,
        price: Math.max(0, Number(price) || 0),
        billingPeriod: 'MONTHLY',
        featureConfig: {
          maxTables: Math.max(1, Number(maxTables) || 10),
          maxBranches: Math.max(1, Number(maxBranches) || 1),
          kdsAccess: true,
        },
      });
      setName('');
      setCode('');
      await onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create subscription plan.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-plan-modal-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h3 id="create-plan-modal-title" className="font-display text-lg font-bold text-[#161412]">
            Create Monthly Subscription Plan
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close create plan modal"
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="cp-name" className="block text-xs font-semibold text-slate-700 mb-1">
              Plan Name *
            </label>
            <input
              id="cp-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Growth"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label htmlFor="cp-code" className="block text-xs font-semibold text-slate-700 mb-1">
              Plan Code *
            </label>
            <input
              id="cp-code"
              type="text"
              required
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="GROWTH"
              className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label htmlFor="cp-price" className="block text-xs font-semibold text-slate-700 mb-1">
              Monthly Price (₹) *
            </label>
            <input
              id="cp-price"
              type="number"
              min="1"
              required
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label htmlFor="cp-tables" className="block text-xs font-semibold text-slate-700 mb-1">
              Max QR Tables
            </label>
            <input
              id="cp-tables"
              type="number"
              min="1"
              required
              value={maxTables}
              onChange={(e) => setMaxTables(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="cp-branches" className="block text-xs font-semibold text-slate-700 mb-1">
              Max Branches
            </label>
            <input
              id="cp-branches"
              type="number"
              min="1"
              required
              value={maxBranches}
              onChange={(e) => setMaxBranches(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700"
          >
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-600 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] disabled:control-inverse-muted rounded-lg cursor-pointer"
          >
            {saving ? 'Creating...' : 'Create Plan'}
          </button>
        </div>
      </form>
    </div>
  );
};

export const SuperAdminRecordPaymentModal: React.FC<{
  open: boolean;
  restaurants: Array<{ id: string; publicId?: string; name: string; subscriptionPlan: string; billingCycle: string; customMonthlyPriceInr: number; customAnnualPriceInr: number }>;
  defaultRestaurantId?: string;
  onClose: () => void;
  onRecorded: () => Promise<void> | void;
}> = ({ open, restaurants, defaultRestaurantId, onClose, onRecorded }) => {
  const [restaurantId, setRestaurantId] = useState(defaultRestaurantId || restaurants[0]?.id || '');
  const [billingCycle, setBillingCycle] = useState<'MONTHLY' | 'ANNUAL'>('MONTHLY');
  const [status, setStatus] = useState<'SUCCEEDED' | 'PENDING' | 'FAILED'>('SUCCEEDED');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [failureReason, setFailureReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    const selectedId = defaultRestaurantId || restaurants[0]?.id || '';
    setRestaurantId(selectedId);
    const match = restaurants.find((r) => r.id === selectedId);
    if (match) {
      setAmount(
        String(
          billingCycle === 'ANNUAL' ? match.customAnnualPriceInr : match.customMonthlyPriceInr
        )
      );
    }
  }, [open, defaultRestaurantId, restaurants, billingCycle]);

  if (!open) return null;

  const selectedRest = restaurants.find((r) => r.id === restaurantId) ?? restaurants[0];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRest || saving) return;
    setSaving(true);
    setError(null);
    try {
      await serveqrApi.billing.recordManualPayment({
        restaurantId: selectedRest.id,
        planCode: selectedRest.subscriptionPlan.toUpperCase(),
        billingCycle,
        amount: amount ? Number(amount) : undefined,
        status,
        paymentMethod: 'MANUAL_SUPER_ADMIN',
        providerReference: reference.trim() || undefined,
        failureReason: status === 'FAILED' ? failureReason.trim() || undefined : undefined,
      });
      await onRecorded();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record subscription payment.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="record-manual-payment-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h3 id="record-manual-payment-title" className="font-display text-lg font-bold text-[#161412] flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-[#087F5B]" />
            Record Subscription Charge / Invoice
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label htmlFor="rm-rest" className="block text-xs font-semibold text-slate-700 mb-1">
              Restaurant
            </label>
            <select
              id="rm-rest"
              value={restaurantId}
              onChange={(e) => setRestaurantId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              {restaurants.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.publicId ?? r.id})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="rm-cycle" className="block text-xs font-semibold text-slate-700 mb-1">
                Cycle
              </label>
              <select
                id="rm-cycle"
                value={billingCycle}
                onChange={(e) => setBillingCycle(e.target.value as 'MONTHLY' | 'ANNUAL')}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="MONTHLY">Monthly</option>
                <option value="ANNUAL">Annual</option>
              </select>
            </div>
            <div>
              <label htmlFor="rm-status" className="block text-xs font-semibold text-slate-700 mb-1">
                Charge Status
              </label>
              <select
                id="rm-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as 'SUCCEEDED' | 'PENDING' | 'FAILED')}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="SUCCEEDED">Succeeded (Paid)</option>
                <option value="PENDING">Pending</option>
                <option value="FAILED">Failed</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="rm-amount" className="block text-xs font-semibold text-slate-700 mb-1">
              Amount (₹)
            </label>
            <input
              id="rm-amount"
              type="number"
              min="0"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label htmlFor="rm-ref" className="block text-xs font-semibold text-slate-700 mb-1">
              Transaction Reference / Note
            </label>
            <input
              id="rm-ref"
              type="text"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="e.g., NEFT-UTR-88412 or Razorpay payout ref"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          {status === 'FAILED' && (
            <div>
              <label htmlFor="rm-fail" className="block text-xs font-semibold text-slate-700 mb-1">
                Failure Reason
              </label>
              <input
                id="rm-fail"
                type="text"
                value={failureReason}
                onChange={(e) => setFailureReason(e.target.value)}
                placeholder="e.g., Card expired or mandate declined"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          )}
        </div>

        {error && (
          <div role="alert" className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-600 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] disabled:control-inverse-muted rounded-lg cursor-pointer"
          >
            {saving ? 'Recording...' : 'Save Ledger Record'}
          </button>
        </div>
      </form>
    </div>
  );
};
