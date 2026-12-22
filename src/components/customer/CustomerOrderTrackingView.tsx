import React, { useEffect, useRef, useState } from 'react';
import { BellRing, ChefHat, ChevronRight, ClipboardCheck, ClipboardList, CookingPot, UtensilsCrossed, Volume2, VolumeX, X } from 'lucide-react';
import { formatCustomerCancellationNotice, formatCurrency, formatOrderDisplayId } from '../../domain/serveqrLogic';
import type { Order, Restaurant } from '../../domain/types';
import type { PwaInstallGuide, PwaInstallStatus } from '../../hooks/usePwaInstall';
import { CUSTOMER_PROGRESS_STAGES, formatTrackingTime, getCustomerOrderStatusPresentation, getOrderStageTimestamps } from '../../services/customerOrderTracking';
import { VegIndicator } from '../StatusText';
import { OrderTrackingSkeleton } from './CustomerSkeletons';

interface CustomerOrderTrackingViewProps {
  restaurant: Restaurant;
  tableNumber: string;
  currencySymbol: string;
  orders: Order[];
  selectedOrderId: string | null;
  onSelectOrder: (orderId: string) => void;
  confirmedOrder: Order | null;
  ordersLoading: boolean;
  ordersError: string | null;
  onRetryLoadOrders?: () => void;
  socketConnected: boolean;
  backendMode: boolean;
  soundMuted: boolean;
  onToggleSoundMuted: () => void;
  retryingOrderId: string | null;
  retryPaymentError: { orderId: string; message: string } | null;
  onRetryOnlinePayment: (order: Order) => void;
  onBrowseMenu: () => void;
  pwa: {
    showSubtleHint: boolean;
    isInstallPromptPending: boolean;
    hintDismissed: boolean;
    installStatus: PwaInstallStatus;
    isIosSafari: boolean;
    installGuide: PwaInstallGuide;
    installError: string | null;
    triggerInstall: () => Promise<void>;
    dismissOneTimeHint: () => void;
    showIosGuide: boolean;
    setShowIosGuide: (open: boolean) => void;
    showUnsupportedInfo: boolean;
    setShowUnsupportedInfo: (open: boolean) => void;
    clearInstallError: () => void;
  };
}

const stageIcons = [ClipboardList, ClipboardCheck, CookingPot, BellRing, UtensilsCrossed] as const;

export const CustomerOrderTrackingView: React.FC<CustomerOrderTrackingViewProps> = ({
  restaurant, currencySymbol, orders, selectedOrderId, onSelectOrder, confirmedOrder,
  ordersLoading, ordersError, onRetryLoadOrders, soundMuted, onToggleSoundMuted, onBrowseMenu,
  backendMode, retryingOrderId, retryPaymentError, onRetryOnlinePayment,
}) => {
  const [billOpen, setBillOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const billButtonRef = useRef<HTMLButtonElement>(null);
  const touchStart = useRef<number | null>(null);
  const selectedOrder = orders.find((order) => order.id === selectedOrderId) ??
    (confirmedOrder ? orders.find((order) => order.id === confirmedOrder.id) : undefined) ?? orders[0] ?? null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (billOpen && !dialog.open) dialog.showModal();
    if (!billOpen && dialog.open) dialog.close();
  }, [billOpen, selectedOrder?.id]);
  useEffect(() => { setBillOpen(false); }, [selectedOrder?.id]);
  const closeBill = () => { setBillOpen(false); billButtonRef.current?.focus(); };

  if (ordersLoading && orders.length === 0) return <OrderTrackingSkeleton />;
  if (!selectedOrder) return (
    <section className="tracking-empty" aria-label="Your orders">
      <ClipboardList size={24} aria-hidden="true" />
      <h1>Your orders</h1>
      <p>{ordersError ? 'Could not load your orders' : 'No orders yet'}</p>
      {ordersError && onRetryLoadOrders ? <button type="button" onClick={onRetryLoadOrders}>Retry</button> :
        <button type="button" onClick={onBrowseMenu}>Browse menu</button>}
    </section>
  );
  const presentation = getCustomerOrderStatusPresentation(selectedOrder);
  const times = getOrderStageTimestamps(selectedOrder);
  const count = selectedOrder.items.reduce((sum, item) => sum + item.quantity, 0);
  const notice = presentation.isCancelledOrRejected ? formatCustomerCancellationNotice(selectedOrder) : null;
  return (
    <section className="tracking-view" aria-label="Your orders">
      <div className="tracking-header">
        <div className="tracking-title"><h1>{formatOrderDisplayId(selectedOrder)}</h1>
          {formatTrackingTime(selectedOrder.createdAt) && <p>Placed {formatTrackingTime(selectedOrder.createdAt)}</p>}
        </div>
        <button type="button" className="tracking-sound" onClick={onToggleSoundMuted} aria-pressed={soundMuted}
          aria-label={soundMuted ? 'Unmute order update sounds' : 'Mute order update sounds'}>
          {soundMuted ? <VolumeX size={19} /> : <Volume2 size={19} />}
        </button>
        <button type="button" className="tracking-add" onClick={onBrowseMenu}>+ Add items</button>
      </div>
      {orders.length > 1 && <label className="tracking-selector">Order
        <select value={selectedOrder.id} onChange={(event) => onSelectOrder(event.target.value)}>
          {orders.map((order) => <option key={order.id} value={order.id}>{formatOrderDisplayId(order)}</option>)}
        </select>
      </label>}
      {ordersError && <p role="alert" className="tracking-error">Could not refresh orders. {onRetryLoadOrders && <button type="button" onClick={onRetryLoadOrders}>Retry</button>}</p>}
      <article className="tracking-progress" aria-label={`Tracking details for ${formatOrderDisplayId(selectedOrder)}`}>
        {notice ? <div className="tracking-cancelled" role="status"><h2>{presentation.badgeLabel}</h2><p>{notice.reasonText}</p></div> :
          presentation.isAwaitingPayment ? <div className="tracking-cancelled" role="status"><h2>Payment pending</h2><p>{presentation.description}</p>
            {retryPaymentError?.orderId === selectedOrder.id && <p role="alert">{retryPaymentError.message}</p>}
            {backendMode && <button type="button" className="tracking-add" disabled={retryingOrderId === selectedOrder.id} onClick={() => onRetryOnlinePayment(selectedOrder)}>
              {retryingOrderId === selectedOrder.id ? 'Opening payment…' : 'Complete payment'}
            </button>}
          </div> :
          <ol aria-label="Order status timeline">
            {CUSTOMER_PROGRESS_STAGES.map((stage, index) => {
              const completed = index < presentation.stepIndex || (presentation.stepIndex === CUSTOMER_PROGRESS_STAGES.length - 1 && index === presentation.stepIndex);
              const current = index === presentation.stepIndex && !completed;
              const time = formatTrackingTime(times[stage.backendStatus]);
              const StageIcon = stageIcons[index] ?? ChefHat;
              return <li key={stage.backendStatus} className={`tracking-step ${completed ? 'is-complete' : current ? 'is-current' : ''}`} aria-current={current ? 'step' : undefined}>
                <span className="tracking-marker" aria-hidden="true"><StageIcon size={18} strokeWidth={1.8} /></span>
                <span className="tracking-step-label">{stage.shortLabel === 'Placed' ? 'Order placed' : stage.shortLabel}</span>
                {time && <time className="tracking-time" dateTime={times[stage.backendStatus] ?? undefined}>{time}</time>}
              </li>;
            })}
          </ol>}
      </article>
      <button type="button" ref={billButtonRef} className="tracking-bill" onClick={() => setBillOpen(true)} aria-haspopup="dialog">
        <span><strong>{count} {count === 1 ? 'item' : 'items'} · {formatCurrency(selectedOrder.totalAmount, currencySymbol)}</strong>
          <small>Payment {selectedOrder.paymentStatus.toLowerCase()}</small></span><ChevronRight size={20} aria-hidden="true" />
      </button>
      <dialog ref={dialogRef} className="tracking-dialog" aria-labelledby="tracking-bill-title" onCancel={(event) => { event.preventDefault(); closeBill(); }} onClose={() => setBillOpen(false)} onClick={(event) => { if (event.target === event.currentTarget) closeBill(); }}>
        <div className="tracking-sheet" onTouchStart={(event) => { touchStart.current = event.touches[0]?.clientY ?? null; }} onTouchEnd={(event) => { const end = event.changedTouches[0]?.clientY; if (touchStart.current !== null && end !== undefined && end - touchStart.current > 100 && event.currentTarget.scrollTop <= 0) closeBill(); touchStart.current = null; }}>
          <div className="tracking-sheet-handle" aria-hidden="true" />
          <header><h2 id="tracking-bill-title">Bill details</h2><button type="button" onClick={closeBill} aria-label="Close bill details"><X size={20} /></button></header>
          <p className="tracking-payment">{selectedOrder.orderPaymentMethod ?? 'Pay at Restaurant'} · {selectedOrder.paymentStatus}</p>
          <ul>{selectedOrder.items.map((item) => <li key={item.id}><div className="tracking-item"><VegIndicator isVeg={item.isVeg} /><div><strong>{item.quantity} × {item.name}</strong>
            {item.selectedCustomizations.length > 0 && <small>{item.selectedCustomizations.map((choice) => choice.choiceLabel).join(' · ')}</small>}
            {item.specialInstructions && <small>Note: {item.specialInstructions}</small>}</div></div><span>{formatCurrency(item.unitPrice * item.quantity, currencySymbol)}</span></li>)}</ul>
          {selectedOrder.notes && <p className="tracking-payment">Kitchen note: {selectedOrder.notes}</p>}
          <dl className="tracking-totals"><div><dt>Subtotal</dt><dd>{formatCurrency(selectedOrder.subtotal, currencySymbol)}</dd></div>
            {(selectedOrder.discountAmount ?? 0) > 0 && <div><dt>Discount</dt><dd>−{formatCurrency(selectedOrder.discountAmount ?? 0, currencySymbol)}</dd></div>}
            <div><dt>{restaurant.settings.taxLabel} ({selectedOrder.taxRatePercent}%)</dt><dd>{formatCurrency(selectedOrder.taxAmount, currencySymbol)}</dd></div>
            <div className="tracking-total"><dt>Grand total</dt><dd>{formatCurrency(selectedOrder.totalAmount, currencySymbol)}</dd></div>
            {(selectedOrder.paidAmount ?? 0) > 0 && <div><dt>Paid</dt><dd>{formatCurrency(selectedOrder.paidAmount ?? 0, currencySymbol)}</dd></div>}
            {(selectedOrder.remainingBalance ?? 0) > 0 && <div><dt>Remaining</dt><dd>{formatCurrency(selectedOrder.remainingBalance ?? 0, currencySymbol)}</dd></div>}
            {(selectedOrder.refundedAmount ?? 0) > 0 && <div><dt>Refunded</dt><dd>{formatCurrency(selectedOrder.refundedAmount ?? 0, currencySymbol)}</dd></div>}
          </dl>
        </div>
      </dialog>
    </section>
  );
};
