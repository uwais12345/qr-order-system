import React, { useEffect, useState } from 'react';

type PublicMenu = { name: string; logoUrl: string | null; branches: { id: string; name: string }[]; categories: { name: string; items: { name: string; description: string | null; price: string; available: boolean }[] }[] };

export function PublicRestaurantMenu({ slug }: { slug: string }) {
  const [menu, setMenu] = useState<PublicMenu | null>(null);
  const [failed, setFailed] = useState(false);
  const [branch, setBranch] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    const base = import.meta.env.VITE_API_BASE_URL || '/api/v1';
    fetch(`${base}/guest/public-menu/${encodeURIComponent(slug)}${branch ? `?branch=${encodeURIComponent(branch)}` : ''}`, { signal: controller.signal, cache: 'no-store' })
      .then(async (res) => { if (!res.ok) throw new Error('Unavailable'); return res.json(); })
      .then((body) => setMenu(body.data)).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [slug, branch]);
  if (failed) return <main className="p-6"><h1>Restaurant menu unavailable</h1><p>Please contact restaurant staff.</p></main>;
  if (!menu) return <main className="p-6" aria-busy="true">Loading menu…</main>;
  return <main className="mx-auto max-w-2xl p-5 sm:p-8 text-slate-900">
    {menu.logoUrl && <img src={menu.logoUrl} alt="" className="h-14 w-14 object-contain mb-4" />}
    <h1 className="text-2xl font-semibold">{menu.name}</h1>
    <p className="text-slate-600 mt-2">Menu preview. Scan your table QR code to order.</p>
    {menu.branches.length > 1 && <label className="block mt-4">Restaurant branch
      <select className="block border rounded-lg p-2 mt-1" value={branch} onChange={(event) => { setFailed(false); setBranch(event.target.value); }}>
        <option value="">Select a branch</option>
        {menu.branches.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
      </select>
    </label>}
    {menu.categories.map((category) => <section key={category.name} className="mt-8"><h2 className="text-xl font-semibold">{category.name}</h2>
      {category.items.map((item, index) => <div key={index} className="border-b border-slate-200 py-4"><div className="flex justify-between gap-4"><span>{item.name}</span><span>₹{item.price}</span></div>
        {item.description && <p className="text-sm text-slate-600 mt-1">{item.description}</p>}{!item.available && <p className="text-sm text-slate-600">Unavailable</p>}</div>)}
    </section>)}
  </main>;
}
