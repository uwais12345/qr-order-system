import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Clock,
  CreditCard,
  Grid2x2,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Store,
  Trash2,
  UtensilsCrossed,
  RefreshCw,
} from 'lucide-react';
import {
  calculateCartItemUnitPrice,
  calculateOrderTotals,
  findCartItemMissingRequiredCustomizations,
  formatCurrency,
  formatCustomerCancellationNotice,
  formatOrderDisplayId,
  getAvailableCustomerPaymentMethods,
  getCustomerTrackingStepIndex,
  hasConfiguredCustomizations,
  hasRequiredCustomizations,
  isRestaurantOrderingAvailable,
  isValidIndianMobile,
  scopeMenuItemsByRestaurant,
  scopeOrdersByRestaurant,
  scopeTablesByRestaurant,
  upsertCustomizedCartItem,
  validateCustomerCheckout,
  validateCustomizationSelections,
  type ValidationErrors,
} from '../../domain/serveqrLogic';
import type {
  CartItem,
  MenuItem,
  Order,
  OrderCheckoutPaymentMethod,
  SelectedCustomization,
} from '../../domain/types';
import { useServeQR } from '../../store/ServeQRStore';
import { ApiError, serveqrApi, tokenStore } from '../../services/apiClient';
import {
  clearGuestAccessTokenForContext,
  isGuestSessionExpired,
  loadGuestSessionRecord,
  saveGuestSessionRecord,
  shouldReuseStoredAccessToken,
} from '../../services/guestSessionPersistence';
import { mapBackendMenuToUi, mapBackendOrderToUi } from '../../services/mappers';
import { openRazorpayCheckout } from '../../services/razorpayCheckout';
import { serveqrSocket } from '../../services/socketClient';
import { FoodImage } from '../../components/FoodImage';
import { RestaurantBrandAvatar } from '../../components/RestaurantBrandAvatar';
import { ServeQRLogo } from '../../components/ServeQRLogo';
import { StatusLabel, VegIndicator } from '../../components/StatusText';
import { useConfirm } from '../../components/common/ConfirmDialog';
import { CustomerOverflowMenu } from '../../components/customer/CustomerOverflowMenu';
import { DemoPaymentModal } from './DemoPaymentModal';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  customerPageTransitionVariants,
  MOTION_DURATIONS,
  MOTION_EASINGS,
} from '../../components/common/motionTokens';
import { FoodCustomizationSheet } from './FoodCustomizationSheet';
import { CardsBadge, GPayBadge, RazorpayBadge, UpiLogo } from '../../components/PaymentLogos';
import { usePwaRuntime } from '../../components/pwa/PwaRuntime';
import { PostOrderInstallPrompt } from '../../components/customer/PostOrderInstallPrompt';
import { reconcileCartWithLiveMenu } from '../../services/cartRealtimeSync';

function getTabEnteredKey(restaurantSlug: string, tableNumber: string): string {
  return `serveqr_tab_entered::${restaurantSlug.trim().toLowerCase()}::${tableNumber.trim().toUpperCase()}`;
}

function hasEnteredMenuInTab(restaurantSlug: string, tableNumber: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(getTabEnteredKey(restaurantSlug, tableNumber)) === '1';
  } catch {
    return false;
  }
}

function markEnteredMenuInTab(restaurantSlug: string, tableNumber: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(getTabEnteredKey(restaurantSlug, tableNumber), '1');
  } catch {
    // ignore storage errors
  }
}

interface CustomerOrderAppProps {
  restaurantSlug: string;
  tableNumber: string;
  branchId?: string;
  qrToken?: string;
  autoStart?: boolean;
}

type CustomerTab = 'menu' | 'categories' | 'search' | 'cart' | 'orders';

const TRACKING_STEPS = [
  { label: 'Order Placed', desc: 'Sent directly to the restaurant' },
  { label: 'Order Accepted', desc: 'Confirmed by kitchen staff' },
  { label: 'Preparing', desc: 'Chef is freshly cooking your dishes' },
  { label: 'Ready', desc: 'Plated and ready for table pickup' },
  { label: 'Served', desc: 'Delivered to your dining table' },
];

export const CustomerOrderApp: React.FC<CustomerOrderAppProps> = ({
  restaurantSlug,
  tableNumber,
  branchId,
  qrToken,
  autoStart = false,
}) => {
  const { state, backendMode, guestSessionId, getGuestCart, setGuestCart, placeCustomerOrder, refreshFromBackend } =
    useServeQR();
  const reducedMotion = useReducedMotion();
  const { confirm } = useConfirm();
  const pwa = usePwaRuntime();
  const [isRefreshingMenu, setIsRefreshingMenu] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);
  const [acceptedPriceChangeSig, setAcceptedPriceChangeSig] = useState<string | null>(null);

  const [liveBackendOrders, setLiveBackendOrders] = useState<Order[] | null>(null);
  const [liveBackendMenu, setLiveBackendMenu] = useState<{
    categories: string[];
    menuItems: MenuItem[];
    payAtRestaurantEnabled: boolean;
    onlinePaymentAvailable: boolean;
    paymentUnavailableReason: string | null;
    otpVerificationEnabled: boolean;
    taxRatePercent: number | null;
    restaurantId: string;
    restaurantName: string;
    restaurantSlug: string;
    restaurantLogoUrl?: string | null;
    branchId: string;
    branchName: string;
    tableId: string;
    tableCode: string;
    tableDisplayName?: string;
  } | null>(null);
  const [liveSessionReady, setLiveSessionReady] = useState(false);
  const [retryingOrderId, setRetryingOrderId] = useState<string | null>(null);
  const [retryPaymentError, setRetryPaymentError] = useState<{
    orderId: string;
    message: string;
  } | null>(null);
  const [sessionBootState, setSessionBootState] = useState<
    'idle' | 'loading' | 'ready' | 'expired' | 'invalid'
  >(() => {
    const stored = loadGuestSessionRecord(restaurantSlug, tableNumber);
    if (backendMode && (qrToken || stored?.accessToken || isGuestSessionExpired(stored))) {
      return 'loading';
    }
    return 'idle';
  });
  const [sessionErrorMessage, setSessionErrorMessage] = useState<string | null>(null);

  const applyMenuDto = (menuDto: any) => {
    const mapped = mapBackendMenuToUi(menuDto.restaurant.id, menuDto);
    const backendTaxRate = Array.isArray(menuDto.taxRules)
      ? menuDto.taxRules
          .filter((r: { calculationType?: string }) => r.calculationType !== 'FIXED')
          .reduce((sum: number, r: { rate?: string | number }) => sum + (Number(r.rate) || 0), 0)
      : null;
    const availability = menuDto.paymentAvailability;
    const availArray: string[] = Array.isArray(availability?.availablePaymentMethods)
      ? availability.availablePaymentMethods
      : Array.isArray(menuDto.availablePaymentMethods)
      ? menuDto.availablePaymentMethods
      : [];
    const payAtCounterAllowed = Boolean(
      availability?.payAtRestaurantAvailable ??
        (menuDto.restaurant?.payAtRestaurantEnabled || availArray.includes('PAY_AT_RESTAURANT'))
    );
    const onlineAllowed = Boolean(
      availability?.onlinePaymentAvailable ??
        (availArray.length > 0 ? availArray.includes('ONLINE') : menuDto.restaurant?.onlinePaymentEnabled)
    );
    setLiveBackendMenu({
      categories: mapped.categories,
      menuItems: mapped.menuItems,
      payAtRestaurantEnabled: payAtCounterAllowed,
      onlinePaymentAvailable: onlineAllowed,
      paymentUnavailableReason:
        typeof availability?.unavailableReason === 'string' ? availability.unavailableReason : null,
      otpVerificationEnabled: Boolean(menuDto.restaurant?.otpVerificationEnabled),
      taxRatePercent: backendTaxRate,
      restaurantId: menuDto.restaurant.id,
      restaurantName: menuDto.restaurant.name,
      restaurantSlug: menuDto.restaurant.slug,
      restaurantLogoUrl: menuDto.restaurant.logoUrl ?? null,
      branchId: menuDto.branch.id,
      branchName: menuDto.branch.name,
      tableId: menuDto.table.id,
      tableCode: menuDto.table.tableCode,
      tableDisplayName: menuDto.table.displayName,
    });
  };

  // Initialize or restore authenticated Guest Session & Socket.IO when backendMode is active
  useEffect(() => {
    if (!backendMode) {
      setSessionBootState('idle');
      setSessionErrorMessage(null);
      return;
    }

    const storedRecord = loadGuestSessionRecord(restaurantSlug, tableNumber);
    const hasReusableToken = shouldReuseStoredAccessToken(storedRecord, qrToken);

    if (!qrToken && !hasReusableToken) {
      if (isGuestSessionExpired(storedRecord)) {
        clearGuestAccessTokenForContext(restaurantSlug, tableNumber);
        tokenStore.setGuestToken(null);
        setLiveSessionReady(false);
        setSessionBootState('expired');
        setSessionErrorMessage(
          'Your dining session has expired. Please scan the QR code on your table again to continue.'
        );
      } else {
        setSessionBootState('idle');
      }
      return;
    }

    let active = true;
    const unsubs: (() => void)[] = [];
    setSessionBootState('loading');
    setSessionErrorMessage(null);

    const hydrateGuestOrders = async () => {
      try {
        const ordersDto = await serveqrApi.guest.listOrders();
        if (active) {
          setLiveBackendOrders(ordersDto.map(mapBackendOrderToUi));
        }
      } catch {
        // Ignore transient network errors
      }
    };

    const hydrateGuestMenu = async () => {
      try {
        const menuDto = await serveqrApi.guest.getMenu();
        if (active) {
          applyMenuDto(menuDto);
        }
      } catch (err) {
        if (active && err instanceof ApiError && (err.statusCode === 401 || err.statusCode === 403)) {
          clearGuestAccessTokenForContext(restaurantSlug, tableNumber);
          tokenStore.setGuestToken(null);
          setLiveSessionReady(false);
          setSessionBootState(err.statusCode === 401 ? 'expired' : 'invalid');
          setSessionErrorMessage(err.message);
        }
      }
    };

    const bootGuestSession = async () => {
      try {
        let accessToken: string | null = null;
        let menuDto: any = null;

        // 1. Reuse existing valid session token for this exact restaurant + table when available
        if (hasReusableToken && storedRecord?.accessToken) {
          tokenStore.setGuestToken(storedRecord.accessToken);
          try {
            menuDto = await serveqrApi.guest.getMenu();
            accessToken = storedRecord.accessToken;
          } catch (err) {
            if (err instanceof ApiError && err.statusCode === 401) {
              clearGuestAccessTokenForContext(restaurantSlug, tableNumber);
              tokenStore.setGuestToken(null);
              if (!qrToken) {
                if (active) {
                  setLiveSessionReady(false);
                  setSessionBootState('expired');
                  setSessionErrorMessage(err.message || 'Your table session has expired. Please rescan the table QR code.');
                }
                return;
              }
            } else {
              throw err;
            }
          }
        }

        // 2. Create a new backend guest session from QR token if needed
        if (!menuDto) {
          if (!qrToken) {
            if (active) {
              setLiveSessionReady(false);
              setSessionBootState('expired');
              setSessionErrorMessage(
                'Your dining session could not be restored. Please scan the table QR code again.'
              );
            }
            return;
          }

          tokenStore.setGuestToken(null);
          const sessionRes = await serveqrApi.guest.createSession({
            token: qrToken,
            restaurantSlug,
            tableCode: tableNumber,
          });
          accessToken = sessionRes.accessToken;
          saveGuestSessionRecord(restaurantSlug, tableNumber, {
            qrToken,
            branchId,
            accessToken: sessionRes.accessToken,
            expiresAt: sessionRes.session?.expiresAt,
          });
          menuDto = await serveqrApi.guest.getMenu();
        }

        if (!active) return;

        applyMenuDto(menuDto);
        setLiveSessionReady(true);
        setSessionBootState('ready');
        await hydrateGuestOrders();

        if (accessToken) {
          serveqrSocket.connectAsGuest(accessToken);
          unsubs.push(
            serveqrSocket.onConnectionChange((connected) => {
              if (active) setSocketConnected(connected);
            }),
            serveqrSocket.onEvent('order:status_updated', () => void hydrateGuestOrders()),
            serveqrSocket.onEvent('order:estimate_updated', () => void hydrateGuestOrders()),
            serveqrSocket.onEvent('payment:updated', () => void hydrateGuestOrders()),
            serveqrSocket.onMenuUpdated(() => void hydrateGuestMenu()),
            serveqrSocket.onRestaurantUpdated(() => void hydrateGuestMenu()),
            serveqrSocket.onReconnect(() => {
              void hydrateGuestMenu();
              void hydrateGuestOrders();
            })
          );

          // Safe fallback API refetch when Socket.IO is unavailable/disconnected
          const fallbackInterval = window.setInterval(() => {
            if (!serveqrSocket.isConnected() && (typeof navigator === 'undefined' || navigator.onLine)) {
              void hydrateGuestMenu();
              void hydrateGuestOrders();
            }
          }, 15000);
          unsubs.push(() => window.clearInterval(fallbackInterval));
        }
      } catch (err) {
        if (!active) return;
        setLiveSessionReady(false);
        if (err instanceof ApiError && (err.statusCode === 400 || err.statusCode === 401 || err.statusCode === 403 || err.statusCode === 404)) {
          clearGuestAccessTokenForContext(restaurantSlug, tableNumber);
          tokenStore.setGuestToken(null);
          setSessionBootState(err.statusCode === 401 ? 'expired' : 'invalid');
          setSessionErrorMessage(err.message);
        } else {
          // Transient network failure while offline/restarting: keep idle so local/fallback handling still works if available
          setSessionBootState('idle');
        }
      }
    };

    void bootGuestSession();

    return () => {
      active = false;
      unsubs.forEach((u) => u());
    };
  }, [backendMode, branchId, qrToken, restaurantSlug, tableNumber]);

  const localRestaurant = state.restaurants.find((r) => r.slug === restaurantSlug);
  const localTables = localRestaurant ? scopeTablesByRestaurant(state.tables, localRestaurant.id) : [];
  const localTable = localTables.find(
    (t) => t.tableNumber.toUpperCase() === tableNumber.toUpperCase()
  );
  const restaurant =
    localRestaurant ??
    (liveBackendMenu
      ? ({
          id: liveBackendMenu.restaurantId,
          name: liveBackendMenu.restaurantName,
          slug: liveBackendMenu.restaurantSlug,
          city: liveBackendMenu.branchName,
          logoUrl: liveBackendMenu.restaurantLogoUrl ?? undefined,
          status: 'Active',
          subscriptionStatus: 'Active',
          subscriptionEndDate: new Date(Date.now() + 86400_000).toISOString(),
          branches: [{ id: liveBackendMenu.branchId, name: liveBackendMenu.branchName, city: liveBackendMenu.branchName }],
          settings: {
            currencySymbol: '₹',
            taxRatePercent: liveBackendMenu.taxRatePercent ?? 5,
            taxLabel: 'GST',
            estimatedPrepBufferMin: 3,
            payAtRestaurantEnabled: liveBackendMenu.payAtRestaurantEnabled,
            customerSettings: {
              customerNameRequirement: 'Mandatory',
              mobileNumberRequirement: 'Mandatory',
              otpVerificationEnabled: liveBackendMenu.otpVerificationEnabled,
            },
          },
        } as any)
      : undefined);
  const table =
    localTable ??
    (liveBackendMenu
      ? ({
          id: liveBackendMenu.tableId,
          restaurantId: liveBackendMenu.restaurantId,
          branchId: liveBackendMenu.branchId,
          tableNumber: liveBackendMenu.tableCode,
          section: liveBackendMenu.tableDisplayName || `Table ${liveBackendMenu.tableCode}`,
          seats: 4,
          active: true,
          qrVersion: 1,
        } as any)
      : undefined);
  const branch =
    restaurant?.branches.find((b: any) => b.id === (branchId || table?.branchId)) ??
    restaurant?.branches[0];

  const [enteredMenu, setEnteredMenu] = useState<boolean>(() => {
    return autoStart || hasEnteredMenuInTab(restaurantSlug, tableNumber);
  });
  const [activeTab, setActiveTab] = useState<CustomerTab>(() => {
    const stored = loadGuestSessionRecord(restaurantSlug, tableNumber);
    return stored?.activeTab ?? 'menu';
  });
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [dietFilter, setDietFilter] = useState<'all' | 'veg' | 'nonveg'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchSuggestionIdx, setSearchSuggestionIdx] = useState(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [customizingItem, setCustomizingItem] = useState<MenuItem | null>(null);
  const [editingCartItem, setEditingCartItem] = useState<CartItem | null>(null);

  // Mandatory Customer Details & Payment state
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpInput, setOtpInput] = useState('');
  const [otpVerified, setOtpVerified] = useState(false);
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpDevHint, setOtpDevHint] = useState<string | null>(null);
  const [checkoutErrors, setCheckoutErrors] = useState<ValidationErrors>({});
  const [selectedPaymentMethod, setSelectedPaymentMethod] =
    useState<OrderCheckoutPaymentMethod>('Online Payment');
  const [showDemoPaymentModal, setShowDemoPaymentModal] = useState(false);
  const [confirmedOrderId, setConfirmedOrderId] = useState<string | null>(() => {
    const stored = loadGuestSessionRecord(restaurantSlug, tableNumber);
    return stored?.confirmedOrderId ?? null;
  });
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const submittingOrderRef = useRef(false);
  const checkoutIdempotencyKeyRef = useRef<string | null>(null);

  // Restore scoped UI state when switching between different restaurant/table QR routes
  const contextKeyRef = useRef(`${restaurantSlug}::${tableNumber.toUpperCase()}`);
  useEffect(() => {
    const nextKey = `${restaurantSlug}::${tableNumber.toUpperCase()}`;
    if (contextKeyRef.current !== nextKey) {
      contextKeyRef.current = nextKey;
      const stored = loadGuestSessionRecord(restaurantSlug, tableNumber);
      setEnteredMenu(autoStart || hasEnteredMenuInTab(restaurantSlug, tableNumber));
      setActiveTab(stored?.activeTab ?? 'menu');
      setConfirmedOrderId(stored?.confirmedOrderId ?? null);
    }
  }, [autoStart, restaurantSlug, tableNumber]);

  // Persist customer navigation & confirmation state per restaurant + table
  useEffect(() => {
    if (enteredMenu) {
      markEnteredMenuInTab(restaurantSlug, tableNumber);
    }
    saveGuestSessionRecord(restaurantSlug, tableNumber, {
      branchId,
      enteredMenu,
      activeTab,
      confirmedOrderId,
    });
  }, [activeTab, branchId, confirmedOrderId, enteredMenu, restaurantSlug, tableNumber]);

  const onlinePaymentAvailable = useMemo(() => {
    if (backendMode && liveBackendMenu) {
      return liveBackendMenu.onlinePaymentAvailable;
    }
    if (restaurant?.paymentConfig) {
      return Boolean(
        restaurant.paymentConfig.isOnlineCheckoutReady ??
          (restaurant.paymentConfig.onboardingStatus === 'ACTIVE' &&
            restaurant.paymentConfig.onlinePaymentEnabled &&
            !restaurant.paymentConfig.platformSuspended)
      );
    }
    return true;
  }, [backendMode, liveBackendMenu, restaurant?.paymentConfig]);

  const payAtRestaurantAvailable =
    backendMode && liveBackendMenu
      ? liveBackendMenu.payAtRestaurantEnabled
      : Boolean(restaurant?.settings.payAtRestaurantEnabled);

  const availablePaymentMethods = useMemo(
    () => getAvailableCustomerPaymentMethods(payAtRestaurantAvailable, onlinePaymentAvailable),
    [payAtRestaurantAvailable, onlinePaymentAvailable]
  );

  // Sync selected payment method to an available option whenever restaurant settings change
  useEffect(() => {
    if (availablePaymentMethods.length === 0) return;
    if (!availablePaymentMethods.includes(selectedPaymentMethod)) {
      setSelectedPaymentMethod(availablePaymentMethods[0]);
    }
  }, [availablePaymentMethods, selectedPaymentMethod]);

  const menuItems = useMemo(() => {
    if (liveBackendMenu) return liveBackendMenu.menuItems;
    return restaurant ? scopeMenuItemsByRestaurant(state.menuItems, restaurant.id) : [];
  }, [liveBackendMenu, restaurant, state.menuItems]);

  const categories = useMemo(() => {
    if (liveBackendMenu) return liveBackendMenu.categories;
    if (!restaurant) return [];
    const configured = state.categoriesByRestaurant[restaurant.id] ?? [];
    const fromItems = Array.from(new Set(menuItems.map((m) => m.category)));
    return Array.from(new Set([...configured, ...fromItems]));
  }, [liveBackendMenu, menuItems, restaurant, state.categoriesByRestaurant]);

  const rawCart = restaurant && table ? getGuestCart(restaurant.id, table.tableNumber) : [];
  const cartReconciliation = useMemo(
    () => reconcileCartWithLiveMenu(rawCart, menuItems),
    [rawCart, menuItems]
  );
  const cart = cartReconciliation.updatedCart;
  const priceChangeSignature = useMemo(
    () =>
      cartReconciliation.priceChanges
        .map(
          (p) =>
            `${p.cartItemId}:${p.previousBasePrice}->${p.currentBasePrice}:${p.previousDeltaTotal}->${p.currentDeltaTotal}`
        )
        .join('|'),
    [cartReconciliation.priceChanges]
  );
  const hasUnavailableInCart = cartReconciliation.unavailableItems.length > 0;
  const hasPriceChangesInCart = cartReconciliation.priceChanges.length > 0;
  const needsPriceAcceptance =
    hasPriceChangesInCart && acceptedPriceChangeSig !== priceChangeSignature;

  const cur = restaurant?.settings.currencySymbol ?? '₹';
  const taxRate =
    backendMode && liveBackendMenu && liveBackendMenu.taxRatePercent !== null
      ? liveBackendMenu.taxRatePercent
      : restaurant?.settings.taxRatePercent ?? 5;
  const pricing = calculateOrderTotals(
    cart,
    taxRate,
    restaurant?.settings.estimatedPrepBufferMin ?? 3
  );

  const mySessionOrders: Order[] = useMemo(() => {
    if (liveBackendOrders) return liveBackendOrders;
    if (!restaurant || !table) return [];
    return scopeOrdersByRestaurant(state.orders, restaurant.id).filter(
      (o) =>
        o.tableNumber === table.tableNumber && o.customerSessionId === guestSessionId
    );
  }, [guestSessionId, liveBackendOrders, restaurant, state.orders, table]);

  const confirmedOrder = confirmedOrderId
    ? mySessionOrders.find((o) => o.id === confirmedOrderId) ??
      state.orders.find((o) => o.id === confirmedOrderId) ??
      null
    : null;

  const availableDishNames = useMemo(
    () => menuItems.filter((item) => item.available).map((item) => item.name),
    [menuItems]
  );

  useEffect(() => {
    if (availableDishNames.length <= 1 || searchQuery.trim().length > 0) return;
    const timer = window.setInterval(() => {
      setSearchSuggestionIdx((prev) => (prev + 1) % availableDishNames.length);
    }, 2600);
    return () => window.clearInterval(timer);
  }, [availableDishNames.length, searchQuery]);

  const currentSuggestedDish =
    availableDishNames.length > 0
      ? availableDishNames[searchSuggestionIdx % availableDishNames.length]
      : null;

  const filteredMenuItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return menuItems.filter((item) => {
      if (selectedCategory !== 'All' && item.category !== selectedCategory) return false;
      if (dietFilter === 'veg' && !item.isVeg) return false;
      if (dietFilter === 'nonveg' && item.isVeg) return false;
      if (
        q &&
        !item.name.toLowerCase().includes(q) &&
        !item.description.toLowerCase().includes(q) &&
        !item.category.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [dietFilter, menuItems, searchQuery, selectedCategory]);

  // Session validation loading guard (prevents premature redirect/error flash on refresh)
  if (sessionBootState === 'loading') {
    return (
      <div className="min-h-[100svh] bg-[#F2F2F7] flex flex-col items-center justify-center p-5">
        <div className="w-full max-w-[340px] bg-white/95 backdrop-blur-xl border border-black/[0.06] rounded-[28px] shadow-[0_20px_50px_-12px_rgba(15,23,42,0.12)] px-6 py-8 text-center space-y-4">
          <div className="w-10 h-10 mx-auto rounded-full border-2 border-[#087F5B]/20 border-t-[#087F5B] animate-spin" />
          <div className="space-y-1">
            <h1 className="font-display text-[17px] font-bold text-[#172B4D]">
              Restoring Table Session
            </h1>
            <p className="text-[13px] text-slate-500">
              Verifying Table {tableNumber.toUpperCase()}...
            </p>
          </div>
          <div className="pt-1 opacity-75 flex justify-center">
            <ServeQRLogo size="sm" />
          </div>
        </div>
      </div>
    );
  }

  // Expired or invalid QR session guard (never bypasses backend validation)
  if (sessionBootState === 'expired' || sessionBootState === 'invalid') {
    return (
      <div className="min-h-[100svh] bg-[#F2F2F7] flex flex-col items-center justify-center p-5">
        <div className="w-full max-w-[368px] bg-white/95 backdrop-blur-xl border border-black/[0.06] rounded-[28px] shadow-[0_20px_50px_-12px_rgba(15,23,42,0.12)] px-6 py-8 text-center space-y-4">
          <div className="flex justify-center">
            <ServeQRLogo size="md" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-display text-[19px] font-bold text-[#172B4D]">
              {sessionBootState === 'expired' ? 'Table Session Expired' : 'Table QR Not Valid'}
            </h1>
            <p className="text-[13px] text-slate-600 leading-relaxed">
              {sessionErrorMessage ||
                'Please scan the QR code on your dining table again to start a fresh ordering session.'}
            </p>
          </div>
          <p className="text-[11px] font-medium text-slate-400">
            Table {tableNumber.toUpperCase()} · {restaurantSlug}
          </p>
        </div>
      </div>
    );
  }

  // Invalid QR guard
  if (!restaurant || !table) {
    return (
      <div className="min-h-screen bg-[#F7F9FC] flex items-center justify-center p-4">
        <div className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-3">
          <ServeQRLogo size="md" />
          <h1 className="font-display text-lg font-bold text-[#172B4D] pt-1">
            Table QR Code Not Recognized
          </h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            This table QR link does not match an active dining table. Please scan the QR standee on
            your table again or ask a server for assistance.
          </p>
        </div>
      </div>
    );
  }

  // Requirement §8: Inactive / Suspended subscription guard on Customer QR Side
  if (!isRestaurantOrderingAvailable(restaurant)) {
    return (
      <div className="min-h-screen bg-[#F7F9FC] flex items-center justify-center p-4">
        <div className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl overflow-hidden text-center">
          <div className="bg-[#172B4D] px-6 py-5 text-white flex flex-col items-center">
            <RestaurantBrandAvatar restaurant={restaurant} size="lg" className="border-2 border-white/20" />
            <h1 className="font-display text-lg font-bold mt-2.5">{restaurant.name}</h1>
            <p className="text-xs text-emerald-300 mt-0.5">
              {branch?.name ?? restaurant.city} · Table {table.tableNumber}
            </p>
          </div>
          <div className="p-6 space-y-3">
            <p className="font-display text-base font-bold text-[#172B4D]">
              Online ordering is temporarily unavailable for this restaurant.
            </p>
            <p className="text-xs text-slate-600 leading-relaxed">
              Please place your order directly with a restaurant server at Table {table.tableNumber}.
            </p>
          </div>
          <div className="py-3 bg-slate-50 border-t border-slate-100 flex justify-center">
            <ServeQRLogo size="sm" />
          </div>
        </div>
      </div>
    );
  }

  const updateCart = (next: CartItem[]) => {
    checkoutIdempotencyKeyRef.current = null;
    setGuestCart(restaurant.id, table.tableNumber, next);
  };

  const openCustomizationSheet = (item: MenuItem, cartLine: CartItem | null = null) => {
    if (!item.available && !cartLine) return;
    setEditingCartItem(cartLine);
    setCustomizingItem(item);
  };

  const handlePrimaryAddClick = (item: MenuItem) => {
    if (!item.available) return;

    if (hasRequiredCustomizations(item)) {
      openCustomizationSheet(item, null);
      return;
    }

    const next = upsertCustomizedCartItem(cart, item, {
      selectedCustomizations: [],
      specialInstructions: '',
      quantity: 1,
    });
    updateCart(next);
  };

  // Swiggy-style inline stepper handlers for menu cards
  const handleMenuCardIncrement = (item: MenuItem) => {
    const matching = cart.filter((ci) => ci.menuItemId === item.id);
    if (matching.length === 0) {
      handlePrimaryAddClick(item);
      return;
    }
    const lastEntry = matching[matching.length - 1];
    updateCart(
      cart.map((ci) =>
        ci.cartItemId === lastEntry.cartItemId ? { ...ci, quantity: ci.quantity + 1 } : ci
      )
    );
  };

  const handleMenuCardDecrement = (item: MenuItem) => {
    const matching = cart.filter((ci) => ci.menuItemId === item.id);
    if (matching.length === 0) return;
    const lastEntry = matching[matching.length - 1];
    const next = cart
      .map((ci) =>
        ci.cartItemId === lastEntry.cartItemId ? { ...ci, quantity: ci.quantity - 1 } : ci
      )
      .filter((ci) => ci.quantity > 0);
    updateCart(next);
  };

  const handleCustomizationConfirm = (payload: {
    selectedCustomizations: SelectedCustomization[];
    specialInstructions: string;
    quantity: number;
  }) => {
    if (!customizingItem) return;
    const next = upsertCustomizedCartItem(
      cart,
      customizingItem,
      payload,
      editingCartItem?.cartItemId ?? null
    );
    updateCart(next);
    setCustomizingItem(null);
    setEditingCartItem(null);
  };

  const handleUpdateQty = async (cartItemId: string, delta: number) => {
    const currentItem = cart.find((ci) => ci.cartItemId === cartItemId);
    // If reducing to 0, ask for confirmation
    if (currentItem && currentItem.quantity === 1 && delta < 0) {
      const unitPrice = calculateCartItemUnitPrice(
        currentItem.basePrice,
        currentItem.selectedCustomizations
      );
      const confirmed = await confirm({
        title: 'Remove this item?',
        description: `Are you sure you want to remove ${currentItem.name} from your cart?`,
        preview: {
          imageUrl: currentItem.imageUrl,
          title: currentItem.name,
          subtitle: `${formatCurrency(unitPrice, cur)} (${currentItem.quantity} ${
            currentItem.quantity === 1 ? 'portion' : 'portions'
          })`,
        },
        variant: 'destructive',
        confirmLabel: 'Remove Item',
        cancelLabel: 'Cancel',
      });
      if (!confirmed) return;
    }

    const next = cart
      .map((ci) =>
        ci.cartItemId === cartItemId ? { ...ci, quantity: ci.quantity + delta } : ci
      )
      .filter((ci) => ci.quantity > 0);
    updateCart(next);
  };

  const handleRemoveCartItem = async (cartItemId: string) => {
    const itemToRemove = cart.find((ci) => ci.cartItemId === cartItemId);
    const unitPrice = itemToRemove
      ? calculateCartItemUnitPrice(itemToRemove.basePrice, itemToRemove.selectedCustomizations)
      : 0;
    const confirmed = await confirm({
      title: 'Remove this item?',
      description: `Are you sure you want to remove ${itemToRemove?.name || 'this item'} from your cart?`,
      preview: itemToRemove
        ? {
            imageUrl: itemToRemove.imageUrl,
            title: itemToRemove.name,
            subtitle: `${formatCurrency(unitPrice, cur)} (${itemToRemove.quantity} ${
              itemToRemove.quantity === 1 ? 'portion' : 'portions'
            })`,
          }
        : undefined,
      variant: 'destructive',
      confirmLabel: 'Remove Item',
      cancelLabel: 'Cancel',
    });
    if (!confirmed) return;
    updateCart(cart.filter((ci) => ci.cartItemId !== cartItemId));
  };

  const handleSendOtp = async () => {
    if (!isValidIndianMobile(customerPhone)) {
      setCheckoutErrors({
        customerPhone: 'Enter a valid 10-digit Indian mobile number (starts with 6–9).',
      });
      return;
    }
    setCheckoutErrors((prev) => {
      const copy = { ...prev };
      delete copy.customerPhone;
      delete copy.otp;
      return copy;
    });

    if (backendMode) {
      if (!liveSessionReady || !tokenStore.getGuestToken()) {
        setCheckoutErrors({
          otp: 'Active table QR session is required. Please rescan your table QR code.',
        });
        return;
      }
      setOtpSending(true);
      try {
        const res = await serveqrApi.guest.sendOtp(customerPhone.trim());
        setOtpSent(true);
        setOtpVerified(false);
        setOtpInput('');
        setOtpDevHint(res.devOtp ?? null);
      } catch (err) {
        setCheckoutErrors({
          otp: err instanceof Error ? err.message : 'Unable to send OTP. Please try again.',
        });
      } finally {
        setOtpSending(false);
      }
      return;
    }

    setOtpSent(true);
    setOtpVerified(false);
    setOtpDevHint(null);
  };

  const handleVerifyOtp = async () => {
    if (backendMode) {
      const trimmed = otpInput.trim();
      if (!/^\d{6}$/.test(trimmed)) {
        setCheckoutErrors({ otp: 'Enter the 6-digit SMS verification OTP.' });
        return;
      }
      setOtpVerifying(true);
      try {
        await serveqrApi.guest.verifyOtp(customerPhone.trim(), trimmed);
        setOtpVerified(true);
        setOtpDevHint(null);
        setCheckoutErrors((prev) => {
          const copy = { ...prev };
          delete copy.otp;
          return copy;
        });
      } catch (err) {
        setCheckoutErrors({
          otp: err instanceof Error ? err.message : 'Invalid verification OTP.',
        });
      } finally {
        setOtpVerifying(false);
      }
      return;
    }

    if (otpInput.trim().length >= 4) {
      setOtpVerified(true);
      setCheckoutErrors({});
    } else {
      setCheckoutErrors({ otp: 'Enter the 4-digit verification code (demo code: 1234).' });
    }
  };

  const finalizeOrder = (
    method: OrderCheckoutPaymentMethod,
    paymentStatus: 'Paid' | 'Pending',
    onlinePaymentRef?: string
  ) => {
    if (backendMode) {
      if (!liveSessionReady || !tokenStore.getGuestToken()) {
        setCheckoutErrors({
          customerName: 'Active table QR session is required. Please rescan your table QR code.',
        });
        return;
      }
      if (submittingOrderRef.current) return;
      submittingOrderRef.current = true;
      setIsSubmittingOrder(true);
      if (!checkoutIdempotencyKeyRef.current) {
        checkoutIdempotencyKeyRef.current =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? `ord_${crypto.randomUUID()}`
            : `ord_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      }
      const idempotencyKey = checkoutIdempotencyKeyRef.current;

      void (async () => {
        try {
          await serveqrApi.guest.clearCart();
          for (const ci of cart) {
            await serveqrApi.guest.addCartItem({
              menuItemId: ci.menuItemId,
              quantity: ci.quantity,
              modifierOptionIds: ci.selectedCustomizations.map((sc) => sc.choiceId),
              notes: ci.specialInstructions,
            });
          }
          const res = await serveqrApi.guest.placeOrder({
            customerName,
            customerPhone,
            paymentMethod: method === 'Pay at Restaurant' ? 'PAY_AT_RESTAURANT' : 'ONLINE',
            idempotencyKey,
            acceptPriceChanges: true,
          });
          const mappedOrder = mapBackendOrderToUi(res.order);
          setLiveBackendOrders((prev) => {
            const list = prev ?? [];
            return list.some((o) => o.id === mappedOrder.id) ? list : [mappedOrder, ...list];
          });
          checkoutIdempotencyKeyRef.current = null;
          setGuestCart(restaurant.id, table.tableNumber, []);
          setCheckoutErrors({});
          setShowDemoPaymentModal(false);
          setConfirmedOrderId(mappedOrder.id);
          setActiveTab('orders');
        } catch (err) {
          setCheckoutErrors({
            customerName:
              err instanceof Error ? err.message : 'Unable to submit order. Please try again.',
          });
          setShowDemoPaymentModal(false);
        } finally {
          submittingOrderRef.current = false;
          setIsSubmittingOrder(false);
        }
      })();
      return;
    }

    const placed = placeCustomerOrder({
      restaurantId: restaurant.id,
      branchId: branch?.id ?? table.branchId,
      tableId: table.id,
      tableNumber: table.tableNumber,
      cartItems: cart,
      customerName,
      customerPhone,
      otpVerified,
      orderPaymentMethod: method,
      paymentStatus,
      onlinePaymentRef,
    });
    setCheckoutErrors({});
    setShowDemoPaymentModal(false);
    setConfirmedOrderId(placed.id);
    setActiveTab('orders');
  };

  const handleRefreshMenu = async () => {
    if (!pwa.isOnline || isRefreshingMenu) return;
    setIsRefreshingMenu(true);
    try {
      if (backendMode && tokenStore.getGuestToken()) {
        const [menuDto, ordersDto] = await Promise.all([
          serveqrApi.guest.getMenu(),
          serveqrApi.guest.listOrders().catch(() => null),
        ]);
        applyMenuDto(menuDto);
        if (ordersDto) {
          setLiveBackendOrders(ordersDto.map(mapBackendOrderToUi));
        }
      } else {
        await refreshFromBackend();
      }
    } catch {
      // Keep current view state on transient refresh failure
    } finally {
      setIsRefreshingMenu(false);
    }
  };

  const handleCheckoutSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) return;
    if (!pwa.isOnline) {
      setCheckoutErrors({
        customerName:
          'You are currently offline. Please reconnect to verify live prices and place your order.',
      });
      return;
    }
    if (hasUnavailableInCart) {
      setCheckoutErrors({
        customerName:
          'Some items in your cart are now Sold Out or unavailable. Please remove them to continue.',
      });
      return;
    }
    if (needsPriceAcceptance) {
      setCheckoutErrors({
        customerName:
          'Menu prices were updated. Please review and accept the updated prices below before placing your order.',
      });
      return;
    }

    const missingCustomization = findCartItemMissingRequiredCustomizations(cart, menuItems);
    if (missingCustomization) {
      setCheckoutErrors({
        customerName: `Please select ${missingCustomization.missingGroupNames.join(', ')} for "${missingCustomization.item.name}".`,
      });
      openCustomizationSheet(missingCustomization.menuItem, missingCustomization.item);
      return;
    }

    const errors = validateCustomerCheckout(
      customerName,
      customerPhone,
      restaurant.settings.customerSettings,
      otpVerified
    );
    if (Object.keys(errors).length > 0) {
      setCheckoutErrors(errors);
      return;
    }
    setCheckoutErrors({});

    if (selectedPaymentMethod === 'Online Payment') {
      if (backendMode) {
        if (!liveSessionReady || !tokenStore.getGuestToken()) {
          setCheckoutErrors({
            customerName: 'Active table QR session is required. Please rescan your table QR code.',
          });
          return;
        }
        if (submittingOrderRef.current) return;
        submittingOrderRef.current = true;
        setIsSubmittingOrder(true);
        if (!checkoutIdempotencyKeyRef.current) {
          checkoutIdempotencyKeyRef.current =
            typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
              ? `ord_${crypto.randomUUID()}`
              : `ord_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
        }
        const idempotencyKey = checkoutIdempotencyKeyRef.current;

        void (async () => {
          try {
            await serveqrApi.guest.clearCart();
            for (const ci of cart) {
              await serveqrApi.guest.addCartItem({
                menuItemId: ci.menuItemId,
                quantity: ci.quantity,
                modifierOptionIds: ci.selectedCustomizations.map((sc) => sc.choiceId),
                notes: ci.specialInstructions,
              });
            }
            const placedRes = await serveqrApi.guest.placeOrder({
              customerName,
              customerPhone,
              paymentMethod: 'ONLINE',
              idempotencyKey,
              acceptPriceChanges: true,
            });
            const createdOrder = placedRes.order;
            const rzpOrder = await serveqrApi.guest.createRazorpayOrder(createdOrder.id);
            const rzpResult = await openRazorpayCheckout({
              keyId: rzpOrder.keyId,
              amountPaise: rzpOrder.amountPaise,
              currency: rzpOrder.currency,
              restaurantName: restaurant.name,
              orderNumber: createdOrder.orderNumber,
              providerOrderId: rzpOrder.providerOrderId,
              customerName,
              customerPhone,
            });
            await serveqrApi.guest.verifyRazorpayPayment({
              orderId: createdOrder.id,
              razorpayOrderId: rzpResult.razorpayOrderId,
              razorpayPaymentId: rzpResult.razorpayPaymentId,
              razorpaySignature: rzpResult.razorpaySignature,
            });
            const refreshedOrders = await serveqrApi.guest.listOrders();
            setLiveBackendOrders(refreshedOrders.map(mapBackendOrderToUi));
            checkoutIdempotencyKeyRef.current = null;
            setGuestCart(restaurant.id, table.tableNumber, []);
            setConfirmedOrderId(createdOrder.id);
            setActiveTab('orders');
          } catch (err) {
            try {
              const refreshedOrders = await serveqrApi.guest.listOrders();
              if (Array.isArray(refreshedOrders)) {
                setLiveBackendOrders(refreshedOrders.map(mapBackendOrderToUi));
              }
            } catch {
              // Ignore secondary refresh error
            }
            setCheckoutErrors({
              customerName:
                err instanceof Error ? err.message : 'Online payment failed or was cancelled.',
            });
          } finally {
            submittingOrderRef.current = false;
            setIsSubmittingOrder(false);
          }
        })();
        return;
      }

      setShowDemoPaymentModal(true);
      return;
    }

    finalizeOrder('Pay at Restaurant', 'Pending');
  };

  const handleRetryOnlinePayment = async (order: Order) => {
    if (!backendMode || !restaurant) return;
    setRetryingOrderId(order.id);
    setRetryPaymentError(null);
    try {
      const rzpOrder = await serveqrApi.guest.createRazorpayOrder(order.id);
      const rzpResult = await openRazorpayCheckout({
        keyId: rzpOrder.keyId,
        amountPaise: rzpOrder.amountPaise,
        currency: rzpOrder.currency,
        restaurantName: restaurant.name,
        orderNumber: order.orderNumber || order.id,
        providerOrderId: rzpOrder.providerOrderId,
        customerName: order.customerName || customerName,
        customerPhone: order.customerPhone || customerPhone,
      });
      await serveqrApi.guest.verifyRazorpayPayment({
        orderId: order.id,
        razorpayOrderId: rzpResult.razorpayOrderId,
        razorpayPaymentId: rzpResult.razorpayPaymentId,
        razorpaySignature: rzpResult.razorpaySignature,
      });
      const refreshedOrders = await serveqrApi.guest.listOrders();
      setLiveBackendOrders(refreshedOrders.map(mapBackendOrderToUi));
      checkoutIdempotencyKeyRef.current = null;
      setGuestCart(restaurant.id, table.tableNumber, []);
      setConfirmedOrderId(order.id);
      setRetryPaymentError(null);
    } catch (err) {
      setRetryPaymentError({
        orderId: order.id,
        message: err instanceof Error ? err.message : 'Online payment retry did not complete.',
      });
    } finally {
      setRetryingOrderId(null);
    }
  };

  // COMPACT, NATIVE IOS-STYLE QR LANDING PASS
  if (!enteredMenu) {
    const showSection =
      table.section &&
      table.section.trim().toLowerCase() !== `table ${table.tableNumber}`.toLowerCase();

    return (
      <div className="min-h-[100svh] w-full box-border bg-[#F2F2F7] flex flex-col items-center justify-center px-5 pt-[max(24px,env(safe-area-inset-top))] pb-[max(24px,env(safe-area-inset-bottom))]">
        <motion.main
          initial={{ opacity: 0, y: 16, scale: 0.97 }}
          animate={{
            opacity: 1,
            y: 0,
            scale: 1,
            transition: { duration: 0.34, ease: [0.16, 1, 0.3, 1] as [number, number, number, number] },
          }}
          className="w-full max-w-[368px] bg-white/95 backdrop-blur-xl border border-black/[0.06] rounded-[28px] shadow-[0_20px_50px_-12px_rgba(15,23,42,0.12)] px-6 pt-8 pb-6 flex flex-col items-center text-center"
        >
          {/* Centered App-Clip Style Brand Avatar */}
          <div className="relative mb-4">
            <RestaurantBrandAvatar
              restaurant={restaurant}
              size="lg"
              className="rounded-[20px] shadow-md ring-1 ring-black/5"
            />
            <span
              aria-hidden="true"
              className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-[#087F5B] ring-[3px] ring-white"
            />
          </div>

          {/* Restaurant Identity */}
          <h1 className="font-display text-[22px] font-bold text-[#172B4D] tracking-tight leading-snug max-w-full truncate">
            {restaurant.name}
          </h1>
          <p className="text-[13px] font-medium text-slate-500 mt-1 truncate max-w-full">
            {branch?.name ?? restaurant.city}
          </p>

          {/* iOS Grouped Table Info Row */}
          <div className="w-full mt-6 bg-[#F2F2F7] rounded-2xl px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="text-left min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Dining Table
              </p>
              <p className="text-[15px] font-bold text-[#172B4D] mt-0.5 truncate">
                Table {table.tableNumber}
                {showSection ? (
                  <span className="font-medium text-slate-500"> · {table.section}</span>
                ) : null}
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white text-[11px] font-semibold text-[#087F5B] shadow-2xs ring-1 ring-black/[0.04] shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-[#087F5B]" />
              Ready
            </span>
          </div>

          <p className="mt-5 text-[13px] text-slate-500 leading-relaxed max-w-[260px]">
            Browse the live menu and order directly from your table.
          </p>

          {/* Native iOS Pill CTA */}
          <motion.button
            type="button"
            onClick={() => setEnteredMenu(true)}
            whileHover={{ scale: 1.015 }}
            whileTap={{ scale: 0.97 }}
            transition={{ duration: 0.14 }}
            className="mt-5 w-full min-h-[50px] px-6 inline-flex items-center justify-center gap-2 text-[15px] font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087F5B] focus-visible:ring-offset-2 rounded-full shadow-[0_8px_20px_-6px_rgba(8,127,91,0.5)] transition-colors cursor-pointer"
          >
            <UtensilsCrossed className="w-4 h-4" />
            View Menu
          </motion.button>

          <p className="mt-3.5 text-[11px] font-medium text-slate-400">
            No login required · Instant kitchen sync
          </p>
        </motion.main>

        {/* Subtle Brand Attribution Below Card */}
        <div className="mt-5 opacity-75">
          <ServeQRLogo size="sm" />
        </div>
      </div>
    );
  }

  const showStickyCartBar =
    pricing.itemCount > 0 && activeTab !== 'cart' && activeTab !== 'orders';

  return (
    <div
      className={`min-h-screen bg-[#F7F9FC] flex flex-col ${
        showStickyCartBar ? 'pb-32' : 'pb-20'
      }`}
    >
      {/* Clean Native iOS-Style Top Navigation Bar */}
      <header className="sticky top-0 z-30 pt-[env(safe-area-inset-top,0px)] h-[calc(54px+env(safe-area-inset-top,0px))] bg-white/90 backdrop-blur-xl border-b border-slate-200/70 px-3.5 sm:px-4 select-none">
        <div className="max-w-5xl mx-auto h-[54px] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <RestaurantBrandAvatar
              restaurant={restaurant}
              size="sm"
              className="rounded-[10px] ring-1 ring-black/[0.06] shrink-0"
            />
            <div className="min-w-0 flex-1">
              <p className="font-display text-[14px] font-semibold text-[#172B4D] truncate leading-tight">
                {restaurant.name}
              </p>
              <p className="text-[11px] text-slate-500 truncate leading-tight mt-0.5">
                {branch?.name ?? restaurant.city}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <CustomerOverflowMenu
              installStatus={pwa.installStatus}
              isIosSafari={pwa.isIosSafari}
              installGuide={pwa.installGuide}
              installError={pwa.installError}
              onInstallClick={() => void pwa.triggerInstall()}
              onOpenOrders={() => setActiveTab('orders')}
              showIosGuide={pwa.showIosGuide}
              onCloseIosGuide={() => pwa.setShowIosGuide(false)}
              showUnsupportedInfo={pwa.showUnsupportedInfo}
              onCloseUnsupportedInfo={() => pwa.setShowUnsupportedInfo(false)}
              onClearInstallError={pwa.clearInstallError}
            />
            <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-full whitespace-nowrap">
              Table {table.tableNumber}
            </span>
            <button
              type="button"
              onClick={() => setActiveTab('cart')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-1.5 min-h-[34px] text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] rounded-full cursor-pointer whitespace-nowrap transition-colors"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              Cart ({pricing.itemCount})
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-3 sm:px-4 py-3.5 sm:py-4 space-y-3.5">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab === 'search' || activeTab === 'categories' ? 'menu-group' : activeTab}
            variants={customerPageTransitionVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            className="w-full space-y-3.5"
          >
        {/* MENU / SEARCH / CATEGORIES VIEW */}
        {(activeTab === 'menu' || activeTab === 'search' || activeTab === 'categories') && (
          <>
            {/* Search & Filters */}
            <div className="space-y-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={currentSuggestedDish ? '' : `Search dishes at ${restaurant.name}...`}
                  aria-label="Search digital menu"
                  className="w-full min-h-[44px] pl-10 pr-4 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#087F5B]/25 focus:border-[#087F5B]"
                />
                {!searchQuery && currentSuggestedDish && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-10 right-4 flex items-center text-sm text-slate-400 overflow-hidden"
                  >
                    <span className="shrink-0 mr-1">Search for</span>
                    <AnimatePresence mode="wait">
                      <motion.span
                        key={currentSuggestedDish}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={{
                          duration: 0.25,
                          ease: [0.16, 1, 0.3, 1] as [number, number, number, number],
                        }}
                        className="font-semibold text-slate-600 truncate"
                      >
                        &ldquo;{currentSuggestedDish}&rdquo;
                      </motion.span>
                    </AnimatePresence>
                  </div>
                )}
              </div>

              {activeTab === 'categories' ? (
                <section className="space-y-3 pt-0.5">
                  <div className="flex items-baseline justify-between">
                    <h1 className="font-display text-[19px] font-bold text-[#172B4D] tracking-tight">
                      Categories
                    </h1>
                    <span className="text-[12px] font-medium text-slate-400">
                      {categories.length + 1} sections
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {['All', ...categories].map((cat) => {
                      const catItems =
                        cat === 'All'
                          ? menuItems
                          : menuItems.filter((m) => m.category === cat);
                      const count = catItems.length;
                      const catThumbUrl =
                        catItems.find((m) => m.available && m.imageUrl)?.imageUrl ??
                        catItems.find((m) => m.imageUrl)?.imageUrl;
                      const isSelected = selectedCategory === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => {
                            setSelectedCategory(cat);
                            setActiveTab('menu');
                          }}
                          className={`min-h-[64px] px-3.5 py-3 rounded-2xl text-left transition-all active:scale-[0.97] cursor-pointer flex items-center justify-between gap-2.5 ${
                            isSelected
                              ? 'bg-[#172B4D] text-white shadow-[0_10px_24px_-8px_rgba(23,43,77,0.45)]'
                              : 'bg-white text-[#172B4D] border border-black/[0.06] shadow-2xs hover:bg-slate-50'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <p
                              className={`font-display font-bold text-[14px] leading-snug truncate ${
                                isSelected ? 'text-white' : 'text-[#172B4D]'
                              }`}
                            >
                              {cat}
                            </p>
                            <p
                              className={`text-[12px] mt-0.5 font-medium tabular-nums ${
                                isSelected ? 'text-slate-300' : 'text-slate-400'
                              }`}
                            >
                              {count} {count === 1 ? 'item' : 'items'}
                            </p>
                          </div>

                          <div
                            className={`w-10 h-10 rounded-xl overflow-hidden shrink-0 flex items-center justify-center ${
                              isSelected ? 'bg-white/10 ring-1 ring-white/15' : 'bg-slate-100'
                            }`}
                          >
                            {catThumbUrl ? (
                              <FoodImage
                                src={catThumbUrl}
                                alt={cat}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Grid2x2
                                className={`w-4 h-4 ${
                                  isSelected ? 'text-white/75' : 'text-slate-400'
                                }`}
                              />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              ) : (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="scroll-x-snap pb-1 max-w-full" role="tablist" aria-label="Menu categories">
                    {['All', ...categories].map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSelectedCategory(cat)}
                        className={`min-h-[36px] px-3.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                          selectedCategory === cat
                            ? 'bg-slate-900 text-white shadow-xs'
                            : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>

                  <div className="inline-flex p-0.5 bg-slate-100 border border-slate-200 rounded-lg self-start shrink-0">
                    {[
                      { id: 'all', label: 'All' },
                      { id: 'veg', label: 'Veg' },
                      { id: 'nonveg', label: 'Non-Veg' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setDietFilter(opt.id as 'all' | 'veg' | 'nonveg')}
                        className={`min-h-[30px] px-3 py-1 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                          dietFilter === opt.id
                            ? 'bg-white text-slate-900 shadow-xs font-semibold'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* B & C. COMPACT MOBILE FOOD CARDS WITH SWIGGY-STYLE STEPPER */}
            {activeTab !== 'categories' && (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3 relative">
                  <AnimatePresence initial={false} mode="popLayout">
                    {filteredMenuItems.length === 0 ? (
                      <motion.div
                        key="empty-menu-results"
                        initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                        animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
                        exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                        transition={{
                          duration: reducedMotion ? 0 : MOTION_DURATIONS.normal,
                          ease: MOTION_EASINGS.easeOutQuart,
                        }}
                        className="col-span-full bg-white border border-slate-200 rounded-2xl p-8 text-center"
                      >
                        <p className="text-sm font-semibold text-[#172B4D]">
                          No dishes match your search
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                            setSelectedCategory('All');
                            setDietFilter('all');
                          }}
                          className="mt-2.5 text-xs font-semibold text-[#087F5B] cursor-pointer"
                        >
                          Clear filters
                        </button>
                      </motion.div>
                    ) : (
                      filteredMenuItems.map((item) => {
                        const inCartQty = cart
                          .filter((ci) => ci.menuItemId === item.id)
                          .reduce((s, ci) => s + ci.quantity, 0);
                        const isCustomizable = hasConfiguredCustomizations(item);

                        return (
                          <motion.article
                            key={item.id}
                            layout={reducedMotion ? false : 'position'}
                            initial={reducedMotion ? false : { opacity: 0, y: 6 }}
                            animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
                            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                            transition={{
                              duration: reducedMotion ? 0 : MOTION_DURATIONS.normal,
                              ease: MOTION_EASINGS.easeOutQuart,
                            }}
                            className={`bg-white border border-slate-200 rounded-xl p-3 flex gap-3 justify-between items-start card-interactive ${
                              !item.available ? 'opacity-65' : ''
                            }`}
                          >
                            {/* LEFT: Veg Indicator, Dish Name, Price, Concise Description & Options */}
                            <div className="flex-1 min-w-0 flex flex-col justify-between self-stretch">
                              <div>
                                <button
                                  type="button"
                                  onClick={() => openCustomizationSheet(item, null)}
                                  disabled={!item.available}
                                  className="w-full text-left cursor-pointer disabled:cursor-default group"
                                >
                                  <div className="flex items-center gap-1.5">
                                    <VegIndicator isVeg={item.isVeg} />
                                    <h2 className="font-display font-bold text-[#172B4D] group-hover:text-[#087F5B] text-[14px] sm:text-[15px] leading-snug truncate transition-colors">
                                      {item.name}
                                    </h2>
                                  </div>

                                  <div className="mt-1 flex items-center gap-1.5">
                                    <span className="font-mono font-bold text-[#172B4D] text-[14px] sm:text-[15px] tabular-nums">
                                      {formatCurrency(item.price, cur)}
                                    </span>
                                    <span className="text-[11px] text-slate-400">
                                      · {item.prepTimeMinutes} min
                                      {!item.available ? ' · Sold out' : ''}
                                    </span>
                                  </div>

                                  <p className="mt-1 text-xs text-slate-600 leading-[1.35] line-clamp-2">
                                    {item.description}
                                  </p>
                                </button>
                              </div>

                              {item.available && isCustomizable && (
                                <div className="mt-2 flex items-center">
                                  <button
                                    type="button"
                                    onClick={() => openCustomizationSheet(item, null)}
                                    aria-label={`Customize ${item.name}`}
                                    className="min-h-[32px] px-2.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-md inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                                  >
                                    <SlidersHorizontal className="w-3 h-3 text-slate-500" />
                                    Customise
                                  </button>
                                </div>
                              )}
                            </div>

                            {/* RIGHT: Compact Food Image + Anchored Swiggy-Style Add / Qty Stepper */}
                            <div className="w-[96px] sm:w-[106px] shrink-0 flex flex-col items-center">
                              <button
                                type="button"
                                onClick={() => openCustomizationSheet(item, null)}
                                disabled={!item.available}
                                aria-label={`View details for ${item.name}`}
                                className="w-[96px] h-[84px] sm:w-[106px] sm:h-[92px] rounded-xl overflow-hidden bg-slate-100 border border-slate-100 block cursor-pointer disabled:cursor-default"
                              >
                                <FoodImage
                                  src={item.imageUrl}
                                  alt={item.name}
                                  className="w-full h-full"
                                />
                              </button>

                              {item.available ? (
                                <div className="-mt-3.5 relative z-10 w-[88px] sm:w-[94px]">
                                  {inCartQty === 0 ? (
                                    <button
                                      type="button"
                                      onClick={() => handlePrimaryAddClick(item)}
                                      aria-label={`Add ${item.name} to cart`}
                                      className="w-full min-h-[36px] px-2.5 text-xs font-bold text-white bg-[#087F5B] hover:bg-[#06674A] active:scale-[0.98] rounded-lg ring-2 ring-white shadow-sm cursor-pointer whitespace-nowrap transition-all touch-manipulation flex items-center justify-center"
                                    >
                                      + Add
                                    </button>
                                  ) : (
                                    <div
                                      className="w-full inline-flex items-center justify-between bg-[#087F5B] text-white rounded-lg ring-2 ring-white shadow-sm overflow-hidden min-h-[36px] touch-manipulation"
                                      role="group"
                                      aria-label={`Quantity controls for ${item.name}`}
                                    >
                                      <button
                                        type="button"
                                        onClick={() => handleMenuCardDecrement(item)}
                                        aria-label={`Decrease ${item.name} quantity`}
                                        className="min-h-[36px] w-7 sm:w-8 flex items-center justify-center hover:bg-[#06674A] cursor-pointer"
                                      >
                                        <Minus className="w-3.5 h-3.5" />
                                      </button>
                                      <span
                                        className="min-w-[20px] text-center font-mono text-xs font-bold tabular-nums"
                                        aria-live="polite"
                                      >
                                        {inCartQty}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => handleMenuCardIncrement(item)}
                                        aria-label={`Increase ${item.name} quantity`}
                                        className="min-h-[36px] w-7 sm:w-8 flex items-center justify-center hover:bg-[#06674A] cursor-pointer"
                                      >
                                        <Plus className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="mt-1.5 text-[11px] font-semibold text-slate-400">
                                  Sold Out
                                </span>
                              )}
                            </div>
                          </motion.article>
                        );
                      })
                    )}
                  </AnimatePresence>
                </div>
              </>
            )}
          </>
        )}

        {/* CART & CHECKOUT TAB */}
        {activeTab === 'cart' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <section className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
              <div className="flex items-center justify-between pb-3.5 border-b border-slate-100">
                <div>
                  <h1 className="font-display text-lg font-bold text-[#172B4D]">Your Cart</h1>
                  <p className="text-xs text-slate-500">
                    {restaurant.name} · Table {table.tableNumber}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('menu')}
                  className="text-xs font-semibold text-[#087F5B] hover:text-[#06674A] cursor-pointer"
                >
                  + Add more items
                </button>
              </div>

              {cart.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 px-4 text-center space-y-5">
                  <div className="relative">
                    <div className="w-20 h-20 rounded-[22px] bg-gradient-to-br from-slate-100 to-slate-200/80 flex items-center justify-center shadow-inner">
                      <ShoppingBag className="w-9 h-9 text-slate-400" />
                    </div>
                    <div className="absolute -top-1.5 -right-1.5 w-6 h-6 rounded-full bg-[#087F5B] flex items-center justify-center shadow-md">
                      <Plus className="w-3 h-3 text-white" />
                    </div>
                  </div>
                  <div className="space-y-1.5 max-w-[220px]">
                    <p className="font-display text-[17px] font-bold text-[#172B4D] leading-snug">Your cart is empty</p>
                    <p className="text-[13px] text-slate-500 leading-relaxed">
                      Browse the menu to add freshly prepared dishes to your order.
                    </p>
                  </div>
                  <motion.button
                    type="button"
                    onClick={() => setActiveTab('menu')}
                    whileHover={{ scale: 1.03 }}
                    whileTap={{ scale: 0.97 }}
                    transition={{ duration: 0.14 }}
                    className="inline-flex items-center gap-2 px-6 py-3 bg-[#087F5B] hover:bg-[#06674A] text-white text-[14px] font-semibold rounded-full shadow-md cursor-pointer transition-colors"
                  >
                    <UtensilsCrossed className="w-4 h-4" />
                    Browse Menu
                  </motion.button>
                </div>
              ) : (
                <div className="space-y-3">
                  {cart.map((ci) => {
                    const unit = calculateCartItemUnitPrice(
                      ci.basePrice,
                      ci.selectedCustomizations
                    );
                    const fullMenuItem = menuItems.find((m) => m.id === ci.menuItemId);

                    return (
                      <div
                        key={ci.cartItemId}
                        className="bg-[#EDEDED]/70 sm:bg-[#EDEDED]/90 rounded-[22px] p-3.5 sm:p-4 border border-slate-200/60 shadow-xs space-y-3 card-interactive"
                      >
                        {/* Top: Thumbnail, Title, Price each, Trash Icon */}
                        <div className="flex items-start gap-3">
                          {/* iOS Rounded Food Image Thumbnail */}
                          <div className="w-[68px] h-[68px] sm:w-[74px] sm:h-[74px] rounded-[18px] overflow-hidden bg-white shadow-xs border border-slate-200/50 shrink-0">
                            <FoodImage src={ci.imageUrl} alt={ci.name} className="w-full h-full object-cover" />
                          </div>

                          <div className="min-w-0 flex-1 pt-0.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <h3 className="font-serif font-bold text-sm sm:text-base text-slate-900 leading-snug line-clamp-2">
                                  {ci.name}
                                </h3>
                                <p className="font-mono text-xs text-slate-500 mt-1 tabular-nums">
                                  {formatCurrency(unit, cur)} each
                                </p>
                              </div>

                              {/* Subtle Trash Icon */}
                              <button
                                type="button"
                                onClick={() => handleRemoveCartItem(ci.cartItemId)}
                                aria-label={`Remove ${ci.name}`}
                                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-white/60 transition-colors cursor-pointer shrink-0 -mr-1 -mt-1"
                              >
                                <Trash2 className="w-4 h-4 stroke-[1.6]" />
                              </button>
                            </div>

                            {ci.selectedCustomizations.length > 0 && (
                              <p className="text-[11px] text-slate-600 mt-1">
                                {ci.selectedCustomizations.map((c) => c.choiceLabel).join(' · ')}
                              </p>
                            )}
                            {ci.specialInstructions && (
                              <p className="text-[11px] text-amber-800 mt-0.5">
                                Note: {ci.specialInstructions}
                              </p>
                            )}

                            {fullMenuItem && (
                              <div className="mt-1 flex items-center gap-2 flex-wrap">
                                <button
                                  type="button"
                                  onClick={() => openCustomizationSheet(fullMenuItem, ci)}
                                  className="text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:underline cursor-pointer"
                                >
                                  {hasConfiguredCustomizations(fullMenuItem)
                                    ? 'Customise'
                                    : 'Edit note'}
                                </button>
                                {!validateCustomizationSelections(
                                  fullMenuItem.customizations,
                                  ci.selectedCustomizations
                                ).valid && (
                                  <span className="text-[10px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded-full">
                                    Required option needed
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Bottom Row: iOS Quantity Stepper on left & ITEM TOTAL on right */}
                        <div className="pt-2 border-t border-slate-300/40 flex items-center justify-between gap-3">
                          {/* iOS Pill Stepper */}
                          <div
                            className="inline-flex items-center bg-slate-200/70 rounded-2xl p-1 gap-2 shrink-0 border border-slate-300/60"
                            role="group"
                            aria-label="Item quantity"
                          >
                            <button
                              type="button"
                              onClick={() => handleUpdateQty(ci.cartItemId, -1)}
                              aria-label={`Decrease quantity of ${ci.name}`}
                              className="w-7 h-7 rounded-xl bg-white shadow-xs flex items-center justify-center text-slate-700 hover:text-[#087F5B] hover:bg-slate-50 active:scale-95 transition-all cursor-pointer"
                            >
                              <Minus className="w-3.5 h-3.5 stroke-[2.2]" />
                            </button>

                            <span
                              className="w-4 text-center font-bold text-xs text-slate-900 tabular-nums"
                              aria-live="polite"
                            >
                              {ci.quantity}
                            </span>

                            <button
                              type="button"
                              onClick={() => handleUpdateQty(ci.cartItemId, 1)}
                              aria-label={`Increase quantity of ${ci.name}`}
                              className="w-7 h-7 rounded-xl bg-white shadow-xs flex items-center justify-center text-slate-700 hover:text-[#087F5B] hover:bg-slate-50 active:scale-95 transition-all cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5 stroke-[2.2]" />
                            </button>
                          </div>

                          {/* Item Total label and amount */}
                          <div className="text-right">
                            <span className="text-[10px] uppercase font-bold tracking-wider text-slate-500 block">
                              ITEM TOTAL
                            </span>
                            <span className="font-mono text-sm sm:text-base font-bold text-slate-900 tabular-nums">
                              {formatCurrency(unit * ci.quantity, cur)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Checkout Form: Pricing + Mandatory Customer Details + Payment Method (iOS Inset Grouped Style) */}
            {cart.length > 0 && (
              <form
                onSubmit={handleCheckoutSubmit}
                noValidate
                className="lg:col-span-5 bg-white border border-slate-200/90 rounded-[24px] p-4 sm:p-5 space-y-4 self-start shadow-xs"
              >
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Bill Summary &amp; Checkout
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Table {table.tableNumber} · Est. preparation {pricing.estimatedPrepMinutes} mins
                  </p>
                </div>

                {/* iOS Grouped Pricing Breakdown */}
                <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3.5 space-y-2 text-xs">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal ({pricing.itemCount} items)</span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {formatCurrency(pricing.subtotal, cur)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>
                      {restaurant.settings.taxLabel} ({taxRate}%)
                    </span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {formatCurrency(pricing.taxAmount, cur)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-900 font-bold text-sm pt-2 border-t border-slate-200/70">
                    <span>Total Amount</span>
                    <span className="text-[#087F5B] tabular-nums text-base">
                      {formatCurrency(pricing.totalAmount, cur)}
                    </span>
                  </div>
                </div>

                {/* iOS Grouped Customer Details Inputs */}
                <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3.5 space-y-3">
                  <div>
                    <label
                      htmlFor="guest-name"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Your Name <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="guest-name"
                      type="text"
                      autoComplete="name"
                      required
                      value={customerName}
                      onChange={(e) => {
                        setCustomerName(e.target.value);
                        if (checkoutErrors.customerName) {
                          setCheckoutErrors((prev) => {
                            const copy = { ...prev };
                            delete copy.customerName;
                            return copy;
                          });
                        }
                      }}
                      placeholder="Enter your full name"
                      className={`w-full min-h-[42px] px-3.5 text-xs sm:text-sm bg-white border rounded-xl focus:outline-none focus:ring-1 focus:ring-[#087F5B] ${
                        checkoutErrors.customerName ? 'border-red-400 bg-red-50/30' : 'border-slate-300'
                      }`}
                    />
                    {checkoutErrors.customerName && (
                      <p role="alert" className="text-xs text-red-600 mt-1">
                        {checkoutErrors.customerName}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="guest-phone"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Mobile Number <span className="text-red-500">*</span>
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="guest-phone"
                        type="tel"
                        inputMode="numeric"
                        autoComplete="tel"
                        maxLength={14}
                        required
                        value={customerPhone}
                        onChange={(e) => {
                          setCustomerPhone(e.target.value);
                          setOtpVerified(false);
                          setOtpSent(false);
                          setOtpInput('');
                          setOtpDevHint(null);
                          if (checkoutErrors.customerPhone || checkoutErrors.otp) {
                            setCheckoutErrors((prev) => {
                              const copy = { ...prev };
                              delete copy.customerPhone;
                              delete copy.otp;
                              return copy;
                            });
                          }
                        }}
                        placeholder="10-digit mobile"
                        className={`flex-1 min-h-[42px] px-3.5 text-xs sm:text-sm bg-white border rounded-xl focus:outline-none focus:ring-1 focus:ring-[#087F5B] ${
                          checkoutErrors.customerPhone
                            ? 'border-red-400 bg-red-50/30'
                            : 'border-slate-300'
                        }`}
                      />
                      {restaurant.settings.customerSettings.otpVerificationEnabled && (
                        <button
                          type="button"
                          disabled={otpSending}
                          onClick={handleSendOtp}
                          className="px-3 min-h-[42px] text-xs font-semibold text-[#087F5B] bg-white border border-slate-300 rounded-xl hover:bg-slate-50 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                        >
                          {otpSending ? 'Sending...' : otpSent ? 'Resend' : 'Send OTP'}
                        </button>
                      )}
                    </div>
                    {checkoutErrors.customerPhone && (
                      <p role="alert" className="text-xs text-red-600 mt-1">
                        {checkoutErrors.customerPhone}
                      </p>
                    )}
                    {restaurant.settings.customerSettings.otpVerificationEnabled &&
                      !otpSent &&
                      checkoutErrors.otp && (
                        <p role="alert" className="text-xs text-red-600 mt-1">
                          {checkoutErrors.otp}
                        </p>
                      )}
                  </div>

                  {restaurant.settings.customerSettings.otpVerificationEnabled && otpSent && (
                    <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2">
                      <label htmlFor="guest-otp" className="block text-xs font-semibold text-slate-700">
                        {backendMode
                          ? otpDevHint
                            ? `Enter 6-digit SMS OTP (Dev code: ${otpDevHint})`
                            : 'Enter 6-digit SMS verification OTP'
                          : 'Enter OTP (demo: 1234)'}
                      </label>
                      <div className="flex gap-2">
                        <input
                          id="guest-otp"
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          disabled={otpVerified}
                          value={otpInput}
                          onChange={(e) => setOtpInput(e.target.value)}
                          placeholder={backendMode ? '6-digit OTP' : '1234'}
                          className="flex-1 min-h-[38px] px-3 text-sm font-mono border border-slate-300 rounded-lg bg-white disabled:bg-slate-50"
                        />
                        <button
                          type="button"
                          disabled={otpVerifying || otpVerified}
                          onClick={handleVerifyOtp}
                          className={`px-3 text-xs font-semibold text-white rounded-lg cursor-pointer disabled:opacity-75 ${
                            otpVerified ? 'bg-[#087F5B]' : 'bg-slate-900'
                          }`}
                        >
                          {otpVerifying ? 'Verifying...' : otpVerified ? 'Verified' : 'Verify'}
                        </button>
                      </div>
                      {checkoutErrors.otp && (
                        <p role="alert" className="text-xs text-red-600">{checkoutErrors.otp}</p>
                      )}
                    </div>
                  )}
                </div>

                {/* PAYMENT METHOD SELECTION - Clean iOS Style Group */}
                <fieldset className="space-y-1.5 pt-1">
                  <legend className="text-xs font-semibold text-slate-800 mb-1.5">
                    Payment Method
                  </legend>
                  {availablePaymentMethods.length === 0 ? (
                    <div
                      role="alert"
                      className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1"
                    >
                      <p className="font-bold">Payment Options Unavailable</p>
                      <p className="leading-relaxed">
                        {liveBackendMenu?.paymentUnavailableReason ||
                          'Neither online payment nor pay-at-restaurant checkout is currently active for this restaurant. Please check with your server.'}
                      </p>
                    </div>
                  ) : (
                    <div className="bg-slate-50 border border-slate-200/90 rounded-2xl overflow-hidden divide-y divide-slate-200/70">
                      {availablePaymentMethods.includes('Online Payment') && (
                        <label
                          className={`flex items-start gap-3 p-3.5 cursor-pointer transition-colors ${
                            selectedPaymentMethod === 'Online Payment'
                              ? 'bg-white'
                              : 'hover:bg-slate-100/50'
                          }`}
                        >
                          <input
                            type="radio"
                            name="customer-payment-method"
                            value="Online Payment"
                            checked={selectedPaymentMethod === 'Online Payment'}
                            onChange={() => setSelectedPaymentMethod('Online Payment')}
                            className="mt-0.5 accent-[#087F5B] w-4 h-4 cursor-pointer"
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-slate-900 inline-flex items-center gap-1.5">
                                Online Payment
                              </span>
                              <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                                UPI / Cards
                              </span>
                            </div>
                            {/* Real official payment app & rail logos */}
                            <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                              <UpiLogo className="h-3.5 w-auto" />
                              <GPayBadge className="h-4 w-auto" />
                              <CardsBadge className="h-3.5 w-auto" />
                              <span className="text-slate-300">|</span>
                              <RazorpayBadge className="h-3.5 w-auto opacity-80" />
                            </div>
                          </div>
                        </label>
                      )}

                      {availablePaymentMethods.includes('Pay at Restaurant') && (
                        <label
                          className={`flex items-start gap-3 p-3.5 cursor-pointer transition-colors ${
                            selectedPaymentMethod === 'Pay at Restaurant'
                              ? 'bg-white'
                              : 'hover:bg-slate-100/50'
                          }`}
                        >
                          <input
                            type="radio"
                            name="customer-payment-method"
                            value="Pay at Restaurant"
                            checked={selectedPaymentMethod === 'Pay at Restaurant'}
                            onChange={() => setSelectedPaymentMethod('Pay at Restaurant')}
                            className="mt-0.5 accent-[#087F5B] w-4 h-4 cursor-pointer"
                          />
                          <div className="flex-1 min-w-0">
                            <span className="text-xs font-semibold text-slate-900 inline-flex items-center gap-2">
                              <Store className="w-4 h-4 text-slate-600" />
                              Pay at Restaurant
                            </span>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              Pay via cash, card, or UPI at the table or cashier desk after dining.
                            </p>
                          </div>
                        </label>
                      )}
                    </div>
                  )}
                </fieldset>

                {hasUnavailableInCart && (
                  <div
                    role="alert"
                    className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 space-y-1"
                  >
                    <p className="font-bold">Unavailable items in your cart</p>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {cartReconciliation.unavailableItems.map((u) => (
                        <li key={u.cartItemId}>
                          <strong>{u.name}:</strong> {u.reason}
                        </li>
                      ))}
                    </ul>
                    <p className="text-[11px] text-red-700 pt-0.5">
                      Please remove unavailable items before checkout.
                    </p>
                  </div>
                )}

                {hasPriceChangesInCart && (
                  <div
                    role="alert"
                    className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2"
                  >
                    <p className="font-bold">Menu prices updated</p>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {cartReconciliation.priceChanges.map((p) => (
                        <li key={p.cartItemId}>
                          <strong>{p.name}:</strong>{' '}
                          {formatCurrency(p.previousBasePrice + p.previousDeltaTotal, cur)} →{' '}
                          <strong>{formatCurrency(p.currentBasePrice + p.currentDeltaTotal, cur)}</strong>
                        </li>
                      ))}
                    </ul>
                    <label className="flex items-center gap-2 pt-1 cursor-pointer font-semibold">
                      <input
                        type="checkbox"
                        checked={!needsPriceAcceptance}
                        onChange={(e) =>
                          setAcceptedPriceChangeSig(e.target.checked ? priceChangeSignature : null)
                        }
                        className="accent-[#087F5B] w-4 h-4 cursor-pointer"
                      />
                      <span>I accept the updated menu prices</span>
                    </label>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={
                    isSubmittingOrder ||
                    !pwa.isOnline ||
                    hasUnavailableInCart ||
                    needsPriceAcceptance ||
                    availablePaymentMethods.length === 0
                  }
                  className="w-full min-h-[48px] px-5 text-sm font-bold text-white bg-[#087F5B] hover:bg-[#06674A] disabled:opacity-60 disabled:cursor-not-allowed rounded-xl transition-colors cursor-pointer"
                >
                  {!pwa.isOnline
                    ? 'Offline — Reconnect to Place Order'
                    : availablePaymentMethods.length === 0
                    ? 'Payments Currently Unavailable'
                    : hasUnavailableInCart
                    ? 'Remove Unavailable Items to Checkout'
                    : needsPriceAcceptance
                    ? 'Accept Updated Prices to Continue'
                    : isSubmittingOrder
                    ? 'Submitting Order...'
                    : selectedPaymentMethod === 'Online Payment'
                    ? `Proceed to Online Payment · ${formatCurrency(pricing.totalAmount, cur)}`
                    : `Place Order (Pay at Restaurant) · ${formatCurrency(pricing.totalAmount, cur)}`}
                </button>
              </form>
            )}
          </div>
        )}

        {/* MY ORDERS & LIVE TRACKING TAB */}
        {activeTab === 'orders' && (
          <div className="space-y-4 max-w-2xl mx-auto">
            {confirmedOrder && (
              <>
                <motion.div
                  initial={{ opacity: 0, y: -10, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] as [number, number, number, number] }}
                  className="bg-gradient-to-r from-emerald-50 to-teal-50 border border-emerald-200/80 rounded-2xl p-4 flex items-start gap-3 shadow-sm"
                >
                  <div className="w-8 h-8 rounded-full bg-[#087F5B] flex items-center justify-center shrink-0 mt-0.5 shadow-sm">
                    <CheckCircle2 className="w-4 h-4 text-white" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display text-sm sm:text-base font-bold text-[#172B4D]">
                      {confirmedOrder.paymentStatus === 'Paid'
                        ? 'Payment Confirmed & Order Placed!'
                        : 'Order Successfully Placed!'}
                    </h2>
                    <p className="text-xs text-slate-600 mt-1 font-mono">
                      Order <strong>{formatOrderDisplayId(confirmedOrder)}</strong> · Table{' '}
                      {confirmedOrder.tableNumber} ·{' '}
                      {confirmedOrder.orderPaymentMethod ?? 'Online Payment'} (
                      {confirmedOrder.paymentStatus})
                    </p>
                    {confirmedOrder.onlinePaymentRef && (
                      <p className="text-[11px] text-[#087F5B] font-mono mt-0.5">
                        Demo Payment Ref: {confirmedOrder.onlinePaymentRef}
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

            {mySessionOrders.length === 0 ? (
              <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
                <div className="flex items-center justify-between pb-3.5 border-b border-slate-100">
                  <div>
                    <h1 className="font-display text-lg font-bold text-[#172B4D]">My Orders</h1>
                    <p className="text-xs text-slate-500">
                      {restaurant.name} · Table {table.tableNumber}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('menu')}
                    className="text-xs font-semibold text-[#087F5B] hover:text-[#06674A] cursor-pointer whitespace-nowrap"
                  >
                    + Order more
                  </button>
                </div>

                <div className="flex flex-col items-center justify-center py-12 px-4 text-center space-y-5">
                  <div className="relative">
                    <div className="w-20 h-20 rounded-[22px] bg-gradient-to-br from-slate-100 to-slate-200/80 flex items-center justify-center shadow-inner">
                      <ClipboardList className="w-9 h-9 text-slate-400" />
                    </div>
                    <div className="absolute -top-1.5 -right-1.5 w-6 h-6 rounded-full bg-[#087F5B] flex items-center justify-center shadow-md">
                      <Clock className="w-3 h-3 text-white" />
                    </div>
                  </div>
                  <div className="space-y-1.5 max-w-[230px]">
                    <p className="font-display text-[17px] font-bold text-[#172B4D] leading-snug">
                      No orders yet
                    </p>
                    <p className="text-[13px] text-slate-500 leading-relaxed">
                      Browse the menu to place your first order and track it live from kitchen to table.
                    </p>
                  </div>
                  <motion.button
                    type="button"
                    onClick={() => setActiveTab('menu')}
                    whileHover={{ scale: 1.03 }}
                    whileTap={{ scale: 0.97 }}
                    transition={{ duration: 0.14 }}
                    className="inline-flex items-center gap-2 px-6 py-3 bg-[#087F5B] hover:bg-[#06674A] text-white text-[14px] font-semibold rounded-full shadow-md cursor-pointer transition-colors"
                  >
                    <UtensilsCrossed className="w-4 h-4" />
                    Browse Menu
                  </motion.button>
                </div>
              </section>
            ) : (
              <>
                <div className="flex items-end justify-between pt-1 pb-0.5">
                  <div>
                    <h1 className="font-display text-[22px] font-bold text-[#172B4D] leading-tight tracking-tight">
                      My Orders
                    </h1>
                    <p className="text-[13px] text-slate-500 mt-0.5 leading-snug">
                      Table {table.tableNumber} · Live kitchen updates
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('menu')}
                    className="text-[13px] font-semibold text-[#087F5B] cursor-pointer active:opacity-60 transition-opacity whitespace-nowrap mb-0.5"
                  >
                    + Order more
                  </button>
                </div>

                <div className="space-y-4">
                  {mySessionOrders.map((order) => {
                    const activeIdx = getCustomerTrackingStepIndex(order.status);
                    return (
                      <article
                        key={order.id}
                        className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4"
                      >
                      <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-slate-100">
                        <div>
                          <p className="font-mono text-base font-bold text-[#172B4D]">
                            {formatOrderDisplayId(order)}
                          </p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {restaurant.name} · Table {order.tableNumber}
                            {order.customerName ? ` · ${order.customerName}` : ''}
                          </p>
                          <p className="text-[11px] text-slate-500 mt-1">
                            Payment: <strong>{order.orderPaymentMethod ?? 'Pay at Restaurant'}</strong>{' '}
                            · <StatusLabel status={order.paymentStatus} />
                          </p>
                        </div>
                        <div className="text-right">
                          <StatusLabel status={order.status} />
                          {order.status !== 'Cancelled' && order.status !== 'Awaiting Payment' && (
                            <p className="text-xs text-slate-500 mt-1 flex items-center justify-end gap-1 font-mono">
                              <Clock className="w-3 h-3" />
                              Est. {order.estimatedPrepMinutes} min
                            </p>
                          )}
                        </div>
                      </div>

                      {order.status === 'Awaiting Payment' ? (
                        <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 space-y-2.5">
                          <div>
                            <p className="text-xs font-bold uppercase tracking-wide text-amber-800">
                              Payment Pending Confirmation
                            </p>
                            <p className="text-xs text-amber-900 mt-1 leading-relaxed">
                              Your order has not entered the kitchen yet. Complete your online payment
                              to send it to the kitchen immediately.
                            </p>
                          </div>
                          {retryPaymentError?.orderId === order.id && (
                            <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
                              {retryPaymentError.message}
                            </p>
                          )}
                          {backendMode && (
                            <button
                              type="button"
                              disabled={retryingOrderId === order.id}
                              onClick={() => void handleRetryOnlinePayment(order)}
                              className="inline-flex items-center justify-center px-3.5 py-2 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] rounded-lg cursor-pointer disabled:opacity-50"
                            >
                              {retryingOrderId === order.id
                                ? 'Opening Razorpay...'
                                : `Complete Online Payment · ${formatCurrency(order.totalAmount, cur)}`}
                            </button>
                          )}
                        </div>
                      ) : order.status === 'Cancelled' ? (
                        (() => {
                          const notice = formatCustomerCancellationNotice(order);
                          return (
                            <div className="rounded-xl border border-red-200/80 bg-red-50/70 p-3.5 space-y-2">
                              <div>
                                <p className="text-xs font-bold uppercase tracking-wide text-red-700">
                                  {notice.headline}
                                </p>
                                <p className="text-sm font-medium text-[#172B4D] mt-1">
                                  {notice.reasonText}
                                </p>
                              </div>
                              <p className="text-xs text-slate-600 leading-relaxed">
                                {notice.reassuranceText}
                              </p>
                              <div className="pt-0.5">
                                <button
                                  type="button"
                                  onClick={() => setActiveTab('menu')}
                                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#087F5B] hover:text-[#06674A] cursor-pointer"
                                >
                                  Browse Available Menu
                                </button>
                              </div>
                            </div>
                          );
                        })()
                      ) : (
                        <ol
                          className="space-y-2.5"
                          aria-label={`Order ${formatOrderDisplayId(order)} progress`}
                        >
                          {TRACKING_STEPS.map((step, idx) => {
                            const completed = idx <= activeIdx;
                            const isCurrent = idx === activeIdx;
                            return (
                              <li key={step.label} className="flex items-start gap-3">
                                <span
                                  className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 mt-0.5 ${
                                    completed
                                      ? 'bg-[#087F5B] text-white'
                                      : 'bg-slate-100 text-slate-400 border border-slate-200'
                                  }`}
                                >
                                  {idx + 1}
                                </span>
                                <div>
                                  <p
                                    className={`text-sm font-semibold ${
                                      isCurrent
                                        ? 'text-[#087F5B]'
                                        : completed
                                        ? 'text-[#172B4D]'
                                        : 'text-slate-400'
                                    }`}
                                  >
                                    {step.label}
                                  </p>
                                  <p className="text-xs text-slate-500">{step.desc}</p>
                                </div>
                              </li>
                            );
                          })}
                        </ol>
                      )}

                      <div className="pt-3.5 border-t border-slate-100 space-y-1.5 text-xs">
                        {order.items.map((oi) => (
                          <div key={oi.id} className="flex justify-between text-slate-700">
                            <span>
                              {oi.quantity}× {oi.name}
                              {oi.selectedCustomizations.length > 0 && (
                                <span className="text-slate-400">
                                  {' '}
                                  ({oi.selectedCustomizations.map((c) => c.choiceLabel).join(', ')})
                                </span>
                              )}
                            </span>
                            <span className="font-mono tabular-nums">
                              {formatCurrency(oi.unitPrice * oi.quantity, cur)}
                            </span>
                          </div>
                        ))}
                        <div className="flex justify-between font-bold text-[#172B4D] pt-2 border-t border-slate-100 text-sm">
                          <span>Total (incl. {restaurant.settings.taxLabel})</span>
                          <span className="font-mono text-[#087F5B] tabular-nums">
                            {formatCurrency(order.totalAmount, cur)}
                          </span>
                        </div>
                      </div>
                    </article>
                  );
                })}
                </div>
              </>
            )}
          </div>
        )}
        </motion.div>
        </AnimatePresence>
      </main>

      {/* C. STICKY BOTTOM CART SUMMARY BAR (SWIGGY-STYLE) */}
      <AnimatePresence>
        {showStickyCartBar && (
          <motion.div
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1, transition: { duration: 0.28, ease: [0.16, 1, 0.3, 1] as [number, number, number, number] } }}
            exit={{ y: 80, opacity: 0, transition: { duration: 0.18, ease: [0.4, 0, 1, 1] as [number, number, number, number] } }}
            className="fixed bottom-[calc(56px+env(safe-area-inset-bottom,0px))] left-0 right-0 z-35 px-3 pb-2 pointer-events-none"
          >
          <div className="max-w-5xl mx-auto pointer-events-auto">
            <motion.button
              type="button"
              onClick={() => setActiveTab('cart')}
              whileHover={{ scale: 1.012 }}
              whileTap={{ scale: 0.98 }}
              transition={{ duration: 0.12 }}
              aria-label={`View Cart, ${pricing.itemCount} ${
                pricing.itemCount === 1 ? 'Item' : 'Items'
              }, ${formatCurrency(pricing.totalAmount, cur)}`}
              className="w-full min-h-[48px] px-3.5 sm:px-4 py-2.5 bg-[#087F5B] hover:bg-[#06674A] text-white rounded-xl shadow-lg flex items-center justify-between gap-2 cursor-pointer transition-colors"
            >
              <span className="flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm font-bold min-w-0">
                <ShoppingBag className="w-4 h-4 shrink-0" />
                <span className="whitespace-nowrap">
                  {pricing.itemCount} {pricing.itemCount === 1 ? 'Item' : 'Items'}
                </span>
                <span className="opacity-60">|</span>
                <span className="font-mono tabular-nums whitespace-nowrap">
                  {formatCurrency(pricing.totalAmount, cur)}
                </span>
              </span>
              <span className="text-xs sm:text-sm font-bold tracking-tight whitespace-nowrap shrink-0">
                View Cart →
              </span>
            </motion.button>
          </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Customer Mobile-First Bottom Navigation (NO Admin / Owner links) */}
      <nav
        aria-label="Customer Navigation"
        className="fixed bottom-0 left-0 right-0 z-40 min-h-[56px] h-[calc(56px+env(safe-area-inset-bottom,0px))] pb-[env(safe-area-inset-bottom,0px)] bg-white/95 backdrop-blur-xl border-t border-slate-200/90 select-none"
      >
        <div className="max-w-5xl mx-auto h-[56px] grid grid-cols-5">
          {[
            { id: 'menu' as CustomerTab, label: 'Menu', icon: UtensilsCrossed, badge: 0 },
            { id: 'categories' as CustomerTab, label: 'Categories', icon: Grid2x2, badge: 0 },
            { id: 'search' as CustomerTab, label: 'Search', icon: Search, badge: 0 },
            {
              id: 'cart' as CustomerTab,
              label: 'Cart',
              icon: ShoppingBag,
              badge: pricing.itemCount,
            },
            {
              id: 'orders' as CustomerTab,
              label: 'Orders',
              icon: ClipboardList,
              badge: mySessionOrders.length,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  if (tab.id === 'search') {
                    window.setTimeout(() => searchInputRef.current?.focus(), 60);
                  }
                }}
                aria-label={tab.badge > 0 ? `${tab.label} (${tab.badge})` : tab.label}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[10px] sm:text-[11px] font-semibold transition-colors cursor-pointer ${
                  active ? 'text-[#087F5B]' : 'text-slate-500 hover:text-[#172B4D]'
                }`}
              >
                <span className="relative inline-flex items-center justify-center">
                  <Icon className="w-[19px] h-[19px]" />
                  <AnimatePresence>
                    {tab.badge > 0 && (
                      <motion.span
                        key={tab.badge}
                        initial={{ scale: 0.5, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={{ scale: 0.5, opacity: 0 }}
                        transition={{ type: 'spring', stiffness: 500, damping: 28 }}
                        className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#087F5B] text-white text-[9px] font-bold leading-none flex items-center justify-center ring-2 ring-white tabular-nums shadow-2xs"
                      >
                        {tab.badge > 99 ? '99+' : tab.badge}
                      </motion.span>
                    )}
                  </AnimatePresence>
                </span>
                <span className="truncate max-w-full px-0.5">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Food Customization Bottom Sheet */}
      {customizingItem && (
        <FoodCustomizationSheet
          item={customizingItem}
          currencySymbol={cur}
          initialCartItem={editingCartItem}
          onClose={() => {
            setCustomizingItem(null);
            setEditingCartItem(null);
          }}
          onConfirm={handleCustomizationConfirm}
        />
      )}

      {/* Prototype Online Payment Gateway Demo Modal */}
      {showDemoPaymentModal && (
        <DemoPaymentModal
          restaurantName={restaurant.name}
          tableNumber={table.tableNumber}
          customerName={customerName}
          customerPhone={customerPhone}
          amount={pricing.totalAmount}
          currencySymbol={cur}
          onClose={() => setShowDemoPaymentModal(false)}
          onPaymentSuccess={(ref) => finalizeOrder('Online Payment', 'Paid', ref)}
        />
      )}
    </div>
  );
};
