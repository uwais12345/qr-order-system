import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  CreditCard,
  Receipt,
  RefreshCw,
  Store,
  UtensilsCrossed,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import {
  formatCustomerCancellationNotice,
  formatCurrency,
  formatOrderDisplayId,
} from '../../domain/serveqrLogic';
import type { Order, Restaurant } from '../../domain/types';
import type { PwaInstallGuide, PwaInstallStatus } from '../../hooks/usePwaInstall';
import {
  CUSTOMER_PROGRESS_STAGES,
  formatOrderPlacedDateTime,
  formatTrackingTime,
  getCustomerOrderStatusPresentation,
  getOrderStageTimestamps,
  getOrderTypeLabel,
  isTerminalOrderStatus,
} from '../../services/customerOrderTracking';
import { RestaurantBrandAvatar } from '../RestaurantBrandAvatar';
import { StatusLabel, VegIndicator } from '../StatusText';
import { OrderTrackingSkeleton } from './CustomerSkeletons';
import { PostOrderInstallPrompt } from './PostOrderInstallPrompt';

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

function getHeroHeaderBg(backendStatus: string, isFailedPayment: boolean): string {
  if (isFailedPayment || backendStatus === 'CANCELLED' || backendStatus === 'REJECTED') {
    return 'bg-[#991B1B]';
  }
  if (backendStatus === 'AWAITING_PAYMENT') {
    return 'bg-[#92400E]';
  }
  if (backendStatus === 'PENDING' || backendStatus === 'ACCEPTED') {
    return 'bg-[#172B4D]';
  }
  if (backendStatus === 'SERVED') {
    return 'bg-[#065F46]';
  }
  // PREPARING & READY use signature brand emerald
  return 'bg-[#087F5B]';
}

function getOrderChipDotColor(backendStatus: string, isFailedPayment: boolean): string {
  if (isFailedPayment || backendStatus === 'CANCELLED' || backendStatus === 'REJECTED') {
    return 'bg-red-500';
  }
  if (backendStatus === 'AWAITING_PAYMENT') {
    return 'bg-amber-500';
  }
  if (backendStatus === 'ACCEPTED') {
    return 'bg-sky-500';
  }
  if (backendStatus === 'PENDING') {
    return 'bg-amber-400';
  }
  return 'bg-[#087F5B]';
}

export const CustomerOrderTrackingView: React.FC<CustomerOrderTrackingViewProps> = ({
  restaurant,
  tableNumber,
  currencySymbol,
  orders,
  selectedOrderId,
  onSelectOrder,
  confirmedOrder,
  ordersLoading,
  ordersError,
  onRetryLoadOrders,
  socketConnected,
  backendMode,
  soundMuted,
  onToggleSoundMuted,
  retryingOrderId,
  retryPaymentError,
  onRetryOnlinePayment,
  onBrowseMenu,
  pwa,
}) => {
  const reducedMotion = useReducedMotion();

  if (ordersLoading && orders.length === 0) {
    return <OrderTrackingSkeleton />;
  }

  const selectedOrder =
    orders.find((o) => o.id === selectedOrderId) ??
    (confirmedOrder ? orders.find((o) => o.id === confirmedOrder.id) : undefined) ??
    orders[0] ??
    null;

  if (orders.length === 0) {
    return (
      <div className="space-y-3 max-w-2xl mx-auto">
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-slate-200 bg-slate-50/70">
            <div className="min-w-0">
              <h1 className="font-display text-base font-bold text-[#172B4D] leading-tight">
                Your Orders
              </h1>
              <p className="text-xs text-slate-500 truncate mt-0.5">
                {restaurant.name} · Table {tableNumber}
              </p>
            </div>
            <button
              type="button"
              onClick={onBrowseMenu}
              className="px-3 py-1.5 rounded-lg bg-[#087F5B] hover:bg-[#06674A] text-white text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors"
            >
              Browse Menu
            </button>
          </div>

          {ordersError ? (
            <div className="flex flex-col items-center justify-center py-12 px-5 text-center space-y-4">
              <div className="w-12 h-12 rounded-xl bg-red-50 border border-red-200 flex items-center justify-center text-red-700">
                <AlertCircle className="w-6 h-6" aria-hidden="true" />
              </div>
              <div className="space-y-1 max-w-xs">
                <p className="font-display text-[15px] font-bold text-[#172B4D]">
                  Could not load your orders
                </p>
                <p className="text-xs text-slate-500 leading-relaxed">{ordersError}</p>
              </div>
              {onRetryLoadOrders && (
                <button
                  type="button"
                  onClick={onRetryLoadOrders}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#172B4D] hover:bg-[#10203a] text-white text-xs font-semibold rounded-lg cursor-pointer transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  Retry
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-14 px-5 text-center space-y-4">
              <div className="w-12 h-12 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500">
                <ClipboardList className="w-6 h-6" aria-hidden="true" />
              </div>
              <div className="space-y-1 max-w-xs">
                <p className="font-display text-base font-bold text-[#172B4D]">
                  No orders placed yet
                </p>
                <p className="text-[13px] text-slate-500 leading-relaxed">
                  Order from the menu to track preparation and service live right here.
                </p>
              </div>
              <motion.button
                type="button"
                onClick={onBrowseMenu}
                whileTap={reducedMotion ? undefined : { scale: 0.98 }}
                transition={{ duration: 0.12 }}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#087F5B] hover:bg-[#06674A] text-white text-[13px] font-semibold rounded-lg cursor-pointer transition-colors"
              >
                <UtensilsCrossed className="w-4 h-4" aria-hidden="true" />
                Browse Menu
              </motion.button>
            </div>
          )}
        </section>
      </div>
    );
  }

  const activeOrdersCount = orders.filter((o) => !isTerminalOrderStatus(o)).length;

  return (
    <div className="space-y-3.5 max-w-2xl mx-auto">
      {/* Compact Branded Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <div className="min-w-0">
          <h1 className="font-display text-lg sm:text-xl font-bold text-[#172B4D] leading-tight tracking-tight">
            Your Orders
          </h1>
          <p className="text-xs text-slate-500 mt-0.5 leading-snug">
            Table {tableNumber} · {orders.length} {orders.length === 1 ? 'order' : 'orders'}
            {activeOrdersCount > 0 ? ` (${activeOrdersCount} active)` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleSoundMuted}
            aria-pressed={soundMuted}
            aria-label={
              soundMuted
                ? 'Unmute order update notification sound'
                : 'Mute order update notification sound'
            }
            title={soundMuted ? 'Sound muted — tap to enable' : 'Sound alerts enabled'}
            className={`inline-flex items-center justify-center gap-1.5 min-h-[34px] px-2.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
              soundMuted
                ? 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200/70'
                : 'bg-white text-[#172B4D] border-slate-200 hover:bg-slate-50'
            }`}
          >
            {soundMuted ? (
              <VolumeX className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            ) : (
              <Volume2 className="w-3.5 h-3.5 text-[#087F5B]" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{soundMuted ? 'Muted' : 'Alerts On'}</span>
          </button>

          <button
            type="button"
            onClick={onBrowseMenu}
            className="min-h-[34px] px-3 rounded-lg border border-[#087F5B] text-[#087F5B] hover:bg-emerald-50 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
          >
            + Add Items
          </button>
        </div>
      </div>

      {/* Crisp Amazon-style Confirmation Strip */}
      {confirmedOrder && (
        <>
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: reducedMotion ? 0 : 0.22,
              ease: [0.16, 1, 0.3, 1],
            }}
            className="bg-white border border-slate-200 border-l-4 border-l-[#087F5B] rounded-xl px-4 py-3 flex items-start gap-3"
          >
            <CheckCircle2
              className="w-5 h-5 text-[#087F5B] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-sm font-bold text-[#172B4D] leading-snug">
                {confirmedOrder.paymentStatus === 'Paid'
                  ? 'Order confirmed — payment received'
                  : 'Order placed successfully'}
              </h2>
              <p className="text-xs text-slate-600 mt-0.5 break-words">
                <span className="font-mono font-semibold text-[#172B4D]">
                  {formatOrderDisplayId(confirmedOrder)}
                </span>{' '}
                · Table {confirmedOrder.tableNumber} ·{' '}
                {confirmedOrder.orderPaymentMethod ?? 'Online Payment'} (
                {confirmedOrder.paymentStatus})
              </p>
              {confirmedOrder.onlinePaymentRef && (
                <p className="text-[11px] text-slate-500 font-mono mt-0.5 break-all">
                  Ref: {confirmedOrder.onlinePaymentRef}
                </p>
              )}
            </div>
          </motion.div>

          <PostOrderInstallPrompt
            visible={pwa.showSubtleHint && !pwa.isInstallPromptPending && !pwa.hintDismissed}
            installStatus={pwa.installStatus}
            isIosSafari={pwa.isIosSafari}
            installGuide={pwa.installGuide}
            installError={pwa.installError}
            onInstallClick={() => void pwa.triggerInstall()}
            onDismiss={pwa.dismissOneTimeHint}
            showIosGuide={pwa.showIosGuide}
            onCloseIosGuide={() => pwa.setShowIosGuide(false)}
            showUnsupportedInfo={pwa.showUnsupportedInfo}
            onCloseUnsupportedInfo={() => pwa.setShowUnsupportedInfo(false)}
            onClearInstallError={pwa.clearInstallError}
          />
        </>
      )}

      {/* Multi-Order Horizontal Selector */}
      {orders.length > 1 && (
        <div
          role="tablist"
          aria-label="Select order to track"
          className="scroll-x-snap pb-0.5 max-w-full"
        >
          {orders.map((order) => {
            const isSelected = selectedOrder?.id === order.id;
            const pres = getCustomerOrderStatusPresentation(order);
            return (
              <button
                key={order.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => onSelectOrder(order.id)}
                className={`min-h-[48px] px-3.5 py-2 rounded-xl border text-left transition-colors cursor-pointer flex items-center gap-2.5 shrink-0 ${
                  isSelected
                    ? 'bg-[#172B4D] text-white border-[#172B4D]'
                    : 'bg-white text-[#172B4D] border-slate-200 hover:border-slate-300'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    isSelected
                      ? 'bg-emerald-400'
                      : getOrderChipDotColor(pres.backendStatus, pres.isFailedPayment)
                  }`}
                />
                <div className="min-w-0">
                  <p
                    className={`font-mono text-xs font-bold leading-tight ${
                      isSelected ? 'text-white' : 'text-[#172B4D]'
                    }`}
                  >
                    {formatOrderDisplayId(order)}
                  </p>
                  <p
                    className={`text-[11px] font-medium mt-0.5 leading-tight whitespace-nowrap ${
                      isSelected ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    {pres.badgeLabel} · {formatCurrency(order.totalAmount, currencySymbol)}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Selected Order — Branded Swiggy/Amazon Live Tracking Sheet */}
      {selectedOrder &&
        (() => {
          const presentation = getCustomerOrderStatusPresentation(selectedOrder);
          const stageTimestamps = getOrderStageTimestamps(selectedOrder);
          const placedAtFormatted = formatOrderPlacedDateTime(selectedOrder.createdAt);
          const isFinalCompletedStage =
            presentation.stepIndex === CUSTOMER_PROGRESS_STAGES.length - 1;
          const heroBg = getHeroHeaderBg(
            presentation.backendStatus,
            presentation.isFailedPayment
          );
          const showEtaBlock =
            !presentation.isTerminal &&
            !presentation.isAwaitingPayment &&
            selectedOrder.estimatedPrepMinutes > 0;
          const totalItemCount = selectedOrder.items.reduce((s, i) => s + i.quantity, 0);
          const avatarRestaurant = {
            name: selectedOrder.restaurantName || restaurant.name,
            logoText: restaurant.logoText,
            logoColor: restaurant.logoColor,
            logoImageUrl: selectedOrder.restaurantLogoUrl ?? restaurant.logoImageUrl,
          };

          return (
            <article
              aria-label={`Tracking details for ${formatOrderDisplayId(selectedOrder)}`}
              className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_3px_rgba(15,23,42,0.06)]"
            >
              {/* 1. Solid Branded Hero Status Banner (Swiggy / Amazon Style) */}
              <div className={`${heroBg} text-white px-4 py-4 sm:px-5 sm:py-5`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap text-[11px] font-semibold uppercase tracking-wider text-white/80">
                      <span className="font-mono text-white">
                        {formatOrderDisplayId(selectedOrder)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{getOrderTypeLabel(selectedOrder)}</span>
                      {backendMode && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-white">
                            {socketConnected ? (
                              <>
                                <Wifi className="w-3 h-3" aria-hidden="true" />
                                Live
                              </>
                            ) : (
                              <>
                                <WifiOff className="w-3 h-3 text-white/70" aria-hidden="true" />
                                Syncing
                              </>
                            )}
                          </span>
                        </>
                      )}
                    </div>

                    <h2 className="font-display text-lg sm:text-[22px] font-bold text-white leading-snug mt-1.5 tracking-tight">
                      {presentation.headline}
                    </h2>
                    <p className="text-xs sm:text-[13px] text-white/85 mt-1 leading-relaxed">
                      {presentation.description}
                    </p>
                  </div>

                  {/* Swiggy-style High-Contrast ETA Block */}
                  {showEtaBlock && (
                    <div className="shrink-0 bg-white text-[#172B4D] rounded-lg px-3 py-2 text-center min-w-[66px] shadow-xs">
                      <span className="block font-display text-xl font-extrabold leading-none tabular-nums">
                        {selectedOrder.estimatedPrepMinutes}
                      </span>
                      <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-500 mt-1">
                        mins
                      </span>
                    </div>
                  )}
                </div>

                {/* Amazon-style 5-Segment Horizontal Progress Bar */}
                {!presentation.isAwaitingPayment && !presentation.isCancelledOrRejected && (
                  <div className="mt-4" aria-hidden="true">
                    <div className="grid grid-cols-5 gap-1.5">
                      {CUSTOMER_PROGRESS_STAGES.map((stage, idx) => {
                        const isDone =
                          idx < presentation.stepIndex ||
                          (isFinalCompletedStage && idx === presentation.stepIndex);
                        const isCurrent =
                          idx === presentation.stepIndex && !isFinalCompletedStage;
                        return (
                          <div
                            key={stage.backendStatus}
                            className={`h-1.5 rounded-full transition-colors duration-300 ${
                              isDone
                                ? 'bg-white'
                                : isCurrent
                                  ? `bg-white/90 ${reducedMotion ? '' : 'animate-pulse'}`
                                  : 'bg-white/25'
                            }`}
                          />
                        );
                      })}
                    </div>
                    <div className="flex items-center justify-between mt-1.5 text-[10.5px] font-medium text-white/75">
                      <span>{CUSTOMER_PROGRESS_STAGES[0].shortLabel}</span>
                      <span className="text-white font-semibold">
                        {CUSTOMER_PROGRESS_STAGES[presentation.stepIndex]?.shortLabel ??
                          presentation.badgeLabel}
                      </span>
                      <span>
                        {CUSTOMER_PROGRESS_STAGES[CUSTOMER_PROGRESS_STAGES.length - 1].shortLabel}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* 2. Restaurant & Order Metadata Row */}
              <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex items-center justify-between gap-3 bg-slate-50/50">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <RestaurantBrandAvatar
                    restaurant={avatarRestaurant}
                    size="sm"
                    className="rounded-lg ring-1 ring-black/[0.06] shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-[#172B4D] truncate">
                      {selectedOrder.restaurantName || restaurant.name}
                    </p>
                    <p className="text-[11.5px] text-slate-500 truncate mt-0.5 tabular-nums">
                      {selectedOrder.customerName ? `${selectedOrder.customerName} · ` : ''}
                      {placedAtFormatted ? `Placed ${placedAtFormatted}` : `Table ${selectedOrder.tableNumber}`}
                    </p>
                  </div>
                </div>
                <StatusLabel status={selectedOrder.status} badge className="shrink-0" />
              </div>

              {/* 3. Timeline OR Payment Retry OR Cancellation Section */}
              <div className="px-4 py-4 sm:px-5 sm:py-5 border-b border-slate-200">
                {presentation.isAwaitingPayment ? (
                  <div
                    className={`rounded-xl border p-4 space-y-3 ${
                      presentation.isFailedPayment
                        ? 'border-red-200 bg-red-50/60'
                        : 'border-amber-200 bg-amber-50/60'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <CreditCard
                        className={`w-4 h-4 mt-0.5 shrink-0 ${
                          presentation.isFailedPayment ? 'text-red-700' : 'text-amber-700'
                        }`}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-xs font-bold uppercase tracking-wide ${
                            presentation.isFailedPayment ? 'text-red-800' : 'text-amber-800'
                          }`}
                        >
                          {presentation.isFailedPayment
                            ? 'Payment Failed — Retry Required'
                            : 'Payment Pending Confirmation'}
                        </p>
                        <p
                          className={`text-xs mt-1 leading-relaxed ${
                            presentation.isFailedPayment ? 'text-red-900' : 'text-amber-900'
                          }`}
                        >
                          {presentation.description}
                        </p>
                      </div>
                    </div>
                    {retryPaymentError?.orderId === selectedOrder.id && (
                      <p
                        role="alert"
                        className="text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg px-3 py-2"
                      >
                        {retryPaymentError.message}
                      </p>
                    )}
                    {backendMode && (
                      <button
                        type="button"
                        disabled={retryingOrderId === selectedOrder.id}
                        onClick={() => onRetryOnlinePayment(selectedOrder)}
                        className="w-full sm:w-auto inline-flex items-center justify-center min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] rounded-lg cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                      >
                        {retryingOrderId === selectedOrder.id
                          ? 'Opening Razorpay...'
                          : `Complete Online Payment · ${formatCurrency(
                              selectedOrder.totalAmount,
                              currencySymbol
                            )}`}
                      </button>
                    )}
                  </div>
                ) : presentation.isCancelledOrRejected ? (
                  (() => {
                    const notice = formatCustomerCancellationNotice(selectedOrder);
                    const terminalIso =
                      stageTimestamps[
                        presentation.backendStatus === 'REJECTED' ? 'REJECTED' : 'CANCELLED'
                      ] ?? selectedOrder.updatedAt;
                    const terminalTime = formatTrackingTime(terminalIso);
                    return (
                      <div className="rounded-xl border border-red-200 bg-red-50/50 p-4 flex items-start gap-3">
                        <XCircle
                          className="w-5 h-5 text-red-700 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <p className="text-xs font-bold uppercase tracking-wide text-red-800">
                              {presentation.backendStatus === 'REJECTED'
                                ? 'Order Declined'
                                : notice.headline}
                            </p>
                            {terminalTime && (
                              <span className="text-[11px] font-mono text-red-700/80 tabular-nums">
                                {terminalTime}
                              </span>
                            )}
                          </div>
                          <p className="text-sm font-semibold text-[#172B4D]">
                            {notice.reasonText}
                          </p>
                          <p className="text-xs text-slate-600 leading-relaxed">
                            {notice.reassuranceText}
                          </p>
                          <div className="pt-1">
                            <button
                              type="button"
                              onClick={onBrowseMenu}
                              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#087F5B] hover:text-[#06674A] cursor-pointer"
                            >
                              Browse Available Menu →
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })()
                ) : (
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-4">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Order Status Timeline
                      </h3>
                      {showEtaBlock && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                          <Clock className="w-3 h-3 text-[#087F5B]" aria-hidden="true" />
                          Est. {selectedOrder.estimatedPrepMinutes} min
                        </span>
                      )}
                    </div>

                    <ol
                      className="space-y-0"
                      aria-label={`Order ${formatOrderDisplayId(selectedOrder)} progress`}
                    >
                      {CUSTOMER_PROGRESS_STAGES.map((stage, idx) => {
                        const isReached = idx <= presentation.stepIndex;
                        const isCompleted =
                          idx < presentation.stepIndex ||
                          (isFinalCompletedStage && idx === presentation.stepIndex);
                        const isCurrent =
                          idx === presentation.stepIndex && !isFinalCompletedStage;
                        const isLast = idx === CUSTOMER_PROGRESS_STAGES.length - 1;
                        const connectorFilled = idx < presentation.stepIndex;
                        const realStageTime = isReached
                          ? formatTrackingTime(stageTimestamps[stage.backendStatus])
                          : null;

                        return (
                          <li
                            key={stage.backendStatus}
                            aria-current={isCurrent ? 'step' : undefined}
                            className="flex items-stretch gap-3.5"
                          >
                            {/* Clean Amazon-style vertical rail */}
                            <div className="flex flex-col items-center shrink-0 w-5">
                              <span
                                className={`mt-0.5 w-5 h-5 rounded-full flex items-center justify-center transition-colors duration-300 ${
                                  isCompleted
                                    ? 'bg-[#087F5B] text-white'
                                    : isCurrent
                                      ? 'bg-white border-[3px] border-[#087F5B] ring-2 ring-emerald-100'
                                      : 'bg-white border-2 border-slate-300'
                                }`}
                              >
                                {isCompleted ? (
                                  <Check className="w-3 h-3 stroke-[3]" aria-hidden="true" />
                                ) : isCurrent ? (
                                  <span
                                    aria-hidden="true"
                                    className={`w-1.5 h-1.5 rounded-full bg-[#087F5B] ${
                                      reducedMotion ? '' : 'animate-pulse'
                                    }`}
                                  />
                                ) : null}
                              </span>

                              {!isLast && (
                                <span
                                  aria-hidden="true"
                                  className={`w-[2px] flex-1 min-h-[24px] my-1 transition-colors duration-300 ${
                                    connectorFilled ? 'bg-[#087F5B]' : 'bg-slate-200'
                                  }`}
                                />
                              )}
                            </div>

                            {/* Stage Label & Real Timestamp */}
                            <div
                              className={`flex-1 min-w-0 flex items-start justify-between gap-2 ${
                                isLast ? 'pb-0' : 'pb-4'
                              }`}
                            >
                              <div className="min-w-0">
                                <p
                                  className={`text-[13.5px] font-semibold leading-snug ${
                                    isCurrent
                                      ? 'text-[#087F5B]'
                                      : isCompleted
                                        ? 'text-[#172B4D]'
                                        : 'text-slate-400'
                                  }`}
                                >
                                  {stage.label}
                                </p>
                                <p
                                  className={`text-xs leading-snug mt-0.5 ${
                                    isReached ? 'text-slate-500' : 'text-slate-400'
                                  }`}
                                >
                                  {stage.description}
                                </p>
                              </div>

                              {realStageTime ? (
                                <span className="text-[11px] font-mono text-slate-500 tabular-nums shrink-0 pt-0.5">
                                  {realStageTime}
                                </span>
                              ) : isCurrent ? (
                                <span className="text-[10px] font-bold uppercase tracking-wider text-[#087F5B] shrink-0 pt-1">
                                  Live
                                </span>
                              ) : null}
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                )}

                {selectedOrder.notes && (
                  <div className="mt-4 rounded-lg bg-amber-50/70 border border-amber-200 px-3 py-2 text-xs text-amber-900">
                    <span className="font-semibold">Kitchen Note:</span> {selectedOrder.notes}
                  </div>
                )}
              </div>

              {/* 4. Swiggy / Amazon Style Itemized Bill & Receipt */}
              <div className="px-4 py-4 sm:px-5 sm:py-5 space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <Receipt className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                      Bill Summary ({totalItemCount} {totalItemCount === 1 ? 'item' : 'items'})
                    </h3>
                  </div>

                  <div className="inline-flex items-center gap-1.5 text-[11.5px] text-slate-600">
                    {selectedOrder.orderPaymentMethod === 'Pay at Restaurant' ? (
                      <Store className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                    ) : (
                      <CreditCard className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                    )}
                    <span className="font-medium text-slate-700">
                      {selectedOrder.orderPaymentMethod ?? 'Pay at Restaurant'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <StatusLabel status={selectedOrder.paymentStatus} />
                  </div>
                </div>

                <ul className="divide-y divide-slate-100">
                  {selectedOrder.items.map((oi) => (
                    <li
                      key={oi.id}
                      className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0 text-[13px]"
                    >
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <span className="mt-1 shrink-0">
                          <VegIndicator isVeg={oi.isVeg} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[#172B4D] font-medium leading-snug break-words">
                            <span className="font-mono font-bold text-[#172B4D] mr-1.5">
                              {oi.quantity}×
                            </span>
                            {oi.name}
                          </p>
                          {oi.selectedCustomizations.length > 0 && (
                            <p className="text-[11.5px] text-slate-500 mt-0.5 break-words">
                              {oi.selectedCustomizations.map((c) => c.choiceLabel).join(' · ')}
                            </p>
                          )}
                          {oi.specialInstructions && (
                            <p className="text-[11.5px] text-amber-800 mt-0.5 break-words">
                              Note: {oi.specialInstructions}
                            </p>
                          )}
                        </div>
                      </div>

                      <span className="font-mono font-semibold text-[#172B4D] tabular-nums shrink-0">
                        {formatCurrency(oi.unitPrice * oi.quantity, currencySymbol)}
                      </span>
                    </li>
                  ))}
                </ul>

                {/* Receipt Totals */}
                <div className="pt-3 border-t border-dashed border-slate-300 space-y-1.5 text-xs">
                  <div className="flex justify-between text-slate-600">
                    <span>Item Subtotal</span>
                    <span className="font-mono font-medium text-slate-800 tabular-nums">
                      {formatCurrency(selectedOrder.subtotal, currencySymbol)}
                    </span>
                  </div>
                  {(selectedOrder.discountAmount ?? 0) > 0 && (
                    <div className="flex justify-between text-[#087F5B]">
                      <span>Discount</span>
                      <span className="font-mono font-medium tabular-nums">
                        -{formatCurrency(selectedOrder.discountAmount ?? 0, currencySymbol)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-600">
                    <span>
                      {restaurant.settings.taxLabel} ({selectedOrder.taxRatePercent}%)
                    </span>
                    <span className="font-mono font-medium text-slate-800 tabular-nums">
                      {formatCurrency(selectedOrder.taxAmount, currencySymbol)}
                    </span>
                  </div>
                  <div className="flex justify-between items-baseline font-bold text-[#172B4D] pt-2.5 mt-2 border-t border-slate-200 text-sm">
                    <span>
                      {selectedOrder.paymentStatus === 'Paid' ? 'Total Paid' : 'Grand Total'}
                    </span>
                    <span className="font-mono text-base text-[#172B4D] tabular-nums">
                      {formatCurrency(selectedOrder.totalAmount, currencySymbol)}
                    </span>
                  </div>

                  {(selectedOrder.paymentStatus === 'Partially Paid' ||
                    (selectedOrder.refundedAmount ?? 0) > 0) && (
                    <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                      {(selectedOrder.paidAmount ?? 0) > 0 && (
                        <span>
                          Paid:{' '}
                          <strong className="font-mono text-slate-800">
                            {formatCurrency(selectedOrder.paidAmount ?? 0, currencySymbol)}
                          </strong>
                        </span>
                      )}
                      {(selectedOrder.remainingBalance ?? 0) > 0 && (
                        <span>
                          Remaining:{' '}
                          <strong className="font-mono text-amber-800">
                            {formatCurrency(selectedOrder.remainingBalance ?? 0, currencySymbol)}
                          </strong>
                        </span>
                      )}
                      {(selectedOrder.refundedAmount ?? 0) > 0 && (
                        <span>
                          Refunded:{' '}
                          <strong className="font-mono text-red-700">
                            {formatCurrency(selectedOrder.refundedAmount ?? 0, currencySymbol)}
                          </strong>
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </article>
          );
        })()}
    </div>
  );
};
