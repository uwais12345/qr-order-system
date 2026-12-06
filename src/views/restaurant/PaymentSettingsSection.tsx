import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Store,
  Unlink,
} from 'lucide-react';
import type {
  MerchantOnboardingStatus,
  Restaurant,
  RestaurantPaymentConfigSummary,
  RestaurantPaymentTransaction,
  RestaurantSettings,
} from '../../domain/types';
import { serveqrApi } from '../../services/apiClient';
import { useServeQR } from '../../store/ServeQRStore';
import { formatCurrency } from '../../domain/serveqrLogic';
import { StatusLabel } from '../../components/StatusText';
import { useConfirm } from '../../components/common/ConfirmDialog';
import { IosSelect } from '../../components/restaurant/IosSelect';

interface PaymentSettingsSectionProps {
  restaurant: Restaurant;
  settings: RestaurantSettings;
  onLocalSettingsChange: (next: RestaurantSettings) => void;
}

const ONBOARDING_DESCRIPTIONS: Record<MerchantOnboardingStatus, string> = {
  NOT_CONFIGURED:
    'No Razorpay Linked Account is connected yet. Guests can only use Pay at Restaurant until onboarding is completed.',
  ONBOARDING_PENDING:
    'Linked account created; waiting for bank settlement or stakeholder verification steps to finish.',
  UNDER_REVIEW:
    'KYC and bank details submitted to Razorpay Route. Verification & penny testing are in progress.',
  ACTIVE:
    'Linked merchant account verified and active. Customer online payments settle directly through Razorpay Route.',
  RESTRICTED:
    'Razorpay requested clarification or updated KYC documents before online payments can resume.',
  SUSPENDED:
    'Online payments are currently suspended on this account.',
  DISCONNECTED:
    'Linked payment account is disconnected. Existing order history remains intact; reconnect anytime.',
};

export const PaymentSettingsSection: React.FC<PaymentSettingsSectionProps> = ({
  restaurant,
  settings,
  onLocalSettingsChange,
}) => {
  const { backendMode, updateRestaurantSettings } = useServeQR();
  const { confirm } = useConfirm();
  const cur = restaurant.settings.currencySymbol;

  const [remoteConfig, setRemoteConfig] = useState<RestaurantPaymentConfigSummary | null>(
    restaurant.paymentConfig ?? null
  );
  const [transactions, setTransactions] = useState<RestaurantPaymentTransaction[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!successMsg) return;
    const timer = window.setTimeout(() => setSuccessMsg(null), 2000);
    return () => window.clearTimeout(timer);
  }, [successMsg]);
  const [showOnboardingForm, setShowOnboardingForm] = useState(false);

  const [form, setForm] = useState({
    legalBusinessName: restaurant.name,
    businessType: 'proprietorship',
    contactName: restaurant.ownerName || restaurant.name,
    contactEmail: restaurant.ownerEmail || restaurant.email,
    contactPhone: restaurant.ownerPhone || restaurant.phone || '9845022190',
    pan: '',
    gstin: '',
    street1: restaurant.address || '',
    city: restaurant.city || '',
    state: restaurant.state || '',
    postalCode: restaurant.postalCode || '',
    beneficiaryName: restaurant.name,
    accountNumber: '',
    ifsc: '',
    tncAccepted: false,
  });

  const loadPaymentSettings = useCallback(async () => {
    if (!backendMode) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [cfgRes, txRes] = await Promise.all([
        serveqrApi.restaurant.getPaymentSettings(restaurant.id),
        serveqrApi.restaurant.listPaymentTransactions(restaurant.id, 10, 0).catch(() => ({
          items: [],
          total: 0,
        })),
      ]);
      setRemoteConfig(cfgRes);
      setTransactions(Array.isArray(txRes?.items) ? txRes.items : []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load payment settings');
    } finally {
      setLoading(false);
    }
  }, [backendMode, restaurant.id]);

  useEffect(() => {
    void loadPaymentSettings();
  }, [loadPaymentSettings]);

  const effectiveStatus: MerchantOnboardingStatus = backendMode
    ? remoteConfig?.platformSuspended
      ? 'SUSPENDED'
      : remoteConfig?.onboardingStatus ?? 'NOT_CONFIGURED'
    : 'ACTIVE';

  const canEnableOnline =
    backendMode &&
    remoteConfig?.onboardingStatus === 'ACTIVE' &&
    Boolean(remoteConfig?.linkedAccountId) &&
    !remoteConfig?.platformSuspended;

  const isOnlineEnabled = backendMode ? Boolean(remoteConfig?.onlinePaymentEnabled) : true;
  const isPayAtRestaurantEnabled = backendMode
    ? remoteConfig?.payAtRestaurantEnabled ?? settings.payAtRestaurantEnabled
    : settings.payAtRestaurantEnabled;

  const handleTogglePayAtRestaurant = async (checked: boolean) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    const nextSettings = { ...settings, payAtRestaurantEnabled: checked };
    onLocalSettingsChange(nextSettings);

    if (!backendMode) {
      updateRestaurantSettings(restaurant.id, nextSettings);
      return;
    }

    setSubmitting(true);
    try {
      const updated = await serveqrApi.restaurant.updatePaymentSettings(restaurant.id, {
        payAtRestaurantEnabled: checked,
      });
      setRemoteConfig(updated);
      updateRestaurantSettings(restaurant.id, nextSettings);
      setSuccessMsg(`Pay at Restaurant ${checked ? 'enabled' : 'disabled'} for customer checkout.`);
    } catch (err) {
      onLocalSettingsChange(settings);
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update Pay at Restaurant setting');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleOnlinePayment = async (checked: boolean) => {
    if (!backendMode) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const updated = await serveqrApi.restaurant.updatePaymentSettings(restaurant.id, {
        onlinePaymentEnabled: checked,
      });
      setRemoteConfig(updated);
      setSuccessMsg(`Online Payment ${checked ? 'enabled' : 'disabled'} cleanly.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to toggle Online Payment');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConnectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!backendMode) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const updated = await serveqrApi.restaurant.connectRouteAccount(restaurant.id, {
        legalBusinessName: form.legalBusinessName.trim(),
        customerFacingBusinessName: restaurant.name,
        businessType: form.businessType,
        contactName: form.contactName.trim(),
        contactEmail: form.contactEmail.trim(),
        contactPhone: form.contactPhone.trim(),
        pan: form.pan.trim().toUpperCase(),
        gstin: form.gstin.trim().toUpperCase() || undefined,
        address: {
          street1: form.street1.trim(),
          city: form.city.trim(),
          state: form.state.trim(),
          postalCode: form.postalCode.trim(),
        },
        bankAccount: {
          beneficiaryName: form.beneficiaryName.trim(),
          accountNumber: form.accountNumber.trim(),
          ifsc: form.ifsc.trim().toUpperCase(),
        },
        tncAccepted: form.tncAccepted,
      });
      setRemoteConfig(updated);
      setShowOnboardingForm(false);
      setForm((prev) => ({ ...prev, pan: '', accountNumber: '' }));
      setSuccessMsg(
        `Merchant onboarding submitted (${updated.onboardingStatus}). Sync or wait for Razorpay webhook verification.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to submit Razorpay Route onboarding'
      );
      await loadPaymentSettings();
    } finally {
      setSubmitting(false);
    }
  };

  const handleSyncStatus = async () => {
    if (!backendMode) return;
    setSyncing(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updated = await serveqrApi.restaurant.syncRouteOnboarding(restaurant.id);
      setRemoteConfig(updated);
      setSuccessMsg(`Verified latest status with Razorpay: ${updated.onboardingStatus}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to sync status with Razorpay');
    } finally {
      setSyncing(false);
    }
  };

  const handleDisconnect = async () => {
    if (!backendMode) return;
    const ok = await confirm({
      title: 'Disconnect Razorpay Linked Account?',
      description:
        'Online payments will be disabled immediately for customers until you reconnect or complete onboarding again. Past order & settlement history remains intact.',
      details: remoteConfig?.linkedAccountId
        ? `Linked Account: ${remoteConfig.linkedAccountId}`
        : undefined,
      variant: 'destructive',
      confirmLabel: 'Disconnect Account',
      cancelLabel: 'Keep Connected',
    });
    if (!ok) return;

    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updated = await serveqrApi.restaurant.disconnectRouteAccount(restaurant.id);
      setRemoteConfig(updated);
      setSuccessMsg('Linked account disconnected. Online Payment is now turned off.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to disconnect linked account');
    } finally {
      setSubmitting(false);
    }
  };

  const canStartOrReconnect =
    backendMode &&
    !remoteConfig?.platformSuspended &&
    (effectiveStatus === 'NOT_CONFIGURED' ||
      effectiveStatus === 'DISCONNECTED' ||
      effectiveStatus === 'RESTRICTED' ||
      effectiveStatus === 'ONBOARDING_PENDING');

  return (
    <section
      id="payment-settings-section"
      className="bg-white border border-slate-400/90 rounded-xl p-5 sm:p-6 space-y-5 shadow-xs"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h3 className="font-display text-base font-bold text-[#172B4D]">
              Payment Settings &amp; Razorpay Route
            </h3>
            <StatusLabel status={effectiveStatus} badge />
          </div>
          <p className="text-xs text-slate-600 mt-1">
            {backendMode
              ? ONBOARDING_DESCRIPTIONS[effectiveStatus]
              : 'Prototype demo mode active — simulated Online Payment and Pay at Restaurant toggles.'}
          </p>
        </div>

        {backendMode && (
          <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
            {remoteConfig?.linkedAccountId && effectiveStatus !== 'DISCONNECTED' && (
              <button
                type="button"
                disabled={syncing || loading}
                onClick={handleSyncStatus}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#172B4D] bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                {syncing ? 'Verifying...' : 'Sync Status'}
              </button>
            )}
            {canStartOrReconnect && (
              <button
                type="button"
                onClick={() => setShowOnboardingForm((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] rounded-lg cursor-pointer"
              >
                <CreditCard className="w-3.5 h-3.5" />
                {remoteConfig?.linkedAccountId ? 'Update / Reconnect Route' : 'Connect Razorpay Route'}
              </button>
            )}
          </div>
        )}
      </div>

      {backendMode && remoteConfig && remoteConfig.gatewayConfiguredOnServer === false && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Platform Razorpay Route keys not yet active on server</p>
            <p className="mt-0.5 text-amber-800">
              Submitting merchant KYC requires live/sandbox platform Razorpay Route credentials
              (<code className="font-mono">RAZORPAY_KEY_ID</code> /{' '}
              <code className="font-mono">RAZORPAY_KEY_SECRET</code>) approved by Razorpay. Use{' '}
              <strong>Pay at Restaurant</strong> until platform approval is configured.
            </p>
          </div>
        </div>
      )}

      {backendMode && remoteConfig?.platformSuspended && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2.5">
          <ShieldAlert className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Online Payment Suspended by Super Admin</p>
            <p className="mt-0.5">
              {remoteConfig.suspensionReason ||
                'Platform administration paused online payments for this workspace.'}
            </p>
          </div>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium"
        >
          {errorMsg}
        </div>
      )}

      <AnimatePresence>
        {successMsg && (
          <motion.div
            key="payment-settings-toast"
            role="status"
            initial={{ opacity: 0, y: -12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="fixed top-5 left-1/2 -translate-x-1/2 z-[110] pointer-events-none px-4 max-w-[92vw]"
          >
            <div className="bg-[#172B4D]/95 backdrop-blur-xl text-white border border-white/10 rounded-full shadow-2xl px-4 py-2.5 text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="truncate">{successMsg}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Dual Independent Payment Toggles */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <label
          className={`p-4 rounded-xl border flex items-start justify-between gap-3 transition-colors ${
            canEnableOnline
              ? 'border-emerald-200 bg-emerald-50/30 cursor-pointer hover:border-[#087F5B]'
              : 'border-slate-200 bg-slate-50/70'
          }`}
        >
          <div>
            <div className="flex items-center gap-2">
              <p className="text-sm font-bold text-[#172B4D]">Online Payment (Razorpay Route)</p>
            </div>
            <p className="text-xs text-slate-600 mt-1">
              {!backendMode
                ? 'Active in prototype demo mode.'
                : canEnableOnline
                ? 'Customers can pay online via UPI/Cards/NetBanking directly into your linked account.'
                : 'Requires an ACTIVE Razorpay Linked Account without platform suspension.'}
            </p>
          </div>
          {backendMode ? (
            <input
              type="checkbox"
              aria-label="Enable Online Payment"
              disabled={!canEnableOnline || submitting}
              checked={isOnlineEnabled}
              onChange={(e) => void handleToggleOnlinePayment(e.target.checked)}
              className="mt-1 w-5 h-5 rounded border-slate-300 accent-[#087F5B] shrink-0 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
            />
          ) : (
            <span className="px-2.5 py-1 text-[11px] font-bold text-[#087F5B] bg-emerald-100 rounded-md whitespace-nowrap">
              Demo On
            </span>
          )}
        </label>

        <label className="p-4 rounded-xl border border-slate-200 bg-white flex items-start justify-between gap-3 cursor-pointer hover:border-slate-300 transition-colors">
          <div>
            <div className="flex items-center gap-2">
              <Store className="w-4 h-4 text-slate-600" />
              <p className="text-sm font-bold text-[#172B4D]">Pay at Restaurant</p>
            </div>
            <p className="text-xs text-slate-600 mt-1">
              Independent of online gateway setup. Guests pay via cash, card, or UPI at table or
              cashier counter.
            </p>
          </div>
          <input
            type="checkbox"
            aria-label="Enable Pay at Restaurant"
            disabled={submitting}
            checked={isPayAtRestaurantEnabled}
            onChange={(e) => void handleTogglePayAtRestaurant(e.target.checked)}
            className="mt-1 w-5 h-5 rounded border-slate-300 accent-[#087F5B] shrink-0 cursor-pointer"
          />
        </label>
      </div>

      {backendMode && !isOnlineEnabled && !isPayAtRestaurantEnabled && (
        <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
          <strong>Warning:</strong> Both Online Payment and Pay at Restaurant are currently
          unavailable. Customers will not be able to submit orders at checkout until one option is
          enabled.
        </div>
      )}

      {/* Safe Linked Account Details Display */}
      {backendMode && remoteConfig && (remoteConfig.linkedAccountId || remoteConfig.connectionError) && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Linked Merchant Summary
              </p>
              <p className="font-mono text-xs font-semibold text-[#172B4D] mt-0.5">
                {remoteConfig.linkedAccountId
                  ? `Account ID: ${remoteConfig.linkedAccountId}`
                  : 'Account ID: Pending creation'}
              </p>
            </div>
            {remoteConfig.linkedAccountId &&
              effectiveStatus !== 'DISCONNECTED' &&
              !remoteConfig.platformSuspended && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleDisconnect}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-600 bg-white hover:bg-red-600 hover:text-white border border-red-200 hover:border-red-600 rounded-lg cursor-pointer self-start transition-colors"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  Disconnect
                </button>
              )}
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <dt className="text-slate-500">Legal Business</dt>
              <dd className="font-semibold text-[#172B4D] mt-0.5">
                {remoteConfig.legalBusinessName || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Settlement Bank (Masked)</dt>
              <dd className="font-mono text-[#172B4D] mt-0.5">
                {remoteConfig.bankAccountLast4
                  ? `••••${remoteConfig.bankAccountLast4} (${remoteConfig.bankIfsc || ''})`
                  : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Last Verified</dt>
              <dd className="font-mono text-slate-700 mt-0.5">
                {remoteConfig.lastVerifiedAt
                  ? new Date(remoteConfig.lastVerifiedAt).toLocaleString()
                  : 'Pending'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Last Successful Online Pay</dt>
              <dd className="font-mono text-[#087F5B] mt-0.5">
                {remoteConfig.lastPaymentSuccessAt
                  ? new Date(remoteConfig.lastPaymentSuccessAt).toLocaleString()
                  : 'None yet'}
              </dd>
            </div>
          </dl>

          {remoteConfig.connectionError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              <strong>Last Connection Error:</strong> {remoteConfig.connectionError}
            </p>
          )}
        </div>
      )}

      {/* Merchant Onboarding Form */}
      {backendMode && showOnboardingForm && (
        <div className="border border-slate-200 rounded-xl p-4 sm:p-5 bg-slate-50/40 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="font-display text-sm font-bold text-[#172B4D]">
                Razorpay Route Merchant KYC &amp; Settlement Form
              </h4>
              <p className="text-xs text-slate-500 mt-0.5">
                PAN and bank account numbers are transmitted directly to Razorpay over TLS and are
                never stored unmasked in ServeQR.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowOnboardingForm(false)}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label htmlFor="rzp-legal-name" className="block text-xs font-semibold text-slate-700 mb-1">
                Legal Business Name *
              </label>
              <input
                id="rzp-legal-name"
                type="text"
                value={form.legalBusinessName}
                onChange={(e) => setForm({ ...form, legalBusinessName: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="rzp-biz-type" className="block text-xs font-semibold text-slate-700 mb-1">
                Business Structure *
              </label>
              <IosSelect
                id="rzp-biz-type"
                ariaLabel="Business Structure"
                value={form.businessType}
                onChange={(val) => setForm({ ...form, businessType: val })}
                options={[
                  { value: 'proprietorship', label: 'Proprietorship' },
                  { value: 'partnership', label: 'Partnership' },
                  { value: 'private_limited', label: 'Private Limited' },
                  { value: 'llp', label: 'LLP' },
                  { value: 'individual', label: 'Individual' },
                ]}
              />
            </div>
            <div>
              <label htmlFor="rzp-pan" className="block text-xs font-semibold text-slate-700 mb-1">
                Business / Owner PAN *
              </label>
              <input
                id="rzp-pan"
                type="text"
                maxLength={10}
                placeholder="ABCDE1234F"
                value={form.pan}
                onChange={(e) => setForm({ ...form, pan: e.target.value.toUpperCase() })}
                className="w-full px-3 py-2 text-sm font-mono uppercase bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="rzp-contact-name" className="block text-xs font-semibold text-slate-700 mb-1">
                Authorized Contact Name *
              </label>
              <input
                id="rzp-contact-name"
                type="text"
                value={form.contactName}
                onChange={(e) => setForm({ ...form, contactName: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="rzp-contact-email" className="block text-xs font-semibold text-slate-700 mb-1">
                Contact Email *
              </label>
              <input
                id="rzp-contact-email"
                type="email"
                value={form.contactEmail}
                onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="rzp-contact-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                Contact Phone *
              </label>
              <input
                id="rzp-contact-phone"
                type="tel"
                value={form.contactPhone}
                onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="rzp-street" className="block text-xs font-semibold text-slate-700 mb-1">
                Registered Street Address *
              </label>
              <input
                id="rzp-street"
                type="text"
                value={form.street1}
                onChange={(e) => setForm({ ...form, street1: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="rzp-city" className="block text-xs font-semibold text-slate-700 mb-1">
                City *
              </label>
              <input
                id="rzp-city"
                type="text"
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="rzp-state" className="block text-xs font-semibold text-slate-700 mb-1">
                  State *
                </label>
                <input
                  id="rzp-state"
                  type="text"
                  value={form.state}
                  onChange={(e) => setForm({ ...form, state: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="rzp-pin" className="block text-xs font-semibold text-slate-700 mb-1">
                  PIN Code *
                </label>
                <input
                  id="rzp-pin"
                  type="text"
                  maxLength={6}
                  value={form.postalCode}
                  onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label htmlFor="rzp-beneficiary" className="block text-xs font-semibold text-slate-700 mb-1">
                Bank Beneficiary Name *
              </label>
              <input
                id="rzp-beneficiary"
                type="text"
                value={form.beneficiaryName}
                onChange={(e) => setForm({ ...form, beneficiaryName: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="rzp-acc-no" className="block text-xs font-semibold text-slate-700 mb-1">
                Bank Account Number *
              </label>
              <input
                id="rzp-acc-no"
                type="password"
                autoComplete="off"
                value={form.accountNumber}
                onChange={(e) => setForm({ ...form, accountNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="rzp-ifsc" className="block text-xs font-semibold text-slate-700 mb-1">
                IFSC Code *
              </label>
              <input
                id="rzp-ifsc"
                type="text"
                maxLength={11}
                placeholder="HDFC0001234"
                value={form.ifsc}
                onChange={(e) => setForm({ ...form, ifsc: e.target.value.toUpperCase() })}
                className="w-full px-3 py-2 text-sm font-mono uppercase bg-white border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={form.tncAccepted}
              onChange={(e) => setForm({ ...form, tncAccepted: e.target.checked })}
              className="mt-0.5 w-4 h-4 accent-[#087F5B] rounded"
            />
            <span>
              I confirm these business &amp; bank details belong to <strong>{restaurant.name}</strong>{' '}
              and accept Razorpay Route Linked Account terms &amp; conditions.
            </span>
          </label>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={handleConnectSubmit}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-[#087F5B] hover:bg-[#06674A] disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {submitting ? 'Submitting to Razorpay...' : 'Submit Onboarding to Razorpay'}
            </button>
          </div>
        </div>
      )}

      {/* Recent Route & Cashier Transactions Ledger */}
      {backendMode && transactions.length > 0 && (
        <div className="border-t border-slate-300 pt-4 space-y-2.5">
          <h4 className="font-display text-xs font-bold uppercase tracking-wide text-slate-500">
            Recent Payment &amp; Route Transfer Records
          </h4>
          <div className="overflow-x-auto bg-white border border-slate-500 rounded-xl shadow-sm">
            <table className="w-full text-left border-collapse text-xs [&_th]:border-r [&_th]:border-slate-400 [&_th:last-child]:border-r-0 [&_td]:border-r [&_td]:border-slate-300 [&_td:last-child]:border-r-0">
              <thead>
                <tr className="bg-slate-200 border-b-2 border-slate-500/80 text-[11px] uppercase tracking-wider font-bold text-[#172B4D]">
                  <th className="py-2.5 px-3">Order</th>
                  <th className="py-2.5 px-3">Method</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Amount</th>
                  <th className="py-2.5 px-3">Route Transfer</th>
                  <th className="py-2.5 px-3">Settlement</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-400/80">
                {transactions.map((tx) => (
                  <tr key={tx.id}>
                    <td className="py-2 pr-4 font-mono font-semibold text-[#172B4D]">
                      {tx.orderNumber || tx.orderId.slice(0, 8)}
                    </td>
                    <td className="py-2 pr-4 text-slate-600">{tx.method}</td>
                    <td className="py-2 pr-4">
                      <StatusLabel status={tx.status} badge />
                    </td>
                    <td className="py-2 pr-4 text-right font-mono tabular-nums">
                      {formatCurrency(Number(tx.amount), cur)}
                    </td>
                    <td className="py-2 pr-4 font-mono text-slate-600">
                      {tx.transferStatus}
                      {tx.providerTransferRef ? ` (${tx.providerTransferRef})` : ''}
                    </td>
                    <td className="py-2 font-mono text-slate-600">
                      {tx.settlementStatus || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
};
