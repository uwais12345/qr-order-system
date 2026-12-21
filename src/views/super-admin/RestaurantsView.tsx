import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CreditCard, Plus, Search, X } from 'lucide-react';
import type {
  BillingCycle,
  Restaurant,
  RestaurantPaymentConfigSummary,
  RestaurantStatus,
  SubscriptionPlan,
} from '../../domain/types';
import { useServeQR } from '../../store/ServeQRStore';
import { isBackendApiEnabled, serveqrApi } from '../../services/apiClient';
import { RestaurantBrandAvatar } from '../../components/RestaurantBrandAvatar';
import { StatusLabel } from '../../components/StatusText';
import { useConfirm } from '../../components/common/ConfirmDialog';
import { SuperAdminLogoField } from './SuperAdminLogoField';
import { restaurantSlugFromHostname } from '../../domain/tenantHostname';

interface RestaurantsViewProps {
  onOpenAddRestaurant: () => void;
  onInspectRestaurant: (restaurant: Restaurant) => void;
}

type PaymentFilterKey = 'ALL' | 'ONLINE_READY' | 'PENDING_KYC' | 'SUSPENDED' | 'NOT_CONFIGURED';

const PAYMENT_FILTER_LABELS: Array<{ key: PaymentFilterKey; label: string }> = [
  { key: 'ALL', label: 'All Payments' },
  { key: 'ONLINE_READY', label: 'Online Active' },
  { key: 'PENDING_KYC', label: 'KYC / Review' },
  { key: 'SUSPENDED', label: 'Suspended' },
  { key: 'NOT_CONFIGURED', label: 'Not Configured' },
];

function classifyPaymentConfig(
  rest: Restaurant,
  cfg?: RestaurantPaymentConfigSummary | null
): { key: Exclude<PaymentFilterKey, 'ALL'>; label: string; toneClass: string; linkedAccount?: string | null } {
  const effective = cfg ?? rest.paymentConfig ?? null;
  if (effective?.platformSuspended) {
    return {
      key: 'SUSPENDED',
      label: 'Online Suspended',
      toneClass: 'bg-red-50 text-red-700 border-red-200',
      linkedAccount: effective.linkedAccountId,
    };
  }
  const onlineReady = Boolean(
    effective &&
      (effective.isOnlineCheckoutReady ||
        (effective.onboardingStatus === 'ACTIVE' && effective.onlinePaymentEnabled))
  );
  if (onlineReady && effective) {
    return {
      key: 'ONLINE_READY',
      label: 'Online Active',
      toneClass: 'bg-emerald-50 text-[#087F5B] border-emerald-200',
      linkedAccount: effective.linkedAccountId,
    };
  }
  if (
    effective &&
    (effective.onboardingStatus === 'ONBOARDING_PENDING' ||
      effective.onboardingStatus === 'UNDER_REVIEW' ||
      effective.onboardingStatus === 'RESTRICTED' ||
      effective.onboardingStatus === 'ACTIVE')
  ) {
    const label =
      effective.onboardingStatus === 'UNDER_REVIEW'
        ? 'Under Review'
        : effective.onboardingStatus === 'RESTRICTED'
        ? 'KYC Restricted'
        : effective.onboardingStatus === 'ACTIVE'
        ? 'Online Paused'
        : 'KYC Pending';
    return {
      key: 'PENDING_KYC',
      label,
      toneClass: 'bg-amber-50 text-amber-800 border-amber-200',
      linkedAccount: effective.linkedAccountId,
    };
  }
  return {
    key: 'NOT_CONFIGURED',
    label: rest.settings.payAtRestaurantEnabled ? 'Pay at Restaurant' : 'Pay at Restaurant',
    toneClass: 'bg-slate-100 text-slate-600 border-slate-200',
    linkedAccount: effective?.linkedAccountId ?? null,
  };
}

const STATUS_FILTERS: Array<'All' | RestaurantStatus> = [
  'All',
  'Active',
  'Inactive',
  'Setup Pending',
  'Suspended',
];

export const RestaurantsView: React.FC<RestaurantsViewProps> = ({
  onOpenAddRestaurant,
  onInspectRestaurant,
}) => {
  const { state, updateRestaurantStatus, updateRestaurantProfile } = useServeQR();
  const { confirm } = useConfirm();
  const [statusFilter, setStatusFilter] = useState<'All' | RestaurantStatus>('All');
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilterKey>('ALL');
  const [paymentConfigsById, setPaymentConfigsById] = useState<
    Record<string, RestaurantPaymentConfigSummary>
  >({});
  const [query, setQuery] = useState('');
  const [editingRestaurant, setEditingRestaurant] = useState<Restaurant | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyRestaurantId, setBusyRestaurantId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({
    name: '',
    slug: '',
    logoImageUrl: undefined as string | undefined,
    ownerName: '',
    ownerEmail: '',
    city: '',
    subscriptionPlan: 'Professional' as SubscriptionPlan,
    billingCycle: 'Monthly' as BillingCycle,
  });

  useEffect(() => {
    if (!isBackendApiEnabled()) return;
    let active = true;
    serveqrApi.superAdmin
      .listRestaurantPaymentStatuses()
      .then((rows) => {
        if (!active || !Array.isArray(rows)) return;
        const next: Record<string, RestaurantPaymentConfigSummary> = {};
        for (const row of rows) {
          if (row?.restaurantId) {
            next[row.restaurantId] = row;
          }
        }
        setPaymentConfigsById(next);
      })
      .catch(() => {
        // Keep restaurant list usable even if status lookup fails
      });
    return () => {
      active = false;
    };
  }, [state.restaurants.length]);

  const filteredRestaurants = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.restaurants.filter((r) => {
      if (statusFilter !== 'All' && r.status !== statusFilter) return false;
      if (paymentFilter !== 'ALL') {
        const meta = classifyPaymentConfig(r, paymentConfigsById[r.id]);
        if (meta.key !== paymentFilter) return false;
      }
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        (r.publicId ?? '').toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q) ||
        r.ownerName.toLowerCase().includes(q) ||
        r.ownerEmail.toLowerCase().includes(q) ||
        r.city.toLowerCase().includes(q)
      );
    });
  }, [paymentConfigsById, paymentFilter, query, state.restaurants, statusFilter]);

  const startEdit = (rest: Restaurant) => {
    setEditError(null);
    setEditingRestaurant(rest);
    setEditForm({
      name: rest.name,
      slug: rest.slug,
      logoImageUrl: rest.logoImageUrl,
      ownerName: rest.ownerName,
      ownerEmail: rest.ownerEmail,
      city: rest.city,
      subscriptionPlan: rest.subscriptionPlan,
      billingCycle: rest.billingCycle,
    });
  };

  const handleStatusAction = async (restaurantId: string, nextStatus: RestaurantStatus) => {
    setActionError(null);
    setBusyRestaurantId(restaurantId);
    try {
      const res = await updateRestaurantStatus(restaurantId, nextStatus);
      if (!res.ok) {
        setActionError(res.error || 'Unable to update restaurant workspace status.');
      }
    } finally {
      setBusyRestaurantId(null);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRestaurant || !editForm.name.trim() || editSaving) return;
    const { slug: rawSlug, ...profile } = editForm;
    const slug = rawSlug.trim();
    if (restaurantSlugFromHostname(`${slug}.buffetqr.in`) !== slug) {
      setEditError('Enter a valid, non-reserved URL name using lowercase letters, numbers or hyphens.');
      return;
    }
    const slugChanged = slug !== editingRestaurant.slug;
    if (slugChanged) {
      const approved = await confirm({
        title: 'Change restaurant URL?',
        description: `Change ${editingRestaurant.slug}.buffetqr.in to ${slug}.buffetqr.in? Existing links and printed QR codes may stop working and need to be replaced.`,
        variant: 'warning',
        confirmLabel: 'Change URL',
      });
      if (!approved) return;
    }
    setEditSaving(true);
    setEditError(null);
    try {
      const res = await updateRestaurantProfile(editingRestaurant.id, {
        ...profile,
        ...(slugChanged ? { slug } : {}),
        logoImageUrl: editForm.logoImageUrl ?? '',
      });
      if (!res.ok) {
        setEditError(res.error || 'Failed to save restaurant changes.');
        return;
      }
      setEditingRestaurant(null);
    } finally {
      setEditSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-[#172B4D]">Restaurants</h2>
        <p className="text-sm text-slate-600 mt-0.5">
          Manage all onboarded restaurant workspaces, subscriptions, and access statuses.
        </p>
      </div>

      {actionError && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 flex items-center justify-between gap-3 text-xs text-red-800"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            <span className="font-medium">{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="Dismiss error"
            className="p-1 text-red-600 hover:text-red-900 cursor-pointer rounded shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Filter Tabs + Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label="Filter restaurants by status"
          className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto max-w-full"
        >
          {STATUS_FILTERS.map((status) => {
            const active = statusFilter === status;
            const count =
              status === 'All'
                ? state.restaurants.length
                : state.restaurants.filter((r) => r.status === status).length;
            return (
              <button
                key={status}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStatusFilter(status)}
                className={`px-3 py-2 min-h-[38px] text-xs font-semibold rounded-md transition-all whitespace-nowrap shrink-0 cursor-pointer active:scale-95 ${
                  active
                    ? 'bg-white text-[#172B4D] shadow-xs'
                    : 'text-slate-600 hover:text-[#172B4D]'
                }`}
              >
                {status} ({count})
              </button>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full md:w-auto">
          <div className="relative">
            <CreditCard className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value as PaymentFilterKey)}
              aria-label="Filter by payment status"
              className="w-full sm:w-44 pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#087F5B]/25 focus:border-[#087F5B]"
            >
              {PAYMENT_FILTER_LABELS.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>
          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, ID, owner, city..."
              aria-label="Search restaurants"
              className="w-full pl-9 pr-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#087F5B]/25 focus:border-[#087F5B]"
            />
          </div>
        </div>
      </div>

      {/* Restaurants List Container */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        {/* Desktop Table View (>= md) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500 bg-slate-50">
                <th className="py-3.5 px-5">Restaurant Name</th>
                <th className="py-3.5 px-4">Restaurant ID</th>
                <th className="py-3.5 px-4">Owner</th>
                <th className="py-3.5 px-4">Email</th>
                <th className="py-3.5 px-4">Location</th>
                <th className="py-3.5 px-4">Subscription</th>
                <th className="py-3.5 px-4">Payments</th>
                <th className="py-3.5 px-4">Registered</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredRestaurants.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-12 px-6 text-center text-slate-500">
                    No restaurants match the selected filter.
                  </td>
                </tr>
              ) : (
                filteredRestaurants.map((rest) => {
                  const payMeta = classifyPaymentConfig(rest, paymentConfigsById[rest.id]);
                  return (
                  <tr key={rest.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-5">
                      <div className="flex items-center gap-3">
                        <RestaurantBrandAvatar restaurant={rest} size="sm" />
                        <div>
                          <p className="font-semibold text-[#172B4D] whitespace-nowrap">
                            {rest.name}
                          </p>
                          <p className="text-xs text-slate-500">{rest.businessType}</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">
                      {rest.publicId ?? rest.id}
                    </td>
                    <td className="py-3.5 px-4 text-slate-800 whitespace-nowrap">
                      {rest.ownerName}
                    </td>
                    <td className="py-3.5 px-4 text-xs font-mono text-slate-600 whitespace-nowrap">
                      {rest.ownerEmail}
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 whitespace-nowrap">
                      {rest.city}, {rest.state}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                      <p>
                        {rest.subscriptionPlan} · {rest.billingCycle}
                      </p>
                      <StatusLabel status={rest.subscriptionStatus} className="text-[11px] mt-0.5" />
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${payMeta.toneClass}`}
                      >
                        {payMeta.label}
                      </span>
                      {payMeta.linkedAccount && (
                        <p className="font-mono text-[10px] text-slate-400 mt-0.5 truncate max-w-[120px]">
                          {payMeta.linkedAccount}
                        </p>
                      )}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-500 whitespace-nowrap tabular-nums">
                      {rest.registeredAt}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <StatusLabel status={rest.status} badge />
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3 text-xs font-semibold">
                        <button
                          type="button"
                          onClick={() => onInspectRestaurant(rest)}
                          className="text-[#087F5B] hover:text-[#06674A] cursor-pointer"
                        >
                          View Details
                        </button>
                        <button
                          type="button"
                          onClick={() => startEdit(rest)}
                          className="text-slate-600 hover:text-[#172B4D] cursor-pointer"
                        >
                          Edit
                        </button>
                        {rest.status !== 'Active' ? (
                          <button
                            type="button"
                            disabled={busyRestaurantId === rest.id}
                            onClick={async () => {
                              const confirmed = await confirm({
                                title: 'Activate Restaurant?',
                                description: `Activate "${rest.name}" to allow dine-in guest ordering and staff access.`,
                                variant: 'info',
                                confirmLabel: 'Activate',
                                cancelLabel: 'Cancel',
                              });
                              if (confirmed) {
                                await handleStatusAction(rest.id, 'Active');
                              }
                            }}
                            className="text-[#087F5B] hover:text-[#06674A] disabled:control-muted cursor-pointer"
                          >
                            Activate
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyRestaurantId === rest.id}
                            onClick={async () => {
                              const confirmed = await confirm({
                                title: 'Deactivate Restaurant?',
                                description: `Deactivating "${rest.name}" will temporarily pause new guest QR ordering across all its branches.`,
                                variant: 'warning',
                                confirmLabel: 'Deactivate',
                                cancelLabel: 'Keep Active',
                              });
                              if (confirmed) {
                                await handleStatusAction(rest.id, 'Inactive');
                              }
                            }}
                            className="text-amber-700 hover:text-amber-800 disabled:control-muted cursor-pointer"
                          >
                            Deactivate
                          </button>
                        )}
                        {rest.status !== 'Suspended' && (
                          <button
                            type="button"
                            disabled={busyRestaurantId === rest.id}
                            onClick={async () => {
                              const confirmed = await confirm({
                                title: 'Suspend Restaurant Workspace?',
                                description: `Are you sure you want to suspend "${rest.name}"? Staff and customer access will be locked immediately.`,
                                details: `${rest.name} (${rest.publicId ?? rest.id})`,
                                variant: 'destructive',
                                confirmLabel: 'Suspend Workspace',
                                cancelLabel: 'Cancel',
                              });
                              if (confirmed) {
                                await handleStatusAction(rest.id, 'Suspended');
                              }
                            }}
                            className="text-red-600 hover:text-red-700 disabled:control-muted cursor-pointer"
                          >
                            Suspend
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards View (< md) */}
        <div className="block md:hidden divide-y divide-slate-100">
          {filteredRestaurants.length === 0 ? (
            <div className="py-12 px-6 text-center text-sm text-slate-500">
              No restaurants match the selected filter.
            </div>
          ) : (
            filteredRestaurants.map((rest) => {
              const payMeta = classifyPaymentConfig(rest, paymentConfigsById[rest.id]);
              return (
              <div key={rest.id} className="p-4 space-y-3 bg-white">
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <RestaurantBrandAvatar restaurant={rest} size="sm" />
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-[#172B4D] truncate">{rest.name}</p>
                      <p className="text-xs font-mono text-slate-500 truncate">
                        {rest.publicId ?? rest.id} · {rest.city}, {rest.state}
                      </p>
                    </div>
                  </div>
                  <StatusLabel status={rest.status} badge />
                </div>

                <div className="grid grid-cols-2 gap-2 p-2.5 rounded-lg bg-slate-50 text-xs text-slate-600 border border-slate-100">
                  <div>
                    <span className="text-[11px] text-slate-400 block">Owner</span>
                    <strong className="text-slate-800 truncate block">{rest.ownerName}</strong>
                    <span className="text-[11px] text-slate-500 truncate block font-mono">
                      {rest.ownerEmail}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-400 block">Plan &amp; Cycle</span>
                    <strong className="text-slate-800 block">
                      {rest.subscriptionPlan} · {rest.billingCycle}
                    </strong>
                    <StatusLabel
                      status={rest.subscriptionStatus}
                      className="text-[10px] mt-0.5 inline-block"
                    />
                  </div>
                  <div className="col-span-2 pt-1.5 border-t border-slate-200/70 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500">Payment Setup</span>
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${payMeta.toneClass}`}
                    >
                      {payMeta.label}
                    </span>
                  </div>
                </div>

                {/* Touch-Friendly Action Buttons */}
                <div className="pt-1 flex items-center justify-between gap-2 flex-wrap border-t border-slate-50">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {rest.status !== 'Active' ? (
                      <button
                        type="button"
                        disabled={busyRestaurantId === rest.id}
                        onClick={async () => {
                          const confirmed = await confirm({
                            title: 'Activate Restaurant?',
                            description: `Activate "${rest.name}" to allow dine-in guest ordering and staff access.`,
                            variant: 'info',
                            confirmLabel: 'Activate',
                            cancelLabel: 'Cancel',
                          });
                          if (confirmed) {
                            await handleStatusAction(rest.id, 'Active');
                          }
                        }}
                        className="px-3 py-1.5 min-h-[38px] text-xs font-semibold text-[#087F5B] bg-white border border-[#087F5B]/30 hover:bg-emerald-50 hover:text-[#06674A] disabled:control-muted rounded-lg cursor-pointer transition-colors"
                      >
                        Activate
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyRestaurantId === rest.id}
                        onClick={async () => {
                          const confirmed = await confirm({
                            title: 'Deactivate Restaurant?',
                            description: `Deactivating "${rest.name}" will temporarily pause new guest QR ordering across all its branches.`,
                            variant: 'warning',
                            confirmLabel: 'Deactivate',
                            cancelLabel: 'Keep Active',
                          });
                          if (confirmed) {
                            await handleStatusAction(rest.id, 'Inactive');
                          }
                        }}
                        className="px-3 py-1.5 min-h-[38px] text-xs font-semibold text-amber-700 bg-white border border-amber-300 hover:bg-amber-50 hover:text-amber-900 hover:border-amber-600 disabled:control-muted rounded-lg cursor-pointer transition-colors"
                      >
                        Deactivate
                      </button>
                    )}
                    {rest.status !== 'Suspended' && (
                      <button
                        type="button"
                        disabled={busyRestaurantId === rest.id}
                        onClick={async () => {
                          const confirmed = await confirm({
                            title: 'Suspend Restaurant Workspace?',
                            description: `Are you sure you want to suspend "${rest.name}"? Staff and customer access will be locked immediately.`,
                            details: `${rest.name} (${rest.publicId ?? rest.id})`,
                            variant: 'destructive',
                            confirmLabel: 'Suspend Workspace',
                            cancelLabel: 'Cancel',
                          });
                          if (confirmed) {
                            await handleStatusAction(rest.id, 'Suspended');
                          }
                        }}
                        className="px-3 py-1.5 min-h-[38px] text-xs font-semibold text-red-600 bg-white border border-red-200 hover:bg-red-50 hover:text-red-800 hover:border-red-600 disabled:control-muted rounded-lg cursor-pointer transition-colors"
                      >
                        Suspend
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => startEdit(rest)}
                      className="px-3 py-1.5 min-h-[38px] text-xs font-medium text-[#172B4D] bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer transition-colors"
                    >
                      Edit
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => onInspectRestaurant(rest)}
                    className="px-3.5 py-1.5 min-h-[38px] text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] rounded-md cursor-pointer ml-auto"
                  >
                    View Details →
                  </button>
                </div>
              </div>
              );
            })
          )}
        </div>
      </div>

      {/* Edit Restaurant Modal */}
      {editingRestaurant && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-rest-title"
        >
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-4 sm:p-6 max-h-[90dvh] flex flex-col shadow-2xl">
            <div className="shrink-0">
              <h3 id="edit-rest-title" className="font-display text-lg font-bold text-[#172B4D]">
                Edit Restaurant Account ({editingRestaurant.publicId ?? editingRestaurant.id})
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Update account metadata or subscription tier without affecting restaurant menu or orders.
              </p>
            </div>
            <form onSubmit={handleSaveEdit} className="mt-4 sm:mt-5 space-y-4 overflow-y-auto pr-1">
              <SuperAdminLogoField
                restaurantName={editForm.name || editingRestaurant.name}
                logoText={editingRestaurant.logoText}
                logoColor={editingRestaurant.logoColor}
                logoImageUrl={editForm.logoImageUrl}
                restaurantId={editingRestaurant.id}
                disabled={editSaving}
                onChange={(nextUrl) =>
                  setEditForm((prev) => ({ ...prev, logoImageUrl: nextUrl }))
                }
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
                <div>
                  <label htmlFor="edit-r-name" className="block text-xs font-semibold text-slate-700 mb-1">
                    Restaurant Name
                  </label>
                  <input
                    id="edit-r-name"
                    type="text"
                    required
                    value={editForm.name}
                    onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="edit-r-city" className="block text-xs font-semibold text-slate-700 mb-1">
                    City
                  </label>
                  <input
                    id="edit-r-city"
                    type="text"
                    required
                    value={editForm.city}
                    onChange={(e) => setEditForm({ ...editForm, city: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="edit-r-slug" className="block text-xs font-semibold text-slate-700 mb-1">
                    Customer URL name
                  </label>
                  <div className="flex items-center gap-2 text-sm text-slate-600">
                    <input
                      id="edit-r-slug"
                      type="text"
                      required
                      maxLength={63}
                      value={editForm.slug}
                      onChange={(e) => setEditForm({ ...editForm, slug: e.target.value.toLowerCase() })}
                      className="min-w-0 flex-1 px-3 py-2 border border-slate-300 rounded-lg"
                    />
                    <span>.buffetqr.in</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">Changing this may invalidate existing links and QR codes.</p>
                </div>
                <div>
                  <label htmlFor="edit-r-owner" className="block text-xs font-semibold text-slate-700 mb-1">
                    Owner Name
                  </label>
                  <input
                    id="edit-r-owner"
                    type="text"
                    required
                    value={editForm.ownerName}
                    onChange={(e) => setEditForm({ ...editForm, ownerName: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="edit-r-email" className="block text-xs font-semibold text-slate-700 mb-1">
                    Owner Email
                  </label>
                  <input
                    id="edit-r-email"
                    type="email"
                    required
                    value={editForm.ownerEmail}
                    onChange={(e) => setEditForm({ ...editForm, ownerEmail: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="edit-r-plan" className="block text-xs font-semibold text-slate-700 mb-1">
                    Subscription Plan
                  </label>
                  <select
                    id="edit-r-plan"
                    value={editForm.subscriptionPlan}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        subscriptionPlan: e.target.value as SubscriptionPlan,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Basic">Basic</option>
                    <option value="Professional">Professional</option>
                    <option value="Enterprise">Enterprise</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="edit-r-cycle" className="block text-xs font-semibold text-slate-700 mb-1">
                    Billing Cycle
                  </label>
                  <select
                    id="edit-r-cycle"
                    value={editForm.billingCycle}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        billingCycle: e.target.value as BillingCycle,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Monthly">Monthly</option>
                    <option value="Annual">Annual</option>
                  </select>
                </div>
              </div>
              {editError && (
                <div
                  role="alert"
                  className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700"
                >
                  {editError}
                </div>
              )}

              <div className="pt-3 flex items-center justify-end gap-2.5 border-t border-slate-100 shrink-0">
                <button
                  type="button"
                  disabled={editSaving}
                  onClick={() => setEditingRestaurant(null)}
                  className="px-4 py-2 min-h-[44px] text-sm font-medium text-slate-600 hover:text-slate-900 disabled:control-muted cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="px-4 py-2 min-h-[44px] text-sm font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] disabled:control-inverse-muted rounded-lg cursor-pointer"
                >
                  {editSaving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
