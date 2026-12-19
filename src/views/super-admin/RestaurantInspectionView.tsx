import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, CreditCard, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import {
  formatCurrency,
  formatOrderDisplayId,
  scopeBillsByRestaurant,
  scopeMenuItemsByRestaurant,
  scopeOrdersByRestaurant,
  scopeTablesByRestaurant,
} from '../../domain/serveqrLogic';
import type { Restaurant, RestaurantPaymentConfigSummary, RestaurantStatus } from '../../domain/types';
import { useServeQR } from '../../store/ServeQRStore';
import { isBackendApiEnabled, serveqrApi } from '../../services/apiClient';
import { mapBackendOrderStatusToUi, mapBackendRestaurantToUi } from '../../services/mappers';
import { RestaurantBrandAvatar } from '../../components/RestaurantBrandAvatar';
import { StatusLabel } from '../../components/StatusText';
import { useConfirm } from '../../components/common/ConfirmDialog';
import { restaurantSlugFromHostname } from '../../domain/tenantHostname';

interface BackendInspectionSnapshot {
  tableCount: number;
  activeQrCount: number;
  menuItemCount: number;
  totalOrders: number;
  grossOrderValue: number;
  settledBillsCount: number;
  settledAmount: number;
  recentOrders: Array<{
    id: string;
    orderNumber: string;
    customerName: string;
    tableCode: string;
    status: string;
    grandTotal: number;
    createdAt: string;
  }>;
  branchTableCounts: Record<string, number>;
}

interface RestaurantInspectionViewProps {
  restaurantId: string;
  onBack: () => void;
}

export const RestaurantInspectionView: React.FC<RestaurantInspectionViewProps> = ({
  restaurantId,
  onBack,
}) => {
  const { state, updateRestaurantStatus } = useServeQR();
  const { confirm } = useConfirm();
  const backendMode = isBackendApiEnabled();
  const storeRestaurant: Restaurant | undefined = state.restaurants.find(
    (r) => r.id === restaurantId
  );
  const [remoteRestaurant, setRemoteRestaurant] = useState<Restaurant | null>(null);
  const [inspectionStats, setInspectionStats] = useState<BackendInspectionSnapshot | null>(null);
  const [inspectionLoading, setInspectionLoading] = useState(false);
  const [inspectionError, setInspectionError] = useState<string | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [portalCopyStatus, setPortalCopyStatus] = useState('');

  const restaurant = remoteRestaurant ?? storeRestaurant;

  const [paymentStatus, setPaymentStatus] = useState<RestaurantPaymentConfigSummary | null>(
    restaurant?.paymentConfig ?? null
  );
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [paymentActionBusy, setPaymentActionBusy] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [suspensionReasonInput, setSuspensionReasonInput] = useState('');
  const [platformFeeBpsInput, setPlatformFeeBpsInput] = useState<string>('0');
  const [settlementHoldHoursInput, setSettlementHoldHoursInput] = useState<string>('0');

  const loadPaymentStatus = useCallback(async () => {
    if (!backendMode || !restaurantId) return;
    setPaymentLoading(true);
    setPaymentError(null);
    try {
      const dto = await serveqrApi.superAdmin.getRestaurantPaymentStatus(restaurantId);
      setPaymentStatus(dto);
      setSuspensionReasonInput(dto?.suspensionReason || '');
      setPlatformFeeBpsInput(String(dto?.platformFeeBps ?? 0));
      setSettlementHoldHoursInput(String(dto?.settlementHoldHours ?? 0));
    } catch (err) {
      setPaymentError(
        err instanceof Error ? err.message : 'Unable to load payment status for restaurant.'
      );
    } finally {
      setPaymentLoading(false);
    }
  }, [backendMode, restaurantId]);

  const loadInspectionSnapshot = useCallback(async () => {
    if (!backendMode || !restaurantId) return;
    setInspectionLoading(true);
    setInspectionError(null);
    try {
      const dto = await serveqrApi.superAdmin.getRestaurant(restaurantId);
      if (dto) {
        setRemoteRestaurant((prev) => mapBackendRestaurantToUi(dto, prev ?? storeRestaurant));
        if (dto.inspectionStats) {
          const branchTableCounts: Record<string, number> = {};
          for (const br of dto.branches ?? []) {
            if (br?.id) {
              branchTableCounts[br.id] = Number(br?._count?.tables ?? br?.tables?.length ?? 0);
            }
          }
          setInspectionStats({
            ...dto.inspectionStats,
            branchTableCounts,
          });
        }
      }
    } catch (err) {
      setInspectionError(
        err instanceof Error && err.message.trim()
          ? err.message
          : 'Unable to load live workspace inspection details.'
      );
    } finally {
      setInspectionLoading(false);
    }
  }, [backendMode, restaurantId, storeRestaurant]);

  useEffect(() => {
    void loadInspectionSnapshot();
  }, [loadInspectionSnapshot, storeRestaurant?.status, storeRestaurant?.subscriptionStatus]);

  const handleStatusChange = async (nextStatus: RestaurantStatus) => {
    if (!restaurant || statusBusy) return;
    setStatusError(null);
    setStatusBusy(true);
    try {
      const res = await updateRestaurantStatus(restaurant.id, nextStatus);
      if (!res.ok) {
        setStatusError(res.error || 'Unable to update restaurant workspace status.');
      }
    } finally {
      setStatusBusy(false);
    }
  };

  useEffect(() => {
    if (backendMode) {
      void loadPaymentStatus();
    } else if (restaurant?.paymentConfig) {
      setPaymentStatus(restaurant.paymentConfig);
    }
  }, [backendMode, loadPaymentStatus, restaurant?.paymentConfig]);

  const handleTogglePaymentSuspension = async (suspend: boolean) => {
    if (!backendMode || !restaurant) return;
    const reason = suspensionReasonInput.trim();
    if (suspend && !reason) {
      setPaymentError('Please enter a platform suspension reason before suspending online payments.');
      return;
    }
    const ok = await confirm({
      title: suspend ? 'Suspend Online Payments?' : 'Restore Online Payments?',
      description: suspend
        ? `Online Razorpay checkout will immediately be blocked for "${restaurant.name}". Pay at Restaurant remains governed by restaurant settings.`
        : `Lift platform-level payment suspension for "${restaurant.name}" so eligible linked-account checkout can operate.`,
      variant: suspend ? 'destructive' : 'info',
      confirmLabel: suspend ? 'Suspend Online Payment' : 'Restore Access',
      cancelLabel: 'Cancel',
    });
    if (!ok) return;

    setPaymentActionBusy(true);
    setPaymentError(null);
    try {
      const updated = await serveqrApi.superAdmin.updateRestaurantPaymentAccess(restaurant.id, {
        platformSuspended: suspend,
        suspensionReason: suspend ? reason : '',
      });
      setPaymentStatus((prev) => ({ ...(prev ?? {}), ...updated }));
    } catch (err) {
      setPaymentError(
        err instanceof Error ? err.message : 'Unable to update platform payment access.'
      );
    } finally {
      setPaymentActionBusy(false);
    }
  };

  const handleSaveCommercialTerms = async () => {
    if (!backendMode || !restaurant) return;
    const feeBps = Math.max(0, Math.min(2500, Math.round(Number(platformFeeBpsInput) || 0)));
    const holdHours = Math.max(0, Math.min(168, Math.round(Number(settlementHoldHoursInput) || 0)));
    setPaymentActionBusy(true);
    setPaymentError(null);
    try {
      const updated = await serveqrApi.superAdmin.updateRestaurantPaymentAccess(restaurant.id, {
        platformFeeBps: feeBps,
        settlementHoldHours: holdHours,
      });
      setPaymentStatus((prev) => ({ ...(prev ?? {}), ...updated }));
    } catch (err) {
      setPaymentError(err instanceof Error ? err.message : 'Unable to update fee/hold settings.');
    } finally {
      setPaymentActionBusy(false);
    }
  };

  if (!restaurant) {
    if (inspectionLoading) {
      return (
        <div className="bg-white border border-slate-200 rounded-xl p-8 flex items-center justify-center gap-3 text-sm text-slate-600">
          <span className="h-4 w-4 rounded-full border-2 border-[#087F5B] border-t-transparent animate-spin" />
          Loading restaurant workspace...
        </div>
      );
    }
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
        <p className="text-sm text-slate-700 font-medium">
          {inspectionError || 'Restaurant workspace not found.'}
        </p>
        <div className="flex items-center justify-center gap-3 flex-wrap">
          {backendMode && inspectionError && (
            <button
              type="button"
              onClick={() => void loadInspectionSnapshot()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] rounded-lg cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Retry
            </button>
          )}
          <button
            type="button"
            onClick={onBack}
            className="px-4 py-2 text-sm font-semibold text-white bg-[#172B4D] rounded-lg cursor-pointer"
          >
            Back to Restaurants
          </button>
        </div>
      </div>
    );
  }

  const tables = scopeTablesByRestaurant(state.tables, restaurant.id);
  const menuItems = scopeMenuItemsByRestaurant(state.menuItems, restaurant.id);
  const orders = scopeOrdersByRestaurant(state.orders, restaurant.id);
  const bills = scopeBillsByRestaurant(state.bills, restaurant.id);

  const tableCount = inspectionStats ? inspectionStats.tableCount : tables.length;
  const activeQrCount = inspectionStats
    ? inspectionStats.activeQrCount
    : tables.filter((t) => Boolean(t.qrGeneratedAt)).length;
  const menuItemCount = inspectionStats ? inspectionStats.menuItemCount : menuItems.length;
  const totalOrdersCount = inspectionStats ? inspectionStats.totalOrders : orders.length;
  const totalRevenue = inspectionStats
    ? inspectionStats.grossOrderValue
    : orders
        .filter((o) => o.status !== 'Cancelled')
        .reduce((sum, o) => sum + o.totalAmount, 0);
  const settledAmount = inspectionStats
    ? inspectionStats.settledAmount
    : bills
        .filter((b) => b.paymentStatus === 'Paid')
        .reduce((sum, b) => sum + b.paidAmount, 0);
  const settledReceiptsCount = inspectionStats ? inspectionStats.settledBillsCount : bills.length;
  const displayRecentOrders = inspectionStats
    ? inspectionStats.recentOrders.map((o) => ({
        id: o.id,
        displayId: o.orderNumber,
        tableNumber: o.tableCode,
        customerName: o.customerName || 'Guest',
        totalAmount: o.grandTotal,
        status: mapBackendOrderStatusToUi(o.status),
      }))
    : orders.slice(0, 6).map((o) => ({
        id: o.id,
        displayId: formatOrderDisplayId(o),
        tableNumber: o.tableNumber,
        customerName: o.customerName || 'Guest',
        totalAmount: o.totalAmount,
        status: o.status,
      }));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="p-2.5 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer shrink-0"
            aria-label="Back to restaurants list"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <RestaurantBrandAvatar restaurant={restaurant} size="lg" />
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#172B4D] truncate">
                {restaurant.name}
              </h2>
              <StatusLabel status={restaurant.status} badge />
            </div>
            <p className="text-xs font-mono text-slate-500 mt-0.5 truncate">
              {restaurant.publicId ?? restaurant.id} · {restaurant.businessType} · Reg:{' '}
              {restaurant.registeredAt}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {restaurant.status !== 'Active' ? (
            <button
              type="button"
              disabled={statusBusy}
              onClick={() => void handleStatusChange('Active')}
              className="px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] disabled:control-inverse-muted rounded-lg cursor-pointer"
            >
              Activate Workspace
            </button>
          ) : (
            <button
              type="button"
              disabled={statusBusy}
              onClick={() => void handleStatusChange('Inactive')}
              className="px-4 py-2 min-h-[40px] text-xs font-semibold text-amber-700 bg-white border border-amber-300 hover:bg-amber-50 hover:text-amber-900 hover:border-amber-600 disabled:control-muted rounded-lg cursor-pointer transition-colors"
            >
              Deactivate
            </button>
          )}
          {restaurant.status !== 'Suspended' && (
            <button
              type="button"
              disabled={statusBusy}
              onClick={() => void handleStatusChange('Suspended')}
              className="px-4 py-2 min-h-[40px] text-xs font-semibold text-red-600 bg-white border border-red-200 hover:bg-red-50 hover:text-red-800 hover:border-red-600 disabled:control-muted rounded-lg cursor-pointer transition-colors"
            >
              Suspend
            </button>
          )}
        </div>
      </div>

      {(statusError || inspectionError) && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 flex items-center justify-between gap-3 text-xs text-red-800"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{statusError || inspectionError}</span>
          </div>
          {inspectionError && backendMode && (
            <button
              type="button"
              onClick={() => void loadInspectionSnapshot()}
              className="font-semibold text-red-700 hover:text-red-900 underline shrink-0 cursor-pointer"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {/* Read-only audit guardrail notice */}
      <div className="px-4 py-3 rounded-lg bg-slate-100 border border-slate-200 flex items-center gap-2.5 text-xs text-slate-700">
        <ShieldAlert className="w-4 h-4 text-[#172B4D] shrink-0" />
        <span>
          Read-only Super Admin inspection mode. Operational data (menu items, orders, and bills) is
          isolated to this restaurant workspace and cannot be modified here.
        </span>
      </div>

      {/* Operational KPI Snapshot */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4">
          <p className="text-[11px] sm:text-xs text-slate-500">Branches</p>
          <p className="font-mono text-lg sm:text-xl font-bold text-[#172B4D] mt-1 tabular-nums">
            {restaurant.branches.length}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4">
          <p className="text-[11px] sm:text-xs text-slate-500">Tables / QRs</p>
          <p className="font-mono text-lg sm:text-xl font-bold text-[#172B4D] mt-1 tabular-nums">
            {tableCount} / {activeQrCount}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4">
          <p className="text-[11px] sm:text-xs text-slate-500">Menu Items</p>
          <p className="font-mono text-lg sm:text-xl font-bold text-[#172B4D] mt-1 tabular-nums">
            {menuItemCount}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4">
          <p className="text-[11px] sm:text-xs text-slate-500">Total Orders</p>
          <p className="font-mono text-lg sm:text-xl font-bold text-[#172B4D] mt-1 tabular-nums">
            {totalOrdersCount}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 col-span-2 sm:col-span-1">
          <p className="text-[11px] sm:text-xs text-slate-500">Gross Order Value</p>
          <p className="font-mono text-lg sm:text-xl font-bold text-[#087F5B] mt-1 tabular-nums truncate">
            {formatCurrency(totalRevenue, restaurant.settings.currencySymbol)}
          </p>
        </div>
      </div>

      {/* Profile, Owner, Subscription */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6">
          <h3 className="font-display text-base font-bold text-[#172B4D] mb-3 sm:mb-4">
            Restaurant Profile
          </h3>
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Business Email</dt>
              <dd className="font-mono text-xs text-slate-800 mt-0.5 break-all">{restaurant.email}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Phone</dt>
              <dd className="font-mono text-xs text-slate-800 mt-0.5">{restaurant.phone}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Address</dt>
              <dd className="text-xs sm:text-sm text-slate-700 mt-0.5">
                {restaurant.address}, {restaurant.city}, {restaurant.state} {restaurant.postalCode},{' '}
                {restaurant.country}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Menu Slug</dt>
              <dd className="font-mono text-xs text-[#087F5B] mt-0.5">/menu/{restaurant.slug}</dd>
            </div>
            {restaurantSlugFromHostname(`${restaurant.slug}.buffetqr.in`) && <div>
              <dt className="text-xs text-slate-500">Customer portal</dt>
              <dd className="mt-1 break-all">
                <a className="text-[#087F5B] underline" href={`https://${restaurant.slug}.buffetqr.in/menu`} target="_blank" rel="noopener noreferrer">https://{restaurant.slug}.buffetqr.in/menu</a>
                <button type="button" className="ml-3 text-xs font-semibold" onClick={async () => {
                  try { await navigator.clipboard.writeText(`https://${restaurant.slug}.buffetqr.in/menu`); setPortalCopyStatus('URL copied.'); }
                  catch { setPortalCopyStatus('Copy unavailable. Select the URL to copy it.'); }
                }}>Copy URL</button>
                <span role="status" className="block text-xs text-slate-600">{portalCopyStatus}</span>
              </dd>
            </div>}
          </dl>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6">
          <h3 className="font-display text-base font-bold text-[#172B4D] mb-3 sm:mb-4">
            Owner &amp; Onboarding
          </h3>
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Owner Full Name</dt>
              <dd className="font-semibold text-[#172B4D] mt-0.5">{restaurant.ownerName}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Owner Email</dt>
              <dd className="font-mono text-xs text-slate-800 mt-0.5 break-all">{restaurant.ownerEmail}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Owner Phone</dt>
              <dd className="font-mono text-xs text-slate-800 mt-0.5">{restaurant.ownerPhone}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Account Setup Status</dt>
              <dd className="text-xs font-semibold text-slate-700 mt-0.5">
                {restaurant.inviteSetupCompleted ? (
                  'Password configured & verified'
                ) : (
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span>Invitation pending ({restaurant.inviteToken || 'Invite'})</span>
                    {restaurant.inviteToken && (
                      <button
                        type="button"
                        onClick={() => {
                          const origin =
                            typeof window !== 'undefined'
                              ? window.location.origin
                              : 'https://app.serveqr.io';
                          navigator.clipboard
                            ?.writeText(`${origin}/restaurant/login?invite=${restaurant.inviteToken}`)
                            .catch(() => {});
                          setCopiedInvite(true);
                          setTimeout(() => setCopiedInvite(false), 2000);
                        }}
                        className="px-2.5 py-1 text-[11px] font-semibold text-[#087F5B] bg-white border border-[#087F5B]/30 hover:bg-emerald-50 hover:text-[#06674A] rounded-lg cursor-pointer transition-colors"
                      >
                        {copiedInvite ? 'Copied Link' : 'Copy Invite Link'}
                      </button>
                    )}
                  </div>
                )}
              </dd>
            </div>
          </dl>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6">
          <h3 className="font-display text-base font-bold text-[#172B4D] mb-3 sm:mb-4">
            Subscription &amp; Billing Overview
          </h3>
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Plan Tier</dt>
              <dd className="font-semibold text-[#172B4D] mt-0.5">
                {restaurant.subscriptionPlan} ({restaurant.billingCycle})
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Subscription Status</dt>
              <dd className="mt-0.5">
                <StatusLabel status={restaurant.subscriptionStatus} badge />
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Monthly Plan Rate</dt>
              <dd className="font-mono text-sm font-semibold text-[#172B4D] mt-0.5 tabular-nums">
                {formatCurrency(restaurant.monthlyPriceInr)}/mo
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Settled Dine-In Payments</dt>
              <dd className="font-mono text-sm text-[#087F5B] mt-0.5 tabular-nums">
                {formatCurrency(settledAmount, restaurant.settings.currencySymbol)} (
                {settledReceiptsCount} settled)
              </dd>
            </div>
          </dl>
        </section>
      </div>

      {/* Platform Payment Governance */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-[#172B4D] flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-[#087F5B]" />
              {paymentStatus?.customerOnlinePaymentsEnabled
                ? 'Online Payment & Razorpay Route Governance'
                : 'Customer Payment Mode'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {paymentStatus?.customerOnlinePaymentsEnabled
                ? 'Tenant-isolated linked account telemetry and platform-level risk controls. Secret keys and unmasked bank details are never exposed.'
                : 'Pay at Restaurant is active for all eligible restaurants. No Razorpay onboarding or KYC verification is required.'}
            </p>
          </div>
          {paymentStatus && (
            <div className="flex items-center gap-2 flex-wrap">
              {paymentStatus.customerOnlinePaymentsEnabled ? (
                <>
                  <StatusLabel status={paymentStatus.onboardingStatus} badge />
                  {paymentStatus.platformSuspended && (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-700 border border-red-200">
                      Platform Suspended
                    </span>
                  )}
                </>
              ) : (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-[#087F5B] border border-emerald-200">
                  Pay at Restaurant Active
                </span>
              )}
            </div>
          )}
        </div>

        {paymentError && (
          <div className="px-3.5 py-2.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
            {paymentError}
          </div>
        )}

        {paymentLoading ? (
          <p className="text-xs text-slate-500">Loading payment telemetry...</p>
        ) : !paymentStatus?.customerOnlinePaymentsEnabled ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm bg-slate-50/70 border border-slate-100 rounded-xl p-4">
            <div>
              <dt className="text-xs text-slate-500">Active Checkout Channel</dt>
              <dd className="text-xs font-semibold text-[#172B4D] mt-0.5">
                Pay at Restaurant (Cash, External UPI, External Card Terminal)
              </dd>
            </div>
            {(paymentStatus?.verifiedPaymentCount ?? 0) > 0 && (
              <div>
                <dt className="text-xs text-slate-500">Historical Verified Online Volume</dt>
                <dd className="font-mono text-xs font-semibold text-[#087F5B] mt-0.5 tabular-nums">
                  {formatCurrency(
                    Number(paymentStatus?.verifiedOnlineVolume || 0),
                    restaurant.settings.currencySymbol
                  )}{' '}
                  ({paymentStatus?.verifiedPaymentCount ?? 0} verified)
                </dd>
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <dl className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm bg-slate-50/70 border border-slate-100 rounded-xl p-4">
              <div>
                <dt className="text-xs text-slate-500">Linked Account ID</dt>
                <dd className="font-mono text-xs font-semibold text-[#172B4D] mt-0.5">
                  {paymentStatus?.linkedAccountId || 'Not Connected'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Checkout Channels</dt>
                <dd className="text-xs font-medium text-[#172B4D] mt-0.5">
                  Online: {paymentStatus?.onlinePaymentEnabled ? 'Enabled' : 'Disabled'} · Pay at
                  Counter: {restaurant.settings.payAtRestaurantEnabled ? 'Enabled' : 'Disabled'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Merchant KYC / Bank Summary</dt>
                <dd className="text-xs text-slate-700 mt-0.5">
                  {paymentStatus?.legalBusinessName || 'Unregistered'}{' '}
                  {paymentStatus?.panLast4 ? `· PAN ••••${paymentStatus.panLast4}` : ''}{' '}
                  {paymentStatus?.bankAccountLast4 ? `· A/C ••••${paymentStatus.bankAccountLast4}` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Verified Online Volume</dt>
                <dd className="font-mono text-xs font-semibold text-[#087F5B] mt-0.5 tabular-nums">
                  {formatCurrency(
                    Number(paymentStatus?.verifiedOnlineVolume || 0),
                    restaurant.settings.currencySymbol
                  )}{' '}
                  ({paymentStatus?.verifiedPaymentCount ?? 0} verified)
                </dd>
              </div>
              {paymentStatus?.lastPaymentSuccessAt && (
                <div>
                  <dt className="text-xs text-slate-500">Last Verified Payment</dt>
                  <dd className="font-mono text-xs text-slate-600 mt-0.5">
                    {new Date(paymentStatus.lastPaymentSuccessAt).toLocaleString()}
                  </dd>
                </div>
              )}
              {paymentStatus?.connectionError && (
                <div className="sm:col-span-2">
                  <dt className="text-xs text-red-600 font-semibold">Latest Gateway Error</dt>
                  <dd className="text-xs text-red-700 mt-0.5">{paymentStatus.connectionError}</dd>
                </div>
              )}
            </dl>

            <div className="lg:col-span-5 border border-slate-200 rounded-xl p-4 space-y-3.5">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Super Admin Payment Controls
              </p>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Platform Fee (bps)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={2500}
                    disabled={!backendMode || paymentActionBusy}
                    value={platformFeeBpsInput}
                    onChange={(e) => setPlatformFeeBpsInput(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#087F5B]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Hold Window (hrs)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={168}
                    disabled={!backendMode || paymentActionBusy}
                    value={settlementHoldHoursInput}
                    onChange={(e) => setSettlementHoldHoursInput(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#087F5B]"
                  />
                </div>
              </div>

              {backendMode && (
                <button
                  type="button"
                  disabled={paymentActionBusy}
                  onClick={() => void handleSaveCommercialTerms()}
                  className="w-full px-3 py-1.5 text-xs font-semibold text-[#172B4D] bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer disabled:control-muted"
                >
                  Update Fee &amp; Hold Policy
                </button>
              )}

              <div className="pt-2 border-t border-slate-100 space-y-2">
                <label className="block text-[11px] font-medium text-slate-600">
                  Suspension Reason
                </label>
                <input
                  type="text"
                  disabled={!backendMode || paymentActionBusy}
                  value={suspensionReasonInput}
                  onChange={(e) => setSuspensionReasonInput(e.target.value)}
                  placeholder="e.g., Risk review / bank mismatch"
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#087F5B]"
                />
                {backendMode ? (
                  paymentStatus?.platformSuspended ? (
                    <button
                      type="button"
                      disabled={paymentActionBusy}
                      onClick={() => void handleTogglePaymentSuspension(false)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] rounded-lg cursor-pointer disabled:control-inverse-muted"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Restore Online Payment Access
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={paymentActionBusy}
                      onClick={() => void handleTogglePaymentSuspension(true)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-red-600 bg-white hover:bg-red-50 hover:text-red-800 border border-red-200 hover:border-red-600 rounded-lg cursor-pointer disabled:control-muted transition-colors"
                    >
                      <ShieldAlert className="w-3.5 h-3.5" />
                      Suspend Online Payment
                    </button>
                  )
                ) : (
                  <p className="text-[11px] text-slate-400">
                    Connect backend API mode to enforce live Razorpay Route suspensions.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Branches & Recent Orders */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 sm:p-6">
          <h3 className="font-display text-base font-bold text-[#172B4D] mb-4">
            Branches &amp; QR Deployment
          </h3>
          <div className="divide-y divide-slate-100">
            {restaurant.branches.map((branch) => {
              const branchTableCount = inspectionStats
                ? inspectionStats.branchTableCounts[branch.id] ?? 0
                : tables.filter((t) => t.branchId === branch.id).length;
              return (
                <div key={branch.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-sm text-[#172B4D]">{branch.name}</p>
                    <span className="font-mono text-xs text-slate-500">{branch.id}</span>
                  </div>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {branch.address}, {branch.city}
                  </p>
                  <p className="text-xs text-[#087F5B] font-medium mt-1">
                    {branchTableCount} tables · {branchTableCount} active QR codes
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 sm:px-6 py-4 border-b border-slate-100">
            <h3 className="font-display text-base font-bold text-[#172B4D]">
              Recent Orders (Read-Only)
            </h3>
          </div>

          {/* Desktop Table View (>= md) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-100 text-xs font-semibold text-slate-500">
                  <th className="py-3 px-5">Order ID</th>
                  <th className="py-3 px-4">Table</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayRecentOrders.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                      No dine-in orders recorded yet for this workspace.
                    </td>
                  </tr>
                ) : (
                  displayRecentOrders.map((order) => (
                    <tr key={order.id}>
                      <td className="py-3 px-5 font-mono text-xs font-semibold text-[#172B4D]">
                        {order.displayId}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700">
                        {order.tableNumber}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        {order.customerName}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                        {formatCurrency(order.totalAmount, restaurant.settings.currencySymbol)}
                      </td>
                      <td className="py-3 px-5">
                        <StatusLabel status={order.status} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Orders View (< md) */}
          <div className="block md:hidden divide-y divide-slate-100">
            {displayRecentOrders.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                No dine-in orders recorded yet for this workspace.
              </div>
            ) : (
              displayRecentOrders.map((order) => (
                <div key={order.id} className="p-4 space-y-2 bg-white">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-[#172B4D]">
                      {order.displayId}
                    </span>
                    <StatusLabel status={order.status} badge />
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span>Table {order.tableNumber} · {order.customerName}</span>
                    <span className="font-mono text-xs font-bold text-[#172B4D]">
                      {formatCurrency(order.totalAmount, restaurant.settings.currencySymbol)}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
