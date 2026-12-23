import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createInitialSeedState, DEFAULT_CATEGORIES } from '../domain/seedData';
import {
  ApiError,
  isBackendApiEnabled,
  isSubscriptionRequiredError,
  refreshStaffSessionTokens,
  serveqrApi,
  subscribeStaffAuthInvalidated,
  tokenStore,
} from '../services/apiClient';

export class UncertainSettlementError extends Error {
  constructor() {
    super('Payment confirmation was lost. Retry the same settlement to check its result.');
  }
}
import {
  DEFAULT_AUTH_SESSION,
  verifyStaffSessionWithBackend,
  type AuthSession,
} from '../services/staffSessionSync';
import {
  mapBackendAuditLogsToUiActivities,
  mapBackendMenuToUi,
  mapBackendOrderStatusToUi,
  mapBackendOrderToUi,
  mapBackendPlansToUi,
  mapBackendRestaurantToUi,
  mapBackendTableToUi,
  mapUiAccountStatusToBackend,
  mapUiOrderStatusToBackend,
  mapUiSubscriptionStatusToBackend,
} from '../services/mappers';
import {
  buildIsoRangeFromDates,
  syncBackendModifierGroups,
  syncBackendTaxRules,
  type BackendTaxRuleRef,
} from '../services/backendSyncHelpers';
import { serveqrSocket } from '../services/socketClient';
import { readRestaurantOrderPages, readUnpaidOrderPages, RESTAURANT_ORDER_PAGE_SIZE } from '../services/restaurantOrderPages';
import {
  addCategoryInState,
  calculateAuthoritativeBillTotals,
  calculateBillTotals,
  calculateCartItemUnitPrice,
  calculateOrderTotals,
  computeDefaultExpiryDate,
  deduplicateRestaurants,
  DEFAULT_ORDER_CANCELLATION_REASON,
  deleteCategoryInState,
  generateBillId,
  generateBranchId,
  generateInviteToken,
  generateOrderId,
  generateReceiptNumber,
  generateRestaurantId,
  generateTableId,
  getPlanConfig,
  normalizeSubscriptionStatus,
  renameCategoryInState,
  resolvePaymentStatus,
  resolveScannableQrOrigin,
  roundCurrency,
  slugifyRestaurantName,
  stripMockSeedWorkspaceData,
  SUBSCRIPTION_PLANS,
  syncAuthenticatedRestaurantWorkspaceState,
  updateCatalogPlanPriceWithoutMutatingTenants,
} from '../domain/serveqrLogic';
import type {
  Bill,
  BillingCycle,
  CartItem,
  DiningTable,
  MenuItem,
  Order,
  OrderCheckoutPaymentMethod,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  PlatformSettings,
  Restaurant,
  RestaurantSettings,
  RestaurantStatus,
  ServeQRState,
  SubscriptionPaymentStatus,
  SubscriptionPlan,
  SubscriptionStatus,
  TableStatus,
} from '../domain/types';

const STORAGE_KEY = 'serveqr_platform_state_v1';
const AUTH_STORAGE_KEY = 'serveqr_auth_session_v1';
const GUEST_SESSION_KEY = 'serveqr_guest_session_id';
const GUEST_CART_KEY = 'serveqr_guest_carts_v1';
const SYNC_CHANNEL_NAME = 'serveqr_realtime_sync';

export type { AuthSession };

const DEFAULT_AUTH: AuthSession = DEFAULT_AUTH_SESSION;

const INTERNAL_ERR_PATTERN =
  /(prisma|postgres|sql|stack|econnrefused|syntax error|unexpected token|relation "|column ")/i;

function getFriendlyStoreError(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim()) {
    const msg = err.message.trim();
    return INTERNAL_ERR_PATTERN.test(msg) ? fallback : msg;
  }
  return fallback;
}

function generatePublicRestaurantId(
  restaurants: { id: string }[],
  fallbackSeq: number
): string {
  let maxNum = 0;
  for (const r of restaurants) {
    const match = /^SR(\d+)$/i.exec(r.id);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n;
      }
    }
  }
  const nextNum = Math.max(maxNum + 1, Math.max(1, fallbackSeq - 1000));
  return `SR${String(nextNum).padStart(3, '0')}`;
}

export interface CreateRestaurantInput {
  name: string;
  logoText: string;
  logoColor: string;
  logoImageUrl?: string;
  businessType: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  ownerName: string;
  ownerEmail: string;
  ownerPhone: string;
  accountStatus?: RestaurantStatus;
  subscriptionPlan: SubscriptionPlan;
  billingCycle: BillingCycle;
  customMonthlyPriceInr?: number;
  customAnnualPriceInr?: number;
  subscriptionStartDate: string;
  subscriptionExpiryDate?: string;
  subscriptionStatus: SubscriptionStatus;
}

export interface UpdateRestaurantBillingInput {
  subscriptionPlan: SubscriptionPlan;
  billingCycle: BillingCycle;
  customMonthlyPriceInr: number;
  customAnnualPriceInr: number;
  subscriptionStartDate: string;
  subscriptionExpiryDate: string;
  subscriptionStatus: SubscriptionStatus;
  subscriptionPaymentStatus: SubscriptionPaymentStatus;
  invoiceNote?: string;
}

export interface PublicDemoQrTable {
  id: string;
  tableCode: string;
  displayName?: string | null;
  branchId: string;
  qrPath: string;
}

export interface PublicDemoQrRestaurant {
  id: string;
  name: string;
  slug: string;
  branchId: string;
  branchName: string;
  city: string;
  tables: PublicDemoQrTable[];
}

interface ServeQRContextValue {
  state: ServeQRState;
  auth: AuthSession;
  authChecking: boolean;
  backendMode: boolean;
  backendSyncing: boolean;
  backendError: string | null;
  superAdminDashboardStats: {
    totalOrders: number;
    totalRevenue: number;
    activeTablesCount: number;
    ordersByRestaurant: Array<{ restaurantId: string; orderCount: number; orderRevenue: number }>;
  } | null;
  platformSettings: PlatformSettings;
  updatePlatformSettings: (next: {
    defaultCurrencyCode: 'INR' | 'USD' | 'EUR';
    defaultTaxRate: number;
  }) => Promise<{ ok: boolean; error?: string }>;
  qrPathsByTableId: Record<string, string>;
  lanHost: string | null;
  scannableOrigin: string;
  customQrOrigin: string;
  setCustomQrOrigin: (origin: string) => void;
  demoQrRestaurants: PublicDemoQrRestaurant[];
  refreshDemoQrs: () => Promise<void>;
  authenticateWithBackend: (
    email: string,
    password: string,
    expectedRole: 'super-admin' | 'restaurant-owner'
  ) => Promise<{ ok: boolean; error?: string }>;
  completeOwnerInviteLogin: (
    inviteToken: string,
    newPassword: string
  ) => Promise<{ ok: boolean; error?: string }>;
  refreshFromBackend: () => Promise<void>;
  hasOlderOrders: boolean;
  loadingOlderOrders: boolean;
  activeQueueTruncated: boolean;
  loadOlderOrders: () => Promise<void>;
  unpaidOrdersSupported: boolean;
  hasMoreUnpaidOrders: boolean;
  loadingUnpaidOrders: boolean;
  loadMoreUnpaidOrders: () => Promise<void>;
  billingOrdersReady: boolean;
  registerBillingOrders: () => () => void;
  clearBackendError: () => void;
  guestSessionId: string;
  startFreshGuestSession: () => string;
  getGuestCart: (restaurantId: string, tableNumber: string) => CartItem[];
  setGuestCart: (restaurantId: string, tableNumber: string, items: CartItem[]) => void;
  loginSuperAdmin: (email: string) => void;
  logoutSuperAdmin: () => void;
  loginRestaurantOwner: (email: string) => {
    ok: boolean;
    restaurant?: Restaurant;
    error?: string;
  };
  logoutRestaurantOwner: () => void;
  completeOwnerFirstLoginPasswordChange: (
    restaurantId: string,
    payload?: { currentPassword: string; newPassword: string }
  ) => Promise<{ ok: boolean; error?: string }>;
  createRestaurant: (input: CreateRestaurantInput) => Promise<Restaurant>;
  updateRestaurantStatus: (
    restaurantId: string,
    status: RestaurantStatus
  ) => Promise<{ ok: boolean; error?: string }>;
  updateSubscriptionStatus: (
    restaurantId: string,
    status: SubscriptionStatus
  ) => Promise<{ ok: boolean; error?: string }>;
  updateRestaurantBilling: (
    restaurantId: string,
    billing: UpdateRestaurantBillingInput
  ) => Promise<{ ok: boolean; error?: string }>;
  updateStandardPlanPrices: (
    planName: SubscriptionPlan,
    monthlyPriceInr: number,
    annualPriceInr: number
  ) => Promise<{ ok: boolean; error?: string }>;
  updateRestaurantBranding: (
    restaurantId: string,
    branding: { name?: string; logoImageUrl?: string | null }
  ) => void;
  updateRestaurantProfile: (
    restaurantId: string,
    updates: Partial<
      Pick<
        Restaurant,
        | 'name'
        | 'slug'
        | 'logoImageUrl'
        | 'businessType'
        | 'email'
        | 'phone'
        | 'address'
        | 'city'
        | 'state'
        | 'country'
        | 'postalCode'
        | 'ownerName'
        | 'ownerEmail'
        | 'ownerPhone'
        | 'subscriptionPlan'
        | 'billingCycle'
        | 'subscriptionStatus'
      >
    >
  ) => Promise<{ ok: boolean; error?: string }>;
  updateBranchInfo: (
    restaurantId: string,
    branchId: string,
    updates: { name: string; address: string; city: string; phone: string }
  ) => void;
  updateRestaurantSettings: (restaurantId: string, settings: RestaurantSettings) => void;
  addCategory: (restaurantId: string, category: string) => { ok: boolean; error?: string };
  renameCategory: (
    restaurantId: string,
    oldName: string,
    newName: string
  ) => { ok: boolean; error?: string };
  deleteCategory: (
    restaurantId: string,
    categoryToDelete: string,
    reassignToCategory: string
  ) => { ok: boolean; error?: string };
  addMenuItem: (item: Omit<MenuItem, 'id'>) => MenuItem;
  updateMenuItem: (itemId: string, updates: Partial<Omit<MenuItem, 'id' | 'restaurantId'>>) => void;
  deleteMenuItem: (itemId: string) => void;
  toggleMenuItemAvailability: (itemId: string) => void;
  addTable: (input: {
    restaurantId: string;
    branchId: string;
    tableNumber: string;
    section: string;
    capacity: number;
    status: TableStatus;
  }) => DiningTable;
  updateTable: (
    tableId: string,
    updates: Partial<Pick<DiningTable, 'tableNumber' | 'section' | 'capacity' | 'status'>>
  ) => void;
  deleteTable: (tableId: string) => void;
  regenerateTableQr: (tableId: string) => void;
  placeCustomerOrder: (input: {
    restaurantId: string;
    branchId: string;
    tableId: string;
    tableNumber: string;
    cartItems: CartItem[];
    customerName: string;
    customerPhone: string;
    otpVerified?: boolean;
    orderPaymentMethod: OrderCheckoutPaymentMethod;
    paymentStatus: PaymentStatus;
    onlinePaymentRef?: string;
  }) => Order;
  updateOrderStatus: (
    orderId: string,
    nextStatus: OrderStatus,
    reason?: string,
    options?: { rejectPending?: boolean; waitForServer?: boolean }
  ) => Promise<{ success: true } | { success: false; error: string }>;
  updateOrderPrepEstimate: (orderId: string, estimatedPrepMinutes: number) => void;
  createBillAndRecordPayment: (input: {
    restaurantId: string;
    branchId: string;
    tableNumber: string;
    mode: 'individual' | 'combined';
    orderIds: string[];
    discountPercent: number;
    paymentMethod: PaymentMethod;
    paidAmount: number;
    overridePaymentStatus?: PaymentStatus;
    idempotencyKey?: string;
  }) => Promise<Bill | null>;
  resetDemoData: () => void;
}

const ServeQRContext = createContext<ServeQRContextValue | null>(null);

function migrateLoadedState(parsed: Partial<ServeQRState>): ServeQRState {
  const seed = createInitialSeedState();
  if (!parsed || !Array.isArray(parsed.restaurants) || parsed.restaurants.length === 0) {
    return seed;
  }

  const planCatalog =
    Array.isArray(parsed.planCatalog) && parsed.planCatalog.length === 3
      ? parsed.planCatalog
      : SUBSCRIPTION_PLANS.map((p) => ({ ...p, features: [...p.features] }));

  const migratedRestaurants: Restaurant[] = parsed.restaurants.map((r) => {
    const planCfg = getPlanConfig(r.subscriptionPlan, planCatalog);
    const normalizedSubStatus = normalizeSubscriptionStatus(r.subscriptionStatus);
    const customMonthly =
      typeof r.customMonthlyPriceInr === 'number' && r.customMonthlyPriceInr >= 0
        ? r.customMonthlyPriceInr
        : r.monthlyPriceInr ?? planCfg.monthlyPriceInr;
    const customAnnual =
      typeof r.customAnnualPriceInr === 'number' && r.customAnnualPriceInr >= 0
        ? r.customAnnualPriceInr
        : planCfg.annualPriceInr;
    const expiryDate =
      r.subscriptionExpiryDate ||
      computeDefaultExpiryDate(r.subscriptionStartDate, r.billingCycle);

    const publicId =
      typeof r.publicId === 'string' && r.publicId.trim()
        ? r.publicId.trim()
        : /^SR\d+$/i.test(r.id)
        ? r.id
        : undefined;

    return {
      ...r,
      ...(publicId ? { publicId } : {}),
      subscriptionStatus: normalizedSubStatus,
      subscriptionExpiryDate: expiryDate,
      subscriptionPaymentStatus: r.subscriptionPaymentStatus ?? 'Paid',
      monthlyPriceInr: customMonthly,
      customMonthlyPriceInr: customMonthly,
      customAnnualPriceInr: customAnnual,
      hasCustomPricing:
        r.hasCustomPricing ??
        (customMonthly !== planCfg.monthlyPriceInr || customAnnual !== planCfg.annualPriceInr),
      subscriptionBillingHistory:
        Array.isArray(r.subscriptionBillingHistory) && r.subscriptionBillingHistory.length > 0
          ? r.subscriptionBillingHistory
          : [
              {
                id: `INV-SUB-${r.id}-1`,
                date: r.subscriptionStartDate || new Date().toISOString().slice(0, 10),
                description: `${r.subscriptionPlan} Plan — ${r.billingCycle} Billing`,
                amountInr: r.billingCycle === 'Annual' ? customAnnual : customMonthly,
                billingCycle: r.billingCycle,
                status: r.subscriptionPaymentStatus ?? 'Paid',
              },
            ],
      mustChangePassword: r.mustChangePassword ?? false,
      emailVerified: r.emailVerified ?? true,
      settings: {
        ...r.settings,
        payAtRestaurantEnabled:
          typeof r.settings?.payAtRestaurantEnabled === 'boolean'
            ? r.settings.payAtRestaurantEnabled
            : false,
        customerSettings: {
          ...(r.settings?.customerSettings ?? {
            guestOrderingEnabled: true,
            customerNameRequirement: 'Mandatory',
            mobileNumberRequirement: 'Mandatory',
            otpVerificationEnabled: false,
            waiterApprovalRequired: false,
          }),
          customerNameRequirement: 'Mandatory',
          mobileNumberRequirement: 'Mandatory',
        },
      },
    };
  });

  return {
    ...seed,
    ...parsed,
    planCatalog,
    restaurants: deduplicateRestaurants(migratedRestaurants),
  };
}

function loadPersistedState(backendMode = false): ServeQRState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const loaded = raw
      ? migrateLoadedState(JSON.parse(raw) as Partial<ServeQRState>)
      : createInitialSeedState();
    return backendMode ? stripMockSeedWorkspaceData(loaded) : loaded;
  } catch {
    const fallback = createInitialSeedState();
    return backendMode ? stripMockSeedWorkspaceData(fallback) : fallback;
  }
}

function loadAuthSession(): AuthSession {
  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return DEFAULT_AUTH;
    return { ...DEFAULT_AUTH, ...(JSON.parse(raw) as Partial<AuthSession>) };
  } catch {
    return DEFAULT_AUTH;
  }
}

function createGuestSessionToken(): string {
  return `guest-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function loadOrCreateGuestSessionId(): string {
  try {
    const existing =
      window.localStorage.getItem(GUEST_SESSION_KEY) ??
      window.sessionStorage.getItem(GUEST_SESSION_KEY);
    if (existing) {
      window.localStorage.setItem(GUEST_SESSION_KEY, existing);
      return existing;
    }
    const created = createGuestSessionToken();
    window.localStorage.setItem(GUEST_SESSION_KEY, created);
    return created;
  } catch {
    return createGuestSessionToken();
  }
}

function loadGuestCarts(): Record<string, CartItem[]> {
  try {
    const raw =
      window.localStorage.getItem(GUEST_CART_KEY) ??
      window.sessionStorage.getItem(GUEST_CART_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, CartItem[]>;
  } catch {
    return {};
  }
}

export const ServeQRProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const backendMode = isBackendApiEnabled();
  const [state, setState] = useState<ServeQRState>(() => loadPersistedState(backendMode));
  const [auth, setAuth] = useState<AuthSession>(() => (backendMode ? DEFAULT_AUTH : loadAuthSession()));
  const [authChecking, setAuthChecking] = useState<boolean>(
    () => backendMode && Boolean(tokenStore.getStaffAccessToken() || tokenStore.getStaffRefreshToken())
  );
  const [backendSyncing, setBackendSyncing] = useState(false);
  const [backendError, setBackendError] = useState<string | null>(null);
  const orderPagesRef = useRef<{ restaurantId: string; count: number; unpaidCount: number } | null>(null);
  const olderOrdersInFlight = useRef(false);
  const [hasOlderOrders, setHasOlderOrders] = useState(false);
  const [loadingOlderOrders, setLoadingOlderOrders] = useState(false);
  const [activeQueueTruncated, setActiveQueueTruncated] = useState(false);
  const [unpaidOrdersSupported, setUnpaidOrdersSupported] = useState(false);
  const [hasMoreUnpaidOrders, setHasMoreUnpaidOrders] = useState(false);
  const [loadingUnpaidOrders, setLoadingUnpaidOrders] = useState(false);
  const unpaidOrdersInFlight = useRef(false);
  const billingViewsRef = useRef(0);
  const [billingOrdersReady, setBillingOrdersReady] = useState(false);
  const [superAdminDashboardStats, setSuperAdminDashboardStats] = useState<{
    totalOrders: number;
    totalRevenue: number;
    activeTablesCount: number;
    ordersByRestaurant: Array<{ restaurantId: string; orderCount: number; orderRevenue: number }>;
  } | null>(null);
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings>({
    defaultCurrencyCode: 'INR',
    defaultCurrencySymbol: '₹',
    defaultTaxRate: 5,
  });
  const [qrPathsByTableId, setQrPathsByTableId] = useState<Record<string, string>>({});
  const [lanHost, setLanHost] = useState<string | null>(null);
  const [demoQrRestaurants, setDemoQrRestaurants] = useState<PublicDemoQrRestaurant[]>([]);
  const [customQrOrigin, setCustomQrOriginState] = useState<string>(() => {
    try {
      return window.localStorage.getItem('serveqr_custom_qr_origin') ?? '';
    } catch {
      return '';
    }
  });
  const setCustomQrOrigin = useCallback((next: string) => {
    const trimmed = next.trim();
    setCustomQrOriginState(trimmed);
    try {
      if (trimmed) {
        window.localStorage.setItem('serveqr_custom_qr_origin', trimmed);
      } else {
        window.localStorage.removeItem('serveqr_custom_qr_origin');
      }
    } catch {
      // Ignore storage failures
    }
  }, []);
  const scannableOrigin = useMemo(
    () =>
      resolveScannableQrOrigin(
        typeof window !== 'undefined' ? window.location.origin : 'https://serveqr.demo',
        lanHost,
        customQrOrigin
      ),
    [customQrOrigin, lanHost]
  );
  const categoryIdsByRestaurantRef = useRef<Record<string, Record<string, string>>>({});
  const planIdsByCodeRef = useRef<Record<string, string>>({});
  const taxRuleIdsByRestaurantRef = useRef<Record<string, BackendTaxRuleRef[]>>({});
  const [guestSessionId, setGuestSessionId] = useState<string>(() => loadOrCreateGuestSessionId());
  const [guestCarts, setGuestCarts] = useState<Record<string, CartItem[]>>(() => loadGuestCarts());

  const broadcastState = useCallback((next: ServeQRState) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      if (typeof BroadcastChannel !== 'undefined') {
        const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
        ch.postMessage({ type: 'STATE_UPDATED', payload: next });
        ch.close();
      }
    } catch {
      // Ignore storage quota issues in constrained contexts
    }
  }, []);

  const commitState = useCallback(
    (updater: (prev: ServeQRState) => ServeQRState) => {
      setState((prev) => {
        const next = updater(prev);
        broadcastState(next);
        return next;
      });
    },
    [broadcastState]
  );

  useEffect(() => {
    if (backendMode) {
      try {
        window.localStorage.removeItem(AUTH_STORAGE_KEY);
      } catch {
        // ignore
      }
      return;
    }
    try {
      window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(auth));
    } catch {
      // ignore
    }
  }, [auth, backendMode]);

  useEffect(() => {
    if (!backendMode) return;
    let active = true;

    const unsubscribe = subscribeStaffAuthInvalidated(() => {
      if (!active) return;
      serveqrSocket.disconnect();
      setAuth(DEFAULT_AUTH);
      setAuthChecking(false);
    });

    const hasStoredTokens = Boolean(
      tokenStore.getStaffAccessToken() || tokenStore.getStaffRefreshToken()
    );
    if (!hasStoredTokens) {
      setAuth(DEFAULT_AUTH);
      setAuthChecking(false);
      return () => {
        active = false;
        unsubscribe();
      };
    }

    setAuthChecking(true);
    void verifyStaffSessionWithBackend({
      getAccessToken: tokenStore.getStaffAccessToken,
      getRefreshToken: tokenStore.getStaffRefreshToken,
      refreshSessionTokens: refreshStaffSessionTokens,
      fetchCurrentUser: () => serveqrApi.auth.me(),
      clearTokens: () => tokenStore.setStaffTokens(null, null),
      disconnectSocket: () => serveqrSocket.disconnect(),
      defaultAuth: DEFAULT_AUTH,
    }).then((result) => {
      if (!active) return;
      setAuth(result.ok ? result.auth : DEFAULT_AUTH);
      setAuthChecking(false);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [backendMode]);

  useEffect(() => {
    try {
      window.localStorage.setItem(GUEST_CART_KEY, JSON.stringify(guestCarts));
    } catch {
      // ignore
    }
  }, [guestCarts]);

  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && e.newValue) {
        try {
          setState(migrateLoadedState(JSON.parse(e.newValue) as Partial<ServeQRState>));
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('storage', handleStorage);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
      channel.onmessage = (event) => {
        if (event.data?.type === 'STATE_UPDATED' && event.data.payload) {
          setState(migrateLoadedState(event.data.payload as Partial<ServeQRState>));
        }
      };
    }

    return () => {
      window.removeEventListener('storage', handleStorage);
      channel?.close();
    };
  }, []);

  const startFreshGuestSession = useCallback(() => {
    const fresh = createGuestSessionToken();
    setGuestSessionId(fresh);
    try {
      window.localStorage.setItem(GUEST_SESSION_KEY, fresh);
    } catch {
      // ignore
    }
    return fresh;
  }, []);

  const getGuestCart = useCallback(
    (restaurantId: string, tableNumber: string) => {
      const key = `${restaurantId}::${tableNumber.toUpperCase()}::${guestSessionId}`;
      return guestCarts[key] ?? [];
    },
    [guestCarts, guestSessionId]
  );

  const setGuestCart = useCallback(
    (restaurantId: string, tableNumber: string, items: CartItem[]) => {
      const key = `${restaurantId}::${tableNumber.toUpperCase()}::${guestSessionId}`;
      setGuestCarts((prev) => ({ ...prev, [key]: items }));
    },
    [guestSessionId]
  );

  const loginSuperAdmin = useCallback((email: string) => {
    setAuth((prev) => ({
      ...prev,
      superAdminLoggedIn: true,
      superAdminEmail: email.trim(),
    }));
  }, []);

  const logoutSuperAdmin = useCallback(() => {
    if (backendMode) {
      void serveqrApi.auth.logout();
      serveqrSocket.disconnect();
      commitState((prev) => ({
        ...prev,
        restaurants: [],
        categoriesByRestaurant: {},
        menuItems: [],
        tables: [],
        orders: [],
        bills: [],
        activities: [],
      }));
    }
    setSuperAdminDashboardStats(null);
    setAuth((prev) => ({
      ...prev,
      superAdminLoggedIn: false,
    }));
  }, [backendMode, commitState]);

  // Requirement §8: Even when a restaurant's subscription is INACTIVE or SUSPENDED,
  // Restaurant Admin can still log in, access dashboard, view historical orders,
  // view subscription details, and view reports.
  const loginRestaurantOwner = useCallback(
    (email: string) => {
      const normalized = email.trim().toLowerCase();
      const matched = state.restaurants.find(
        (r) =>
          r.ownerEmail.toLowerCase() === normalized || r.email.toLowerCase() === normalized
      );
      if (!matched) {
        return {
          ok: false,
          error:
            'No restaurant workspace found for that email. Try testing@mydeen.com or ananya@spicecourtyard.in.',
        };
      }
      setAuth((prev) => ({
        ...prev,
        restaurantOwnerLoggedIn: true,
        restaurantId: matched.id,
        ownerEmail: matched.ownerEmail,
      }));
      return { ok: true, restaurant: matched };
    },
    [state.restaurants]
  );

  const logoutRestaurantOwner = useCallback(() => {
    if (backendMode) {
      void serveqrApi.auth.logout();
      serveqrSocket.disconnect();
      commitState((prev) => ({
        ...prev,
        restaurants: [],
        categoriesByRestaurant: {},
        menuItems: [],
        tables: [],
        orders: [],
        bills: [],
        activities: [],
      }));
    }
    setAuth((prev) => ({
      ...prev,
      restaurantOwnerLoggedIn: false,
      restaurantId: null,
      restaurantPublicId: null,
      ownerEmail: '',
      staffRole: undefined,
    }));
  }, [backendMode, commitState]);

  const clearBackendError = useCallback(() => {
    setBackendError(null);
  }, []);

  const updatePlatformSettings = useCallback(
    async (next: {
      defaultCurrencyCode: 'INR' | 'USD' | 'EUR';
      defaultTaxRate: number;
    }): Promise<{ ok: boolean; error?: string }> => {
      const symbolByCode: Record<'INR' | 'USD' | 'EUR', string> = {
        INR: '₹',
        USD: '$',
        EUR: '€',
      };
      const optimistic: PlatformSettings = {
        defaultCurrencyCode: next.defaultCurrencyCode,
        defaultCurrencySymbol: symbolByCode[next.defaultCurrencyCode],
        defaultTaxRate: next.defaultTaxRate,
      };
      setPlatformSettings(optimistic);

      if (backendMode && auth.superAdminLoggedIn) {
        try {
          const saved = await serveqrApi.superAdmin.updateSettings(next);
          setPlatformSettings({
            defaultCurrencyCode: saved.defaultCurrencyCode,
            defaultCurrencySymbol: saved.defaultCurrencySymbol,
            defaultTaxRate: Number(saved.defaultTaxRate),
          });
          return { ok: true };
        } catch (err) {
          const msg = getFriendlyStoreError(err, 'Failed to save platform settings.');
          setBackendError(msg);
          return { ok: false, error: msg };
        }
      }

      return { ok: true };
    },
    [auth.superAdminLoggedIn, backendMode]
  );

  const completeOwnerInviteLogin = useCallback(
    async (inviteToken: string, newPassword: string): Promise<{ ok: boolean; error?: string }> => {
      try {
        const result = await serveqrApi.auth.acceptInvite(inviteToken, newPassword);
        const membership = result.user.memberships[0];
        if (!membership) {
          await serveqrApi.auth.logout();
          return { ok: false, error: 'No active restaurant workspace found for this invite.' };
        }
        setAuth((prev) => ({
          ...prev,
          superAdminLoggedIn: false,
          superAdminEmail: '',
          restaurantOwnerLoggedIn: true,
          restaurantId: membership.restaurantId,
          restaurantPublicId: membership.restaurantPublicId ?? null,
          ownerEmail: result.user.email,
          staffRole: membership.role === 'KITCHEN' ? 'KITCHEN' : 'OWNER',
        }));
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to complete onboarding setup.',
        };
      }
    },
    []
  );

  const refreshDemoQrs = useCallback(async () => {
    if (!backendMode) return;
    try {
      const data = await serveqrApi.guest.getDemoQrs();
      setLanHost(data.lanHost ?? null);
      setDemoQrRestaurants(Array.isArray(data.restaurants) ? data.restaurants : []);
    } catch {
      // Ignore when offline or backend unavailable
    }
  }, [backendMode]);

  const refreshFromBackend = useCallback(async () => {
    if (!backendMode) return;
    const accessToken = tokenStore.getStaffAccessToken();
    const refreshToken = tokenStore.getStaffRefreshToken();
    if (!accessToken && !refreshToken) {
      setAuth(DEFAULT_AUTH);
      return;
    }

    setBackendSyncing(true);
    setBackendError(null);
    try {
      if (auth.superAdminLoggedIn) {
        const [
          remoteRestaurants,
          remotePlans,
          remoteAuditLogs,
          remoteDashboard,
          remoteSettings,
        ] = await Promise.all([
          serveqrApi.superAdmin.listRestaurants(),
          serveqrApi.superAdmin.listPlans().catch(() => []),
          serveqrApi.superAdmin.listAuditLogs().catch(() => ({ items: [] })),
          serveqrApi.superAdmin.getDashboard().catch(() => null),
          serveqrApi.superAdmin.getSettings().catch(() => null),
        ]);
        if (remoteSettings) {
          setPlatformSettings({
            defaultCurrencyCode: remoteSettings.defaultCurrencyCode,
            defaultCurrencySymbol: remoteSettings.defaultCurrencySymbol,
            defaultTaxRate: Number(remoteSettings.defaultTaxRate),
          });
        }
        if (remoteDashboard) {
          setSuperAdminDashboardStats({
            totalOrders: Number(remoteDashboard.orders?.total ?? 0),
            totalRevenue: Number(
              remoteDashboard.grossOrderVolume ?? remoteDashboard.verifiedPaymentRevenue ?? 0
            ),
            activeTablesCount: Number(remoteDashboard.activeTablesCount ?? 0),
            ordersByRestaurant: Array.isArray(remoteDashboard.ordersByRestaurant)
              ? remoteDashboard.ordersByRestaurant
              : [],
          });
        }
        commitState((prev) => {
          const mappedPlans =
            Array.isArray(remotePlans) && remotePlans.length > 0
              ? mapBackendPlansToUi(remotePlans, prev.planCatalog)
              : { planCatalog: prev.planCatalog, planIdByCode: planIdsByCodeRef.current };
          planIdsByCodeRef.current = mappedPlans.planIdByCode;
          const rawAuditLogs = Array.isArray(remoteAuditLogs?.items)
            ? remoteAuditLogs.items
            : Array.isArray(remoteDashboard?.recentAuditLogs)
            ? remoteDashboard.recentAuditLogs
            : [];
          const mappedActivities = mapBackendAuditLogsToUiActivities(rawAuditLogs);
          const mappedRestaurants = remoteRestaurants.map((r) =>
            mapBackendRestaurantToUi(
              r,
              prev.restaurants.find((ex) => ex.id === r.id || ex.slug === r.slug)
            )
          );
          const remoteIds = new Set(mappedRestaurants.map((r) => r.id));

          return {
            ...prev,
            planCatalog: mappedPlans.planCatalog,
            activities: mappedActivities,
            restaurants: mappedRestaurants,
            orders: prev.orders.filter((o) => remoteIds.has(o.restaurantId)),
            tables: prev.tables.filter((t) => remoteIds.has(t.restaurantId)),
            bills: prev.bills.filter((b) => remoteIds.has(b.restaurantId)),
            menuItems: prev.menuItems.filter((m) => remoteIds.has(m.restaurantId)),
            categoriesByRestaurant: Object.fromEntries(
              Object.entries(prev.categoriesByRestaurant).filter(([id]) => remoteIds.has(id))
            ),
          };
        });
      }

      if (auth.restaurantOwnerLoggedIn && auth.restaurantId) {
        const rstId = auth.restaurantId;
        if (orderPagesRef.current?.restaurantId !== rstId) {
          orderPagesRef.current = { restaurantId: rstId, count: 1, unpaidCount: 1 };
        }
        const historyPages = orderPagesRef.current.count;
        const unpaidPages = orderPagesRef.current.unpaidCount;
        const includeUnpaid = billingViewsRef.current > 0;
        // A lapsed subscription (HTTP 402) blocks operational data but must not break hydration:
        // the profile still loads so the owner can reach the subscription/payment pages.
        const whenLapsed =
          <T,>(fallback: T) =>
          (err: unknown): T => {
            if (isSubscriptionRequiredError(err)) return fallback;
            throw err;
          };
        const [profileDto, menuDto, tablesDto, ordersDto, unpaidDto] = await Promise.all([
          serveqrApi.restaurant.getProfile(rstId),
          serveqrApi.restaurant.getMenu(rstId).catch(whenLapsed<any>({ categories: [], taxRules: [] })),
          serveqrApi.restaurant.listTables(rstId).catch(whenLapsed<any[]>([])),
          readRestaurantOrderPages(
            (activeOnly, offset) => serveqrApi.restaurant.listOrders(rstId, activeOnly, {
              limit: RESTAURANT_ORDER_PAGE_SIZE, offset,
            }),
            historyPages
          ).catch(whenLapsed({ items: [], hasOlderOrders: false, activeQueueTruncated: false })),
          includeUnpaid ? readUnpaidOrderPages((offset) => serveqrApi.restaurant.listOrders(rstId, false, {
            limit: RESTAURANT_ORDER_PAGE_SIZE, offset, unpaidOnly: true,
          }), unpaidPages).catch(() => ({ items: [], supported: false, hasMore: false })) : Promise.resolve(null),
        ]);

        if (orderPagesRef.current?.restaurantId === rstId && orderPagesRef.current.count === historyPages) {
          setHasOlderOrders(ordersDto.hasOlderOrders);
          setActiveQueueTruncated(ordersDto.activeQueueTruncated);
        }
        if (unpaidDto && orderPagesRef.current?.restaurantId === rstId && orderPagesRef.current.unpaidCount === unpaidPages) {
          setUnpaidOrdersSupported(unpaidDto.supported);
          setHasMoreUnpaidOrders(unpaidDto.hasMore);
          setBillingOrdersReady(true);
        }

        const mappedMenu = mapBackendMenuToUi(rstId, menuDto);
        categoryIdsByRestaurantRef.current[rstId] = mappedMenu.categoryIdByName;
        taxRuleIdsByRestaurantRef.current[rstId] = (menuDto?.taxRules ?? [])
          .filter((tr: any) => tr.isActive && tr.calculationType === 'PERCENTAGE')
          .map((tr: any) => ({
            id: tr.id,
            name: tr.name,
            rate: Number(tr.rate),
          }));
        const mappedTables = tablesDto.map((t) => mapBackendTableToUi(rstId, t));
        const nextQrPaths: Record<string, string> = {};
        for (const t of tablesDto) {
          if (t?.id && typeof t?.qrPath === 'string' && t.qrPath) {
            nextQrPaths[t.id] = t.qrPath;
          }
        }
        if (Object.keys(nextQrPaths).length > 0) {
          setQrPathsByTableId((prev) => ({ ...prev, ...nextQrPaths }));
        }
        const mappedOrders = [...new Map([...ordersDto.items, ...(unpaidDto?.items ?? [])].map((order) => [order.id, order])).values()]
          .map(mapBackendOrderToUi);

        commitState((prev) => {
          const existing = prev.restaurants.find(
            (r) =>
              r.id === rstId ||
              r.slug === profileDto.slug ||
              (typeof profileDto.publicId === 'string' &&
                (r.publicId === profileDto.publicId || r.id === profileDto.publicId))
          );
          const mappedRestaurant = mapBackendRestaurantToUi(profileDto, existing);

          return syncAuthenticatedRestaurantWorkspaceState(prev, {
            restaurant: mappedRestaurant,
            categories: mappedMenu.categories,
            menuItems: mappedMenu.menuItems,
            tables: mappedTables,
            orders: orderPagesRef.current?.restaurantId === rstId &&
              (orderPagesRef.current.count !== historyPages || orderPagesRef.current.unpaidCount !== unpaidPages ||
                (!includeUnpaid && billingViewsRef.current > 0))
              ? prev.orders.filter((order) => order.restaurantId === rstId)
              : mappedOrders,
          });
        });
      }
    } catch (err) {
      setBackendError(getFriendlyStoreError(err, 'Failed to synchronize with server. Please try again.'));
    } finally {
      setBackendSyncing(false);
    }
  }, [auth.restaurantId, auth.restaurantOwnerLoggedIn, auth.superAdminLoggedIn, backendMode, commitState]);

  const registerBillingOrders = useCallback(() => {
    if (!backendMode) return () => {};
    billingViewsRef.current += 1;
    setBillingOrdersReady(false);
    void refreshFromBackend();
    return () => {
      billingViewsRef.current = Math.max(0, billingViewsRef.current - 1);
      setBillingOrdersReady(false);
    };
  }, [backendMode, refreshFromBackend]);

  const loadOlderOrders = useCallback(async () => {
    const pages = orderPagesRef.current;
    if (!backendMode || !auth.restaurantId || !pages || pages.restaurantId !== auth.restaurantId || olderOrdersInFlight.current) return;
    olderOrdersInFlight.current = true;
    setLoadingOlderOrders(true);
    try {
      const page = await serveqrApi.restaurant.listOrders(pages.restaurantId, false, {
        limit: RESTAURANT_ORDER_PAGE_SIZE, offset: pages.count * RESTAURANT_ORDER_PAGE_SIZE,
      });
      if (orderPagesRef.current !== pages) return;
      pages.count += 1;
      const mapped = page.items.map(mapBackendOrderToUi);
      commitState((prev) => {
        const byId = new Map(prev.orders.map((order) => [order.id, order]));
        for (const order of mapped) byId.set(order.id, order);
        return { ...prev, orders: [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)) };
      });
      setHasOlderOrders(page.total > pages.count * RESTAURANT_ORDER_PAGE_SIZE);
      if (page.total <= pages.count * RESTAURANT_ORDER_PAGE_SIZE) setActiveQueueTruncated(false);
    } catch (err) {
      setBackendError(getFriendlyStoreError(err, 'Could not load older orders. Please try again.'));
    } finally {
      olderOrdersInFlight.current = false;
      setLoadingOlderOrders(false);
    }
  }, [auth.restaurantId, backendMode, commitState]);

  const loadMoreUnpaidOrders = useCallback(async () => {
    const pages = orderPagesRef.current;
    if (!backendMode || !auth.restaurantId || !pages || pages.restaurantId !== auth.restaurantId || unpaidOrdersInFlight.current) return;
    unpaidOrdersInFlight.current = true;
    setLoadingUnpaidOrders(true);
    try {
      const page = await serveqrApi.restaurant.listOrders(pages.restaurantId, false, {
        limit: RESTAURANT_ORDER_PAGE_SIZE, offset: pages.unpaidCount * RESTAURANT_ORDER_PAGE_SIZE, unpaidOnly: true,
      });
      if (page.filter !== 'unpaid') throw new Error('Unpaid order filtering is unavailable. Refresh the workspace.');
      if (orderPagesRef.current !== pages) return;
      pages.unpaidCount += 1;
      commitState((prev) => {
        const byId = new Map(prev.orders.map((order) => [order.id, order]));
        for (const order of page.items.map(mapBackendOrderToUi)) byId.set(order.id, order);
        return { ...prev, orders: [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)) };
      });
      setHasMoreUnpaidOrders(page.total > pages.unpaidCount * RESTAURANT_ORDER_PAGE_SIZE);
    } catch (err) {
      setBackendError(getFriendlyStoreError(err, 'Could not load unpaid orders. Please try again.'));
    } finally {
      unpaidOrdersInFlight.current = false;
      setLoadingUnpaidOrders(false);
    }
  }, [auth.restaurantId, backendMode, commitState]);

  const authenticateWithBackend = useCallback(
    async (
      email: string,
      password: string,
      expectedRole: 'super-admin' | 'restaurant-owner'
    ): Promise<{ ok: boolean; error?: string }> => {
      try {
        const result = await serveqrApi.auth.login(email, password);
        if (expectedRole === 'super-admin') {
          if (result.user.platformRole !== 'SUPER_ADMIN') {
            await serveqrApi.auth.logout();
            return { ok: false, error: 'This account does not have Super Admin access.' };
          }
          setAuth((prev) => ({
            ...prev,
            superAdminLoggedIn: true,
            superAdminEmail: result.user.email,
            restaurantOwnerLoggedIn: false,
            restaurantId: null,
            ownerEmail: '',
            staffRole: undefined,
          }));
          return { ok: true };
        }

        const membership = result.user.memberships[0];
        if (!membership) {
          await serveqrApi.auth.logout();
          return { ok: false, error: 'No active restaurant workspace found for this user.' };
        }
        setAuth((prev) => ({
          ...prev,
          superAdminLoggedIn: false,
          superAdminEmail: '',
          restaurantOwnerLoggedIn: true,
          restaurantId: membership.restaurantId,
          restaurantPublicId: membership.restaurantPublicId ?? null,
          ownerEmail: result.user.email,
          staffRole: membership.role === 'KITCHEN' ? 'KITCHEN' : 'OWNER',
        }));
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Authentication failed',
        };
      }
    },
    []
  );

  // Sync initial data & Socket.IO real-time events when backend mode is active
  useEffect(() => {
    if (!backendMode) return;
    const accessToken = tokenStore.getStaffAccessToken();
    if (!accessToken || (!auth.superAdminLoggedIn && !auth.restaurantOwnerLoggedIn)) {
      return;
    }

    if (auth.superAdminLoggedIn || auth.restaurantOwnerLoggedIn) {
      commitState((prev) => {
        const cleaned = stripMockSeedWorkspaceData(prev);
        if (auth.restaurantOwnerLoggedIn && auth.restaurantId) {
          const ownOnly = cleaned.restaurants.filter((r) => r.id === auth.restaurantId);
          if (ownOnly.length !== cleaned.restaurants.length) {
            return {
              ...cleaned,
              restaurants: ownOnly,
              orders: cleaned.orders.filter((o) => o.restaurantId === auth.restaurantId),
              tables: cleaned.tables.filter((t) => t.restaurantId === auth.restaurantId),
              bills: cleaned.bills.filter((b) => b.restaurantId === auth.restaurantId),
              menuItems: cleaned.menuItems.filter((m) => m.restaurantId === auth.restaurantId),
              categoriesByRestaurant:
                auth.restaurantId in cleaned.categoriesByRestaurant
                  ? { [auth.restaurantId]: cleaned.categoriesByRestaurant[auth.restaurantId] }
                  : {},
            };
          }
        }
        return cleaned;
      });
    }

    void refreshFromBackend();
    serveqrSocket.connectAsStaff(accessToken);

    const unsubCreated = serveqrSocket.onOrderCreated(() => {
      void refreshFromBackend();
    });
    const unsubStatus = serveqrSocket.onOrderStatusUpdated<{ toStatus: string }>((event) => {
      commitState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) =>
          o.id === event.resource.id
            ? {
                ...o,
                status: mapBackendOrderStatusToUi(event.payload.toStatus),
                updatedAt: event.timestamp,
              }
            : o
        ),
      }));
    });
    const unsubEstimate = serveqrSocket.onOrderEstimateUpdated<{ estimatedPrepMinutes?: number }>(
      (event) => {
        if (typeof event.payload.estimatedPrepMinutes !== 'number') return;
        commitState((prev) => ({
          ...prev,
          orders: prev.orders.map((o) =>
            o.id === event.resource.id
              ? { ...o, estimatedPrepMinutes: event.payload.estimatedPrepMinutes as number }
              : o
          ),
        }));
      }
    );
    const unsubPayment = serveqrSocket.onPaymentUpdated<{
      status: string;
      amount?: string;
      isReconciliationExcess?: boolean;
      paymentSummary?: {
        paymentStatus: string;
        paidAmount: string;
        remainingBalance: string;
        refundedAmount: string;
        hasReconciliationExcess: boolean;
      };
    }>((event) => {
      if (
        event.payload.status === 'SUCCEEDED' ||
        event.payload.status === 'REFUNDED' ||
        event.payload.status === 'FAILED'
      ) {
        void refreshFromBackend();
      }
      const summary = event.payload.paymentSummary;
      const mapBackendSummaryStatus = (raw: string): PaymentStatus => {
        if (raw === 'PAID') return 'Paid';
        if (raw === 'PARTIALLY_PAID') return 'Partially Paid';
        if (raw === 'REFUNDED') return 'Refunded';
        return 'Pending';
      };

      commitState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) => {
          if (o.id !== event.resource.id) return o;
          if (summary) {
            return {
              ...o,
              paymentStatus: mapBackendSummaryStatus(summary.paymentStatus),
              paidAmount: Number(summary.paidAmount),
              remainingBalance: Number(summary.remainingBalance),
              refundedAmount: Number(summary.refundedAmount),
              hasReconciliationExcess: Boolean(summary.hasReconciliationExcess),
            };
          }
          if (event.payload.isReconciliationExcess) {
            return {
              ...o,
              hasReconciliationExcess: true,
            };
          }
          if (event.payload.status === 'REFUNDED') {
            const refundedDelta = Number(event.payload.amount ?? 0);
            const currentPaid = o.paidAmount ?? o.totalAmount;
            const remainingAfter = Math.max(0, roundCurrency(currentPaid - refundedDelta));
            return {
              ...o,
              paidAmount: remainingAfter,
              remainingBalance: Math.max(0, roundCurrency(o.totalAmount - remainingAfter)),
              paymentStatus: remainingAfter <= 0 ? 'Refunded' : 'Partially Paid',
            };
          }
          if (event.payload.status === 'SUCCEEDED') {
            const delta = Number(event.payload.amount ?? 0);
            const nextPaid = Number.isFinite(delta)
              ? Math.min(o.totalAmount, roundCurrency((o.paidAmount ?? 0) + delta))
              : o.paidAmount ?? 0;
            return {
              ...o,
              paidAmount: nextPaid,
              remainingBalance: Math.max(0, roundCurrency(o.totalAmount - nextPaid)),
              paymentStatus: resolvePaymentStatus(o.totalAmount, nextPaid),
            };
          }
          return o;
        }),
      }));
    });
    const unsubMenu = serveqrSocket.onMenuUpdated(() => {
      void refreshFromBackend();
    });
    const unsubRestaurant = serveqrSocket.onRestaurantUpdated(() => {
      void refreshFromBackend();
    });
    const unsubReconnect = serveqrSocket.onReconnect(() => {
      void refreshFromBackend();
    });

    // Safe API fallback polling when Socket.IO is temporarily disconnected
    const fallbackPollId = window.setInterval(() => {
      if (!serveqrSocket.isConnected()) {
        void refreshFromBackend();
      }
    }, 20000);

    return () => {
      unsubCreated();
      unsubStatus();
      unsubEstimate();
      unsubPayment();
      unsubMenu();
      unsubRestaurant();
      unsubReconnect();
      window.clearInterval(fallbackPollId);
    };
  }, [
    auth.restaurantId,
    auth.restaurantOwnerLoggedIn,
    auth.superAdminLoggedIn,
    backendMode,
    commitState,
    refreshFromBackend,
  ]);

  const completeOwnerFirstLoginPasswordChange = useCallback(
    async (
      restaurantId: string,
      payload?: { currentPassword: string; newPassword: string }
    ): Promise<{ ok: boolean; error?: string }> => {
      if (backendMode) {
        if (!payload?.currentPassword || !payload?.newPassword) {
          return { ok: false, error: 'Current and new passwords are required.' };
        }
        try {
          await serveqrApi.auth.changePassword(payload);
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : 'Unable to update password.',
          };
        }
      }

      commitState((prev) => ({
        ...prev,
        restaurants: prev.restaurants.map((r) =>
          r.id === restaurantId
            ? {
                ...r,
                mustChangePassword: false,
                inviteSetupCompleted: true,
                status: r.status === 'Setup Pending' ? 'Active' : r.status,
              }
            : r
        ),
      }));
      return { ok: true };
    },
    [backendMode, commitState]
  );

  const createRestaurant = useCallback(
    async (input: CreateRestaurantInput): Promise<Restaurant> => {
      const seq = state.nextRestaurantSeq;
      const restaurantId = generatePublicRestaurantId(state.restaurants, seq);
      const baseSlug = slugifyRestaurantName(input.name);
      const existingSlugs = new Set(state.restaurants.map((r) => r.slug));
      const slug = existingSlugs.has(baseSlug) ? `${baseSlug}-${seq}` : baseSlug;
      const branchId = generateBranchId(seq, 1);
      const planCfg = getPlanConfig(input.subscriptionPlan, state.planCatalog);
      const nowDate = new Date().toISOString().slice(0, 10);
      const startDate = input.subscriptionStartDate || nowDate;
      const expiryDate =
        input.subscriptionExpiryDate ||
        computeDefaultExpiryDate(startDate, input.billingCycle);

      const customMonthly =
        typeof input.customMonthlyPriceInr === 'number' && input.customMonthlyPriceInr > 0
          ? Math.round(input.customMonthlyPriceInr)
          : planCfg.monthlyPriceInr;
      const customAnnual =
        typeof input.customAnnualPriceInr === 'number' && input.customAnnualPriceInr > 0
          ? Math.round(input.customAnnualPriceInr)
          : planCfg.annualPriceInr;
      const hasCustomPricing =
        customMonthly !== planCfg.monthlyPriceInr || customAnnual !== planCfg.annualPriceInr;

      if (backendMode && auth.superAdminLoggedIn) {
        try {
          const range = buildIsoRangeFromDates(startDate, expiryDate);
          const res = await serveqrApi.superAdmin.createRestaurant({
            name: input.name.trim(),
            slug,
            logoUrl: input.logoImageUrl?.trim() ? input.logoImageUrl.trim() : null,
            businessType: input.businessType.trim(),
            contactEmail: input.email.trim(),
            contactPhone: input.phone.trim(),
            ownerName: input.ownerName.trim(),
            ownerEmail: input.ownerEmail.trim(),
            ownerPhone: input.ownerPhone.trim(),
            accountStatus: mapUiAccountStatusToBackend(input.accountStatus ?? 'Setup Pending'),
            branchName: `Main Branch – ${input.city.trim()}`,
            addressLine1: input.address.trim(),
            city: input.city.trim(),
            state: input.state.trim(),
            pincode: input.postalCode.trim(),
            planCode: input.subscriptionPlan.toUpperCase(),
            billingCycle: input.billingCycle === 'Annual' ? 'ANNUAL' : 'MONTHLY',
            customMonthlyPrice: customMonthly,
            customAnnualPrice: customAnnual,
            subscriptionStatus: mapUiSubscriptionStatusToBackend(input.subscriptionStatus),
            ...(range.startsAt ? { subscriptionStartsAt: range.startsAt } : {}),
            ...(range.endsAt ? { subscriptionEndsAt: range.endsAt } : {}),
            subscriptionPaymentStatus: 'PAID',
          });

          const createdMapped = mapBackendRestaurantToUi(res.restaurant);
          commitState((prev) => ({
            ...prev,
            restaurants: [createdMapped, ...prev.restaurants.filter((r) => r.id !== createdMapped.id)],
          }));
          void refreshFromBackend();
          return createdMapped;
        } catch (err) {
          const msg = getFriendlyStoreError(err, 'Unable to create restaurant workspace. Please try again.');
          setBackendError(msg);
          throw new Error(msg);
        }
      }

      const billedAmount = input.billingCycle === 'Annual' ? customAnnual : customMonthly;

      const newRestaurant: Restaurant = {
        id: restaurantId,
        slug,
        name: input.name.trim(),
        logoText:
          input.logoText.trim().slice(0, 2).toUpperCase() ||
          input.name
            .trim()
            .split(/\s+/)
            .map((w) => w[0])
            .join('')
            .slice(0, 2)
            .toUpperCase(),
        logoColor: input.logoColor || '#087F5B',
        logoImageUrl: input.logoImageUrl,
        businessType: input.businessType.trim(),
        email: input.email.trim(),
        phone: input.phone.trim(),
        address: input.address.trim(),
        city: input.city.trim(),
        state: input.state.trim(),
        country: input.country.trim(),
        postalCode: input.postalCode.trim(),
        ownerName: input.ownerName.trim(),
        ownerEmail: input.ownerEmail.trim(),
        ownerPhone: input.ownerPhone.trim(),
        subscriptionPlan: input.subscriptionPlan,
        billingCycle: input.billingCycle,
        subscriptionStartDate: startDate,
        subscriptionExpiryDate: expiryDate,
        subscriptionStatus: normalizeSubscriptionStatus(input.subscriptionStatus),
        subscriptionPaymentStatus: 'Paid',
        monthlyPriceInr: customMonthly,
        customMonthlyPriceInr: customMonthly,
        customAnnualPriceInr: customAnnual,
        hasCustomPricing,
        subscriptionBillingHistory: [
          {
            id: `INV-SUB-${seq}-1`,
            date: startDate,
            description: `${input.subscriptionPlan} Plan — Initial ${input.billingCycle} Billing${
              hasCustomPricing ? ' (Custom Rate)' : ''
            }`,
            amountInr: billedAmount,
            billingCycle: input.billingCycle,
            status: 'Paid',
          },
        ],
        status: input.accountStatus ?? 'Setup Pending',
        registeredAt: nowDate,
        inviteToken: generateInviteToken(restaurantId),
        inviteSetupCompleted: false,
        mustChangePassword: true,
        emailVerified: true,
        branches: [
          {
            id: branchId,
            restaurantId,
            name: `Main Branch – ${input.city.trim()}`,
            address: input.address.trim(),
            city: input.city.trim(),
            phone: input.phone.trim(),
            isMain: true,
          },
        ],
        settings: {
          operatingHours: '11:00 AM – 11:00 PM (Daily)',
          taxRatePercent: platformSettings.defaultTaxRate,
          taxLabel: platformSettings.defaultCurrencyCode === 'INR' ? 'GST' : 'Tax',
          currencySymbol: platformSettings.defaultCurrencySymbol,
          currencyCode: platformSettings.defaultCurrencyCode,
          autoAcceptOrders: false,
          estimatedPrepBufferMin: 3,
          welcomeMessage: `Welcome to ${input.name.trim()}. Scan, browse our digital menu, and order straight from your table.`,
          payAtRestaurantEnabled: false,
          customerSettings: {
            guestOrderingEnabled: true,
            customerNameRequirement: 'Mandatory',
            mobileNumberRequirement: 'Mandatory',
            otpVerificationEnabled: false,
            waiterApprovalRequired: false,
          },
        },
      };

      commitState((prev) => ({
        ...prev,
        restaurants: [newRestaurant, ...prev.restaurants],
        categoriesByRestaurant: {
          ...prev.categoriesByRestaurant,
          [restaurantId]: [...DEFAULT_CATEGORIES],
        },
        activities: [
          {
            id: `act-${Date.now()}`,
            timestamp: new Date().toISOString(),
            restaurantName: newRestaurant.name,
            action: 'Restaurant Workspace Created',
            detail: `${newRestaurant.id} provisioned on ${newRestaurant.subscriptionPlan} (${newRestaurant.billingCycle})`,
          },
          ...prev.activities,
        ],
        nextRestaurantSeq: prev.nextRestaurantSeq + 1,
      }));

      return newRestaurant;
    },
    [
      auth.superAdminLoggedIn,
      backendMode,
      commitState,
      platformSettings.defaultCurrencyCode,
      platformSettings.defaultCurrencySymbol,
      platformSettings.defaultTaxRate,
      refreshFromBackend,
      state.nextRestaurantSeq,
      state.planCatalog,
      state.restaurants,
    ]
  );

  const updateRestaurantStatus = useCallback(
    async (restaurantId: string, status: RestaurantStatus): Promise<{ ok: boolean; error?: string }> => {
      commitState((prev) => {
        const target = prev.restaurants.find((r) => r.id === restaurantId);
        return {
          ...prev,
          restaurants: prev.restaurants.map((r) => {
            if (r.id !== restaurantId) return r;
            const syncedSubStatus: SubscriptionStatus =
              status === 'Active'
                ? 'ACTIVE'
                : status === 'Inactive'
                ? 'INACTIVE'
                : status === 'Suspended'
                ? 'SUSPENDED'
                : r.subscriptionStatus;
            return { ...r, status, subscriptionStatus: syncedSubStatus };
          }),
          activities: target
            ? [
                {
                  id: `act-${Date.now()}`,
                  timestamp: new Date().toISOString(),
                  restaurantName: target.name,
                  action: `Status Changed to ${status}`,
                  detail: `Workspace ${target.id} updated by Super Admin`,
                },
                ...prev.activities,
              ]
            : prev.activities,
        };
      });

      if (backendMode && auth.superAdminLoggedIn) {
        try {
          await serveqrApi.superAdmin.updateRestaurant(restaurantId, {
            status: status === 'Active' ? 'ACTIVE' : 'INACTIVE',
            accountStatus: mapUiAccountStatusToBackend(status),
          });
          await refreshFromBackend();
          return { ok: true };
        } catch (err) {
          const msg = getFriendlyStoreError(err, 'Failed to update restaurant status.');
          setBackendError(msg);
          void refreshFromBackend();
          return { ok: false, error: msg };
        }
      }
      return { ok: true };
    },
    [auth.superAdminLoggedIn, backendMode, commitState, refreshFromBackend]
  );

  const updateSubscriptionStatus = useCallback(
    async (
      restaurantId: string,
      subscriptionStatus: SubscriptionStatus
    ): Promise<{ ok: boolean; error?: string }> => {
      const target = state.restaurants.find((r) => r.id === restaurantId);
      commitState((prev) => {
        const matched = prev.restaurants.find((r) => r.id === restaurantId);
        return {
          ...prev,
          restaurants: prev.restaurants.map((r) =>
            r.id === restaurantId
              ? {
                  ...r,
                  subscriptionStatus,
                  status:
                    subscriptionStatus === 'ACTIVE' || subscriptionStatus === 'EXPIRING SOON'
                      ? r.status === 'Inactive' || r.status === 'Suspended'
                        ? 'Active'
                        : r.status
                      : r.status,
                }
              : r
          ),
          activities: matched
            ? [
                {
                  id: `act-${Date.now()}`,
                  timestamp: new Date().toISOString(),
                  restaurantName: matched.name,
                  action: `Subscription ${subscriptionStatus}`,
                  detail: `${matched.id} subscription set to ${subscriptionStatus} by Super Admin`,
                },
                ...prev.activities,
              ]
            : prev.activities,
        };
      });

      if (backendMode && auth.superAdminLoggedIn) {
        if (!target) {
          return { ok: false, error: 'Restaurant record not found. Please sync and try again.' };
        }
        const planCode = target.subscriptionPlan.toUpperCase();
        const planId = planIdsByCodeRef.current[planCode];
        try {
          await serveqrApi.superAdmin.assignSubscription(restaurantId, {
            ...(planId ? { planId } : {}),
            planCode,
            status: mapUiSubscriptionStatusToBackend(subscriptionStatus),
            billingCycle: target.billingCycle === 'Annual' ? 'ANNUAL' : 'MONTHLY',
            customMonthlyPrice: target.customMonthlyPriceInr,
            customAnnualPrice: target.customAnnualPriceInr,
            paymentStatus: target.subscriptionPaymentStatus.toUpperCase(),
          });
          await refreshFromBackend();
          return { ok: true };
        } catch (err) {
          const msg = getFriendlyStoreError(err, 'Failed to update subscription status.');
          setBackendError(msg);
          void refreshFromBackend();
          return { ok: false, error: msg };
        }
      }
      return { ok: true };
    },
    [auth.superAdminLoggedIn, backendMode, commitState, refreshFromBackend, state.restaurants]
  );

  const updateRestaurantBilling = useCallback(
    async (
      restaurantId: string,
      billing: UpdateRestaurantBillingInput
    ): Promise<{ ok: boolean; error?: string }> => {
      commitState((prev) => {
        const target = prev.restaurants.find((r) => r.id === restaurantId);
        const planCfg = getPlanConfig(billing.subscriptionPlan, prev.planCatalog);
        const hasCustomPricing =
          billing.customMonthlyPriceInr !== planCfg.monthlyPriceInr ||
          billing.customAnnualPriceInr !== planCfg.annualPriceInr;
        const billedAmount =
          billing.billingCycle === 'Annual'
            ? billing.customAnnualPriceInr
            : billing.customMonthlyPriceInr;

        return {
          ...prev,
          restaurants: prev.restaurants.map((r) => {
            if (r.id !== restaurantId) return r;
            const nextInvoice = {
              id: `INV-SUB-${r.id.replace(/^(RST-|SR)/i, '')}-${r.subscriptionBillingHistory.length + 1}`,
              date: new Date().toISOString().slice(0, 10),
              description:
                billing.invoiceNote?.trim() ||
                `${billing.subscriptionPlan} Plan — ${billing.billingCycle} Billing Updated${
                  hasCustomPricing ? ' (Custom Rate)' : ''
                }`,
              amountInr: billedAmount,
              billingCycle: billing.billingCycle,
              status: billing.subscriptionPaymentStatus,
            };

            return {
              ...r,
              subscriptionPlan: billing.subscriptionPlan,
              billingCycle: billing.billingCycle,
              customMonthlyPriceInr: billing.customMonthlyPriceInr,
              customAnnualPriceInr: billing.customAnnualPriceInr,
              monthlyPriceInr: billing.customMonthlyPriceInr,
              hasCustomPricing,
              subscriptionStartDate: billing.subscriptionStartDate,
              subscriptionExpiryDate: billing.subscriptionExpiryDate,
              subscriptionStatus: billing.subscriptionStatus,
              subscriptionPaymentStatus: billing.subscriptionPaymentStatus,
              status:
                billing.subscriptionStatus === 'ACTIVE' ||
                billing.subscriptionStatus === 'EXPIRING SOON'
                  ? r.status === 'Inactive' || r.status === 'Suspended'
                    ? 'Active'
                    : r.status
                  : r.status,
              subscriptionBillingHistory: [nextInvoice, ...r.subscriptionBillingHistory],
            };
          }),
          activities: target
            ? [
                {
                  id: `act-${Date.now()}`,
                  timestamp: new Date().toISOString(),
                  restaurantName: target.name,
                  action: 'Subscription Billing Updated',
                  detail: `${target.id} set to ${billing.subscriptionPlan} (${billing.billingCycle}, ${billing.subscriptionStatus})`,
                },
                ...prev.activities,
              ]
            : prev.activities,
        };
      });

      if (backendMode && auth.superAdminLoggedIn) {
        const planCode = billing.subscriptionPlan.toUpperCase();
        const planId = planIdsByCodeRef.current[planCode];
        const { startsAt, endsAt } = buildIsoRangeFromDates(
          billing.subscriptionStartDate,
          billing.subscriptionExpiryDate
        );
        try {
          await serveqrApi.superAdmin.assignSubscription(restaurantId, {
            ...(planId ? { planId } : {}),
            planCode,
            status: mapUiSubscriptionStatusToBackend(billing.subscriptionStatus),
            billingCycle: billing.billingCycle === 'Annual' ? 'ANNUAL' : 'MONTHLY',
            customMonthlyPrice: billing.customMonthlyPriceInr,
            customAnnualPrice: billing.customAnnualPriceInr,
            paymentStatus: billing.subscriptionPaymentStatus.toUpperCase(),
            ...(startsAt ? { startsAt } : {}),
            ...(endsAt ? { endsAt } : {}),
            providerReference: billing.invoiceNote?.trim() || null,
          });
          await refreshFromBackend();
          return { ok: true };
        } catch (err) {
          const msg = getFriendlyStoreError(err, 'Failed to update restaurant subscription.');
          setBackendError(msg);
          void refreshFromBackend();
          return { ok: false, error: msg };
        }
      }
      return { ok: true };
    },
    [auth.superAdminLoggedIn, backendMode, commitState, refreshFromBackend]
  );

  // Business Rule: Editing standard plan prices NEVER overwrites existing restaurants' custom prices.
  const updateStandardPlanPrices = useCallback(
    async (
      planName: SubscriptionPlan,
      monthlyPriceInr: number,
      annualPriceInr: number
    ): Promise<{ ok: boolean; error?: string }> => {
      commitState((prev) => ({
        ...prev,
        planCatalog: updateCatalogPlanPriceWithoutMutatingTenants(
          prev.planCatalog,
          planName,
          monthlyPriceInr,
          annualPriceInr
        ),
        activities: [
          {
            id: `act-${Date.now()}`,
            timestamp: new Date().toISOString(),
            restaurantName: 'ServeQR Platform',
            action: `Standard ${planName} Plan Updated`,
            detail: `Default catalog set to ₹${monthlyPriceInr}/mo & ₹${annualPriceInr}/yr (existing tenant custom rates preserved)`,
          },
          ...prev.activities,
        ],
      }));

      if (backendMode && auth.superAdminLoggedIn) {
        const planCode = planName.toUpperCase();
        const planIdentifier = planIdsByCodeRef.current[planCode] ?? planCode;
        try {
          await serveqrApi.superAdmin.updatePlan(planIdentifier, {
            price: monthlyPriceInr,
            annualPrice: annualPriceInr,
          });
          await refreshFromBackend();
          return { ok: true };
        } catch (err) {
          const msg = getFriendlyStoreError(err, 'Failed to update plan pricing.');
          setBackendError(msg);
          void refreshFromBackend();
          return { ok: false, error: msg };
        }
      }
      return { ok: true };
    },
    [auth.superAdminLoggedIn, backendMode, commitState, refreshFromBackend]
  );

  const updateRestaurantBranding = useCallback(
    (restaurantId: string, branding: { name?: string; logoImageUrl?: string | null }) => {
      commitState((prev) => ({
        ...prev,
        restaurants: prev.restaurants.map((r) => {
          if (r.id !== restaurantId) return r;
          const nextName = branding.name?.trim() || r.name;
          const nextLogoImageUrl =
            branding.logoImageUrl === null
              ? undefined
              : branding.logoImageUrl !== undefined
              ? branding.logoImageUrl
              : r.logoImageUrl;
          return {
            ...r,
            name: nextName,
            logoImageUrl: nextLogoImageUrl,
          };
        }),
      }));

      if (backendMode) {
        void serveqrApi.restaurant
          .updateProfile(restaurantId, {
            ...(branding.name?.trim() ? { name: branding.name.trim() } : {}),
            ...(branding.logoImageUrl !== undefined ? { logoUrl: branding.logoImageUrl } : {}),
          })
          .catch((err) => {
            setBackendError(err instanceof Error ? err.message : 'Failed to update branding');
            void refreshFromBackend();
          });
      }
    },
    [backendMode, commitState, refreshFromBackend]
  );

  const updateRestaurantProfile = useCallback(
    async (
      restaurantId: string,
      updates: Partial<
        Pick<
          Restaurant,
          | 'name'
          | 'slug'
          | 'logoImageUrl'
          | 'businessType'
          | 'email'
          | 'phone'
          | 'address'
          | 'city'
          | 'state'
          | 'country'
          | 'postalCode'
          | 'ownerName'
          | 'ownerEmail'
          | 'ownerPhone'
          | 'subscriptionPlan'
          | 'billingCycle'
          | 'subscriptionStatus'
        >
      >
    ): Promise<{ ok: boolean; error?: string }> => {
      commitState((prev) => ({
        ...prev,
        restaurants: prev.restaurants.map((r) => {
          if (r.id !== restaurantId) return r;
          const planChanged =
            updates.subscriptionPlan && updates.subscriptionPlan !== r.subscriptionPlan;
          const planCfg = getPlanConfig(
            updates.subscriptionPlan ?? r.subscriptionPlan,
            prev.planCatalog
          );
          const nextLogoImageUrl =
            updates.logoImageUrl === undefined
              ? r.logoImageUrl
              : updates.logoImageUrl?.trim()
              ? updates.logoImageUrl.trim()
              : undefined;
          return {
            ...r,
            ...updates,
            logoImageUrl: nextLogoImageUrl,
            ...(planChanged && !r.hasCustomPricing
              ? {
                  monthlyPriceInr: planCfg.monthlyPriceInr,
                  customMonthlyPriceInr: planCfg.monthlyPriceInr,
                  customAnnualPriceInr: planCfg.annualPriceInr,
                }
              : {}),
          };
        }),
      }));

      if (backendMode) {
        if (auth.superAdminLoggedIn) {
          const payload: Record<string, unknown> = {};
          if (updates.name?.trim()) payload.name = updates.name.trim();
          if (updates.slug !== undefined) {
            payload.slug = updates.slug;
            payload.confirmSlugChange = true;
          }
          if (updates.logoImageUrl !== undefined) {
            payload.logoUrl = updates.logoImageUrl?.trim() ? updates.logoImageUrl.trim() : null;
          }
          if (updates.businessType?.trim()) payload.businessType = updates.businessType.trim();
          if (updates.email?.trim()) payload.contactEmail = updates.email.trim();
          if (updates.phone?.trim()) payload.contactPhone = updates.phone.trim();
          if (updates.address?.trim()) payload.addressLine1 = updates.address.trim();
          if (updates.city?.trim()) payload.city = updates.city.trim();
          if (updates.state?.trim()) payload.state = updates.state.trim();
          if (updates.postalCode?.trim()) payload.pincode = updates.postalCode.trim();
          if (updates.ownerName?.trim()) payload.ownerName = updates.ownerName.trim();
          if (updates.ownerEmail?.trim()) payload.ownerEmail = updates.ownerEmail.trim();
          if (updates.ownerPhone?.trim()) payload.ownerPhone = updates.ownerPhone.trim();
          if (updates.subscriptionPlan) {
            payload.subscriptionPlanCode = updates.subscriptionPlan.toUpperCase();
          }
          if (updates.billingCycle) {
            payload.billingCycle = updates.billingCycle === 'Annual' ? 'ANNUAL' : 'MONTHLY';
          }
          if (Object.keys(payload).length > 0) {
            try {
              const updated = await serveqrApi.superAdmin.updateRestaurant(restaurantId, payload);
              await refreshFromBackend();
              if (updates.slug !== undefined && updated?.slug !== updates.slug) {
                return { ok: false, error: 'The backend has not confirmed the URL change. Check the deployed backend version.' };
              }
              return { ok: true };
            } catch (err) {
              const msg = getFriendlyStoreError(err, 'Failed to save restaurant profile.');
              setBackendError(msg);
              void refreshFromBackend();
              return { ok: false, error: msg };
            }
          }
        } else if (updates.name?.trim()) {
          try {
            await serveqrApi.restaurant.updateProfile(restaurantId, { name: updates.name.trim() });
            return { ok: true };
          } catch (err) {
            const msg = getFriendlyStoreError(err, 'Failed to save restaurant profile.');
            setBackendError(msg);
            void refreshFromBackend();
            return { ok: false, error: msg };
          }
        }
      }
      return { ok: true };
    },
    [auth.superAdminLoggedIn, backendMode, commitState, refreshFromBackend]
  );

  const updateBranchInfo = useCallback(
    (
      restaurantId: string,
      branchId: string,
      updates: { name: string; address: string; city: string; phone: string }
    ) => {
      commitState((prev) => ({
        ...prev,
        restaurants: prev.restaurants.map((r) => {
          if (r.id !== restaurantId) return r;
          return {
            ...r,
            branches: r.branches.map((b) => (b.id === branchId ? { ...b, ...updates } : b)),
          };
        }),
      }));

      if (backendMode && updates.name.trim().length >= 2) {
        void serveqrApi.restaurant
          .updateBranch(restaurantId, branchId, {
            name: updates.name.trim(),
            addressLine1: updates.address.trim() || null,
            city: updates.city.trim() || null,
          })
          .catch((err) => {
            setBackendError(err instanceof Error ? err.message : 'Failed to update branch details');
            void refreshFromBackend();
          });
      }
    },
    [backendMode, commitState, refreshFromBackend]
  );

  const updateRestaurantSettings = useCallback(
    (restaurantId: string, settings: RestaurantSettings) => {
      commitState((prev) => ({
        ...prev,
        restaurants: prev.restaurants.map((r) =>
          r.id === restaurantId ? { ...r, settings } : r
        ),
      }));

      if (backendMode) {
        const existingTaxRules = taxRuleIdsByRestaurantRef.current[restaurantId] ?? [];
        void Promise.all([
          serveqrApi.restaurant.updateProfile(restaurantId, {
            payAtRestaurantEnabled: settings.payAtRestaurantEnabled,
            otpVerificationEnabled: settings.customerSettings.otpVerificationEnabled,
          }),
          syncBackendTaxRules(
            restaurantId,
            existingTaxRules,
            settings.taxRatePercent,
            settings.taxLabel
          ),
        ])
          .then(() => refreshFromBackend())
          .catch((err) => {
            setBackendError(err instanceof Error ? err.message : 'Failed to save settings');
            void refreshFromBackend();
          });
      }
    },
    [backendMode, commitState, refreshFromBackend]
  );

  const addCategory = useCallback(
    (restaurantId: string, category: string): { ok: boolean; error?: string } => {
      let result: { ok: boolean; error?: string } = { ok: true };
      commitState((prev) => {
        const res = addCategoryInState(prev, restaurantId, category);
        if (!res.ok) {
          result = { ok: false, error: res.error };
          return prev;
        }
        result = { ok: true };
        return res.nextState;
      });
      if (result.ok && backendMode) {
        void serveqrApi.restaurant
          .createCategory(restaurantId, { name: category.trim() })
          .then((createdCat) => {
            if (createdCat?.id) {
              categoryIdsByRestaurantRef.current[restaurantId] = {
                ...(categoryIdsByRestaurantRef.current[restaurantId] ?? {}),
                [createdCat.name ?? category.trim()]: createdCat.id,
              };
            }
            return refreshFromBackend();
          })
          .catch(() => void refreshFromBackend());
      }
      return result;
    },
    [backendMode, commitState, refreshFromBackend]
  );

  const ensureBackendCategoryId = useCallback(
    async (restaurantId: string, categoryName: string): Promise<string> => {
      const cleanName = categoryName.trim();
      const cached = categoryIdsByRestaurantRef.current[restaurantId];
      if (cached?.[cleanName]) return cached[cleanName];

      const menuDto = await serveqrApi.restaurant.getMenu(restaurantId);
      const mapped = mapBackendMenuToUi(restaurantId, menuDto);
      categoryIdsByRestaurantRef.current[restaurantId] = mapped.categoryIdByName;

      const matchedEntry = Object.entries(mapped.categoryIdByName).find(
        ([name]) => name.toLowerCase() === cleanName.toLowerCase()
      );
      if (matchedEntry) return matchedEntry[1];

      const created = await serveqrApi.restaurant.createCategory(restaurantId, { name: cleanName });
      categoryIdsByRestaurantRef.current[restaurantId] = {
        ...mapped.categoryIdByName,
        [created.name ?? cleanName]: created.id,
      };
      return created.id as string;
    },
    []
  );

  const renameCategory = useCallback(
    (restaurantId: string, oldName: string, newName: string): { ok: boolean; error?: string } => {
      let result: { ok: boolean; error?: string } = { ok: true };
      commitState((prev) => {
        const res = renameCategoryInState(prev, restaurantId, oldName, newName);
        if (!res.ok) {
          result = { ok: false, error: res.error };
          return prev;
        }
        result = { ok: true };
        return res.nextState;
      });
      const catId = categoryIdsByRestaurantRef.current[restaurantId]?.[oldName];
      if (result.ok && backendMode && catId) {
        void serveqrApi.restaurant
          .updateCategory(restaurantId, catId, { name: newName.trim() })
          .then(() => refreshFromBackend())
          .catch(() => void refreshFromBackend());
      }
      return result;
    },
    [backendMode, commitState, refreshFromBackend]
  );

  const deleteCategory = useCallback(
    (
      restaurantId: string,
      categoryToDelete: string,
      reassignToCategory: string
    ): { ok: boolean; error?: string } => {
      let result: { ok: boolean; error?: string } = { ok: true };
      commitState((prev) => {
        const res = deleteCategoryInState(
          prev,
          restaurantId,
          categoryToDelete,
          reassignToCategory
        );
        if (!res.ok) {
          result = { ok: false, error: res.error };
          return prev;
        }
        result = { ok: true };
        return res.nextState;
      });
      const catId = categoryIdsByRestaurantRef.current[restaurantId]?.[categoryToDelete];
      const targetCatId = categoryIdsByRestaurantRef.current[restaurantId]?.[reassignToCategory];
      if (result.ok && backendMode && catId) {
        void serveqrApi.restaurant
          .deleteCategory(restaurantId, catId, targetCatId)
          .then(() => refreshFromBackend())
          .catch(() => void refreshFromBackend());
      }
      return result;
    },
    [backendMode, commitState, refreshFromBackend]
  );

  const addMenuItem = useCallback(
    (item: Omit<MenuItem, 'id'>): MenuItem => {
      const created: MenuItem = {
        ...item,
        id: `MENU-${Date.now().toString(36).toUpperCase()}`,
      };
      commitState((prev) => {
        const existingCats = prev.categoriesByRestaurant[item.restaurantId] ?? [];
        const hasCat = existingCats.some(
          (c) => c.toLowerCase() === item.category.toLowerCase()
        );
        return {
          ...prev,
          menuItems: [created, ...prev.menuItems],
          categoriesByRestaurant: hasCat
            ? prev.categoriesByRestaurant
            : {
                ...prev.categoriesByRestaurant,
                [item.restaurantId]: [...existingCats, item.category],
              },
        };
      });

      if (backendMode) {
        void (async () => {
          const catId = await ensureBackendCategoryId(item.restaurantId, item.category);
          const modifierGroupIds =
            item.customizations.length > 0
              ? await syncBackendModifierGroups(item.restaurantId, item.customizations)
              : [];
          await serveqrApi.restaurant.createMenuItem(item.restaurantId, {
            categoryId: catId,
            name: item.name,
            description: item.description,
            imageUrl: item.imageUrl,
            price: item.price,
            isVeg: item.isVeg,
            availabilityStatus: item.available ? 'AVAILABLE' : 'SOLD_OUT',
            modifierGroupIds,
          });
          await refreshFromBackend();
        })().catch((err) => {
          setBackendError(err instanceof Error ? err.message : 'Failed to create menu item');
          void refreshFromBackend();
        });
      }
      return created;
    },
    [backendMode, commitState, ensureBackendCategoryId, refreshFromBackend]
  );

  const updateMenuItem = useCallback(
    (itemId: string, updates: Partial<Omit<MenuItem, 'id' | 'restaurantId'>>) => {
      const existingItem = state.menuItems.find((m) => m.id === itemId);
      commitState((prev) => ({
        ...prev,
        menuItems: prev.menuItems.map((m) => (m.id === itemId ? { ...m, ...updates } : m)),
      }));

      if (backendMode && existingItem) {
        void (async () => {
          const targetCatId = updates.category
            ? await ensureBackendCategoryId(existingItem.restaurantId, updates.category)
            : undefined;
          const modifierGroupIds =
            updates.customizations !== undefined
              ? await syncBackendModifierGroups(existingItem.restaurantId, updates.customizations)
              : undefined;
          await serveqrApi.restaurant.updateMenuItem(existingItem.restaurantId, itemId, {
            ...(targetCatId ? { categoryId: targetCatId } : {}),
            ...(updates.name !== undefined ? { name: updates.name } : {}),
            ...(updates.description !== undefined ? { description: updates.description } : {}),
            ...(updates.imageUrl !== undefined ? { imageUrl: updates.imageUrl } : {}),
            ...(updates.price !== undefined ? { price: updates.price } : {}),
            ...(updates.isVeg !== undefined ? { isVeg: updates.isVeg } : {}),
            ...(updates.available !== undefined
              ? { availabilityStatus: updates.available ? 'AVAILABLE' : 'SOLD_OUT' }
              : {}),
            ...(modifierGroupIds !== undefined ? { modifierGroupIds } : {}),
          });
          await refreshFromBackend();
        })().catch((err) => {
          setBackendError(err instanceof Error ? err.message : 'Failed to update menu item');
          void refreshFromBackend();
        });
      }
    },
    [backendMode, commitState, ensureBackendCategoryId, refreshFromBackend, state.menuItems]
  );

  const deleteMenuItem = useCallback(
    (itemId: string) => {
      const existingItem = state.menuItems.find((m) => m.id === itemId);
      commitState((prev) => ({
        ...prev,
        menuItems: prev.menuItems.filter((m) => m.id !== itemId),
      }));
      if (backendMode && existingItem) {
        void serveqrApi.restaurant
          .deleteMenuItem(existingItem.restaurantId, itemId)
          .catch(() => void refreshFromBackend());
      }
    },
    [backendMode, commitState, refreshFromBackend, state.menuItems]
  );

  const toggleMenuItemAvailability = useCallback(
    (itemId: string) => {
      const targetItem = state.menuItems.find((m) => m.id === itemId);
      commitState((prev) => ({
        ...prev,
        menuItems: prev.menuItems.map((m) =>
          m.id === itemId ? { ...m, available: !m.available } : m
        ),
      }));

      if (backendMode && targetItem) {
        void serveqrApi.restaurant
          .updateItemAvailability(
            targetItem.restaurantId,
            itemId,
            targetItem.available ? 'SOLD_OUT' : 'AVAILABLE'
          )
          .catch(() => void refreshFromBackend());
      }
    },
    [backendMode, commitState, refreshFromBackend, state.menuItems]
  );

  const addTable = useCallback(
    (input: {
      restaurantId: string;
      branchId: string;
      tableNumber: string;
      section: string;
      capacity: number;
      status: TableStatus;
    }): DiningTable => {
      const normalizedNumber = input.tableNumber.trim().toUpperCase();
      const created: DiningTable = {
        id: generateTableId(input.restaurantId, normalizedNumber),
        restaurantId: input.restaurantId,
        branchId: input.branchId,
        tableNumber: normalizedNumber,
        section: input.section.trim(),
        capacity: input.capacity,
        status: input.status,
        qrVersion: 1,
        qrGeneratedAt: new Date().toISOString(),
      };
      commitState((prev) => ({
        ...prev,
        tables: [...prev.tables, created],
      }));

      if (backendMode) {
        void serveqrApi.restaurant
          .createTable(input.restaurantId, {
            branchId: input.branchId,
            tableCode: normalizedNumber,
            displayName: input.section.trim() || `Table ${normalizedNumber}`,
            capacity: input.capacity,
          })
          .then((res) => {
            if (res?.table?.id && res?.qrCredentials?.qrPath) {
              setQrPathsByTableId((prev) => ({
                ...prev,
                [res.table.id]: res.qrCredentials.qrPath,
              }));
            }
            return refreshFromBackend();
          })
          .catch(() => void refreshFromBackend());
      }
      return created;
    },
    [backendMode, commitState, refreshFromBackend]
  );

  const updateTable = useCallback(
    (
      tableId: string,
      updates: Partial<Pick<DiningTable, 'tableNumber' | 'section' | 'capacity' | 'status'>>
    ) => {
      const targetTable = state.tables.find((t) => t.id === tableId);
      commitState((prev) => ({
        ...prev,
        tables: prev.tables.map((t) =>
          t.id === tableId
            ? {
                ...t,
                ...updates,
                tableNumber: updates.tableNumber
                  ? updates.tableNumber.trim().toUpperCase()
                  : t.tableNumber,
              }
            : t
        ),
      }));

      if (backendMode && targetTable) {
        void serveqrApi.restaurant
          .updateTable(targetTable.restaurantId, tableId, {
            ...(updates.section !== undefined ? { displayName: updates.section.trim() } : {}),
            ...(updates.capacity !== undefined ? { capacity: updates.capacity } : {}),
            ...(updates.status !== undefined
              ? {
                  occupancyStatus:
                    updates.status === 'Reserved'
                      ? 'RESERVED'
                      : updates.status === 'Occupied'
                      ? 'OCCUPIED'
                      : 'AVAILABLE',
                  status: 'ACTIVE',
                }
              : {}),
          })
          .catch((err) => {
            setBackendError(err instanceof Error ? err.message : 'Failed to update dining table');
            void refreshFromBackend();
          });
      }
    },
    [backendMode, commitState, refreshFromBackend, state.tables]
  );

  const deleteTable = useCallback(
    (tableId: string) => {
      const targetTable = state.tables.find((t) => t.id === tableId);
      commitState((prev) => ({
        ...prev,
        tables: prev.tables.filter((t) => t.id !== tableId),
      }));

      if (backendMode && targetTable) {
        void serveqrApi.restaurant
          .deleteTable(targetTable.restaurantId, tableId)
          .catch((err) => {
            setBackendError(err instanceof Error ? err.message : 'Failed to delete dining table');
            void refreshFromBackend();
          });
      }
    },
    [backendMode, commitState, refreshFromBackend, state.tables]
  );

  const regenerateTableQr = useCallback(
    (tableId: string) => {
      const targetTable = state.tables.find((t) => t.id === tableId);
      commitState((prev) => ({
        ...prev,
        tables: prev.tables.map((t) =>
          t.id === tableId
            ? { ...t, qrVersion: t.qrVersion + 1, qrGeneratedAt: new Date().toISOString() }
            : t
        ),
      }));

      if (backendMode && targetTable) {
        void serveqrApi.restaurant
          .rotateTableQr(targetTable.restaurantId, tableId)
          .then((res) => {
            if (res?.qrCredentials?.qrPath) {
              setQrPathsByTableId((prev) => ({
                ...prev,
                [tableId]: res.qrCredentials.qrPath,
              }));
            }
          })
          .catch(() => void refreshFromBackend());
      }
    },
    [backendMode, commitState, refreshFromBackend, state.tables]
  );

  const placeCustomerOrder = useCallback(
    (input: {
      restaurantId: string;
      branchId: string;
      tableId: string;
      tableNumber: string;
      cartItems: CartItem[];
      customerName: string;
      customerPhone: string;
      otpVerified?: boolean;
      orderPaymentMethod: OrderCheckoutPaymentMethod;
      paymentStatus: PaymentStatus;
      onlinePaymentRef?: string;
    }): Order => {
      const restaurant = state.restaurants.find((r) => r.id === input.restaurantId);
      const taxRate = restaurant?.settings.taxRatePercent ?? 5;
      const prepBuffer = restaurant?.settings.estimatedPrepBufferMin ?? 3;
      const pricing = calculateOrderTotals(input.cartItems, taxRate, prepBuffer);
      const nowIso = new Date().toISOString();
      const orderId = generateOrderId(state.nextOrderSeq);

      const newOrder: Order = {
        id: orderId,
        restaurantId: input.restaurantId,
        branchId: input.branchId,
        tableId: input.tableId,
        tableNumber: input.tableNumber,
        customerSessionId: guestSessionId,
        customerName: input.customerName.trim(),
        customerPhone: input.customerPhone.trim(),
        otpVerified: input.otpVerified,
        items: input.cartItems.map((ci, idx) => ({
          id: `${orderId}-item-${idx + 1}`,
          menuItemId: ci.menuItemId,
          name: ci.name,
          basePrice: ci.basePrice,
          unitPrice: calculateCartItemUnitPrice(ci.basePrice, ci.selectedCustomizations),
          quantity: ci.quantity,
          isVeg: ci.isVeg,
          selectedCustomizations: ci.selectedCustomizations,
          specialInstructions: ci.specialInstructions.trim(),
        })),
        subtotal: pricing.subtotal,
        taxRatePercent: taxRate,
        taxAmount: pricing.taxAmount,
        totalAmount: pricing.totalAmount,
        status: restaurant?.settings.autoAcceptOrders ? 'Accepted' : 'Pending',
        paymentStatus: input.paymentStatus,
        orderPaymentMethod: input.orderPaymentMethod,
        onlinePaymentRef: input.onlinePaymentRef,
        estimatedPrepMinutes: pricing.estimatedPrepMinutes || 15,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      commitState((prev) => ({
        ...prev,
        orders: [newOrder, ...prev.orders],
        tables: prev.tables.map((t) =>
          t.id === input.tableId ? { ...t, status: 'Occupied' } : t
        ),
        activities: [
          {
            id: `act-${Date.now()}`,
            timestamp: nowIso,
            restaurantName: restaurant?.name ?? 'Restaurant',
            action: 'New QR Order Placed',
            detail: `Order ${orderId} at Table ${input.tableNumber} (${restaurant?.settings.currencySymbol ?? '₹'}${pricing.totalAmount} · ${input.orderPaymentMethod})`,
          },
          ...prev.activities,
        ],
        nextOrderSeq: prev.nextOrderSeq + 1,
      }));

      setGuestCart(input.restaurantId, input.tableNumber, []);
      return newOrder;
    },
    [commitState, guestSessionId, setGuestCart, state.nextOrderSeq, state.restaurants]
  );

  const updateOrderStatus = useCallback(
    async (
      orderId: string,
      nextStatus: OrderStatus,
      reason?: string,
      options?: { rejectPending?: boolean; waitForServer?: boolean }
    ) => {
      const targetOrder = state.orders.find((o) => o.id === orderId);
      if (!targetOrder) {
        return {
          success: false as const,
          error: 'Order is no longer available. Refresh the kitchen display.',
        };
      }

      const shouldReject =
        nextStatus === 'Cancelled' &&
        (options?.rejectPending ||
          (targetOrder.status === 'Pending' && auth.staffRole === 'KITCHEN'));
      const defaultReason =
        nextStatus === 'Cancelled' ? DEFAULT_ORDER_CANCELLATION_REASON : undefined;
      const effectiveReason =
        nextStatus === 'Cancelled'
          ? reason && reason.trim().length >= 3
            ? reason.trim()
            : defaultReason
          : undefined;
      const commitUpdatedOrder = () =>
        commitState((prev) => ({
          ...prev,
          orders: prev.orders.map((o) =>
            o.id === orderId
              ? {
                  ...o,
                  status: nextStatus,
                  ...(nextStatus === 'Cancelled' && effectiveReason
                    ? { cancellationReason: effectiveReason }
                    : {}),
                  updatedAt: new Date().toISOString(),
                }
              : o
          ),
        }));

      const waitForServer = backendMode && options?.waitForServer === true;
      if (!waitForServer) commitUpdatedOrder();

      if (backendMode) {
        const backendStatus = shouldReject ? 'REJECTED' : mapUiOrderStatusToBackend(nextStatus);
        try {
          await serveqrApi.restaurant.transitionOrderStatus(targetOrder.restaurantId, orderId, {
            toStatus: backendStatus,
            ...(backendStatus === 'CANCELLED' || backendStatus === 'REJECTED'
              ? { reason: effectiveReason }
              : {}),
          });
          if (waitForServer) commitUpdatedOrder();
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Failed to update order status';
          await refreshFromBackend();
          setBackendError(message);
          return { success: false as const, error: message };
        }
      }

      return { success: true as const };
    },
    [auth.staffRole, backendMode, commitState, refreshFromBackend, state.orders]
  );

  const updateOrderPrepEstimate = useCallback(
    (orderId: string, estimatedPrepMinutes: number) => {
      const clamped = Math.max(1, Math.min(180, Math.round(estimatedPrepMinutes)));
      const targetOrder = state.orders.find((o) => o.id === orderId);
      commitState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) =>
          o.id === orderId
            ? { ...o, estimatedPrepMinutes: clamped, updatedAt: new Date().toISOString() }
            : o
        ),
      }));

      if (backendMode && targetOrder) {
        void serveqrApi.restaurant
          .updateOrderEstimate(targetOrder.restaurantId, orderId, clamped)
          .catch((err) => {
            setBackendError(err instanceof Error ? err.message : 'Failed to update prep estimate');
            void refreshFromBackend();
          });
      }
    },
    [backendMode, commitState, refreshFromBackend, state.orders]
  );

  const createBillAndRecordPayment = useCallback(
    async (input: {
      restaurantId: string;
      branchId: string;
      tableNumber: string;
      mode: 'individual' | 'combined';
      orderIds: string[];
      discountPercent: number;
      paymentMethod: PaymentMethod;
      paidAmount: number;
      overridePaymentStatus?: PaymentStatus;
      idempotencyKey?: string;
    }): Promise<Bill | null> => {
      const targetOrders = state.orders.filter(
        (o) => o.restaurantId === input.restaurantId && input.orderIds.includes(o.id)
      ).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
      if (targetOrders.length === 0 && !backendMode) return null;

      const restaurant = state.restaurants.find((r) => r.id === input.restaurantId);
      const taxRate = restaurant?.settings.taxRatePercent ?? 0;
      const calc = calculateAuthoritativeBillTotals(targetOrders, input.discountPercent, {
        preservePersistedOrders: true,
        fallbackTaxRatePercent: taxRate,
      });
      const alreadyPaidTotal = calc.alreadyPaidTotal;
      const billId = generateBillId(state.nextBillSeq);
      const receiptNumber = generateReceiptNumber(state.nextBillSeq);
      const customerNames = Array.from(
        new Set(targetOrders.map((o) => o.customerName || 'Walk-in Guest'))
      );

      if (backendMode) {
        if (
          input.overridePaymentStatus === 'Pending' ||
          input.overridePaymentStatus === 'Refunded' ||
          input.paidAmount <= 0
        ) {
          setBackendError(
            'Backend settlement requires a collected payment amount (> 0). Pending/Refunded overrides are disabled in live mode.'
          );
          return null;
        }

        const channel =
          input.paymentMethod === 'UPI'
            ? 'UPI_COUNTER'
            : input.paymentMethod === 'Card'
            ? 'CARD_POS'
            : 'CASH';

        try {
          setBackendError(null);
          const res = await serveqrApi.restaurant.settleCombinedOfflinePayment(input.restaurantId, {
            orderIds: input.orderIds,
            channel,
            amount: roundCurrency(input.paidAmount),
            discountPercent: input.discountPercent,
            // Retries must send the same payload even if another cashier generated a receipt.
            reference: input.idempotencyKey ? `cashier-${input.idempotencyKey}` : receiptNumber,
            idempotencyKey: input.idempotencyKey,
          });

          const mapServerStatus = (s: string): PaymentStatus =>
            s === 'PAID'
              ? 'Paid'
              : s === 'PARTIALLY_PAID'
              ? 'Partially Paid'
              : s === 'REFUNDED'
              ? 'Refunded'
              : 'Pending';

          const serverSubtotal = roundCurrency(
            res.orders.reduce((sum, item) => sum + Number(item.subtotal), 0)
          );
          const serverDiscountAmount = roundCurrency(
            res.orders.reduce((sum, item) => sum + Number(item.discountTotal), 0)
          );
          const serverTaxAmount = roundCurrency(
            res.orders.reduce((sum, item) => sum + Number(item.taxTotal), 0)
          );
          const serverTotalAmount = roundCurrency(
            res.orders.reduce((sum, item) => sum + Number(item.grandTotal), 0)
          );
          const confirmedBill: Bill = {
            id: billId,
            receiptNumber,
            restaurantId: input.restaurantId,
            branchId: input.branchId,
            tableNumber: input.tableNumber,
            mode: input.mode,
            orderIds: res.orders.map((o) => o.orderId),
            customerSummary: customerNames.join(', '),
            subtotal: serverSubtotal,
            discountPercent: res.discountPercent,
            discountAmount: serverDiscountAmount,
            taxRatePercent: taxRate,
            taxAmount: serverTaxAmount,
            totalAmount: serverTotalAmount,
            paidAmount: roundCurrency(Number(res.totalCollected)),
            paymentMethod: input.paymentMethod,
            paymentStatus: mapServerStatus(res.paymentStatus),
            createdAt: new Date().toISOString(),
          };

          const settledByOrderId = new Map(res.orders.map((o) => [o.orderId, o]));
          commitState((prev) => {
            const updatedOrders = prev.orders.map((ord) => {
              const hit = settledByOrderId.get(ord.id);
              if (!hit) return ord;
              const mappedStatus = mapServerStatus(hit.paymentStatus);
              return {
                ...ord,
                subtotal: Number(hit.subtotal),
                discountAmount: Number(hit.discountTotal ?? ord.discountAmount ?? 0),
                taxAmount: Number(hit.taxTotal),
                totalAmount: Number(hit.grandTotal),
                paidAmount: Number(hit.paidAmount),
                remainingBalance: Number(hit.remainingBalance),
                paymentStatus: mappedStatus,
                status: mappedStatus === 'Paid' ? ('Completed' as OrderStatus) : ord.status,
                billId,
                updatedAt: new Date().toISOString(),
              };
            });

            const settledTableNumbers = new Set(targetOrders.map((o) => o.tableNumber));
            const tablesStillWithUnpaid = new Set(
              updatedOrders
                .filter(
                  (o) =>
                    o.restaurantId === input.restaurantId &&
                    o.branchId === input.branchId &&
                    o.status !== 'Cancelled' &&
                    o.paymentStatus !== 'Paid'
                )
                .map((o) => o.tableNumber)
            );
            const tableActivityLabel =
              settledTableNumbers.size > 1
                ? `Tables ${input.tableNumber}`
                : `Table ${input.tableNumber}`;

            return {
              ...prev,
              orders: updatedOrders,
              bills: [confirmedBill, ...prev.bills],
              tables: prev.tables.map((t) =>
                t.restaurantId === input.restaurantId &&
                t.branchId === input.branchId &&
                settledTableNumbers.has(t.tableNumber) &&
                !tablesStillWithUnpaid.has(t.tableNumber)
                  ? { ...t, status: 'Available' }
                  : t
              ),
              activities: [
                {
                  id: `act-${Date.now()}`,
                  timestamp: new Date().toISOString(),
                  restaurantName: restaurant?.name ?? 'Restaurant',
                  action: `Bill ${confirmedBill.paymentStatus}`,
                  detail: `${receiptNumber} (${input.mode === 'combined' ? 'Combined Table' : 'Individual'}) for ${tableActivityLabel} via ${input.paymentMethod}`,
                },
                ...prev.activities,
              ],
              nextBillSeq: prev.nextBillSeq + 1,
            };
          });

          return confirmedBill;
        } catch (err) {
          setBackendError(err instanceof Error ? err.message : 'Failed to settle bill payment');
          void refreshFromBackend();
          if (!(err instanceof ApiError) || err.statusCode === 0 || err.statusCode === 408 ||
            err.statusCode === 425 || err.statusCode === 429 || err.statusCode >= 500 ||
            (err.statusCode >= 200 && err.statusCode < 300)) {
            throw new UncertainSettlementError();
          }
          return null;
        }
      }

      const cumulativeCollected = roundCurrency(alreadyPaidTotal + Math.max(0, input.paidAmount));
      const remainingDueBeforeThisBill = Math.max(0, roundCurrency(calc.totalAmount - alreadyPaidTotal));
      const computedPaymentStatus =
        input.overridePaymentStatus === 'Pending' || input.overridePaymentStatus === 'Refunded'
          ? input.overridePaymentStatus
          : resolvePaymentStatus(remainingDueBeforeThisBill, input.paidAmount);
      const paymentStatus =
        input.overridePaymentStatus === 'Paid' ? 'Paid' : computedPaymentStatus;

      const newBill: Bill = {
        id: billId,
        receiptNumber,
        restaurantId: input.restaurantId,
        branchId: input.branchId,
        tableNumber: input.tableNumber,
        mode: input.mode,
        orderIds: targetOrders.map((o) => o.id),
        customerSummary: customerNames.join(', '),
        subtotal: calc.subtotal,
        discountPercent: calc.discountPercent,
        discountAmount: calc.discountAmount,
        taxRatePercent: calc.taxRatePercent,
        taxAmount: calc.taxAmount,
        totalAmount: calc.totalAmount,
        paidAmount: input.paidAmount,
        paymentMethod: input.paymentMethod,
        paymentStatus,
        createdAt: new Date().toISOString(),
      };

      const adjByOrderId = new Map(calc.perOrderAdjustments.map((a) => [a.orderId, a]));

      commitState((prev) => {
        let remainingBudget = Math.max(0, roundCurrency(input.paidAmount));
        const updatedOrders = prev.orders.map((o) => {
          if (!input.orderIds.includes(o.id)) return o;
          const adj = adjByOrderId.get(o.id);
          const nextOrderTotal = adj ? adj.totalAmount : o.totalAmount;
          const nextOrderTax = adj ? adj.taxAmount : o.taxAmount;
          const nextOrderDiscount = adj ? adj.discountAmount : o.discountAmount ?? 0;
          const prevPaid =
            o.paidAmount ??
            (o.remainingBalance !== undefined
              ? Math.max(0, roundCurrency(nextOrderTotal - o.remainingBalance))
              : 0);
          let nextOrderPaid = prevPaid;
          let nextOrderStatus: PaymentStatus = paymentStatus;
          if (paymentStatus === 'Paid') {
            nextOrderPaid = nextOrderTotal;
          } else if (paymentStatus === 'Partially Paid') {
            const rem = Math.max(0, roundCurrency(nextOrderTotal - prevPaid));
            const alloc = Math.min(rem, remainingBudget);
            remainingBudget = roundCurrency(remainingBudget - alloc);
            nextOrderPaid = roundCurrency(prevPaid + alloc);
            nextOrderStatus = resolvePaymentStatus(nextOrderTotal, nextOrderPaid);
          } else if (paymentStatus === 'Refunded') {
            nextOrderPaid = 0;
          }
          const nextRemaining = Math.max(0, roundCurrency(nextOrderTotal - nextOrderPaid));
          return {
            ...o,
            billId,
            discountAmount: nextOrderDiscount,
            taxAmount: nextOrderTax,
            totalAmount: nextOrderTotal,
            paidAmount: nextOrderPaid,
            remainingBalance: nextRemaining,
            paymentStatus: nextOrderStatus,
            status: nextOrderStatus === 'Paid' ? ('Completed' as OrderStatus) : o.status,
            updatedAt: new Date().toISOString(),
          };
        });

        const settledTableNumbers = new Set(targetOrders.map((o) => o.tableNumber));
        const tablesStillWithUnpaid = new Set(
          updatedOrders
            .filter(
              (o) =>
                o.restaurantId === input.restaurantId &&
                o.status !== 'Cancelled' &&
                o.paymentStatus !== 'Paid'
            )
            .map((o) => o.tableNumber)
        );
        const tableActivityLabel =
          settledTableNumbers.size > 1
            ? `Tables ${input.tableNumber}`
            : `Table ${input.tableNumber}`;

        return {
          ...prev,
          orders: updatedOrders,
          bills: [newBill, ...prev.bills],
          tables: prev.tables.map((t) =>
            t.restaurantId === input.restaurantId &&
            settledTableNumbers.has(t.tableNumber) &&
            !tablesStillWithUnpaid.has(t.tableNumber)
              ? { ...t, status: 'Available' }
              : t
          ),
          activities: [
            {
              id: `act-${Date.now()}`,
              timestamp: new Date().toISOString(),
              restaurantName: restaurant?.name ?? 'Restaurant',
              action: `Bill ${paymentStatus}`,
              detail: `${receiptNumber} (${input.mode === 'combined' ? 'Combined Table' : 'Individual'}) for ${tableActivityLabel} via ${input.paymentMethod} (${cumulativeCollected > 0 ? 'collected' : 'recorded'})`,
            },
            ...prev.activities,
          ],
          nextBillSeq: prev.nextBillSeq + 1,
        };
      });

      return newBill;
    },
    [backendMode, commitState, refreshFromBackend, state.nextBillSeq, state.orders, state.restaurants]
  );

  const resetDemoData = useCallback(() => {
    const fresh = createInitialSeedState();
    setState(fresh);
    broadcastState(fresh);
    setGuestCarts({});
  }, [broadcastState]);

  const value = useMemo<ServeQRContextValue>(
    () => ({
      state,
      auth,
      authChecking,
      backendMode,
      backendSyncing,
      backendError,
      superAdminDashboardStats,
      platformSettings,
      updatePlatformSettings,
      qrPathsByTableId,
      lanHost,
      scannableOrigin,
      customQrOrigin,
      setCustomQrOrigin,
      demoQrRestaurants,
      refreshDemoQrs,
      authenticateWithBackend,
      completeOwnerInviteLogin,
      refreshFromBackend,
      hasOlderOrders,
      loadingOlderOrders,
      activeQueueTruncated,
      loadOlderOrders,
      unpaidOrdersSupported,
      hasMoreUnpaidOrders,
      loadingUnpaidOrders,
      loadMoreUnpaidOrders,
      billingOrdersReady,
      registerBillingOrders,
      clearBackendError,
      guestSessionId,
      startFreshGuestSession,
      getGuestCart,
      setGuestCart,
      loginSuperAdmin,
      logoutSuperAdmin,
      loginRestaurantOwner,
      logoutRestaurantOwner,
      completeOwnerFirstLoginPasswordChange,
      createRestaurant,
      updateRestaurantStatus,
      updateSubscriptionStatus,
      updateRestaurantBilling,
      updateStandardPlanPrices,
      updateRestaurantBranding,
      updateRestaurantProfile,
      updateBranchInfo,
      updateRestaurantSettings,
      addCategory,
      renameCategory,
      deleteCategory,
      addMenuItem,
      updateMenuItem,
      deleteMenuItem,
      toggleMenuItemAvailability,
      addTable,
      updateTable,
      deleteTable,
      regenerateTableQr,
      placeCustomerOrder,
      updateOrderStatus,
      updateOrderPrepEstimate,
      createBillAndRecordPayment,
      resetDemoData,
    }),
    [
      state,
      auth,
      authChecking,
      backendMode,
      backendSyncing,
      backendError,
      superAdminDashboardStats,
      platformSettings,
      updatePlatformSettings,
      qrPathsByTableId,
      lanHost,
      scannableOrigin,
      customQrOrigin,
      setCustomQrOrigin,
      demoQrRestaurants,
      refreshDemoQrs,
      authenticateWithBackend,
      completeOwnerInviteLogin,
      refreshFromBackend,
      hasOlderOrders,
      loadingOlderOrders,
      activeQueueTruncated,
      loadOlderOrders,
      unpaidOrdersSupported,
      hasMoreUnpaidOrders,
      loadingUnpaidOrders,
      loadMoreUnpaidOrders,
      billingOrdersReady,
      registerBillingOrders,
      clearBackendError,
      guestSessionId,
      startFreshGuestSession,
      getGuestCart,
      setGuestCart,
      loginSuperAdmin,
      logoutSuperAdmin,
      loginRestaurantOwner,
      logoutRestaurantOwner,
      completeOwnerFirstLoginPasswordChange,
      createRestaurant,
      updateRestaurantStatus,
      updateSubscriptionStatus,
      updateRestaurantBilling,
      updateStandardPlanPrices,
      updateRestaurantBranding,
      updateRestaurantProfile,
      updateBranchInfo,
      updateRestaurantSettings,
      addCategory,
      renameCategory,
      deleteCategory,
      addMenuItem,
      updateMenuItem,
      deleteMenuItem,
      toggleMenuItemAvailability,
      addTable,
      updateTable,
      deleteTable,
      regenerateTableQr,
      placeCustomerOrder,
      updateOrderStatus,
      updateOrderPrepEstimate,
      createBillAndRecordPayment,
      resetDemoData,
    ]
  );

  return <ServeQRContext.Provider value={value}>{children}</ServeQRContext.Provider>;
};

export function useServeQR(): ServeQRContextValue {
  const ctx = useContext(ServeQRContext);
  if (!ctx) {
    throw new Error('useServeQR must be used inside ServeQRProvider');
  }
  return ctx;
}
