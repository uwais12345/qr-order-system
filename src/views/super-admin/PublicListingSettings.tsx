import { useState } from 'react';
import { Check, Pencil } from 'lucide-react';
import { serveqrApi, type PublicPlanDto } from '../../services/apiClient';
import { ADMIN_INPUT, ADMIN_TEXTAREA, ADMIN_BTN_PRIMARY } from '../../components/restaurant/AdminUi';
import { describePlanFeatures } from '../marketing/marketingContent';

export interface CataloguePlan {
  code: string;
  name: string;
  price: number | string;
  annualPrice: number | string | null;
  billingPeriod: string;
  status: string;
  featureConfig: Record<string, unknown> | null;
  publicListing: { visible: boolean; description: string; features: string[] };
  publicPreview?: PublicPlanDto | null;
  _count?: { subscriptions: number };
}

const money = new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0,
});
const switches = [
  ['digitalMenu', 'Digital menu and QR ordering'],
  ['orderTracking', 'Order tracking'],
  ['billing', 'Billing'],
  ['kdsAccess', 'Kitchen display'],
  ['customBranding', 'Restaurant branding'],
  ['multiBranch', 'Multi-branch management'],
] as const;

function PlanEditor({ plan, onClose, reload }: {
  plan: CataloguePlan; onClose: () => void; reload: () => Promise<void>;
}) {
  const annualOnly = plan.billingPeriod === 'ANNUAL';
  const initialPrice = Number(annualOnly ? plan.annualPrice ?? plan.price : plan.price);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const config = plan.featureConfig ?? {};
  return <form className="grid gap-4 border-t border-slate-200 pt-4" onSubmit={async event => {
    event.preventDefault();
    if (saving) return;
    const data = new FormData(event.currentTarget);
    const features = String(data.get('features') ?? '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (features.length > 12 || features.some(s => s.length > 120)) {
      setError('Use up to 12 feature lines, with 120 characters per line.');
      return;
    }
    const patch: Record<string, unknown> = {};
    for (const key of ['maxTables', 'maxBranches']) {
      const raw = String(data.get(key) ?? '').trim();
      const value = raw ? Number(raw) : null;
      if (value !== (config[key] ?? null)) patch[key] = value;
    }
    for (const [key] of switches) {
      const value = data.has(key);
      if (value !== (config[key] === true)) patch[key] = value;
    }
    const analytics = String(data.get('analytics') || '') || null;
    if (analytics !== (config.analytics ?? null)) patch.analytics = analytics;
    const name = String(data.get('name')).trim();
    const price = Number(data.get('price'));
    const annual = String(data.get('annualPrice') ?? '').trim();
    const annualPrice = annual ? Number(annual) : null;
    const listing = { visible: data.has('visible'), description: String(data.get('description') ?? '').trim(), features };
    const status = String(data.get('status'));
    const listingChanged = JSON.stringify(listing) !== JSON.stringify(plan.publicListing);
    setSaving(true);
    setError('');
    try {
      await serveqrApi.superAdmin.updatePlan(plan.code, {
        ...(name !== plan.name ? { name } : {}),
        ...(price !== initialPrice ? { price } : {}),
        ...(!annualOnly && annualPrice !== (plan.annualPrice == null ? null : Number(plan.annualPrice)) ? { annualPrice } : {}),
        ...(annualOnly && price !== initialPrice && plan.annualPrice != null ? { annualPrice: price } : {}),
        ...(status !== plan.status ? { status } : {}),
        ...(listingChanged ? { publicListing: listing } : {}),
        ...(Object.keys(patch).length ? { featureConfigPatch: patch } : {}),
      });
      await reload();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save this plan.');
    } finally {
      setSaving(false);
    }
  }}>
    <p className="text-slate-600">Standard price changes can affect future billing for subscriptions without custom rates. Historical invoices remain unchanged.</p>
    <label>Plan name
      <input className={ADMIN_INPUT} name="name" required minLength={2} maxLength={60} defaultValue={plan.name} />
    </label>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <label>{annualOnly ? 'Annual price (₹)' : 'Monthly price (₹)'}
        <input className={ADMIN_INPUT} name="price" type="number" min="0" max="99999999.99" step="0.01"
          required defaultValue={String(initialPrice)} />
      </label>
      {!annualOnly && <label>Annual price (₹)
        <input className={ADMIN_INPUT} name="annualPrice" type="number" min="0" max="99999999.99" step="0.01"
          defaultValue={plan.annualPrice == null ? '' : String(plan.annualPrice)} />
      </label>}
      <label>Status
        <select className={ADMIN_INPUT} name="status" defaultValue={plan.status}>
          <option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option>
        </select>
      </label>
    </div>
    <label>Website description
      <input className={ADMIN_INPUT} name="description" maxLength={300} defaultValue={plan.publicListing.description} />
    </label>
    <label>Additional website features, one per line
      <textarea className={ADMIN_TEXTAREA} name="features" rows={4} defaultValue={plan.publicListing.features.join('\n')} />
    </label>
    <fieldset className="grid gap-3">
      <legend className="mb-2 font-semibold">Plan limits and features</legend>
      <p className="text-slate-600">Changes to limits and features apply to this subscription plan.</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {([['maxTables', 'Maximum tables'], ['maxBranches', 'Maximum branches']] as const).map(([key, label]) =>
          <label key={key}>{label}
            <input className={ADMIN_INPUT} name={key} type="number" min="1" max="100000" step="1"
              defaultValue={typeof config[key] === 'number' ? String(config[key]) : ''} />
          </label>)}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {switches.map(([key, label]) => <label key={key} className="flex items-center gap-2">
          <input type="checkbox" name={key} defaultChecked={config[key] === true} />{label}
        </label>)}
      </div>
      <label>Analytics
        <select className={ADMIN_INPUT} name="analytics" defaultValue={String(config.analytics ?? '')}>
          <option value="">None</option><option value="basic">Basic</option>
          <option value="advanced">Advanced</option><option value="comprehensive">Comprehensive</option>
        </select>
      </label>
    </fieldset>
    <label className="flex items-center gap-2">
      <input name="visible" type="checkbox" defaultChecked={plan.publicListing.visible} />
      Show on website and assistant when active
    </label>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    <div className="flex gap-2">
      <button className={ADMIN_BTN_PRIMARY} disabled={saving}>{saving ? 'Saving…' : 'Save plan'}</button>
      <button type="button" onClick={onClose} disabled={saving} className="px-3 py-2">Cancel</button>
    </div>
  </form>;
}

function PlanCard({ plan, reload, cycle }: { plan: CataloguePlan; reload: () => Promise<void>; cycle: 'Monthly' | 'Annual' }) {
  const [editing, setEditing] = useState(false);
  const preview = plan.publicPreview;
  const editable = Boolean(plan.publicPreview) && ['ACTIVE', 'INACTIVE'].includes(plan.status) && plan.code !== 'FREE_TRIAL';
  const features = preview?.displayFeatures ?? [...new Set([
    ...describePlanFeatures(plan.featureConfig, true), ...plan.publicListing.features,
  ])];
  const amount = preview ? cycle === 'Monthly' ? preview.monthlyPriceInr : preview.annualPriceInr
    : cycle === 'Monthly' ? plan.billingPeriod === 'MONTHLY' ? Number(plan.price) : null
    : plan.annualPrice != null ? Number(plan.annualPrice) : plan.billingPeriod === 'ANNUAL' ? Number(plan.price) : null;
  return <article className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-700">
    <div className="flex items-start justify-between gap-3">
      <div>
        <h4 className="font-display text-lg font-bold text-[#172B4D]">{plan.name}</h4>
        <p className="mt-1 text-slate-500">
          {plan.status === 'ACTIVE' ? plan.publicListing.visible ? 'Published' : 'Hidden' : plan.status}
          {plan._count && ` · ${plan._count.subscriptions} subscriptions`}
        </p>
      </div>
      {editable && !editing && <button type="button" onClick={() => setEditing(true)}
        className="inline-flex items-center gap-1 font-semibold text-[#087F5B]"><Pencil size={14} /> Edit plan</button>}
    </div>
    {plan.publicPreview === undefined && ['ACTIVE', 'INACTIVE'].includes(plan.status) && plan.code !== 'FREE_TRIAL' &&
      <p role="status" className="mt-2 text-slate-500">Update the backend to enable plan editing.</p>}
    {editing ? <PlanEditor plan={plan} reload={reload} onClose={() => setEditing(false)} /> : <>
      <p className="my-3 font-mono text-2xl font-bold text-[#087F5B]">
        {amount == null ? '—' : money.format(amount)}
        {amount != null && <span className="font-sans text-xs font-normal text-slate-500"> / {cycle === 'Monthly' ? 'month' : 'year'}</span>}
      </p>
      {plan.publicListing.description && <p>{plan.publicListing.description}</p>}
      {features.length > 0 && <ul className="mt-3 space-y-2 border-t border-slate-100 pt-3">
        {features.map(feature => <li key={feature} className="flex items-start gap-2"><Check size={15} className="shrink-0 text-[#087F5B]" />{feature}</li>)}
      </ul>}
    </>}
  </article>;
}

export function PublicListingSettings({ plans, reload, cycle }: {
  plans: CataloguePlan[]; reload: () => Promise<void>; cycle: 'Monthly' | 'Annual';
}) {
  return <div className="space-y-3">
    <p className="text-xs text-slate-600">Published plans use these saved details on the website and in the assistant.</p>
    {plans.map(plan => <PlanCard key={plan.code} plan={plan} reload={reload} cycle={cycle} />)}
  </div>;
}
