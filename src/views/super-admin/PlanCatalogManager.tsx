import React, { useMemo, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  Power,
  Trash2,
  X,
} from 'lucide-react';
import { formatCurrency } from '../../domain/serveqrLogic';
import type { BillingCycle } from '../../domain/types';
import { serveqrApi } from '../../services/apiClient';
import {
  ADMIN_BTN_PRIMARY,
  ADMIN_INPUT,
  ADMIN_TEXTAREA,
} from '../../components/restaurant/AdminUi';

export interface AdminManagedPlan {
  id?: string;
  code: string;
  name: string;
  price: number | string;
  annualPrice?: number | string | null;
  billingPeriod?: 'MONTHLY' | 'ANNUAL' | string;
  status: string;
  featureConfig?: Record<string, unknown> | null;
  publicListing?: {
    visible: boolean;
    description: string;
    features: string[];
  };
  _count?: { subscriptions?: number };
}

interface PlanFormState {
  mode: 'create' | 'edit';
  code: string;
  name: string;
  price: string;
  annualPrice: string;
  status: 'ACTIVE' | 'INACTIVE';
  maxTables: string;
  maxBranches: string;
  kdsAccess: boolean;
  customBranding: boolean;
  multiBranch: boolean;
  digitalMenu: boolean;
  orderTracking: boolean;
  billing: boolean;
  analytics: 'basic' | 'advanced' | 'comprehensive';
  visible: boolean;
  description: string;
  featuresText: string;
}

function emptyCreateForm(): PlanFormState {
  return {
    mode: 'create',
    code: '',
    name: '',
    price: '2999',
    annualPrice: '29990',
    status: 'ACTIVE',
    maxTables: '25',
    maxBranches: '2',
    kdsAccess: true,
    customBranding: false,
    multiBranch: false,
    digitalMenu: true,
    orderTracking: true,
    billing: true,
    analytics: 'basic',
    visible: false,
    description: '',
    featuresText: '',
  };
}

function editFormFromPlan(plan: AdminManagedPlan): PlanFormState {
  const cfg = (plan.featureConfig ?? {}) as Record<string, unknown>;
  const monthly = Number(plan.price ?? 0);
  const annual =
    plan.annualPrice != null && Number.isFinite(Number(plan.annualPrice))
      ? Number(plan.annualPrice)
      : monthly * 10;
  const analyticsRaw = typeof cfg.analytics === 'string' ? cfg.analytics : 'basic';
  const analytics: 'basic' | 'advanced' | 'comprehensive' =
    analyticsRaw === 'comprehensive'
      ? 'comprehensive'
      : analyticsRaw === 'advanced'
        ? 'advanced'
        : 'basic';

  return {
    mode: 'edit',
    code: plan.code,
    name: plan.name,
    price: String(monthly),
    annualPrice: String(annual),
    status: plan.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    maxTables: String(typeof cfg.maxTables === 'number' ? cfg.maxTables : 10),
    maxBranches: String(typeof cfg.maxBranches === 'number' ? cfg.maxBranches : 1),
    kdsAccess: Boolean(cfg.kdsAccess ?? true),
    customBranding: Boolean(cfg.customBranding),
    multiBranch: Boolean(cfg.multiBranch),
    digitalMenu: cfg.digitalMenu !== false,
    orderTracking: cfg.orderTracking !== false,
    billing: cfg.billing !== false,
    analytics,
    visible: Boolean(plan.publicListing?.visible),
    description: plan.publicListing?.description ?? '',
    featuresText: (plan.publicListing?.features ?? []).join('\n'),
  };
}

export const PlanCatalogManager: React.FC<{
  plans: AdminManagedPlan[];
  billingView: BillingCycle;
  onReload: () => Promise<void>;
}> = ({ plans, billingView, onReload }) => {
  const [formState, setFormState] = useState<PlanFormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [confirmDeletePlan, setConfirmDeletePlan] = useState<AdminManagedPlan | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Display in exact same order as the public API (`price` ascending), excluding FREE_TRIAL from main commercial cards.
  const orderedPlans = useMemo(
    () =>
      [...plans]
        .filter((p) => p.code !== 'FREE_TRIAL')
        .sort((a, b) => Number(a.price ?? 0) - Number(b.price ?? 0)),
    [plans]
  );

  const flashSuccess = (msg: string) => {
    setSuccessMsg(msg);
    setBannerError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState || saving) return;

    const name = formState.name.trim();
    const monthly = Number(formState.price);
    const annual = Number(formState.annualPrice);
    const maxTables = Math.max(1, Math.floor(Number(formState.maxTables) || 1));
    const maxBranches = Math.max(1, Math.floor(Number(formState.maxBranches) || 1));
    const features = formState.featuresText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    if (name.length < 2) {
      setModalError('Plan name must be at least 2 characters.');
      return;
    }
    if (!Number.isFinite(monthly) || monthly < 0 || !Number.isFinite(annual) || annual < 0) {
      setModalError('Monthly and annual prices must be 0 or greater.');
      return;
    }
    if (features.length > 12 || features.some((f) => f.length > 120)) {
      setModalError('Use up to 12 public features, each 120 characters or fewer.');
      return;
    }

    const featureConfig = {
      maxTables,
      maxBranches,
      kdsAccess: formState.kdsAccess,
      customBranding: formState.customBranding,
      multiBranch: formState.multiBranch,
      digitalMenu: formState.digitalMenu,
      orderTracking: formState.orderTracking,
      billing: formState.billing,
      analytics: formState.analytics,
    };
    const publicListing = {
      visible: formState.visible,
      description: formState.description.trim(),
      features,
    };

    setSaving(true);
    setModalError(null);
    try {
      if (formState.mode === 'create') {
        const normalizedCode = (
          formState.code.trim() || name.replace(/[^a-z0-9]+/gi, '_')
        ).toUpperCase();
        if (!/^[A-Z0-9_]{2,40}$/.test(normalizedCode)) {
          setModalError('Plan code must be 2–40 uppercase letters, numbers, or underscores.');
          setSaving(false);
          return;
        }
        await serveqrApi.billing.createAdminPlan({
          name,
          code: normalizedCode,
          price: monthly,
          annualPrice: annual,
          billingPeriod: 'MONTHLY',
          status: formState.status,
          featureConfig,
          publicListing,
        });
        flashSuccess(`Created "${name}" plan and synced with live pricing.`);
      } else {
        await serveqrApi.superAdmin.updatePlan(formState.code, {
          name,
          price: monthly,
          annualPrice: annual,
          status: formState.status,
          featureConfig,
          publicListing,
        });
        flashSuccess(`Updated "${name}" plan — live website reflects these values immediately.`);
      }
      await onReload();
      setFormState(null);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Unable to save subscription plan.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (plan: AdminManagedPlan) => {
    if (busyCode) return;
    const nextStatus = plan.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    setBusyCode(plan.code);
    setBannerError(null);
    try {
      await serveqrApi.superAdmin.updatePlan(plan.code, { status: nextStatus });
      await onReload();
      flashSuccess(
        `"${plan.name}" is now ${nextStatus === 'ACTIVE' ? 'Active' : 'Inactive'}.`
      );
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to update plan status.');
    } finally {
      setBusyCode(null);
    }
  };

  const handleToggleVisibility = async (plan: AdminManagedPlan) => {
    if (busyCode) return;
    const current = plan.publicListing ?? { visible: false, description: '', features: [] };
    setBusyCode(plan.code);
    setBannerError(null);
    try {
      await serveqrApi.superAdmin.updatePlan(plan.code, {
        publicListing: {
          visible: !current.visible,
          description: current.description ?? '',
          features: current.features ?? [],
        },
      });
      await onReload();
      flashSuccess(
        `"${plan.name}" is now ${!current.visible ? 'published on website' : 'hidden from website'}.`
      );
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to toggle website visibility.');
    } finally {
      setBusyCode(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeletePlan || busyCode) return;
    setBusyCode(confirmDeletePlan.code);
    setBannerError(null);
    try {
      await serveqrApi.superAdmin.deletePlan(confirmDeletePlan.code);
      await onReload();
      flashSuccess(`Deleted "${confirmDeletePlan.name}" plan.`);
      setConfirmDeletePlan(null);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to delete plan.');
      setConfirmDeletePlan(null);
    } finally {
      setBusyCode(null);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-sm font-bold text-[#161412]">
            Subscription Plans ({orderedPlans.length})
          </h3>
          <p className="text-[11.5px] text-slate-500">
            Ordered by price — matches what guests see on buffetqr.in/pricing.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setModalError(null);
            setFormState(emptyCreateForm());
          }}
          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] rounded-lg cursor-pointer shrink-0 transition-colors"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          Create Plan
        </button>
      </div>

      {successMsg && (
        <div
          role="status"
          className="px-3 py-2 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-[#087F5B] flex items-center justify-between gap-2"
        >
          <span className="inline-flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            {successMsg}
          </span>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            className="text-[#087F5B] hover:text-[#06674A] cursor-pointer"
            aria-label="Dismiss message"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {bannerError && (
        <div
          role="alert"
          className="px-3 py-2 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700"
        >
          {bannerError}
        </div>
      )}

      <div className="space-y-2.5">
        {orderedPlans.length === 0 ? (
          <div className="bg-white border border-slate-400/90 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.05)] p-5 text-center text-xs text-slate-500">
            No subscription plans found. Click <strong>Create Plan</strong> to add one.
          </div>
        ) : (
          orderedPlans.map((plan) => {
            const monthly = Number(plan.price ?? 0);
            const annual =
              plan.annualPrice != null && Number.isFinite(Number(plan.annualPrice))
                ? Number(plan.annualPrice)
                : monthly * 10;
            const displayPrice = billingView === 'Annual' ? annual : monthly;
            const cfg = (plan.featureConfig ?? {}) as Record<string, unknown>;
            const subCount = plan._count?.subscriptions ?? 0;
            const isActive = plan.status === 'ACTIVE';
            const isVisible = Boolean(plan.publicListing?.visible);
            const isLiveOnWebsite = isActive && isVisible;
            const isBusy = busyCode === plan.code;

            return (
              <article
                key={plan.code}
                className={`bg-white border rounded-xl p-4 space-y-3 transition-colors ${
                  isActive ? 'border-slate-200' : 'border-slate-200 bg-slate-50/70 opacity-85'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="font-display text-sm font-bold text-[#161412]">
                        {plan.name}
                      </h4>
                      <span className="font-mono text-[10.5px] text-slate-500 uppercase">
                        {plan.code}
                      </span>
                      <span
                        className={`text-[11px] font-semibold ${
                          isLiveOnWebsite
                            ? 'text-[#087F5B]'
                            : !isActive
                              ? 'text-slate-500'
                              : 'text-amber-700'
                        }`}
                      >
                        ·{' '}
                        {isLiveOnWebsite
                          ? 'Live on website'
                          : !isActive
                            ? 'Inactive'
                            : 'Hidden'}
                      </span>
                    </div>
                    {plan.publicListing?.description && (
                      <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">
                        {plan.publicListing.description}
                      </p>
                    )}
                  </div>

                  <div className="text-right shrink-0">
                    <p className="font-mono text-lg font-bold text-[#161412] tabular-nums leading-tight">
                      {formatCurrency(displayPrice)}
                      <span className="text-[11px] font-sans font-normal text-slate-500">
                        /{billingView === 'Annual' ? 'yr' : 'mo'}
                      </span>
                    </p>
                    <p className="text-[11px] font-mono text-slate-400 tabular-nums">
                      {billingView === 'Annual'
                        ? `${formatCurrency(monthly)}/mo`
                        : `${formatCurrency(annual)}/yr`}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 text-[11.5px] text-slate-500 border-t border-slate-100 pt-2.5 flex-wrap">
                  <span className="font-mono tabular-nums">
                    {typeof cfg.maxTables === 'number' ? `${cfg.maxTables} tables` : '— tables'} ·{' '}
                    {typeof cfg.maxBranches === 'number'
                      ? `${cfg.maxBranches} branch${cfg.maxBranches === 1 ? '' : 'es'}`
                      : '1 branch'}{' '}
                    · {subCount} tenant{subCount === 1 ? '' : 's'}
                  </span>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setModalError(null);
                        setFormState(editFormFromPlan(plan));
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#161412] cursor-pointer disabled:opacity-50"
                    >
                      <Pencil className="w-3 h-3" aria-hidden="true" />
                      Edit
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleVisibility(plan)}
                      title={isVisible ? 'Hide from public website' : 'Show on public website'}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
                    >
                      {isVisible ? (
                        <EyeOff className="w-3 h-3" aria-hidden="true" />
                      ) : (
                        <Eye className="w-3 h-3 text-[#087F5B]" aria-hidden="true" />
                      )}
                      {isVisible ? 'Hide' : 'Publish'}
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleActive(plan)}
                      title={isActive ? 'Deactivate plan' : 'Activate plan'}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
                    >
                      <Power className="w-3 h-3" aria-hidden="true" />
                      {isActive ? 'Disable' : 'Enable'}
                    </button>

                    <button
                      type="button"
                      disabled={isBusy || subCount > 0}
                      title={
                        subCount > 0
                          ? `Linked to ${subCount} subscription(s) — disable instead`
                          : `Delete ${plan.name}`
                      }
                      onClick={() => setConfirmDeletePlan(plan)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-red-200 bg-white hover:bg-red-50 text-xs font-semibold text-red-700 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                      Delete
                    </button>
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>

      {/* CREATE / EDIT PLAN MODAL */}
      {formState && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="plan-crud-modal-title"
        >
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-2xl max-h-[92dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-2">
              <h3
                id="plan-crud-modal-title"
                className="font-display text-lg font-bold text-[#161412]"
              >
                {formState.mode === 'create'
                  ? 'Create Subscription Plan'
                  : `Edit Plan — ${formState.name}`}
              </h3>
              <button
                type="button"
                onClick={() => setFormState(null)}
                aria-label="Close modal"
                className="p-2 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label htmlFor="pm-name" className="block font-semibold text-slate-700 mb-1">
                  Plan Name *
                </label>
                <input
                  id="pm-name"
                  type="text"
                  required
                  value={formState.name}
                  onChange={(e) => setFormState({ ...formState, name: e.target.value })}
                  placeholder="e.g., Basic"
                  className={ADMIN_INPUT}
                />
              </div>

              <div>
                <label htmlFor="pm-code" className="block font-semibold text-slate-700 mb-1">
                  Plan Code *
                </label>
                <input
                  id="pm-code"
                  type="text"
                  required
                  disabled={formState.mode === 'edit'}
                  value={formState.code}
                  onChange={(e) =>
                    setFormState({ ...formState, code: e.target.value.toUpperCase() })
                  }
                  placeholder="e.g., GROWTH"
                  className={`${ADMIN_INPUT} font-mono uppercase disabled:bg-slate-100 disabled:text-slate-500`}
                />
              </div>

              <div>
                <label htmlFor="pm-mo" className="block font-semibold text-slate-700 mb-1">
                  Monthly Price (₹) *
                </label>
                <input
                  id="pm-mo"
                  type="number"
                  min="0"
                  required
                  value={formState.price}
                  onChange={(e) => setFormState({ ...formState, price: e.target.value })}
                  className={`${ADMIN_INPUT} font-mono`}
                />
              </div>

              <div>
                <label htmlFor="pm-yr" className="block font-semibold text-slate-700 mb-1">
                  Annual Price (₹) *
                </label>
                <input
                  id="pm-yr"
                  type="number"
                  min="0"
                  required
                  value={formState.annualPrice}
                  onChange={(e) => setFormState({ ...formState, annualPrice: e.target.value })}
                  className={`${ADMIN_INPUT} font-mono`}
                />
              </div>

              <div>
                <label htmlFor="pm-tables" className="block font-semibold text-slate-700 mb-1">
                  Max QR Tables
                </label>
                <input
                  id="pm-tables"
                  type="number"
                  min="1"
                  required
                  value={formState.maxTables}
                  onChange={(e) => setFormState({ ...formState, maxTables: e.target.value })}
                  className={`${ADMIN_INPUT} font-mono`}
                />
              </div>

              <div>
                <label htmlFor="pm-branches" className="block font-semibold text-slate-700 mb-1">
                  Max Branches
                </label>
                <input
                  id="pm-branches"
                  type="number"
                  min="1"
                  required
                  value={formState.maxBranches}
                  onChange={(e) => setFormState({ ...formState, maxBranches: e.target.value })}
                  className={`${ADMIN_INPUT} font-mono`}
                />
              </div>

              <div>
                <label htmlFor="pm-status" className="block font-semibold text-slate-700 mb-1">
                  Status
                </label>
                <select
                  id="pm-status"
                  value={formState.status}
                  onChange={(e) =>
                    setFormState({
                      ...formState,
                      status: e.target.value as 'ACTIVE' | 'INACTIVE',
                    })
                  }
                  className={ADMIN_INPUT}
                >
                  <option value="ACTIVE">Active</option>
                  <option value="INACTIVE">Inactive</option>
                </select>
              </div>

              <div>
                <label htmlFor="pm-analytics" className="block font-semibold text-slate-700 mb-1">
                  Analytics Tier
                </label>
                <select
                  id="pm-analytics"
                  value={formState.analytics}
                  onChange={(e) =>
                    setFormState({
                      ...formState,
                      analytics: e.target.value as 'basic' | 'advanced' | 'comprehensive',
                    })
                  }
                  className={ADMIN_INPUT}
                >
                  <option value="basic">Basic</option>
                  <option value="advanced">Advanced</option>
                  <option value="comprehensive">Comprehensive</option>
                </select>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-3 space-y-2 text-xs">
              <p className="font-semibold text-slate-700">Included Capabilities</p>
              <div className="grid grid-cols-2 gap-2 text-slate-700">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.digitalMenu}
                    onChange={(e) => setFormState({ ...formState, digitalMenu: e.target.checked })}
                  />
                  Digital menu
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.kdsAccess}
                    onChange={(e) => setFormState({ ...formState, kdsAccess: e.target.checked })}
                  />
                  Kitchen display (KDS)
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.orderTracking}
                    onChange={(e) =>
                      setFormState({ ...formState, orderTracking: e.target.checked })
                    }
                  />
                  Live order tracking
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.billing}
                    onChange={(e) => setFormState({ ...formState, billing: e.target.checked })}
                  />
                  GST-ready billing
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.customBranding}
                    onChange={(e) =>
                      setFormState({ ...formState, customBranding: e.target.checked })
                    }
                  />
                  Custom branding
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.multiBranch}
                    onChange={(e) => setFormState({ ...formState, multiBranch: e.target.checked })}
                  />
                  Multi-branch
                </label>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-3 space-y-3 text-xs">
              <label className="inline-flex items-center gap-2 font-semibold text-[#161412] cursor-pointer">
                <input
                  type="checkbox"
                  checked={formState.visible}
                  onChange={(e) => setFormState({ ...formState, visible: e.target.checked })}
                />
                Show publicly on buffetqr.in & /pricing when Active
              </label>

              <div>
                <label htmlFor="pm-desc" className="block font-semibold text-slate-700 mb-1">
                  Public Description
                </label>
                <input
                  id="pm-desc"
                  type="text"
                  maxLength={300}
                  value={formState.description}
                  onChange={(e) => setFormState({ ...formState, description: e.target.value })}
                  placeholder="Short tagline shown on the pricing page"
                  className={ADMIN_INPUT}
                />
              </div>

              <div>
                <label htmlFor="pm-features" className="block font-semibold text-slate-700 mb-1">
                  Extra Public Feature Lines (one per line, max 12)
                </label>
                <textarea
                  id="pm-features"
                  rows={3}
                  value={formState.featuresText}
                  onChange={(e) => setFormState({ ...formState, featuresText: e.target.value })}
                  placeholder="Priority onboarding support&#10;Custom QR standee design"
                  className={ADMIN_TEXTAREA}
                />
              </div>
            </div>

            {modalError && (
              <div
                role="alert"
                className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700"
              >
                {modalError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={saving}
                onClick={() => setFormState(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button type="submit" disabled={saving} className={ADMIN_BTN_PRIMARY}>
                {saving
                  ? 'Saving…'
                  : formState.mode === 'create'
                    ? 'Create Plan'
                    : 'Save Plan Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {confirmDeletePlan && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-plan-title"
        >
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-2xl">
            <h3 id="delete-plan-title" className="font-display text-base font-bold text-[#161412]">
              Delete "{confirmDeletePlan.name}"?
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              This permanently removes the <strong>{confirmDeletePlan.code}</strong> plan from the
              catalog and website. Plans linked to existing restaurants cannot be deleted.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={Boolean(busyCode)}
                onClick={() => setConfirmDeletePlan(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(busyCode)}
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer disabled:opacity-50"
              >
                {busyCode ? 'Deleting…' : 'Delete Plan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
