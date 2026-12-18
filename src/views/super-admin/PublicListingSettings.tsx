import { useState } from 'react';
import { serveqrApi } from '../../services/apiClient';
import { ADMIN_INPUT, ADMIN_TEXTAREA, ADMIN_BTN_PRIMARY } from '../../components/restaurant/AdminUi';

interface ListingPlan {
  code: string;
  name: string;
  status: string;
  publicListing: { visible: boolean; description: string; features: string[] };
}

function ListingEditor({ plan, reload }: { plan: ListingPlan; reload: () => Promise<void> }) {
  const [saving, save] = useState(false);
  const [message, notify] = useState('');
  const listing = plan.publicListing;
  return <details className="border-t border-slate-200 py-2">
    <summary className="cursor-pointer py-1 font-medium">
      {plan.name} · {plan.status !== 'ACTIVE' ? 'Inactive' : listing.visible ? 'Published' : 'Hidden'}
    </summary>
    <form className="mt-3 grid gap-3" onSubmit={async event => {
      event.preventDefault();
      if (saving) return;
      const data = new FormData(event.currentTarget);
      const features = String(data.get('features')).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
      if (features.length > 12 || features.some(f => f.length > 120)) {
        notify('Use up to 12 features of 120 characters each.');
        return;
      }
      save(true);
      notify('');
      try {
        await serveqrApi.superAdmin.updatePlan(plan.code, {
          publicListing: { visible: data.has('visible'), description: data.get('description'), features },
        });
        await reload();
        notify('Public listing saved.');
      } catch {
        notify('Could not save this listing. Please retry.');
      } finally {
        save(false);
      }
    }}>
      <label><input type="checkbox" name="visible" defaultChecked={listing.visible} /> Show publicly when active</label>
      <label>Public description
        <input className={ADMIN_INPUT} name="description" maxLength={300} defaultValue={listing.description} />
      </label>
      <label>Additional public features (one per line)
        <textarea className={ADMIN_TEXTAREA} name="features" rows={3} defaultValue={listing.features.join('\n')} />
      </label>
      <button className={ADMIN_BTN_PRIMARY} disabled={saving}>{saving ? 'Saving…' : 'Save public listing'}</button>
      {message && <span role="status">{message}</span>}
    </form>
  </details>;
}

export function PublicListingSettings({ plans, reload }: { plans: ListingPlan[]; reload: () => Promise<void> }) {
  return <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-700">
    <h4 className="mb-2 text-sm font-bold">Website and assistant pricing</h4>
    <p className="mb-3">Publish only standard rates. Public descriptions and features are visible to everyone.</p>
    {plans.filter(plan => plan.publicListing && plan.code !== 'FREE_TRIAL' && ['ACTIVE','INACTIVE'].includes(plan.status))
      .map(plan => <ListingEditor key={plan.code} plan={plan} reload={reload} />)}
  </div>;
}
