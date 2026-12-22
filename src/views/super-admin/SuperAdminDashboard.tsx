import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  IndianRupee,
  PauseCircle,
  ShoppingBag,
} from 'lucide-react';
import { computeSuperAdminMetrics, formatCurrency } from '../../domain/serveqrLogic';
import type { Restaurant } from '../../domain/types';
import { useServeQR } from '../../store/ServeQRStore';
import { RestaurantBrandAvatar } from '../../components/RestaurantBrandAvatar';
import { StatusLabel } from '../../components/StatusText';
import {
  ADMIN_BTN_SECONDARY,
  AdminPageHeader,
  AdminStatCard,
} from '../../components/restaurant/AdminUi';

interface SuperAdminDashboardProps {
  onOpenAddRestaurant: () => void;
  onInspectRestaurant: (restaurant: Restaurant) => void;
  onViewAllRestaurants: () => void;
}

export const SuperAdminDashboard: React.FC<SuperAdminDashboardProps> = ({
  onOpenAddRestaurant,
  onInspectRestaurant,
  onViewAllRestaurants,
}) => {
  const { state, superAdminDashboardStats } = useServeQR();
  const metrics = computeSuperAdminMetrics(state.restaurants, state.orders);
  const totalOrdersCount = superAdminDashboardStats
    ? superAdminDashboardStats.totalOrders
    : metrics.totalOrders;
  const totalRevenueAmount = superAdminDashboardStats
    ? superAdminDashboardStats.totalRevenue
    : metrics.totalRevenue;

  const ordersStatsById = new Map(
    (superAdminDashboardStats?.ordersByRestaurant ?? []).map((entry) => [entry.restaurantId, entry])
  );

  const revenueByRestaurant = state.restaurants.map((rest) => {
    const backendEntry = ordersStatsById.get(rest.id);
    if (rest.analytics) {
      return {
        name: rest.name.length > 16 ? `${rest.name.slice(0, 15)}…` : rest.name,
        revenue: Math.round(rest.analytics.orderRevenue),
        orders: rest.analytics.orderCount,
      };
    }
    if (backendEntry) {
      return {
        name: rest.name.length > 16 ? `${rest.name.slice(0, 15)}…` : rest.name,
        revenue: Math.round(backendEntry.orderRevenue),
        orders: backendEntry.orderCount,
      };
    }
    const restOrders = state.orders.filter(
      (o) => o.restaurantId === rest.id && o.status !== 'Cancelled'
    );
    const revenue = restOrders.reduce((sum, o) => sum + o.totalAmount, 0);
    return {
      name: rest.name.length > 16 ? `${rest.name.slice(0, 15)}…` : rest.name,
      revenue: Math.round(revenue),
      orders: restOrders.length,
    };
  });

  const activeTablesTotal = superAdminDashboardStats
    ? superAdminDashboardStats.activeTablesCount
    : state.tables.length;

  const statusBreakdown = [
    { label: 'Active', count: state.restaurants.filter((r) => r.status === 'Active').length, color: 'bg-[#087F5B]' },
    { label: 'Setup Pending', count: state.restaurants.filter((r) => r.status === 'Setup Pending').length, color: 'bg-amber-500' },
    { label: 'Inactive', count: state.restaurants.filter((r) => r.status === 'Inactive').length, color: 'bg-slate-400' },
    { label: 'Suspended', count: state.restaurants.filter((r) => r.status === 'Suspended').length, color: 'bg-red-500' },
  ];

  const kpis = [
    { label: 'Total Restaurants', value: String(metrics.totalRestaurants), icon: Building2 },
    { label: 'Active Restaurants', value: String(metrics.activeRestaurants), icon: CheckCircle2 },
    { label: 'Inactive / Suspended', value: String(metrics.inactiveRestaurants), icon: PauseCircle },
    { label: 'Total Orders', value: String(totalOrdersCount), icon: ShoppingBag },
    { label: 'Total Revenue', value: formatCurrency(totalRevenueAmount), icon: IndianRupee, highlight: true },
    { label: 'Pending Setups', value: String(metrics.pendingSetups), icon: Clock },
  ];

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Platform Overview"
        subtitle="Monitor tenant workspaces, order volume, and revenue across Buffet QR."
        actions={
          <button type="button" onClick={onViewAllRestaurants} className={ADMIN_BTN_SECONDARY}>
            <Building2 className="w-4 h-4 text-[#087F5B]" />
            Manage Restaurants
          </button>
        }
      />

      {/* KPI tiles — Restaurant Admin card; fixed 2/3-up grid so six tiles never leave a gap */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3.5">
        {kpis.map((kpi) => (
          <AdminStatCard
            key={kpi.label}
            label={kpi.label}
            value={kpi.value}
            icon={kpi.icon}
            highlight={kpi.highlight}
          />
        ))}
      </div>

      {/* Revenue Chart + Status Overview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-8 bg-white border border-slate-400/90 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.05)] p-4 sm:p-6 min-w-0 overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 mb-4 sm:mb-5">
            <div>
              <h3 className="font-display text-base font-bold text-[#161412]">
                Revenue &amp; Orders by Restaurant
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Live gross order value across registered tenants (INR)
              </p>
            </div>
            <span className="text-xs font-mono text-slate-600 bg-slate-50 px-2.5 py-1 rounded-md border border-slate-200 self-start sm:self-auto tabular-nums">
              Subscription MRR: {formatCurrency(metrics.subscriptionMrr)}
            </span>
          </div>
          <div className="h-60 sm:h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={revenueByRestaurant} margin={{ top: 8, right: 8, left: -12, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip
                  formatter={(value) => [`₹${Number(value ?? 0).toLocaleString('en-IN')}`, 'Order Revenue']}
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #E2E8F0',
                    fontSize: '12px',
                  }}
                />
                <Bar
                  dataKey="revenue"
                  fill="#087F5B"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={52}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="lg:col-span-4 bg-white border border-slate-400/90 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.05)] p-4 sm:p-6 flex flex-col justify-between">
          <div>
            <h3 className="font-display text-base font-bold text-[#161412]">
              Restaurant Status Overview
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Distribution of workspace lifecycle states
            </p>

            <div className="mt-5 sm:mt-6 space-y-3.5 sm:space-y-4">
              {statusBreakdown.map((row) => {
                const pct =
                  metrics.totalRestaurants > 0
                    ? Math.round((row.count / metrics.totalRestaurants) * 100)
                    : 0;
                return (
                  <div key={row.label}>
                    <div className="flex items-center justify-between text-sm mb-1">
                      <span className="font-medium text-[#161412] text-xs sm:text-sm">{row.label}</span>
                      <span className="font-mono text-xs text-slate-600 tabular-nums">
                        {row.count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full ${row.color} rounded-full transition-all`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-300 flex items-center justify-between text-xs text-slate-500">
            <span>Active QR Tables Platform-Wide</span>
            <span className="font-mono font-semibold text-[#161412] tabular-nums">
              {activeTablesTotal} tables
            </span>
          </div>
        </section>
      </div>

      {/* Recent Registrations + Platform Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white border border-slate-400/90 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.05)] overflow-hidden">
          <div className="px-4 sm:px-6 py-4 border-b border-slate-300 flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-[#161412]">
              Recent Registrations
            </h3>
            <button
              type="button"
              onClick={onViewAllRestaurants}
              className="text-xs font-semibold text-[#087F5B] hover:text-[#06674A] inline-flex items-center gap-1 cursor-pointer min-h-[36px]"
            >
              View all <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Desktop Table (xl and above) */}
          <div className="hidden xl:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm [&_th]:border-r [&_th]:border-slate-400 [&_th:last-child]:border-r-0 [&_td]:border-r [&_td]:border-slate-300 [&_td:last-child]:border-r-0">
              <thead>
                <tr className="bg-slate-200 border-b-2 border-slate-500/80 text-[11px] uppercase tracking-wider font-bold text-[#161412]">
                  <th className="py-3 px-6">Restaurant</th>
                  <th className="py-3 px-4">Owner</th>
                  <th className="py-3 px-4 hidden 2xl:table-cell">Plan</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-6 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-400/80 text-sm">
                {state.restaurants.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 px-6 text-center text-xs text-slate-500">
                      No restaurants registered yet.
                    </td>
                  </tr>
                ) : (
                  state.restaurants.slice(0, 5).map((rest) => (
                    <tr key={rest.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-6">
                        <div className="flex items-center gap-3">
                          <RestaurantBrandAvatar restaurant={rest} size="md" />
                          <div className="min-w-0">
                            <p className="font-semibold text-[#161412] truncate">{rest.name}</p>
                            <p className="text-xs font-mono text-slate-500">
                              {rest.id} · {rest.city}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-700">{rest.ownerName}</td>
                      <td className="py-3 px-4 text-xs text-slate-600 hidden 2xl:table-cell">
                        {rest.subscriptionPlan} · {rest.billingCycle}
                      </td>
                      <td className="py-3 px-4">
                        <StatusLabel colorScheme="restaurant" status={rest.status} />
                      </td>
                      <td className="py-3 px-6 text-right">
                        <button
                          type="button"
                          onClick={() => onInspectRestaurant(rest)}
                          className="text-xs font-semibold text-[#087F5B] hover:text-[#06674A] cursor-pointer"
                        >
                          Inspect
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Cards View (< xl) */}
          <div className="block xl:hidden divide-y divide-slate-300">
            {state.restaurants.length === 0 ? (
              <p className="py-8 px-4 text-center text-xs text-slate-500">
                No restaurants registered yet.
              </p>
            ) : (
              state.restaurants.slice(0, 5).map((rest) => (
                <div key={rest.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <RestaurantBrandAvatar restaurant={rest} size="sm" />
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-[#161412] truncate">{rest.name}</p>
                        <p className="text-xs font-mono text-slate-500">{rest.id} · {rest.city}</p>
                      </div>
                    </div>
                    <StatusLabel colorScheme="restaurant" status={rest.status} badge />
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span>Owner: <strong className="text-slate-800">{rest.ownerName}</strong></span>
                    <span className="font-medium text-slate-700">{rest.subscriptionPlan}</span>
                  </div>
                  <div className="pt-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => onInspectRestaurant(rest)}
                      className={ADMIN_BTN_SECONDARY}
                    >
                      Inspect Workspace →
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="lg:col-span-5 bg-white border border-slate-400/90 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.05)] p-4 sm:p-6">
          <h3 className="font-display text-base font-bold text-[#161412] mb-4">
            Recent Platform Activity
          </h3>
          <div className="divide-y divide-slate-300">
            {state.activities.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                No platform activity recorded yet.
              </p>
            ) : (
              state.activities.slice(0, 6).map((act) => (
                <div key={act.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-[#161412] truncate">
                      {act.restaurantName}
                    </p>
                    <span className="text-xs font-mono text-slate-400 shrink-0 tabular-nums">
                      {new Date(act.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="text-xs text-[#087F5B] font-medium mt-0.5">{act.action}</p>
                  <p className="text-xs text-slate-600 mt-0.5 break-words">{act.detail}</p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
