import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { DotLottieReact } from '@lottiefiles/dotlottie-react';
import {
  CircleHelp,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Plus,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useNotification } from '../../components/common/NotificationProvider';
import { formatOrderDisplayId, scopeOrdersByRestaurant } from '../../domain/serveqrLogic';
import type { Order, OrderStatus, Restaurant } from '../../domain/types';
import { useServeQR } from '../../store/ServeQRStore';
import { useKdsVoiceControl } from '../../hooks/useKdsVoiceControl';
import { FoodImage } from '../../components/FoodImage';
import { VegIndicator } from '../../components/StatusText';
import { CancelOrderModal } from '../../components/orders/CancelOrderModal';
import { useOrderActionGuard } from '../../hooks/useOrderActionGuard';
import { playOrderUpdateChime, unlockOrderAudioContext } from '../../services/orderNotificationSound';

interface KitchenDisplayViewProps {
  restaurant: Restaurant;
}

interface KdsColumn {
  status: OrderStatus;
  title: string;
  actionLabel: string;
  nextStatus: OrderStatus;
  borderAccent: string;
  headerBg: string;
  headerText: string;
  badgeBg: string;
  dotColor: string;
  primaryBtn: string;
}

const KDS_COLUMNS: KdsColumn[] = [
  {
    status: 'Pending',
    title: 'New Orders',
    actionLabel: 'Accept Order',
    nextStatus: 'Accepted',
    borderAccent: 'border-t-amber-500',
    headerBg: 'bg-amber-50/70',
    headerText: 'text-amber-900',
    badgeBg: 'bg-amber-500 text-white',
    dotColor: 'bg-amber-500',
    primaryBtn: 'bg-amber-700 hover:bg-amber-800 active:bg-amber-900 text-white',
  },
  {
    status: 'Accepted',
    title: 'Accepted',
    actionLabel: 'Start Preparing',
    nextStatus: 'Preparing',
    borderAccent: 'border-t-blue-600',
    headerBg: 'bg-blue-50/70',
    headerText: 'text-blue-900',
    badgeBg: 'bg-blue-600 text-white',
    dotColor: 'bg-blue-600',
    primaryBtn: 'bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white',
  },
  {
    status: 'Preparing',
    title: 'Preparing',
    actionLabel: 'Mark Ready',
    nextStatus: 'Ready',
    borderAccent: 'border-t-purple-600',
    headerBg: 'bg-purple-50/70',
    headerText: 'text-purple-900',
    badgeBg: 'bg-purple-600 text-white',
    dotColor: 'bg-purple-600',
    primaryBtn: 'bg-purple-600 hover:bg-purple-700 active:bg-purple-800 text-white',
  },
  {
    status: 'Ready',
    title: 'Ready',
    actionLabel: 'Mark Served',
    nextStatus: 'Served',
    borderAccent: 'border-t-[#087F5B]',
    headerBg: 'bg-emerald-50/70',
    headerText: 'text-[#065F46]',
    badgeBg: 'bg-[#087F5B] text-white',
    dotColor: 'bg-[#087F5B]',
    primaryBtn: 'bg-[#087F5B] hover:bg-[#06674A] active:bg-[#05513A] text-white',
  },
];

export const KitchenDisplayView: React.FC<KitchenDisplayViewProps> = ({ restaurant }) => {
  const {
    state,
    updateOrderStatus,
    activeQueueTruncated,
  } = useServeQR();
  const { run: transitionOrder, pendingIds } = useOrderActionGuard(updateOrderStatus);
  const [kitchenSoundEnabled, setKitchenSoundEnabled] = useState(false);
  const soundBaseline = useRef<{ restaurantId: string; seen: Set<string>; latestCreatedAt: string } | null>(null);
  const [sampleOrders, setSampleOrders] = useState<Order[]>([]);
  const [sampleSeq, setSampleSeq] = useState(1);
  const [mobileTab, setMobileTab] = useState<OrderStatus>('Pending');
  const [rejectTargetOrder, setRejectTargetOrder] = useState<Order | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isVoiceHelpOpen, setIsVoiceHelpOpen] = useState(false);
  const kdsContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (kdsContainerRef.current?.requestFullscreen) {
        await kdsContainerRef.current.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen API restrictions in unsupported browsers/iframes
    }
  };

  const menuImageById = useMemo(
    () =>
      new Map(
        state.menuItems
          .filter((m) => m.restaurantId === restaurant.id)
          .map((m) => [m.id, m.imageUrl])
      ),
    [state.menuItems, restaurant.id]
  );

  const liveOrders = scopeOrdersByRestaurant(state.orders, restaurant.id);
  const orders = useMemo(() => [...liveOrders, ...sampleOrders], [liveOrders, sampleOrders]);

  const toggleKitchenSound = () => {
    if (kitchenSoundEnabled) {
      soundBaseline.current = null;
      setKitchenSoundEnabled(false);
      return;
    }
    // Browsers require a user gesture before they allow audio playback.
    unlockOrderAudioContext();
    soundBaseline.current = {
      restaurantId: restaurant.id,
      seen: new Set(liveOrders.map((order) => order.id)),
      latestCreatedAt: liveOrders.reduce((latest, order) => order.createdAt > latest ? order.createdAt : latest, ''),
    };
    setKitchenSoundEnabled(true);
  };

  useEffect(() => {
    if (!kitchenSoundEnabled) return;
    const scoped = scopeOrdersByRestaurant(state.orders, restaurant.id);
    if (!soundBaseline.current || soundBaseline.current.restaurantId !== restaurant.id) {
      soundBaseline.current = {
        restaurantId: restaurant.id,
        seen: new Set(scoped.map((order) => order.id)),
        latestCreatedAt: scoped.reduce((latest, order) => order.createdAt > latest ? order.createdAt : latest, ''),
      };
      return;
    }
    const baseline = soundBaseline.current;
    const { seen } = baseline;
    const previousLatest = baseline.latestCreatedAt;
    for (const order of scoped) {
      if (order.createdAt > baseline.latestCreatedAt) baseline.latestCreatedAt = order.createdAt;
      if (seen.has(order.id)) continue;
      seen.add(order.id);
      if (order.createdAt >= previousLatest && (order.status === 'Pending' || order.status === 'Accepted')) {
        void playOrderUpdateChime({ eventKey: `kitchen:${restaurant.id}:${order.id}`, muted: false });
      }
    }
    // Keep the session memory bounded while the sound service also deduplicates recent events.
    while (seen.size > 2000) {
      const oldest = seen.values().next().value;
      if (oldest === undefined) break;
      seen.delete(oldest);
    }
  }, [kitchenSoundEnabled, restaurant.id, state.orders]);

  const handleKdsStatusUpdate = (
    orderId: string,
    nextStatus: OrderStatus,
    reason?: string,
    options?: { rejectPending?: boolean; waitForServer?: boolean }
  ) => {
    if (sampleOrders.some((s) => s.id === orderId)) {
      setSampleOrders((prev) =>
        prev.map((o) =>
          o.id === orderId
            ? { ...o, status: nextStatus, cancellationReason: reason ?? o.cancellationReason, updatedAt: new Date().toISOString() }
            : o
        )
      );
      return Promise.resolve({ success: true as const });
    }
    return transitionOrder(orderId, nextStatus, reason, options);
  };
  const activeKitchenCount = orders.filter((o) =>
    ['Pending', 'Accepted', 'Preparing', 'Ready'].includes(o.status)
  ).length;

  const handleAddSampleOrder = () => {
    const restaurantTables = state.tables.filter((t) => t.restaurantId === restaurant.id);
    const restaurantMenu = state.menuItems.filter((m) => m.restaurantId === restaurant.id);
    const targetTable = restaurantTables[(sampleSeq - 1) % Math.max(1, restaurantTables.length)];
    const targetItem = restaurantMenu[(sampleSeq - 1) % Math.max(1, restaurantMenu.length)];
    const branchId = targetTable?.branchId || restaurant.branches[0]?.id || 'BR-1';
    const nowIso = new Date().toISOString();
    const price = targetItem?.price ?? 220;

    const sampleOrder: Order = {
      id: `sample-kds-${Date.now()}-${sampleSeq}`,
      orderNumber: `Order ${sampleSeq}`,
      restaurantId: restaurant.id,
      branchId,
      tableId: targetTable?.id || 'TBL-SAMPLE',
      tableNumber: targetTable?.tableNumber || 'T01',
      customerSessionId: 'kds-sample',
      customerName: 'KDS Test Guest',
      customerPhone: '9876543210',
      items: [
        {
          id: `sample-item-${sampleSeq}`,
          menuItemId: targetItem?.id || 'MENU-SAMPLE',
          name: targetItem?.name || 'Sample Paneer Tikka',
          basePrice: price,
          unitPrice: price,
          quantity: 1,
          selectedCustomizations: [],
          specialInstructions: '',
          isVeg: targetItem?.isVeg ?? true,
        },
      ],
      subtotal: price,
      taxRatePercent: 5,
      taxAmount: Math.round(price * 0.05 * 100) / 100,
      totalAmount: Math.round(price * 1.05 * 100) / 100,
      status: 'Pending',
      paymentStatus: 'Pending',
      estimatedPrepMinutes: targetItem?.prepTimeMinutes ?? 15,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    setSampleOrders((prev) => [...prev, sampleOrder]);
    if (kitchenSoundEnabled) {
      void playOrderUpdateChime({ eventKey: `kitchen:${restaurant.id}:${sampleOrder.id}`, muted: false });
    }
    setSampleSeq((s) => s + 1);
  };

  const {
    isSupported: isVoiceSupported,
    isStarting: isVoiceStarting,
    isListening: isVoiceListening,
    isVoiceActive,
    isProcessing: isVoiceProcessing,
    lastHeard: voiceLastHeard,
    language: voiceLanguage,
    setLanguage: setVoiceLanguage,
    toggleListening: toggleVoiceListening,
  } = useKdsVoiceControl({
    orders,
    getDisplayId: formatOrderDisplayId,
    onUpdateStatus: (orderId, nextStatus) =>
      handleKdsStatusUpdate(
        orderId,
        nextStatus,
        nextStatus === 'Cancelled'
          ? 'Rejected by kitchen staff via voice command'
          : undefined,
        {
          ...(nextStatus === 'Cancelled' ? { rejectPending: true } : {}),
          waitForServer: true,
        }
      ),
  });
  const isVoiceEnabled = isVoiceStarting || isVoiceListening;

  const { notify } = useNotification();

  useEffect(() => {
    if (!voiceLastHeard) return;
    if (voiceLastHeard.status !== 'success' && voiceLastHeard.status !== 'error') return;
    notify({
      type: voiceLastHeard.status === 'error' ? 'warning' : 'success',
      message: voiceLastHeard.text,
    });
  }, [notify, voiceLastHeard]);

  const activeMobileCol = KDS_COLUMNS.find((c) => c.status === mobileTab) ?? KDS_COLUMNS[0];
  const activeMobileOrders = orders
    .filter((o) => o.status === activeMobileCol.status)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  const renderTicketCard = (order: Order, col: KdsColumn) => {
    return (
      <article
        key={order.id}
        className="bg-white border border-slate-200 rounded-xl p-3 space-y-2.5 shadow-2xs"
      >
        {/* Ticket Header */}
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div className="min-w-0">
            <span className="font-mono text-base font-extrabold text-[#161412] tracking-tight">
              {formatOrderDisplayId(order)}
            </span>
            <p className="text-xs font-medium text-slate-500 truncate mt-0.5">
              {order.customerName || 'Table Guest'}
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-md bg-[#161412] text-white font-mono font-bold text-xs shrink-0">
            T-{order.tableNumber}
          </span>
        </div>

        {/* Ordered Items (Top Food Image Card Style) */}
        <ul className="space-y-2.5">
          {order.items.map((item) => (
            <li
              key={item.id}
              className="rounded-xl border border-slate-200/80 bg-slate-50/50 overflow-hidden"
            >
              <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100">
                <FoodImage
                  src={menuImageById.get(item.menuItemId)}
                  alt={item.name}
                  className="w-full h-full"
                />
              </div>
              <div className="p-2.5 space-y-1 bg-white">
                <div className="flex items-start justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-display font-bold text-sm text-[#161412] leading-snug min-w-0">
                    <VegIndicator isVeg={item.isVeg} />
                    <span className="break-words">{item.name}</span>
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 font-mono font-extrabold text-sm text-[#161412] tabular-nums shrink-0">
                    ×{item.quantity}
                  </span>
                </div>
                {item.selectedCustomizations.length > 0 && (
                  <p className="text-xs text-slate-600 leading-snug">
                    {item.selectedCustomizations.map((c) => c.choiceLabel).join(' · ')}
                  </p>
                )}
                {item.specialInstructions && (
                  <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded px-2 py-1 mt-1 font-medium break-words">
                    Note: {item.specialInstructions}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>

        {/* Touch Actions */}
        <div className="pt-2 border-t border-slate-100">
          <div
            className={`grid gap-2 ${col.status === 'Pending' ? 'grid-cols-2' : 'grid-cols-1'}`}
          >
            {col.status === 'Pending' && (
              <button
                type="button"
                disabled={pendingIds.has(order.id)}
                onClick={() => setRejectTargetOrder(order)}
                className="w-full min-h-[44px] px-3 py-2 text-xs font-semibold rounded-lg text-red-600 bg-white hover:bg-red-50 hover:text-red-800 border border-red-200 hover:border-red-600 cursor-pointer transition-colors"
              >
                Reject
              </button>
            )}
            <button
              type="button"
              disabled={pendingIds.has(order.id)}
              onClick={() => void handleKdsStatusUpdate(order.id, col.nextStatus)}
              className={`w-full min-h-[44px] px-3 py-2 text-xs font-bold rounded-lg cursor-pointer transition-colors active:scale-[0.98] ${col.primaryBtn}`}
            >
              {col.actionLabel}
            </button>
          </div>
        </div>
      </article>
    );
  };

  return (
    <div
      ref={kdsContainerRef}
      className={`space-y-3.5 ${
        isFullscreen
          ? 'bg-[#F7F9FC] p-4 h-screen h-[100dvh] flex flex-col overflow-hidden'
          : 'lg:h-[calc(100dvh-9.5rem)] lg:flex lg:flex-col'
      }`}
    >
      {/* Top-center voice recognition animation (appears only when voice is detected) */}
      <AnimatePresence>
        {isVoiceListening && isVoiceActive && (
          <motion.div
            key="kds-voice-island"
            initial={{ opacity: 0, y: -16, scale: 0.85 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -16, scale: 0.85 }}
            transition={{ type: 'spring', stiffness: 420, damping: 28 }}
            className="fixed top-2 left-1/2 -translate-x-1/2 z-50 pointer-events-none"
          >
            <DotLottieReact
              src="https://lottie.host/7165be94-f306-4035-a741-21c9379be810/aYkLfo84TP.lottie"
              loop
              autoplay
              className="w-24 h-24"
            />
          </motion.div>
        )}
      </AnimatePresence>

      {activeQueueTruncated && (
        <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          The kitchen queue is very large. Open Orders and load older orders to see additional tickets.
        </p>
      )}

      {/* Compact Workstation Header */}
      <div className="relative overflow-hidden bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 shrink-0">
        {isVoiceEnabled && (
          <div
            aria-hidden="true"
            className="absolute top-0 left-0 right-0 h-[3px] gemini-voice-bar"
          />
        )}
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-display text-base sm:text-lg font-bold text-[#161412] tracking-tight truncate">
                Kitchen Display
              </h2>
              <span className="text-xs text-slate-400 hidden sm:inline">·</span>
              <span className="text-xs font-medium text-slate-600 hidden sm:inline truncate">
                {restaurant.name}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-[#161412] text-white font-mono text-xs font-bold tabular-nums">
                {activeKitchenCount} Active
              </span>
            </div>
          </div>
        </div>

        <div className="w-full min-w-0 sm:w-auto">
          <div className="flex w-full min-w-0 flex-wrap items-center justify-start gap-2 sm:justify-end">
            <button
              type="button"
              onClick={toggleKitchenSound}
              aria-pressed={kitchenSoundEnabled}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#161412] transition-colors hover:bg-slate-50"
            >
              {kitchenSoundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              {kitchenSoundEnabled ? 'Order sound on' : 'Enable order sound'}
            </button>
            <button
              type="button"
              onClick={handleAddSampleOrder}
              title="Add a sample order to New Orders for KDS testing"
              className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#161412] transition-colors hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5 text-[#087F5B]" />
              <span>Sample</span>
            </button>
            {isVoiceSupported ? (
              <>
                <div className="inline-flex items-center overflow-hidden rounded-lg border border-slate-200 bg-white">
                  <button
                    type="button"
                    onClick={toggleVoiceListening}
                    title={
                      isVoiceEnabled
                        ? 'Stop voice commands'
                        : voiceLanguage === 'ta-IN'
                          ? 'Tamil voice commands (e.g., "ஆர்டர் 1037 ரெடி")'
                          : 'English voice commands (e.g., "Ready 1037")'
                    }
                    aria-label={
                      isVoiceEnabled ? 'Disable KDS voice commands' : 'Enable KDS voice commands'
                    }
                    className={`inline-flex min-h-10 w-[100px] shrink-0 items-center justify-center gap-1.5 px-2.5 py-1 text-xs font-semibold transition-colors ${
                      isVoiceEnabled || isVoiceProcessing
                        ? 'bg-[#087F5B] text-white'
                        : 'bg-white text-[#161412] hover:bg-slate-50'
                    }`}
                  >
                    {isVoiceProcessing ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Processing</span>
                      </>
                    ) : isVoiceStarting ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Starting</span>
                      </>
                    ) : isVoiceListening ? (
                      <>
                        <Mic className="h-3.5 w-3.5 animate-pulse" />
                        <span>Listening</span>
                      </>
                    ) : (
                      <>
                        <MicOff className="h-3.5 w-3.5 text-slate-500" />
                        <span>Voice</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setVoiceLanguage(voiceLanguage === 'en-IN' ? 'ta-IN' : 'en-IN')}
                    title="Switch voice recognition language (English / Tamil)"
                    aria-label="Switch voice language"
                    className="min-h-10 w-12 shrink-0 border-l border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-bold text-[#161412] transition-colors hover:bg-slate-100"
                  >
                    {voiceLanguage === 'ta-IN' ? 'தமிழ்' : 'EN'}
                  </button>
                </div>
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setIsVoiceHelpOpen((open) => !open)}
                    aria-label="Voice command help"
                    aria-expanded={isVoiceHelpOpen}
                    aria-controls="kds-voice-help"
                    title="Voice command examples"
                    className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-[#161412]"
                  >
                    <CircleHelp className="h-4 w-4" />
                  </button>
                  <AnimatePresence>
                    {isVoiceHelpOpen && (
                      <motion.div
                        id="kds-voice-help"
                        role="dialog"
                        aria-labelledby="kds-voice-help-title"
                        onKeyDown={(event) => {
                          if (event.key === 'Escape') setIsVoiceHelpOpen(false);
                        }}
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.15 }}
                        className="absolute right-0 top-full z-[70] mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white p-3.5 text-left shadow-lg"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <h3
                            id="kds-voice-help-title"
                            className="text-sm font-semibold text-[#161412]"
                          >
                            Voice commands
                          </h3>
                          <button
                            type="button"
                            onClick={() => setIsVoiceHelpOpen(false)}
                            aria-label="Close voice command help"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                        <ul className="mt-2 space-y-1.5 text-xs leading-5 text-slate-700">
                          <li>Accept order 1 · Order 1 accepted</li>
                          <li>Order 1 start preparing</li>
                          <li>Order 1 ready · Serve order 1</li>
                          <li>Reject order 1 · Accept table T01</li>
                          <li>Order 1 ah accept pannu</li>
                        </ul>
                        <p className="mt-2 border-t border-slate-100 pt-2 text-[11px] leading-4 text-slate-500">
                          Say the displayed number clearly. Tanglish accuracy depends on your
                          browser’s speech recognition.
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </>
            ) : (
              <span
                title="Voice commands need a browser with speech recognition support and a secure context (HTTPS or localhost)."
                className="inline-flex min-h-10 items-center px-2.5 text-xs font-medium text-slate-500"
              >
                Voice unavailable
              </span>
            )}
            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              aria-label={isFullscreen ? 'Exit fullscreen KDS' : 'Enter fullscreen KDS'}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#161412] transition-colors hover:bg-slate-50"
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Exit Fullscreen</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Fullscreen</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Tablet / Mobile 2x2 iOS Segmented Status Tabs (below lg: < 1024px) */}
      <div className="block lg:hidden space-y-3">
        <div
          role="tablist"
          aria-label="Filter kitchen queue by status"
          className="grid grid-cols-2 gap-1 p-1 bg-slate-200/75 rounded-2xl"
        >
          {KDS_COLUMNS.map((col) => {
            const count = orders.filter((o) => o.status === col.status).length;
            const isSelected = mobileTab === col.status;
            return (
              <button
                key={col.status}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setMobileTab(col.status)}
                className={`relative flex items-center justify-center gap-2 min-h-[42px] px-3 py-2 rounded-xl text-xs transition-colors cursor-pointer select-none ${isSelected
                    ? 'font-bold text-[#161412]'
                    : 'font-medium text-slate-600 hover:text-[#161412]'
                  }`}
              >
                {isSelected && (
                  <motion.span
                    layoutId="kds-mobile-tab-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 bg-white rounded-xl shadow-xs border border-slate-200/70"
                  />
                )}
                <span className="relative z-10 truncate">{col.title}</span>
                <span
                  className={`relative z-10 font-mono text-[11px] font-bold tabular-nums px-1.5 py-0.5 rounded-full ${count > 0
                      ? 'bg-slate-200/90 text-[#161412]'
                      : isSelected
                        ? 'text-slate-500'
                        : 'text-slate-400'
                    }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={mobileTab}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-3"
          >
            {activeMobileOrders.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl py-8 px-4 text-center">
                <p className="text-sm font-semibold text-slate-700">
                  No tickets in {activeMobileCol.title}
                </p>
                <p className="text-xs text-slate-400 mt-0.5">
                  Incoming orders appear here automatically.
                </p>
              </div>
            ) : (
              activeMobileOrders.map((order) => renderTicketCard(order, activeMobileCol))
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Desktop / Kitchen Monitor 4-Column Workstation (lg+) */}
      <div className="hidden lg:grid grid-cols-2 xl:grid-cols-4 gap-3.5 items-start lg:flex-1 lg:min-h-0 lg:pt-1.5">
        {KDS_COLUMNS.map((col) => {
          const colOrders: Order[] = orders
            .filter((o) => o.status === col.status)
            .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

          return (
            <section
              key={col.status}
              aria-label={col.title}
              className="bg-slate-100/90 border border-slate-200 rounded-xl overflow-hidden flex flex-col lg:max-h-full"
            >
              <div
                className={`px-3.5 py-2.5 border-b border-slate-200 flex items-center justify-between shrink-0 ${col.headerBg}`}
              >
                <div className="flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full ${col.dotColor}`} />
                  <h3 className={`font-display text-sm font-bold ${col.headerText}`}>
                    {col.title}
                  </h3>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-md font-mono text-xs font-bold tabular-nums ${col.badgeBg}`}
                >
                  {colOrders.length}
                </span>
              </div>

              {colOrders.length === 0 ? (
                <div className="py-6 px-3 text-center">
                  <p className="text-xs text-slate-500">No {col.title.toLowerCase()}</p>
                </div>
              ) : (
                <div className="p-2.5 space-y-2.5 overflow-y-auto overscroll-contain flex-1 qr-scrollbar">
                  {colOrders.map((order) => renderTicketCard(order, col))}
                </div>
              )}
            </section>
          );
        })}
      </div>

      <CancelOrderModal
        order={rejectTargetOrder}
        actionType="reject"
        onClose={() => setRejectTargetOrder(null)}
        onConfirm={(order, reason) =>
          handleKdsStatusUpdate(order.id, 'Cancelled', reason, { rejectPending: true })
        }
      />
    </div>
  );
};
