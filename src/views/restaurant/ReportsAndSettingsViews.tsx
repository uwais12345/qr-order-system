import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CheckCircle2 } from 'lucide-react';
import {
  computePaymentBreakdown,
  computePopularItems,
  computeTablePerformance,
  formatCurrency,
  scopeBillsByRestaurant,
  scopeOrdersByRestaurant,
  scopeTablesByRestaurant,
} from '../../domain/serveqrLogic';
import type { Restaurant } from '../../domain/types';
import { useServeQR } from '../../store/ServeQRStore';
import { useConfirm } from '../../components/common/ConfirmDialog';
import { PaymentSettingsSection } from './PaymentSettingsSection';
import {
  AdminPageHeader,
  AdminSettingsGroup,
  ADMIN_BTN_PRIMARY,
  ADMIN_INPUT,
  ADMIN_TEXTAREA,
} from '../../components/restaurant/AdminUi';
import { IosSelect } from '../../components/restaurant/IosSelect';
import { responsiveMedia, uploadRestaurantMedia } from '../../services/mediaUpload';

interface RestaurantProps {
  restaurant: Restaurant;
}

export const RestaurantReportsView: React.FC<RestaurantProps> = ({ restaurant }) => {
  const { state } = useServeQR();
  const [period, setPeriod] = useState<'Daily' | 'Weekly' | 'Monthly'>('Daily');

  const orders = scopeOrdersByRestaurant(state.orders, restaurant.id);
  const tables = scopeTablesByRestaurant(state.tables, restaurant.id);
  const bills = scopeBillsByRestaurant(state.bills, restaurant.id);
  const cur = restaurant.settings.currencySymbol;

  const validOrders = orders.filter((o) => o.status !== 'Cancelled');
  const baseRevenue = validOrders.reduce((s, o) => s + o.totalAmount, 0);
  const multiplier = period === 'Daily' ? 1 : period === 'Weekly' ? 6.4 : 26.8;
  const periodRevenue = Math.round(baseRevenue * multiplier);
  const periodOrderCount = Math.round(validOrders.length * multiplier);
  const avgTicket = periodOrderCount > 0 ? Math.round(periodRevenue / periodOrderCount) : 0;

  const chartData =
    period === 'Daily'
      ? [
          { label: '12 PM', revenue: Math.round(baseRevenue * 0.16) },
          { label: '2 PM', revenue: Math.round(baseRevenue * 0.25) },
          { label: '5 PM', revenue: Math.round(baseRevenue * 0.14) },
          { label: '8 PM', revenue: Math.round(baseRevenue * 0.28) },
          { label: '10 PM', revenue: Math.round(baseRevenue * 0.17) },
        ]
      : period === 'Weekly'
      ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, idx) => ({
          label: d,
          revenue: Math.round(baseRevenue * (0.7 + (idx % 4) * 0.22)),
        }))
      : ['Week 1', 'Week 2', 'Week 3', 'Week 4'].map((w, idx) => ({
          label: w,
          revenue: Math.round(baseRevenue * (5.8 + idx * 0.7)),
        }));

  const popularItems = computePopularItems(orders);
  const paymentBreakdown = computePaymentBreakdown(bills);
  const tablePerformance = computeTablePerformance(tables, orders);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Reports & Analytics"
        subtitle="Sales velocity, popular menu items, payment method breakdown, and table turnover."
        actions={
          <div className="grid w-full grid-cols-3 rounded-xl border border-slate-200 bg-slate-100 p-1 sm:inline-flex sm:w-auto">
            {(['Daily', 'Weekly', 'Monthly'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={`px-3 h-9 text-xs font-semibold rounded-md cursor-pointer text-center transition-all whitespace-nowrap ${
                  period === p
                    ? 'bg-white text-[#161412] shadow-2xs'
                    : 'text-slate-600 hover:text-[#161412]'
                }`}
              >
                {p} Sales
              </button>
            ))}
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-400/90 rounded-xl p-5 shadow-xs">
          <p className="text-xs text-slate-500">{period} Gross Revenue</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-[#087F5B] tabular-nums">
            {formatCurrency(periodRevenue, cur)}
          </p>
        </div>
        <div className="bg-white border border-slate-400/90 rounded-xl p-5 shadow-xs">
          <p className="text-xs text-slate-500">{period} Total Orders</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-[#161412] tabular-nums">
            {periodOrderCount}
          </p>
        </div>
        <div className="bg-white border border-slate-400/90 rounded-xl p-5 shadow-xs">
          <p className="text-xs text-slate-500">Average Order Value</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-[#161412] tabular-nums">
            {formatCurrency(avgTicket, cur)}
          </p>
        </div>
      </div>

      {/* Revenue Chart + Payment Report */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-8 bg-white border border-slate-400/90 rounded-xl p-6 shadow-xs">
          <h3 className="font-display text-base font-bold text-[#161412] mb-4">
            {period} Revenue Report
          </h3>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip
                  formatter={(v) => [
                    `${cur}${Number(v ?? 0).toLocaleString('en-IN')}`,
                    'Revenue',
                  ]}
                />
                <Bar
                  dataKey="revenue"
                  fill="#087F5B"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={48}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="lg:col-span-4 bg-white border border-slate-400/90 rounded-xl p-6 shadow-xs">
          <h3 className="font-display text-base font-bold text-[#161412] mb-4">
            Payment Method Report
          </h3>
          <div className="divide-y divide-slate-300">
            {paymentBreakdown.map((row) => (
              <div key={row.method} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold text-[#161412]">{row.method}</p>
                  <p className="text-xs text-slate-500 font-mono">
                    {row.count} settled bill{row.count === 1 ? '' : 's'}
                  </p>
                </div>
                <span className="font-mono font-semibold text-[#087F5B] tabular-nums">
                  {formatCurrency(row.amount, cur)}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Popular Items + Table Performance */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 bg-white border border-slate-500 rounded-xl overflow-hidden shadow-sm">
          <div className="px-6 py-4 border-b border-slate-300">
            <h3 className="font-display text-base font-bold text-[#161412]">Popular Items</h3>
          </div>
          <div className="max-h-[360px] overflow-y-auto overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm [&_th]:border-r [&_th]:border-slate-400 [&_th:last-child]:border-r-0 [&_td]:border-r [&_td]:border-slate-300 [&_td:last-child]:border-r-0">
              <thead className="sticky top-0 z-10">
              <tr className="bg-slate-200 border-b-2 border-slate-500/80 text-[11px] uppercase tracking-wider font-bold text-[#161412]">
                <th className="py-3 px-6">Dish</th>
                <th className="py-3 px-4 text-right">Qty Sold</th>
                <th className="py-3 px-6 text-right">Revenue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400/80">
              {popularItems.length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-8 text-center text-xs text-slate-500">
                    No item sales recorded yet.
                  </td>
                </tr>
              ) : (
                popularItems.map((item) => (
                  <tr key={item.menuItemId}>
                    <td className="py-3 px-6 font-medium text-[#161412]">{item.name}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{item.quantity}</td>
                    <td className="py-3 px-6 text-right font-mono font-semibold text-[#087F5B] tabular-nums">
                      {formatCurrency(item.revenue, cur)}
                    </td>
                  </tr>
                ))
              )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="lg:col-span-6 bg-white border border-slate-500 rounded-xl overflow-hidden shadow-sm">
          <div className="px-6 py-4 border-b border-slate-300">
            <h3 className="font-display text-base font-bold text-[#161412]">Table Performance</h3>
          </div>
          <div className="max-h-[360px] overflow-y-auto overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm [&_th]:border-r [&_th]:border-slate-400 [&_th:last-child]:border-r-0 [&_td]:border-r [&_td]:border-slate-300 [&_td:last-child]:border-r-0">
              <thead className="sticky top-0 z-10">
              <tr className="bg-slate-200 border-b-2 border-slate-500/80 text-[11px] uppercase tracking-wider font-bold text-[#161412]">
                <th className="py-3 px-6">Table</th>
                <th className="py-3 px-4">Section</th>
                <th className="py-3 px-4 text-right">Orders</th>
                <th className="py-3 px-6 text-right">Revenue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400/80">
              {tablePerformance.map((row) => (
                <tr key={row.tableNumber}>
                  <td className="py-3 px-6 font-mono font-bold text-[#161412]">
                    {row.tableNumber}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600">{row.section}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{row.orderCount}</td>
                  <td className="py-3 px-6 text-right font-mono font-semibold text-[#087F5B] tabular-nums">
                    {formatCurrency(row.revenue, cur)}
                  </td>
                </tr>
              ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};

export const RestaurantSettingsView: React.FC<RestaurantProps> = ({ restaurant }) => {
  const {
    updateRestaurantBranding,
    updateRestaurantProfile,
    updateBranchInfo,
    updateRestaurantSettings,
  } = useServeQR();
  const mainBranch = restaurant.branches[0];
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const [profile, setProfile] = useState({
    name: restaurant.name,
    businessType: restaurant.businessType,
    email: restaurant.email,
    phone: restaurant.phone,
    address: restaurant.address,
    city: restaurant.city,
  });

  const [branch, setBranch] = useState({
    name: mainBranch?.name ?? '',
    address: mainBranch?.address ?? '',
    city: mainBranch?.city ?? '',
    phone: mainBranch?.phone ?? '',
  });

  const [logoPreview, setLogoPreview] = useState<string | undefined>(restaurant.logoImageUrl);
  const [logoError, setLogoError] = useState('');
  const [logoUploading, setLogoUploading] = useState(false);
  const [settings, setSettings] = useState(restaurant.settings);
  const [savedBanner, setSavedBanner] = useState(false);
  const { confirm } = useConfirm();

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setLogoError('');
    setLogoUploading(true);
    try {
      const uploaded = await uploadRestaurantMedia(restaurant.id, file, 'restaurant-logo');
      setLogoPreview(uploaded.url);
      updateRestaurantBranding(restaurant.id, { logoImageUrl: uploaded.url });
      setSavedBanner(true);
      window.setTimeout(() => setSavedBanner(false), 2000);
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Failed to upload logo image.');
    } finally {
      setLogoUploading(false);
    }
  };

  const handleRemoveLogo = async () => {
    const confirmed = await confirm({
      colorScheme: 'restaurant',
      title: 'Remove Restaurant Logo?',
      description:
        'Your customer QR menu and dashboard will fall back to the default initials monogram until you upload a new logo.',
      variant: 'destructive',
      confirmLabel: 'Remove Logo',
      cancelLabel: 'Keep Logo',
    });
    if (!confirmed) return;
    setLogoPreview(undefined);
    setLogoError('');
    updateRestaurantBranding(restaurant.id, { logoImageUrl: null });
    setSavedBanner(true);
    window.setTimeout(() => setSavedBanner(false), 2000);
  };

  const handleSaveAll = (e: React.FormEvent) => {
    e.preventDefault();
    updateRestaurantBranding(restaurant.id, {
      name: profile.name,
      logoImageUrl: logoPreview ?? null,
    });
    updateRestaurantProfile(restaurant.id, profile);
    if (mainBranch) {
      updateBranchInfo(restaurant.id, mainBranch.id, branch);
    }
    updateRestaurantSettings(restaurant.id, {
      ...settings,
      customerSettings: {
        ...settings.customerSettings,
        customerNameRequirement: 'Mandatory',
        mobileNumberRequirement: 'Mandatory',
      },
    });
    setSavedBanner(true);
    window.setTimeout(() => setSavedBanner(false), 2000);
  };

  return (
    <form onSubmit={handleSaveAll} className="space-y-5">
      <AdminPageHeader
        title="Restaurant Settings"
        subtitle="Manage your restaurant profile, branding, payment options, tax rules, and checkout preferences."
        actions={
          <button type="submit" className={ADMIN_BTN_PRIMARY}>
            Save Configuration
          </button>
        }
      />

      <AnimatePresence>
        {savedBanner && (
          <motion.div
            key="settings-saved-toast"
            role="status"
            initial={{ opacity: 0, y: -12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="fixed top-5 left-1/2 -translate-x-1/2 z-[110] pointer-events-none px-4 max-w-[92vw]"
          >
            <div className="bg-[#161412]/95 backdrop-blur-xl text-white border border-white/10 rounded-full shadow-2xl px-4 py-2.5 text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="truncate">Settings saved and synced.</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AdminSettingsGroup
        title="Restaurant Profile"
        description="Keep the restaurant name and contact details customers and staff use up to date."
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="set-r-name" className="mb-1.5 block text-xs font-medium text-slate-600">
              Restaurant Display Name
            </label>
            <input
              id="set-r-name"
              type="text"
              value={profile.name}
              onChange={(e) => setProfile({ ...profile, name: e.target.value })}
              className={ADMIN_INPUT}
            />
          </div>
          <div>
            <label htmlFor="set-r-email" className="mb-1.5 block text-xs font-medium text-slate-600">
              Email
            </label>
            <input
              id="set-r-email"
              type="email"
              value={profile.email}
              onChange={(e) => setProfile({ ...profile, email: e.target.value })}
              className={ADMIN_INPUT}
            />
          </div>
          <div>
            <label htmlFor="set-r-phone" className="mb-1.5 block text-xs font-medium text-slate-600">
              Phone
            </label>
            <input
              id="set-r-phone"
              type="tel"
              value={profile.phone}
              onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
              className={ADMIN_INPUT}
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="set-r-hours" className="mb-1.5 block text-xs font-medium text-slate-600">
              Operating Hours
            </label>
            <input
              id="set-r-hours"
              type="text"
              value={settings.operatingHours}
              onChange={(e) => setSettings({ ...settings, operatingHours: e.target.value })}
              className={ADMIN_INPUT}
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="set-r-welcome" className="mb-1.5 block text-xs font-medium text-slate-600">
              QR Entry Welcome Message
            </label>
            <textarea
              id="set-r-welcome"
              rows={2}
              value={settings.welcomeMessage}
              onChange={(e) => setSettings({ ...settings, welcomeMessage: e.target.value })}
              className={ADMIN_TEXTAREA}
            />
          </div>
        </div>
      </AdminSettingsGroup>

      <AdminSettingsGroup
        title="Restaurant Branding"
        description="Your logo appears across the Restaurant Admin dashboard and the customer ordering experience."
      >
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl overflow-hidden border border-slate-200 flex items-center justify-center bg-slate-50 shrink-0">
              {logoPreview ? (
                <img
                  {...responsiveMedia(logoPreview, 'avatar', '64px')} width={64} height={64} decoding="async"
                  alt={`${profile.name} logo preview`}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span
                  className="w-full h-full flex items-center justify-center text-white font-display text-xl font-bold"
                  style={{ backgroundColor: restaurant.logoColor }}
                >
                  {restaurant.logoText}
                </span>
              )}
            </div>
            <div>
              <p className="text-sm font-semibold text-[#161412]">
                {logoPreview ? 'Custom Logo Active' : 'Using Initials Monogram'}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                PNG, JPG, WebP, or SVG · Recommended square (max 5 MB)
              </p>
              {logoError && (
                <p role="alert" className="text-xs text-red-600 mt-1">
                  {logoError}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:ml-auto flex-wrap">
            <input
              ref={fileInputRef}
              id="brand-logo-upload"
              type="file"
              accept="image/*"
              disabled={logoUploading}
              onChange={handleLogoUpload}
              className="sr-only"
              aria-label="Upload restaurant logo"
            />
            <button
              type="button"
              disabled={logoUploading}
              onClick={() => fileInputRef.current?.click()}
              className={ADMIN_BTN_PRIMARY}
            >
              {logoUploading ? 'Uploading...' : logoPreview ? 'Replace Logo' : 'Upload Logo'}
            </button>
            {logoPreview && (
              <button
                type="button"
                onClick={handleRemoveLogo}
                className="inline-flex h-9 items-center justify-center rounded-lg border border-rose-200 bg-white px-3.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/30"
              >
                Remove Logo
              </button>
            )}
          </div>
        </div>
      </AdminSettingsGroup>

      {/* PAYMENT SETTINGS SECTION */}
      <PaymentSettingsSection
        restaurant={restaurant}
        settings={settings}
        onLocalSettingsChange={setSettings}
      />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <AdminSettingsGroup
          title="Branch Details"
          description="Manage the main branch name and customer-facing address."
        >
          <div className="space-y-4">
            <div>
              <label htmlFor="set-b-name" className="mb-1.5 block text-xs font-medium text-slate-600">
                Main Branch Name
              </label>
              <input
                id="set-b-name"
                type="text"
                value={branch.name}
                onChange={(e) => setBranch({ ...branch, name: e.target.value })}
                className={ADMIN_INPUT}
              />
            </div>
            <div>
              <label htmlFor="set-b-addr" className="mb-1.5 block text-xs font-medium text-slate-600">
                Branch Address
              </label>
              <input
                id="set-b-addr"
                type="text"
                value={branch.address}
                onChange={(e) => setBranch({ ...branch, address: e.target.value })}
                className={ADMIN_INPUT}
              />
            </div>
          </div>
        </AdminSettingsGroup>

        <AdminSettingsGroup
          title="Tax & Billing"
          description="Set the tax label, rate, and currency used for billing."
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="set-tax-label" className="mb-1.5 block text-xs font-medium text-slate-600">
                Tax Label
              </label>
              <input
                id="set-tax-label"
                type="text"
                value={settings.taxLabel}
                onChange={(e) => setSettings({ ...settings, taxLabel: e.target.value })}
                className={ADMIN_INPUT}
              />
            </div>
            <div>
              <label htmlFor="set-tax-rate" className="mb-1.5 block text-xs font-medium text-slate-600">
                Tax Rate (%)
              </label>
              <input
                id="set-tax-rate"
                type="number"
                min="0"
                max="28"
                step="0.5"
                value={settings.taxRatePercent}
                onChange={(e) =>
                  setSettings({ ...settings, taxRatePercent: Number(e.target.value) || 0 })
                }
                className={`${ADMIN_INPUT} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="set-currency" className="mb-1.5 block text-xs font-medium text-slate-600">
                Currency
              </label>
              <IosSelect
                id="set-currency"
                ariaLabel="Currency"
                value={settings.currencyCode}
                onChange={(code) => {
                  const symbol = code === 'USD' ? '$' : code === 'EUR' ? '€' : '₹';
                  setSettings({ ...settings, currencyCode: code, currencySymbol: symbol });
                }}
                options={[
                  { value: 'INR', label: 'INR (₹)' },
                  { value: 'USD', label: 'USD ($)' },
                  { value: 'EUR', label: 'EUR (€)' },
                ]}
              />
            </div>
          </div>
        </AdminSettingsGroup>
      </div>

      <AdminSettingsGroup
        title="Guest Checkout & Verification"
        description="Customer name and a 10-digit Indian mobile number remain mandatory; guest accounts are not required."
      >
        <div className="divide-y divide-slate-100">
          <label className="flex cursor-pointer items-center justify-between gap-5 py-3 first:pt-0 last:pb-0">
            <span className="min-w-0">
              <span className="block text-sm font-medium text-[#161412]">Guest QR Ordering</span>
              <span className="mt-0.5 block text-xs text-slate-500">Order directly without login</span>
            </span>
            <input
              type="checkbox"
              checked={settings.customerSettings.guestOrderingEnabled}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  customerSettings: {
                    ...settings.customerSettings,
                    guestOrderingEnabled: e.target.checked,
                  },
                })
              }
              className="h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 accent-[#087F5B]"
            />
          </label>
          <label className="flex cursor-pointer items-center justify-between gap-5 py-3">
            <span className="min-w-0">
              <span className="block text-sm font-medium text-[#161412]">Mobile OTP Check</span>
              <span className="mt-0.5 block text-xs text-slate-500">Require demo OTP before checkout</span>
            </span>
            <input
              type="checkbox"
              checked={settings.customerSettings.otpVerificationEnabled}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  customerSettings: {
                    ...settings.customerSettings,
                    otpVerificationEnabled: e.target.checked,
                  },
                })
              }
              className="h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 accent-[#087F5B]"
            />
          </label>
          <label className="flex cursor-pointer items-center justify-between gap-5 py-3 last:pb-0">
            <span className="min-w-0">
              <span className="block text-sm font-medium text-[#161412]">Waiter Approval</span>
              <span className="mt-0.5 block text-xs text-slate-500">Hold orders until table confirmation</span>
            </span>
            <input
              type="checkbox"
              checked={settings.customerSettings.waiterApprovalRequired}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  customerSettings: {
                    ...settings.customerSettings,
                    waiterApprovalRequired: e.target.checked,
                  },
                })
              }
              className="h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 accent-[#087F5B]"
            />
          </label>
        </div>
      </AdminSettingsGroup>
    </form>
  );
};
