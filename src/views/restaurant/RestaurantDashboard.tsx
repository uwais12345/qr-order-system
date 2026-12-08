import React from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Flame,
  Grid2x2,
  IndianRupee,
  QrCode,
  ShoppingBag,
} from 'lucide-react';
import {
  computePopularItems,
  computeRestaurantMetrics,
  formatCurrency,
  formatOrderDisplayId,
  scopeOrdersByRestaurant,
  scopeTablesByRestaurant,
} from '../../domain/serveqrLogic';
import type { Restaurant } from '../../domain/types';
import { useServeQR } from '../../store/ServeQRStore';
import { StatusLabel } from '../../components/StatusText';
import { RestaurantBrandAvatar } from '../../components/RestaurantBrandAvatar';
import { AdminPageHeader } from '../../components/restaurant/AdminUi';
import type { RestaurantSection } from './RestaurantLayout';

interface RestaurantDashboardProps {
  restaurant: Restaurant;
  onNavigateSection: (section: RestaurantSection) => void;
}

export const RestaurantDashboard: React.FC<RestaurantDashboardProps> = ({
  restaurant,
  onNavigateSection,
}) => {
  const { state } = useServeQR();
  const orders = scopeOrdersByRestaurant(state.orders, restaurant.id);
  const tables = scopeTablesByRestaurant(state.tables, restaurant.id);
  const metrics = computeRestaurantMetrics(orders, tables);
  const popularItems = computePopularItems(orders);
  const cur = restaurant.settings.currencySymbol;

  const salesSeries = React.useMemo(() => {
    const buckets = [
      { slot: 'Morning', sales: 0 },
      { slot: '12 PM', sales: 0 },
      { slot: '3 PM', sales: 0 },
      { slot: '6 PM', sales: 0 },
      { slot: '9 PM+', sales: 0 },
    ];
    for (const order of orders) {
      if (order.status === 'Cancelled') continue;
      const hour = new Date(order.createdAt).getHours();
      const idx =
        !Number.isFinite(hour) || hour < 12
          ? 0
          : hour < 15
            ? 1
            : hour < 18
              ? 2
              : hour < 21
                ? 3
                : 4;
      buckets[idx].sales += Math.round(order.totalAmount);
    }
    return buckets;
  }, [orders]);

  const kpis = [
    { label: "Today's Orders", value: String(metrics.todayOrders) },
    { label: 'Total Sales', value: formatCurrency(metrics.totalSales, cur) },
    { label: 'Pending Orders', value: String(metrics.pendingOrders) },
    { label: 'Preparing Orders', value: String(metrics.preparingOrders) },
    { label: 'Completed Orders', value: String(metrics.completedOrders) },
    { label: 'Total Tables', value: String(metrics.totalTables) },
    { label: 'Active QR Tables', value: String(metrics.activeQrTables) },
  ];

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={`${restaurant.name} Overview`}
        subtitle={`${restaurant.branches[0]?.name ?? ''} · ${restaurant.settings.operatingHours}`}
        leading={<RestaurantBrandAvatar restaurant={restaurant} size="lg" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigateSection('kds')}
              className="h-9 px-3.5 text-xs font-semibold text-[#161412] bg-white border border-slate-200 hover:bg-slate-50 active:scale-[0.98] rounded-lg cursor-pointer whitespace-nowrap shadow-2xs transition-all"
            >
              Open Kitchen Display
            </button>
            <button
              type="button"
              onClick={() => onNavigateSection('billing')}
              className="h-9 px-3.5 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] active:scale-[0.98] rounded-lg cursor-pointer whitespace-nowrap shadow-2xs transition-all"
            >
              Cashier &amp; Billing
            </button>
          </div>
        }
      />

      {/* 7 KPI Cards — fluid grid from 2 columns on mobile to 7 on ultra-wide */}
      <div className="kpi-grid">
        {kpis.map((kpi, idx) => {
          const icons = [
            ShoppingBag,
            IndianRupee,
            Clock,
            Flame,
            CheckCircle2,
            Grid2x2,
            QrCode,
          ];
          const Icon = icons[idx] ?? ShoppingBag;
          const isSales = kpi.label === 'Total Sales';
          return (
            <div
              key={kpi.label}
              className={`rounded-xl p-4 min-w-0 border transition-all shadow-[0_1px_3px_rgba(15,23,42,0.06)] ${
                isSales
                  ? 'bg-[#141414] border-[#262626] text-white'
                  : 'bg-white border-slate-300/90 hover:border-slate-400 text-[#161412]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p
                  className={`text-[11px] font-semibold uppercase tracking-wider leading-tight truncate ${
                    isSales ? 'text-slate-300' : 'text-slate-500'
                  }`}
                >
                  {kpi.label}
                </p>
                <span
                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                    isSales
                      ? 'bg-[#087F5B] text-white'
                      : 'bg-slate-100 text-[#161412]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </span>
              </div>
              <p
                className={`mt-2.5 font-display text-2xl font-bold tabular-nums truncate ${
                  isSales ? 'text-white' : 'text-[#161412]'
                }`}
              >
                {kpi.value}
              </p>
            </div>
          );
        })}
      </div>

      {/* Sales Chart + Table Occupancy Overview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-8 bg-white border border-slate-400/90 rounded-xl p-4 sm:p-6 min-w-0 overflow-hidden shadow-xs">
          <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
            <div className="min-w-0">
              <h3 className="font-display text-base font-bold text-[#161412]">
                Intraday Sales Trend
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Live dine-in order volume distribution ({restaurant.settings.currencyCode})
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection('reports')}
              className="text-xs font-semibold text-[#087F5B] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              Full reports <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="h-48 sm:h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={salesSeries} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="serveqrSalesGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#087F5B" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#087F5B" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="slot" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} width={48} />
                <Tooltip
                  formatter={(v) => [`${cur}${Number(v ?? 0).toLocaleString('en-IN')}`, 'Sales']}
                />
                <Area
                  type="monotone"
                  dataKey="sales"
                  stroke="#087F5B"
                  strokeWidth={2}
                  fill="url(#serveqrSalesGrad)"
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="lg:col-span-4 bg-white border border-slate-400/90 rounded-xl p-5 sm:p-6 flex flex-col justify-between shadow-xs">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-base font-bold text-[#161412]">
                Table Occupancy
              </h3>
              <button
                type="button"
                onClick={() => onNavigateSection('tables')}
                className="text-xs font-semibold text-[#087F5B] cursor-pointer"
              >
                Manage
              </button>
            </div>

            {tables.length === 0 ? (
              <p className="text-xs text-slate-500 py-6">
                No tables configured yet. Add tables to generate QR codes.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                {tables.slice(0, 8).map((table) => (
                  <div
                    key={table.id}
                    className={`p-3 rounded-lg border ${
                      table.status === 'Occupied'
                        ? 'border-slate-500 bg-slate-50'
                        : 'border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-sm font-bold text-[#161412]">
                        {table.tableNumber}
                      </span>
                      <StatusLabel colorScheme="restaurant" status={table.status} />
                    </div>
                    <p className="text-xs text-slate-500 mt-1 truncate">
                      {table.section} · {table.capacity} seats
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="mt-5 pt-3 border-t border-slate-300 flex items-center justify-between text-xs text-slate-600">
            <span>Occupied Now</span>
            <span className="font-mono font-semibold text-[#161412] tabular-nums">
              {metrics.occupiedTables} / {metrics.totalTables}
            </span>
          </div>
        </section>
      </div>

      {/* Recent Orders + Popular Items */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white border border-slate-500 rounded-xl overflow-hidden shadow-sm">
          <div className="px-6 py-4 border-b border-slate-300 flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-[#161412]">Recent Orders</h3>
            <button
              type="button"
              onClick={() => onNavigateSection('orders')}
              className="text-xs font-semibold text-[#087F5B] inline-flex items-center gap-1 cursor-pointer"
            >
              All orders <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {/* Desktop Recent Orders Table (md and above) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm [&_th]:border-r [&_th]:border-slate-400 [&_th:last-child]:border-r-0 [&_td]:border-r [&_td]:border-slate-300 [&_td:last-child]:border-r-0">
              <thead>
                <tr className="bg-slate-200 border-b-2 border-slate-500/80 text-[11px] uppercase tracking-wider font-bold text-[#161412]">
                  <th className="py-3 px-5">Order</th>
                  <th className="py-3 px-4">Table</th>
                  <th className="py-3 px-4">Items</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-400/80">
                {orders.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-xs text-slate-500">
                      No orders yet. Test a Table QR code to place your first live dine-in order.
                    </td>
                  </tr>
                ) : (
                  orders.slice(0, 6).map((order) => (
                    <tr key={order.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-5">
                        <p className="font-mono text-xs font-semibold text-[#161412]">
                          {formatOrderDisplayId(order)}
                        </p>
                        <p className="text-xs text-slate-500">
                          {order.customerName || 'Guest'}
                        </p>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-700">
                        {order.tableNumber}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 max-w-xs truncate">
                        {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs font-semibold tabular-nums">
                        {formatCurrency(order.totalAmount, cur)}
                      </td>
                      <td className="py-3 px-5">
                        <StatusLabel colorScheme="restaurant" status={order.status} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Recent Orders Cards (below md) */}
          <div className="block md:hidden divide-y divide-slate-300 p-3 space-y-2.5">
            {orders.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">No orders yet.</p>
            ) : (
              orders.slice(0, 5).map((order) => (
                <div key={order.id} className="pt-2.5 first:pt-0 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#161412]">
                        {formatOrderDisplayId(order)}
                      </span>
                      <span className="text-[11px] font-mono text-[#087F5B] bg-emerald-50 px-1.5 py-0.5 rounded font-semibold">
                        Table {order.tableNumber}
                      </span>
                    </div>
                    <StatusLabel colorScheme="restaurant" status={order.status} />
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span className="truncate max-w-[190px]">
                      {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                    </span>
                    <span className="font-mono font-bold text-[#161412] tabular-nums shrink-0">
                      {formatCurrency(order.totalAmount, cur)}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="lg:col-span-5 bg-white border border-slate-400/90 rounded-xl p-6 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-base font-bold text-[#161412]">
              Popular Food Items
            </h3>
            <button
              type="button"
              onClick={() => onNavigateSection('menu')}
              className="text-xs font-semibold text-[#087F5B] cursor-pointer"
            >
              Edit Menu
            </button>
          </div>
          {popularItems.length === 0 ? (
            <p className="text-xs text-slate-500 py-6">
              Popular item rankings will appear once guests place orders.
            </p>
          ) : (
            <div className="divide-y divide-slate-300">
              {popularItems.slice(0, 5).map((item, idx) => (
                <div
                  key={item.menuItemId}
                  className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#161412] truncate">
                      {idx + 1}. {item.name}
                    </p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums">
                      {item.quantity} ordered
                    </p>
                  </div>
                  <span className="font-mono text-sm font-semibold text-[#087F5B] tabular-nums shrink-0">
                    {formatCurrency(item.revenue, cur)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
