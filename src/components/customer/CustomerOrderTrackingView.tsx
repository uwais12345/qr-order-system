import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  CreditCard,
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
  type CustomerStatusTone,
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

function getBannerSurfaceClasses(tone: CustomerStatusTone): string {
  switch (tone) {
    case 'emerald':
      return 'bg-emerald-50/75 border-emerald-200/80 text-[#087F5B]';
    case 'navy':
      return 'bg-slate-50 border-slate-200 text-[#172B4D]';
    case 'amber':
      return 'bg-amber-50/75 border-amber-200/80 text-amber-900';
    case 'rose':
      return 'bg-red-50/75 border-red-200/80 text-red-900';
    case 'slate':
    default:
      return 'bg-slate-50 border-slate-200 text-slate-800';
  }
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
      <div className="space-y-4 max-w-2xl mx-auto">
        <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 pb-3.5 border-b border-slate-100">
            <div className="min-w-0">
              <h1 className="font-display text-lg font-bold text-[#172B4D]">My Orders</h1>
              <p className="text-xs text-slate-500 truncate">
                {restaurant.name} · Table {tableNumber}
              </p>
            </div>
            <button
              type="button"
              onClick={onBrowseMenu}
              className="text-xs font-semibold text-[#087F5B] hover:text-[#06674A] cursor-pointer whitespace-nowrap"
            >
              + Order more
            </button>
          </div>

          {ordersError ? (
            <div className="flex flex-col items-center justify-center py-10 px-4 text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-red-50 border border-red-100 flex items-center justify-center text-red-600">
                <AlertCircle className="w-7 h-7" aria-hidden="true" />
              </div>
              <div className="space-y-1 max-w-[280px]">
                <p className="font-display text-base font-bold text-[#172B4D]">
                  Could not load your orders
                </p>
                <p className="text-xs text-slate-500 leading-relaxed">{ordersError}</p>
              </div>
              {onRetryLoadOrders && (
                <button
                  type="button"
                  onClick={onRetryLoadOrders}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#087F5B] hover:bg-[#06674A] text-white text-xs font-semibold rounded-full shadow-xs cursor-pointer transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Retry
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-12 px-4 text-center space-y-5">
              <div className="relative">
                <div className="w-20 h-20 rounded-[22px] bg-gradient-to-br from-slate-100 to-slate-200/80 flex items-center justify-center shadow-inner">
                  <ClipboardList className="w-9 h-9 text-slate-400" aria-hidden="true" />
                </div>
                <div className="absolute -top-1.5 -right-1.5 w-6 h-6 rounded-full bg-[#087F5B] flex items-center justify-center shadow-md">
                  <Clock className="w-3 h-3 text-white" aria-hidden="true" />
                </div>
              </div>
              <div className="space-y-1.5 max-w-[240px]">
                <p className="font-display text-[17px] font-bold text-[#172B4D] leading-snug">
                  No orders yet
                </p>
                <p className="text-[13px] text-slate-500 leading-relaxed">
                  Browse the menu to place your first order and track it live from kitchen to table.
                </p>
              </div>
              <motion.button
                type="button"
                onClick={onBrowseMenu}
                whileHover={reducedMotion ? undefined : { scale: 1.03 }}
                whileTap={reducedMotion ? undefined : { scale: 0.97 }}
                transition={{ duration: 0.14 }}
                className="inline-flex items-center gap-2 px-6 py-3 bg-[#087F5B] hover:bg-[#06674A] text-white text-[14px] font-semibold rounded-full shadow-md cursor-pointer transition-colors"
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
    <div className="space-y-4 max-w-2xl mx-auto">
      {confirmedOrder && (
        <>
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, y: -10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{
              duration: reducedMotion ? 0 : 0.28,
              ease: [0.16, 1, 0.3, 1],
            }}
            className="bg-gradient-to-r from-emerald-50 to-teal-50 border border-emerald-200/80 rounded-2xl p-4 flex items-start gap-3 shadow-sm"
          >
            <div className="w-8 h-8 rounded-full bg-[#087F5B] flex items-center justify-center shrink-0 mt-0.5 shadow-sm">
              <CheckCircle2 className="w-4 h-4 text-white" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-bold text-[#172B4D]">
                {confirmedOrder.paymentStatus === 'Paid'
                  ? 'Payment Confirmed & Order Placed!'
                  : 'Order Successfully Placed!'}
              </h2>
              <p className="text-xs text-slate-600 mt-1 font-mono break-words">
                Order <strong>{formatOrderDisplayId(confirmedOrder)}</strong> · Table{' '}
                {confirmedOrder.tableNumber} ·{' '}
                {confirmedOrder.orderPaymentMethod ?? 'Online Payment'} (
                {confirmedOrder.paymentStatus})
              </p>
              {confirmedOrder.onlinePaymentRef && (
                <p className="text-[11px] text-[#087F5B] font-mono mt-0.5 break-all">
                  Payment Ref: {confirmedOrder.onlinePaymentRef}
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

      {/* Header & Live Controls */}
      <div className="flex flex-wrap items-end justify-between gap-2.5 pt-1 pb-0.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="font-display text-[21px] sm:text-[22px] font-bold text-[#172B4D] leading-tight tracking-tight">
              My Orders
            </h1>
            {backendMode && (
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                  socketConnected
                    ? 'bg-emerald-50 text-[#087F5B] border-emerald-200/80'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                {socketConnected ? (
                  <>
                    <span className="relative flex h-2 w-2" aria-hidden="true">
                      <span
                        className={`${
                          reducedMotion ? '' : 'animate-ping '
                        }absolute inline-flex h-full w-full rounded-full bg-[#087F5B] opacity-60`}
                      />
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-[#087F5B]" />
                    </span>
                    <Wifi className="w-3 h-3" aria-hidden="true" />
                    Live
                  </>
                ) : (
                  <>
                    <WifiOff className="w-3 h-3" aria-hidden="true" />
                    Syncing
                  </>
                )}
              </span>
            )}
          </div>
          <p className="text-[12.5px] sm:text-[13px] text-slate-500 mt-0.5 leading-snug">
            Table {tableNumber} · {orders.length}{' '}
            {orders.length === 1 ? 'order' : 'orders'}
            {activeOrdersCount > 0 ? ` · ${activeOrdersCount} active` : ''}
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
            className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 rounded-full border text-xs font-semibold transition-colors cursor-pointer ${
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
            <span className="hidden sm:inline">{soundMuted ? 'Muted' : 'Sound On'}</span>
          </button>

          <button
            type="button"
            onClick={onBrowseMenu}
            className="min-h-[34px] px-3 rounded-full bg-[#087F5B]/10 hover:bg-[#087F5B]/15 text-xs font-semibold text-[#087F5B] cursor-pointer transition-colors whitespace-nowrap"
          >
            + Order more
          </button>
        </div>
      </div>

      {/* Multi-Order Selector Strip (preserves order independence across multiple orders) */}
      {orders.length > 1 && (
        <div
          role="tablist"
          aria-label="Select order to track"
          className="scroll-x-snap pb-1 max-w-full"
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
                className={`min-h-[46px] px-3.5 py-2 rounded-2xl border text-left transition-all cursor-pointer flex items-center gap-2.5 shrink-0 ${
                  isSelected
                    ? 'bg-[#172B4D] text-white border-[#172B4D] shadow-[0_8px_20px_-8px_rgba(23,43,77,0.5)]'
                    : 'bg-white text-[#172B4D] border-slate-200 hover:bg-slate-50'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    pres.tone === 'emerald'
                      ? 'bg-emerald-400'
                      : pres.tone === 'rose'
                        ? 'bg-red-400'
                        : pres.tone === 'navy'
                          ? isSelected
                            ? 'bg-sky-300'
                            : 'bg-[#172B4D]'
                          : 'bg-amber-400'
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
                    className={`text-[11px] font-medium mt-0.5 leading-tight ${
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

      {/* Selected Order Live Tracking Detail Card */}
      {selectedOrder && (() => {
        const presentation = getCustomerOrderStatusPresentation(selectedOrder);
        const stageTimestamps = getOrderStageTimestamps(selectedOrder);
        const placedAtFormatted = formatOrderPlacedDateTime(selectedOrder.createdAt);
        const isFinalCompletedStage =
          presentation.stepIndex === CUSTOMER_PROGRESS_STAGES.length - 1;
        const avatarRestaurant = {
          name: selectedOrder.restaurantName || restaurant.name,
          logoText: restaurant.logoText,
          logoColor: restaurant.logoColor,
          logoImageUrl: selectedOrder.restaurantLogoUrl ?? restaurant.logoImageUrl,
        };

        return (
          <article
            aria-label={`Tracking details for ${formatOrderDisplayId(selectedOrder)}`}
            className="bg-white border border-slate-200/90 rounded-[22px] p-4 sm:p-5 space-y-5 shadow-[0_6px_24px_-12px_rgba(15,23,42,0.1)]"
          >
            {/* Card Header: Brand + Order Metadata + Live Status */}
            <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100">
              <div className="flex items-start gap-3 min-w-0 flex-1">
                <RestaurantBrandAvatar
                  restaurant={avatarRestaurant}
                  size="md"
                  className="rounded-xl ring-1 ring-black/[0.06] shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="font-mono text-[15px] sm:text-base font-bold text-[#172B4D]">
                      {formatOrderDisplayId(selectedOrder)}
                    </h2>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-100 text-[11px] font-semibold text-slate-600">
                      {getOrderTypeLabel(selectedOrder)}
                    </span>
                  </div>
                  <p className="text-xs font-medium text-slate-600 mt-0.5 truncate">
                    {selectedOrder.restaurantName || restaurant.name}
                    {selectedOrder.customerName ? ` · ${selectedOrder.customerName}` : ''}
                  </p>
                  {placedAtFormatted && (
                    <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                      Placed {placedAtFormatted}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-col items-end gap-1.5 shrink-0">
                <StatusLabel status={selectedOrder.status} badge />
                {!presentation.isTerminal &&
                  !presentation.isAwaitingPayment &&
                  selectedOrder.estimatedPrepMinutes > 0 && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-slate-600 bg-slate-50 border border-slate-200/80 px-2 py-0.5 rounded-full">
                      <Clock className="w-3 h-3 text-[#087F5B]" aria-hidden="true" />
                      Est. {selectedOrder.estimatedPrepMinutes} min
                    </span>
                  )}
              </div>
            </div>

            {/* Highlighted Current Status Heading */}
            <div
              className={`rounded-2xl border px-3.5 py-3 flex items-start gap-3 ${getBannerSurfaceClasses(
                presentation.tone
              )}`}
            >
              <div className="min-w-0 flex-1">
                <p className="font-display text-sm font-bold leading-snug">
                  {presentation.headline}
                </p>
                <p className="text-xs opacity-90 mt-0.5 leading-relaxed">
                  {presentation.description}
                </p>
              </div>
            </div>

            {/* Progress Tracker OR Terminal / Awaiting Payment Panel */}
            {presentation.isAwaitingPayment ? (
              <div
                className={`rounded-2xl border p-4 space-y-3 ${
                  presentation.isFailedPayment
                    ? 'border-red-200 bg-red-50/75'
                    : 'border-amber-200 bg-amber-50/75'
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
                    className="text-xs font-medium text-red-700 bg-white border border-red-200 rounded-xl px-3 py-2"
                  >
                    {retryPaymentError.message}
                  </p>
                )}
                {backendMode && (
                  <button
                    type="button"
                    disabled={retryingOrderId === selectedOrder.id}
                    onClick={() => onRetryOnlinePayment(selectedOrder)}
                    className="w-full sm:w-auto inline-flex items-center justify-center min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] rounded-xl cursor-pointer disabled:opacity-50 transition-colors"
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
                  <div className="rounded-2xl border border-red-200/80 bg-red-50/70 p-4 space-y-2.5">
                    <div className="flex items-start gap-2.5">
                      <XCircle
                        className="w-4 h-4 text-red-700 shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <p className="text-xs font-bold uppercase tracking-wide text-red-700">
                            {presentation.backendStatus === 'REJECTED'
                              ? 'Order Declined'
                              : notice.headline}
                          </p>
                          {terminalTime && (
                            <span className="text-[11px] font-mono text-red-600/80 tabular-nums">
                              {terminalTime}
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-semibold text-[#172B4D] mt-1">
                          {notice.reasonText}
                        </p>
                      </div>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed pl-6.5">
                      {notice.reassuranceText}
                    </p>
                    <div className="pt-1 pl-6.5">
                      <button
                        type="button"
                        onClick={onBrowseMenu}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#087F5B] hover:text-[#06674A] cursor-pointer"
                      >
                        Browse Available Menu →
                      </button>
                    </div>
                  </div>
                );
              })()
            ) : (
              <ol
                className="relative space-y-0"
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
                      className="relative flex items-start gap-3 pb-4 last:pb-0"
                    >
                      {/* Vertical Stepper Rail & Marker */}
                      <div className="flex flex-col items-center shrink-0 self-stretch">
                        <span
                          className={`relative z-10 w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition-colors duration-300 ${
                            isCompleted
                              ? 'bg-[#087F5B] text-white shadow-xs'
                              : isCurrent
                                ? 'bg-[#087F5B] text-white ring-4 ring-emerald-100 shadow-xs'
                                : 'bg-slate-100 text-slate-400 border border-slate-200'
                          }`}
                        >
                          {isCompleted ? (
                            <Check className="w-3.5 h-3.5 stroke-[2.7]" aria-hidden="true" />
                          ) : isCurrent ? (
                            <span
                              aria-hidden="true"
                              className={`w-2.5 h-2.5 rounded-full bg-white ${
                                reducedMotion ? '' : 'animate-pulse'
                              }`}
                            />
                          ) : (
                            <span className="text-[11px] tabular-nums">{idx + 1}</span>
                          )}
                        </span>

                        {!isLast && (
                          <span
                            aria-hidden="true"
                            className={`w-0.5 flex-1 min-h-[18px] mt-1 rounded-full transition-colors duration-300 ${
                              connectorFilled ? 'bg-[#087F5B]' : 'bg-slate-200'
                            }`}
                          />
                        )}
                      </div>

                      {/* Stage Copy & Optional Real Timestamp */}
                      <div className="flex-1 min-w-0 pt-0.5 flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p
                            className={`text-sm font-semibold leading-snug ${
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
                            className={`text-xs leading-relaxed mt-0.5 ${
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
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-[#087F5B] bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded-full shrink-0 mt-0.5">
                            Now
                          </span>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}

            {/* Order Notes */}
            {selectedOrder.notes && (
              <div className="rounded-xl bg-amber-50/60 border border-amber-200/70 px-3 py-2 text-xs text-amber-900">
                <span className="font-semibold">Order Note:</span> {selectedOrder.notes}
              </div>
            )}

            {/* Itemized Summary + Payment & Total Breakdown */}
            <div className="pt-4 border-t border-slate-100 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Order Items ({selectedOrder.items.reduce((s, i) => s + i.quantity, 0)})
                </h3>
                <div className="flex items-center gap-1.5 text-[11px] text-slate-500 flex-wrap justify-end">
                  {selectedOrder.orderPaymentMethod === 'Pay at Restaurant' ? (
                    <Store className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  ) : (
                    <CreditCard className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  )}
                  <span className="font-medium text-slate-700">
                    {selectedOrder.orderPaymentMethod ?? 'Pay at Restaurant'}
                  </span>
                  <span>·</span>
                  <StatusLabel status={selectedOrder.paymentStatus} />
                </div>
              </div>

              <ul className="space-y-2.5">
                {selectedOrder.items.map((oi) => (
                  <li
                    key={oi.id}
                    className="flex items-start justify-between gap-3 text-xs sm:text-[13px]"
                  >
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <span className="mt-1 shrink-0">
                        <VegIndicator isVeg={oi.isVeg} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-slate-800 font-medium leading-snug break-words">
                          <span className="font-mono font-bold text-[#172B4D] mr-1.5">
                            {oi.quantity}×
                          </span>
                          {oi.name}
                        </p>
                        {oi.selectedCustomizations.length > 0 && (
                          <p className="text-[11px] text-slate-500 mt-0.5 break-words">
                            {oi.selectedCustomizations.map((c) => c.choiceLabel).join(' · ')}
                          </p>
                        )}
                        {oi.specialInstructions && (
                          <p className="text-[11px] text-amber-800 mt-0.5 break-words">
                            Note: {oi.specialInstructions}
                          </p>
                        )}
                      </div>
                    </div>

                    <span className="font-mono font-semibold text-slate-800 tabular-nums shrink-0">
                      {formatCurrency(oi.unitPrice * oi.quantity, currencySymbol)}
                    </span>
                  </li>
                ))}
              </ul>

              {/* Financials */}
              <div className="bg-slate-50/90 border border-slate-200/70 rounded-2xl p-3.5 space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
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
                <div className="flex justify-between font-bold text-[#172B4D] pt-2 border-t border-slate-200/80 text-sm">
                  <span>Total Amount</span>
                  <span className="font-mono text-[#087F5B] tabular-nums">
                    {formatCurrency(selectedOrder.totalAmount, currencySymbol)}
                  </span>
                </div>

                {(selectedOrder.paymentStatus === 'Partially Paid' ||
                  (selectedOrder.refundedAmount ?? 0) > 0) && (
                  <div className="pt-1.5 border-t border-slate-200/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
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
