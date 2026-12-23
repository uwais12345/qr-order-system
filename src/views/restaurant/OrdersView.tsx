import React, { useMemo, useState } from 'react';
import { ClipboardList, Clock, Search, X } from 'lucide-react';
import {
  formatCurrency,
  formatOrderDisplayId,
  getNextOrderStatus,
  scopeOrdersByRestaurant,
} from '../../domain/serveqrLogic';
import type { Order, OrderStatus, Restaurant } from '../../domain/types';
import { useServeQR } from '../../store/ServeQRStore';
import { StatusLabel } from '../../components/StatusText';
import { CancelOrderModal } from '../../components/orders/CancelOrderModal';
import { SmartScrollTabs } from '../../components/restaurant/SmartScrollTabs';
import { AdminPageHeader } from '../../components/restaurant/AdminUi';
import { useOrderActionGuard } from '../../hooks/useOrderActionGuard';

interface OrdersViewProps {
  restaurant: Restaurant;
}

const ORDER_FILTERS: Array<'All' | OrderStatus> = [
  'All',
  'Pending',
  'Accepted',
  'Preparing',
  'Ready',
  'Served',
  'Completed',
  'Cancelled',
];

const STATUS_DOT_CLASS: Record<OrderStatus, string> = {
  'Awaiting Payment': 'bg-slate-400',
  Pending: 'bg-amber-500',
  Accepted: 'bg-sky-500',
  Preparing: 'bg-indigo-500',
  Ready: 'bg-[#087F5B]',
  Served: 'bg-emerald-600',
  Completed: 'bg-slate-500',
  Cancelled: 'bg-red-500',
};

function getPrimaryActionLabel(currentStatus: OrderStatus, nextStatus: OrderStatus): string {
  if (currentStatus === 'Pending') return 'Accept';
  return `Mark ${nextStatus}`;
}

export const OrdersView: React.FC<OrdersViewProps> = ({ restaurant }) => {
  const { state, updateOrderStatus, hasOlderOrders, loadingOlderOrders, loadOlderOrders, activeQueueTruncated } = useServeQR();
  const { run: transitionOrder, pendingIds } = useOrderActionGuard(updateOrderStatus);
  const orders = useMemo(
    () =>
      scopeOrdersByRestaurant(state.orders, restaurant.id).filter(
        (o) => o.status !== 'Awaiting Payment'
      ),
    [state.orders, restaurant.id]
  );
  const cur = restaurant.settings.currencySymbol;

  const [statusFilter, setStatusFilter] = useState<'All' | OrderStatus>('All');
  const [query, setQuery] = useState('');
  const [cancelTarget, setCancelTarget] = useState<{
    order: Order;
    actionType: 'reject' | 'cancel';
  } | null>(null);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { All: orders.length };
    for (const order of orders) {
      counts[order.status] = (counts[order.status] ?? 0) + 1;
    }
    return counts;
  }, [orders]);

  const activeOrdersCount = useMemo(
    () =>
      orders.filter((o) =>
        ['Pending', 'Accepted', 'Preparing', 'Ready'].includes(o.status)
      ).length,
    [orders]
  );

  const filteredOrders = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orders.filter((order) => {
      if (statusFilter !== 'All' && order.status !== statusFilter) return false;
      if (!q) return true;
      return (
        order.id.toLowerCase().includes(q) ||
        formatOrderDisplayId(order).toLowerCase().includes(q) ||
        order.tableNumber.toLowerCase().includes(q) ||
        (order.customerName || 'guest').toLowerCase().includes(q) ||
        order.items.some((i) => i.name.toLowerCase().includes(q))
      );
    });
  }, [orders, query, statusFilter]);

  const hasActiveFilter = statusFilter !== 'All' || query.trim().length > 0;

  return (
    <div className="space-y-4 lg:space-y-3.5 lg:max-h-[calc(100dvh-9.5rem)] lg:flex lg:flex-col">
      <AdminPageHeader
        title="Orders"
        className="shrink-0"
        badge={
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-xs font-medium text-slate-700 tabular-nums">
              <span className="w-1.5 h-1.5 rounded-full bg-[#087F5B]" />
              {activeOrdersCount} active
            </span>
            {(statusCounts.Pending ?? 0) > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800 tabular-nums">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                {statusCounts.Pending} pending
              </span>
            )}
          </div>
        }
        subtitle="Manage incoming dine-in orders and track kitchen progress across tables."
        actions={
          <div className="relative w-full shrink-0 sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search order ID, table, guest..."
              aria-label="Search orders"
              className="w-full h-9 pl-9 pr-8 text-xs sm:text-sm text-[#161412] placeholder:text-slate-400 bg-white border border-slate-300 focus:border-[#087F5B] focus:outline-none focus:ring-2 focus:ring-[#087F5B]/15 rounded-lg transition-colors"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear order search"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 inline-flex items-center justify-center rounded text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        }
      />

      {/* Status Filter Tabs */}
      <div className="shrink-0">
        <SmartScrollTabs
          ariaLabel="Filter orders by status"
          selectedId={statusFilter}
          onSelect={setStatusFilter}
          items={ORDER_FILTERS.map((st) => ({
            id: st,
            label: st,
            count: statusCounts[st] ?? 0,
            dotClassName: st === 'All' ? undefined : STATUS_DOT_CLASS[st],
          }))}
        />
      </div>

      {/* Desktop Orders Table (md and above) */}
      <div className="hidden md:flex md:flex-col lg:min-h-0 bg-white border border-slate-500 rounded-xl overflow-hidden shadow-sm">
        <div className="min-h-0 overflow-auto qr-scrollbar">
          <table className="w-full table-fixed text-left border-collapse text-sm [&_th]:border-r [&_th]:border-slate-400 [&_th:last-child]:border-r-0 [&_td]:border-r [&_td]:border-slate-300 [&_td:last-child]:border-r-0">
            <thead className="sticky top-0 z-10">
              <tr className="bg-slate-200 border-b-2 border-slate-500/80 text-[11px] uppercase tracking-wider font-bold text-[#161412]">
                <th className="py-3 px-4 w-[110px]">Order</th>
                <th className="py-3 px-3 w-[76px]">Table</th>
                <th className="py-3 px-3 w-[140px]">Customer</th>
                <th className="py-3 px-3">Items</th>
                <th className="py-3 px-3 w-[56px] text-right">Qty</th>
                <th className="py-3 px-3 w-[165px] text-right">Amount &amp; Payment</th>
                <th className="py-3 px-3 w-[82px]">Time</th>
                <th className="py-3 px-3 w-[120px]">Status</th>
                <th className="py-3 px-4 w-[185px] text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400/80">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 px-4 text-center">
                    <div className="inline-flex flex-col items-center gap-2 max-w-xs">
                      <div className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center text-slate-400">
                        <ClipboardList className="w-5 h-5" />
                      </div>
                      <p className="text-sm font-semibold text-[#161412]">No orders found</p>
                      <p className="text-xs text-slate-500">
                        {hasActiveFilter
                          ? 'No orders match your current status filter or search query.'
                          : 'Incoming dine-in orders will appear here automatically.'}
                      </p>
                      {hasActiveFilter && (
                        <button
                          type="button"
                          onClick={() => {
                            setStatusFilter('All');
                            setQuery('');
                          }}
                          className="mt-1 px-3 py-1.5 text-xs font-semibold text-[#087F5B] hover:bg-emerald-50 rounded-lg cursor-pointer transition-colors"
                        >
                          Reset filters
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                filteredOrders.map((order) => {
                  const totalQty = order.items.reduce((s, i) => s + i.quantity, 0);
                  const nextStatus = getNextOrderStatus(order.status);
                  const canCancelOrReject =
                    order.status === 'Pending' || order.status === 'Accepted';

                  return (
                    <tr
                      key={order.id}
                      className="align-top hover:bg-slate-50/70 transition-colors"
                    >
                      <td className="py-3.5 px-4 font-mono text-xs font-bold text-[#161412] whitespace-nowrap tabular-nums">
                        {formatOrderDisplayId(order)}
                      </td>

                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 font-mono text-xs font-bold text-[#161412]">
                          {order.tableNumber}
                        </span>
                      </td>

                      <td className="py-3.5 px-3 overflow-hidden">
                        <p
                          className="text-xs font-semibold text-[#161412] truncate"
                          title={order.customerName || 'Walk-in Guest'}
                        >
                          {order.customerName || 'Walk-in Guest'}
                        </p>
                        {order.customerPhone && (
                          <p className="text-[11px] font-mono text-slate-500 mt-0.5 tabular-nums truncate">
                            {order.customerPhone}
                          </p>
                        )}
                      </td>

                      <td className="py-3.5 px-3 text-xs text-slate-700 max-w-xs">
                        <div className="space-y-1">
                          {order.items.map((item) => (
                            <div key={item.id} className="flex items-start gap-1.5 leading-snug">
                              <span className="font-mono font-semibold text-[#161412] tabular-nums shrink-0 min-w-[24px]">
                                {item.quantity}×
                              </span>
                              <span className="min-w-0 truncate">
                                {item.name}
                                {item.selectedCustomizations.length > 0 && (
                                  <span className="text-slate-400">
                                    {' '}
                                    ({item.selectedCustomizations.map((c) => c.choiceLabel).join(', ')})
                                  </span>
                                )}
                              </span>
                            </div>
                          ))}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 text-right font-mono text-xs font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                        {totalQty}
                      </td>

                      <td className="py-3.5 px-3 text-right whitespace-nowrap">
                        <p className="font-mono text-xs font-bold text-[#161412] tabular-nums">
                          {formatCurrency(order.totalAmount, cur)}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {order.orderPaymentMethod ?? 'Pay at Restaurant'} ·{' '}
                          <span
                            className={
                              order.paymentStatus === 'Paid'
                                ? 'text-[#087F5B] font-semibold'
                                : 'text-amber-700 font-semibold'
                            }
                          >
                            {order.paymentStatus}
                          </span>
                        </p>
                        {order.paymentStatus === 'Partially Paid' &&
                          order.remainingBalance !== undefined && (
                            <p className="text-[10px] font-mono text-slate-500 mt-0.5 tabular-nums">
                              Paid {formatCurrency(order.paidAmount ?? 0, cur)} · Due{' '}
                              {formatCurrency(order.remainingBalance, cur)}
                            </p>
                          )}
                        {order.hasReconciliationExcess && (
                          <p className="inline-block mt-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-semibold">
                            Excess capture · Reconcile
                          </p>
                        )}
                      </td>

                      <td className="py-3.5 px-3 font-mono text-xs text-slate-500 whitespace-nowrap tabular-nums">
                        {new Date(order.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>

                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <StatusLabel colorScheme="restaurant" status={order.status} badge />
                        {order.status === 'Cancelled' && order.cancellationReason && (
                          <p className="text-[11px] text-slate-500 mt-1 max-w-[190px] whitespace-normal leading-snug">
                            {order.cancellationReason}
                          </p>
                        )}
                      </td>

                      <td className="py-3.5 px-3 text-right">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {canCancelOrReject && (
                            <button
                              type="button"
                              disabled={pendingIds.has(order.id)}
                              onClick={() =>
                                setCancelTarget({
                                  order,
                                  actionType: order.status === 'Pending' ? 'reject' : 'cancel',
                                })
                              }
                              className="h-8 whitespace-nowrap px-2.5 text-xs font-semibold text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-lg cursor-pointer transition-colors"
                            >
                              {order.status === 'Pending' ? 'Reject' : 'Cancel'}
                            </button>
                          )}
                          {nextStatus && order.status !== 'Cancelled' && (
                            <button
                              type="button"
                              disabled={pendingIds.has(order.id)}
                              onClick={() => void transitionOrder(order.id, nextStatus)}
                              className="h-8 whitespace-nowrap px-3 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] rounded-lg cursor-pointer transition-colors"
                            >
                              {getPrimaryActionLabel(order.status, nextStatus)}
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
      </div>

      {/* Mobile Orders Card List (screens below md) */}
      <div className="block md:hidden space-y-3">
        {filteredOrders.length === 0 ? (
          <div className="bg-white border border-slate-400/90 rounded-xl p-8 text-center space-y-2">
            <div className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center text-slate-400 mx-auto">
              <ClipboardList className="w-5 h-5" />
            </div>
            <p className="text-sm font-semibold text-[#161412]">No orders found</p>
            <p className="text-xs text-slate-500">
              {hasActiveFilter
                ? 'No orders match the current filter.'
                : 'Incoming dine-in orders will appear here automatically.'}
            </p>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('All');
                  setQuery('');
                }}
                className="mt-1 px-3 py-1.5 text-xs font-semibold text-[#087F5B] hover:bg-emerald-50 rounded-lg cursor-pointer"
              >
                Reset filters
              </button>
            )}
          </div>
        ) : (
          filteredOrders.map((order) => {
            const totalQty = order.items.reduce((s, i) => s + i.quantity, 0);
            const nextStatus = getNextOrderStatus(order.status);
            const hasNext = Boolean(nextStatus && order.status !== 'Cancelled');
            const canCancelOrReject =
              order.status === 'Pending' || order.status === 'Accepted';

            return (
              <article
                key={order.id}
                className="bg-white border border-slate-500 rounded-xl p-3.5 space-y-3 shadow-sm"
              >
                {/* Band 1: Table, Order ID, Status & Timestamp */}
                <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-300">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-300 text-[#161412] font-mono font-bold text-xs shrink-0">
                      T{order.tableNumber.replace(/^T/i, '')}
                    </span>
                    <span className="font-mono text-xs font-bold text-[#161412] truncate tabular-nums">
                      {formatOrderDisplayId(order)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-500 tabular-nums">
                      <Clock className="w-3 h-3 text-slate-400" />
                      {new Date(order.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    <StatusLabel colorScheme="restaurant" status={order.status} badge />
                  </div>
                </div>

                {/* Band 2: Customer Row */}
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#161412] truncate">
                    {order.customerName || 'Walk-in Guest'}
                  </span>
                  {order.customerPhone && (
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                      {order.customerPhone}
                    </span>
                  )}
                </div>

                {order.status === 'Cancelled' && order.cancellationReason && (
                  <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-2 leading-snug">
                    {order.cancellationReason}
                  </p>
                )}

                {/* Band 3: Aligned Items List */}
                <div className="bg-slate-50 border border-slate-300 rounded-lg p-2.5 space-y-1.5 text-xs">
                  {order.items.map((item) => (
                    <div key={item.id} className="flex items-start gap-2">
                      <span className="font-mono font-semibold text-[#161412] tabular-nums shrink-0 min-w-[26px]">
                        {item.quantity}×
                      </span>
                      <div className="min-w-0 flex-1 text-slate-700 leading-snug">
                        <span className="font-medium text-[#161412]">{item.name}</span>
                        {item.selectedCustomizations.length > 0 && (
                          <span className="text-slate-500 block text-[11px] mt-0.5">
                            {item.selectedCustomizations.map((c) => c.choiceLabel).join(', ')}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                  <div className="pt-1.5 border-t border-slate-300 flex items-center justify-between text-[11px] text-slate-500">
                    <span>Total items</span>
                    <span className="font-mono font-semibold text-[#161412] tabular-nums">
                      {totalQty}
                    </span>
                  </div>
                </div>

                {/* Band 4: Amount, Payment Status & Equal-Width Action Buttons */}
                <div className="flex items-center justify-between gap-3 pt-0.5">
                  <div>
                    <p className="text-[11px] text-slate-500">Total amount</p>
                    <p className="font-mono font-bold text-base text-[#161412] tabular-nums leading-tight">
                      {formatCurrency(order.totalAmount, cur)}
                    </p>
                  </div>
                  <div className="text-right">
                    <span
                      className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                        order.paymentStatus === 'Paid'
                          ? 'bg-emerald-50 text-[#087F5B] border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}
                    >
                      {order.paymentStatus}
                    </span>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {order.orderPaymentMethod ?? 'Pay at Restaurant'}
                    </p>
                    {order.paymentStatus === 'Partially Paid' &&
                      order.remainingBalance !== undefined && (
                        <p className="text-[10px] font-mono text-slate-500 mt-0.5 tabular-nums">
                          Paid {formatCurrency(order.paidAmount ?? 0, cur)} · Due{' '}
                          {formatCurrency(order.remainingBalance, cur)}
                        </p>
                      )}
                    {order.hasReconciliationExcess && (
                      <p className="mt-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-semibold inline-block">
                        Excess capture · Reconcile
                      </p>
                    )}
                  </div>
                </div>

                {(hasNext || canCancelOrReject) && (
                  <div
                    className={`pt-1 grid gap-2 ${
                      hasNext && canCancelOrReject ? 'grid-cols-2' : 'grid-cols-1'
                    }`}
                  >
                    {canCancelOrReject && (
                      <button
                        type="button"
                        disabled={pendingIds.has(order.id)}
                        onClick={() =>
                          setCancelTarget({
                            order,
                            actionType: order.status === 'Pending' ? 'reject' : 'cancel',
                          })
                        }
                        className="w-full min-h-[42px] px-3 py-2 text-xs font-semibold text-red-700 bg-white border border-red-200 hover:bg-red-50 active:bg-red-100 rounded-lg cursor-pointer transition-colors text-center"
                      >
                        {order.status === 'Pending' ? 'Reject' : 'Cancel'}
                      </button>
                    )}
                    {hasNext && nextStatus && (
                      <button
                        type="button"
                        disabled={pendingIds.has(order.id)}
                        onClick={() => void transitionOrder(order.id, nextStatus)}
                        className="w-full min-h-[42px] px-3 py-2 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] active:bg-[#05513A] rounded-lg cursor-pointer transition-colors text-center"
                      >
                        {getPrimaryActionLabel(order.status, nextStatus)}
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>

      {activeQueueTruncated && (
        <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          The kitchen queue is very large. Load older orders to see additional tickets.
        </p>
      )}
      {hasOlderOrders && (
        <button type="button" disabled={loadingOlderOrders} onClick={() => void loadOlderOrders()}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold disabled:opacity-60">
          {loadingOlderOrders ? 'Loading orders…' : 'Load older orders'}
        </button>
      )}

      <CancelOrderModal
        order={cancelTarget?.order ?? null}
        actionType={cancelTarget?.actionType ?? 'reject'}
        onClose={() => setCancelTarget(null)}
        onConfirm={(order, reason) =>
          transitionOrder(order.id, 'Cancelled', reason, {
            rejectPending: order.status === 'Pending',
          })
        }
      />
    </div>
  );
};
