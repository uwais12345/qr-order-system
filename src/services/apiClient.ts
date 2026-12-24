import type {
  BillingAdminOverviewDto,
  BillingGatewayStatusDto,
  BillingInvoiceDto,
  SubscriptionPaymentRecordDto,
  TenantBillingSummaryDto,
} from './subscriptionInvoice';

const viteEnv = (import.meta as unknown as { env?: Record<string, string> }).env;
function notifyPlanChange<T>(result: T): T {
  if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
    try {
      const channel = new BroadcastChannel('buffetqr-public-plans');
      channel.postMessage('refresh');
      channel.close();
    } catch {
      // Public tabs also refresh on focus and on a timer.
    }
  }
  return result;
}

const API_BASE_URL = viteEnv?.VITE_API_BASE_URL || '/api/v1';

export function resolveBackendOrigin(apiBaseUrl = API_BASE_URL): string | null {
  const trimmed = apiBaseUrl.trim();
  if (!trimmed || trimmed.startsWith('/')) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

export function getBackendHealthUrl(apiBaseUrl = API_BASE_URL): string {
  const origin = resolveBackendOrigin(apiBaseUrl);
  return origin ? `${origin}/health` : '/health';
}

export function isValidBackendHealthResponse(
  response: Pick<Response, 'ok' | 'headers'>,
  payload: unknown
): boolean {
  if (!response.ok) return false;
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json')) return false;
  if (!payload || typeof payload !== 'object') return false;
  return (payload as { status?: unknown }).status === 'UP';
}

export function getSocketOrigin(
  socketUrl = viteEnv?.VITE_SOCKET_URL,
  apiBaseUrl = API_BASE_URL,
  fallbackOrigin = typeof window !== 'undefined' ? window.location.origin : ''
): string {
  const trimmedSocket = socketUrl?.trim();
  if (trimmedSocket) return trimmedSocket;
  return resolveBackendOrigin(apiBaseUrl) || fallbackOrigin;
}

export function submitPublicEnquiry(payload: unknown) {
  return requestJson<{ reference: string }>('/public/enquiries', {
    method: 'POST', authMode: 'none', retryOn401: false,
    // Render Free can take about a minute to wake up before handling the request.
    body: JSON.stringify(payload), signal: AbortSignal.timeout(90000),
  });
}

export function isBackendApiEnabled(): boolean {
  // Production must never silently use the local demonstration store.
  return String(viteEnv?.PROD) === 'true' || viteEnv?.VITE_USE_BACKEND_API === 'true';
}

const STAFF_ACCESS_KEY = 'serveqr_api_access_token';
const STAFF_REFRESH_KEY = 'serveqr_api_refresh_token';
const GUEST_TOKEN_KEY = 'serveqr_api_guest_token';

export function parseRetryAfterMs(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  if (!trimmed) return undefined;
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.round(seconds * 1000);
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return undefined;
}

export class ApiError extends Error {
  public readonly statusCode: number;
  public readonly details?: unknown;
  public readonly retryAfterMs?: number;

  constructor(message: string, statusCode: number, details?: unknown, retryAfterMs?: number) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
    this.retryAfterMs = retryAfterMs;
  }
}

/**
 * Returns true when an API failure indicates an unmounted/missing backend route (HTTP 404)
 * rather than a domain error such as missing entity or validation failure, allowing newer
 * frontends to degrade gracefully when paired with an older backend deployment.
 */
export function isRouteNotFoundError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? error.message.trim()
      : typeof error === 'object' && error !== null && 'message' in error
      ? String((error as { message?: unknown }).message ?? '').trim()
      : '';
  if (
    /^route not found:/i.test(message) ||
    /^cannot (get|post|patch|put|delete)\b/i.test(message)
  ) {
    return true;
  }
  return (
    error instanceof ApiError &&
    error.statusCode === 404 &&
    message === 'The requested record could not be found.'
  );
}

interface ApiEnvelope<T> {
  success: boolean;
  data?: T;
  error?: {
    message: string;
    statusCode: number;
    details?: unknown;
    issues?: { path: string; message: string }[];
  };
}

function getStorageItem(storage: Storage | undefined, key: string): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function setStorageItem(storage: Storage | undefined, key: string, value: string | null): void {
  try {
    if (!storage) return;
    if (value === null) {
      storage.removeItem(key);
    } else {
      storage.setItem(key, value);
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
}

const staffAuthInvalidatedListeners = new Set<() => void>();

export function subscribeStaffAuthInvalidated(listener: () => void): () => void {
  staffAuthInvalidatedListeners.add(listener);
  return () => {
    staffAuthInvalidatedListeners.delete(listener);
  };
}

function notifyStaffAuthInvalidated(): void {
  for (const listener of staffAuthInvalidatedListeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber cleanup errors
    }
  }
}

const SUBSCRIPTION_REQUIRED_EVENT = 'buffetqr:subscription-required';

function notifySubscriptionRequired(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(SUBSCRIPTION_REQUIRED_EVENT));
  } catch {
    // ignore environments without CustomEvent
  }
}

/** Fires when the backend reports the tenant's subscription has lapsed (HTTP 402 SUBSCRIPTION_REQUIRED). */
export function subscribeSubscriptionRequired(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  window.addEventListener(SUBSCRIPTION_REQUIRED_EVENT, listener);
  return () => window.removeEventListener(SUBSCRIPTION_REQUIRED_EVENT, listener);
}

export function isSubscriptionRequiredError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.statusCode === 402 &&
    (error.details as { code?: string } | undefined)?.code === 'SUBSCRIPTION_REQUIRED'
  );
}

export const tokenStore = {
  getStaffAccessToken: () =>
    getStorageItem(typeof window !== 'undefined' ? window.localStorage : undefined, STAFF_ACCESS_KEY),
  getStaffRefreshToken: () =>
    getStorageItem(typeof window !== 'undefined' ? window.localStorage : undefined, STAFF_REFRESH_KEY),
  setStaffTokens: (accessToken: string | null, refreshToken: string | null) => {
    const ls = typeof window !== 'undefined' ? window.localStorage : undefined;
    setStorageItem(ls, STAFF_ACCESS_KEY, accessToken);
    setStorageItem(ls, STAFF_REFRESH_KEY, refreshToken);
  },
  getGuestToken: () => {
    if (typeof window === 'undefined') return null;
    const fromLocal = getStorageItem(window.localStorage, GUEST_TOKEN_KEY);
    if (fromLocal) return fromLocal;
    // Migrate legacy sessionStorage token if present
    const fromSession = getStorageItem(window.sessionStorage, GUEST_TOKEN_KEY);
    if (fromSession) {
      setStorageItem(window.localStorage, GUEST_TOKEN_KEY, fromSession);
      setStorageItem(window.sessionStorage, GUEST_TOKEN_KEY, null);
    }
    return fromSession;
  },
  setGuestToken: (token: string | null) => {
    if (typeof window === 'undefined') return;
    setStorageItem(window.localStorage, GUEST_TOKEN_KEY, token);
    setStorageItem(window.sessionStorage, GUEST_TOKEN_KEY, null);
  },
};

let staffRefreshInFlight: Promise<boolean> | null = null;

export async function refreshStaffSessionTokens(): Promise<boolean> {
  if (staffRefreshInFlight) {
    return staffRefreshInFlight;
  }

  const refreshToken = tokenStore.getStaffRefreshToken();
  if (!refreshToken) {
    tokenStore.setStaffTokens(null, null);
    notifyStaffAuthInvalidated();
    return false;
  }

  staffRefreshInFlight = (async () => {
    try {
      const refreshRes = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });

      if (refreshRes.ok) {
        const refreshEnvelope = (await refreshRes.json()) as ApiEnvelope<{
          accessToken: string;
          refreshToken: string;
        }>;
        if (refreshEnvelope.success && refreshEnvelope.data) {
          tokenStore.setStaffTokens(
            refreshEnvelope.data.accessToken,
            refreshEnvelope.data.refreshToken
          );
          return true;
        }
      }
    } catch {
      // Network or parse failure invalidates active staff tokens
    }

    tokenStore.setStaffTokens(null, null);
    notifyStaffAuthInvalidated();
    return false;
  })().finally(() => {
    staffRefreshInFlight = null;
  });

  return staffRefreshInFlight;
}

function formatValidationIssues(issues?: { path: string; message: string }[]): string | null {
  if (!Array.isArray(issues) || issues.length === 0) return null;
  const first = issues[0];
  if (!first?.message) return null;
  const cleanField = first.path ? `${first.path.replace(/^body\./, '')}: ` : '';
  return `${cleanField}${first.message}`;
}

function getSafeClientErrorMessage(
  status: number,
  envelope: ApiEnvelope<unknown> | null
): string {
  const rawMessage = envelope?.error?.message?.trim();
  const looksInternal =
    Boolean(rawMessage) &&
    /(prisma|postgres|sequelize|sql|stack|econnrefused|syntax error|unexpected token|relation "|column ")/i.test(
      rawMessage!
    );

  if (status >= 500) {
    if (rawMessage && !looksInternal && status === 503) {
      return rawMessage;
    }
    return 'An unexpected server error occurred. Please try again shortly.';
  }

  if (status === 413) {
    return 'Uploaded image or payload is too large. Please choose a smaller file.';
  }

  const issueText = formatValidationIssues(envelope?.error?.issues);
  if (issueText && (!rawMessage || rawMessage === 'Validation failed')) {
    return issueText;
  }

  if (rawMessage && !looksInternal) {
    return rawMessage;
  }

  if (status === 404) return 'The requested record could not be found.';
  if (status === 403) return 'You do not have permission to perform this action.';
  if (status === 401) return 'Your session has expired. Please sign in again.';
  return 'Request could not be completed. Please try again.';
}

async function requestJson<T>(
  path: string,
  options: RequestInit & { authMode?: 'staff' | 'guest' | 'none'; retryOn401?: boolean } = {}
): Promise<T> {
  const { authMode = 'staff', retryOn401 = true, headers, ...fetchOptions } = options;

  const requestHeaders = new Headers(headers);
  if (!requestHeaders.has('Content-Type') && fetchOptions.body) {
    requestHeaders.set('Content-Type', 'application/json');
  }

  if (authMode === 'staff') {
    const accessToken = tokenStore.getStaffAccessToken();
    if (accessToken) {
      requestHeaders.set('Authorization', `Bearer ${accessToken}`);
    }
  } else if (authMode === 'guest') {
    const guestToken = tokenStore.getGuestToken();
    if (guestToken) {
      requestHeaders.set('x-guest-token', guestToken);
    }
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...fetchOptions,
      headers: requestHeaders,
    });
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    throw new ApiError(
      isAbort
        ? 'The request timed out. Please try again.'
        : 'Unable to reach ServeQR server. Please check your network connection and try again.',
      0
    );
  }

  if (response.status === 401 && authMode === 'staff' && retryOn401) {
    const refreshed = await refreshStaffSessionTokens();
    if (refreshed) {
      return requestJson<T>(path, { ...options, retryOn401: false });
    }
  }

  const rawText = await response.text();
  let envelope: ApiEnvelope<T> | null = null;
  if (rawText.trim().length > 0) {
    try {
      envelope = JSON.parse(rawText) as ApiEnvelope<T>;
    } catch {
      envelope = null;
    }
  }

  if (!response.ok || !envelope?.success) {
    if (response.status === 402 && authMode === 'staff') {
      const details = envelope?.error?.details as { code?: string } | undefined;
      if (details?.code === 'SUBSCRIPTION_REQUIRED') {
        notifySubscriptionRequired();
      }
    }
    const retryAfterMs =
      response.status === 429 || response.status === 503
        ? parseRetryAfterMs(response.headers.get('Retry-After'))
        : undefined;
    throw new ApiError(
      getSafeClientErrorMessage(response.status, envelope),
      response.status,
      envelope?.error?.details ?? envelope?.error?.issues,
      retryAfterMs
    );
  }

  return envelope.data as T;
}

export const serveqrApi = {
  operations: {
    health: () => requestJson<{ status: string; database: string }>('/health', { authMode: 'none' }),
  },

  auth: {
    async login(email: string, password: string) {
      const data = await requestJson<{
        tokens: { accessToken: string; refreshToken: string };
        user: {
          id: string;
          email: string;
          displayName: string;
          platformRole: string;
          memberships: {
            membershipId: string;
            restaurantId: string;
            restaurantPublicId?: string | null;
            restaurantName: string;
            restaurantSlug: string;
            role: string;
          }[];
        };
      }>('/auth/login', {
        method: 'POST',
        authMode: 'none',
        body: JSON.stringify({ email, password }),
      });
      tokenStore.setStaffTokens(data.tokens.accessToken, data.tokens.refreshToken);
      return data;
    },
    me: () => requestJson<any>('/auth/me'),
    async logout() {
      const refreshToken = tokenStore.getStaffRefreshToken();
      try {
        await requestJson('/auth/logout', {
          method: 'POST',
          body: refreshToken ? JSON.stringify({ refreshToken }) : undefined,
        });
      } finally {
        tokenStore.setStaffTokens(null, null);
      }
    },
    requestPasswordReset: (email: string) =>
      requestJson<{ sent: boolean; message: string }>('/auth/password-reset/request', {
        method: 'POST',
        authMode: 'none',
        body: JSON.stringify({ email }),
      }),
    confirmPasswordReset: (payload: { email: string; code: string; newPassword: string }) =>
      requestJson<{ reset: boolean }>('/auth/password-reset/confirm', {
        method: 'POST',
        authMode: 'none',
        body: JSON.stringify(payload),
      }),
    changePassword: (payload: { currentPassword: string; newPassword: string }) =>
      requestJson<{ changed: boolean }>('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    getInvite: (inviteToken: string) =>
      requestJson<{
        restaurantId: string;
        restaurantPublicId?: string | null;
        restaurantName: string;
        ownerName: string;
        ownerEmail: string;
        expiresAt?: string | null;
      }>(`/auth/invite/${encodeURIComponent(inviteToken)}`, { authMode: 'none' }),
    async acceptInvite(inviteToken: string, newPassword: string) {
      const data = await requestJson<{
        tokens: { accessToken: string; refreshToken: string };
        user: {
          id: string;
          email: string;
          displayName: string;
          platformRole: string;
          memberships: {
            membershipId: string;
            restaurantId: string;
            restaurantPublicId?: string | null;
            restaurantName: string;
            restaurantSlug: string;
            role: string;
          }[];
        };
      }>('/auth/accept-invite', {
        method: 'POST',
        authMode: 'none',
        body: JSON.stringify({ inviteToken, newPassword }),
      });
      tokenStore.setStaffTokens(data.tokens.accessToken, data.tokens.refreshToken);
      return data;
    },
  },

  superAdmin: {
    getDashboard: () => requestJson<any>('/super-admin/dashboard'),
    listRestaurants: (params?: { status?: string; search?: string }) => {
      const qs = new URLSearchParams(params as Record<string, string>).toString();
      return requestJson<any[]>(`/super-admin/restaurants${qs ? `?${qs}` : ''}`);
    },
    getRestaurant: (restaurantId: string) =>
      requestJson<any>(`/super-admin/restaurants/${restaurantId}`),
    createRestaurant: (payload: Record<string, unknown>) =>
      requestJson<any>('/super-admin/restaurants', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateRestaurant: (restaurantId: string, payload: Record<string, unknown>) =>
      requestJson<any>(`/super-admin/restaurants/${restaurantId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    listPlans: () => requestJson<any[]>('/super-admin/plans'),
    updatePlan: (planId: string, payload: Record<string, unknown>) =>
      requestJson<any>(`/super-admin/plans/${planId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }).then(notifyPlanChange),
    deletePlan: (planId: string) =>
      requestJson<{ deleted: boolean; code: string; name: string }>(`/super-admin/plans/${encodeURIComponent(planId)}`, {
        method: 'DELETE',
      }).then(notifyPlanChange),
    assignSubscription: (restaurantId: string, payload: Record<string, unknown>) =>
      requestJson<any>(`/super-admin/restaurants/${restaurantId}/subscriptions`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    listAuditLogs: (restaurantId?: string) =>
      requestJson<any>(`/super-admin/audit-logs${restaurantId ? `?restaurantId=${encodeURIComponent(restaurantId)}` : ''}`),
    signMediaUpload: (purpose: 'menu-item' | 'restaurant-logo', restaurantId?: string) =>
      requestJson<{
        configured: boolean;
        provider: 'cloudinary';
        uploadUrl?: string;
        apiKey?: string;
        timestamp?: number;
        folder?: string;
        signature?: string;
      }>('/super-admin/media/sign-upload', {
        method: 'POST',
        body: JSON.stringify(restaurantId ? { purpose, restaurantId } : { purpose }),
      }),
    sendOnboardingEmailOtp: (email: string) =>
      requestJson<{
        challengeId: string;
        channel: 'EMAIL';
        expiresInSeconds: number;
        resendCooldownSeconds: number;
        deliveryProvider: string;
        devOtp?: string;
      }>('/super-admin/otp/email/send', {
        method: 'POST',
        body: JSON.stringify({ email }),
      }),
    verifyOnboardingEmailOtp: (email: string, code: string) =>
      requestJson<{
        verified: boolean;
        verificationId: string;
        target: string;
        verifiedAt: string;
      }>('/super-admin/otp/email/verify', {
        method: 'POST',
        body: JSON.stringify({ email, code }),
      }),
    listRestaurantPaymentStatuses: (filters?: {
      onboardingStatus?: string;
      platformSuspended?: boolean;
      search?: string;
    }) => {
      const qs = new URLSearchParams();
      if (filters?.onboardingStatus) qs.set('onboardingStatus', filters.onboardingStatus);
      if (filters?.platformSuspended !== undefined) {
        qs.set('platformSuspended', String(filters.platformSuspended));
      }
      if (filters?.search) qs.set('search', filters.search);
      const q = qs.toString();
      return requestJson<any[]>(`/super-admin/restaurants/payment-status${q ? `?${q}` : ''}`);
    },
    getRestaurantPaymentStatus: (restaurantId: string) =>
      requestJson<any>(`/super-admin/restaurants/${restaurantId}/payment-status`),
    updateRestaurantPaymentAccess: (
      restaurantId: string,
      payload: {
        platformSuspended?: boolean;
        suspensionReason?: string;
        platformFeeBps?: number;
        settlementHoldHours?: number;
      }
    ) =>
      requestJson<any>(`/super-admin/restaurants/${restaurantId}/payment-access`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    getSettings: () =>
      requestJson<{
        id: string;
        defaultCurrencyCode: 'INR' | 'USD' | 'EUR';
        defaultCurrencySymbol: string;
        defaultTaxRate: number;
      }>('/super-admin/settings'),
    updateSettings: (payload: {
      defaultCurrencyCode: 'INR' | 'USD' | 'EUR';
      defaultTaxRate: number;
    }) =>
      requestJson<{
        id: string;
        defaultCurrencyCode: 'INR' | 'USD' | 'EUR';
        defaultCurrencySymbol: string;
        defaultTaxRate: number;
      }>('/super-admin/settings', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
  },

  restaurant: {
    getProfile: (restaurantId: string) => requestJson<any>(`/restaurants/${restaurantId}`),
    updateProfile: (restaurantId: string, payload: Record<string, unknown>) =>
      requestJson<any>(`/restaurants/${restaurantId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    listBranches: (restaurantId: string) =>
      requestJson<any[]>(`/restaurants/${restaurantId}/branches`),
    createBranch: (restaurantId: string, payload: Record<string, unknown>) =>
      requestJson<any>(`/restaurants/${restaurantId}/branches`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateBranch: (restaurantId: string, branchId: string, payload: Record<string, unknown>) =>
      requestJson<any>(`/restaurants/${restaurantId}/branches/${branchId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    listStaff: (restaurantId: string) => requestJson<any[]>(`/restaurants/${restaurantId}/staff`),
    createStaff: (restaurantId: string, payload: Record<string, unknown>) =>
      requestJson<any>(`/restaurants/${restaurantId}/staff`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    listTables: (restaurantId: string, branchId?: string) =>
      requestJson<any[]>(
        `/restaurants/${restaurantId}/tables${branchId ? `?branchId=${branchId}` : ''}`
      ),
    createTable: (restaurantId: string, payload: Record<string, unknown>) =>
      requestJson<any>(`/restaurants/${restaurantId}/tables`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateTable: (restaurantId: string, tableId: string, payload: Record<string, unknown>) =>
      requestJson<any>(`/restaurants/${restaurantId}/tables/${tableId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    deleteTable: (restaurantId: string, tableId: string) =>
      requestJson<any>(`/restaurants/${restaurantId}/tables/${tableId}`, {
        method: 'DELETE',
      }),
    rotateTableQr: (restaurantId: string, tableId: string) =>
      requestJson<any>(`/restaurants/${restaurantId}/tables/${tableId}/qr-rotate`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    revokeTableQr: (restaurantId: string, tableId: string) =>
      requestJson<any>(`/restaurants/${restaurantId}/tables/${tableId}/qr-revoke`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    getMenu: (restaurantId: string, branchId?: string) =>
      requestJson<any>(
        `/restaurants/${restaurantId}/menu${branchId ? `?branchId=${branchId}` : ''}`
      ),
    createCategory: (restaurantId: string, payload: { name: string; sortOrder?: number }) =>
      requestJson<any>(`/restaurants/${restaurantId}/menu/categories`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateCategory: (
      restaurantId: string,
      categoryId: string,
      payload: { name?: string; sortOrder?: number; isActive?: boolean }
    ) =>
      requestJson<any>(`/restaurants/${restaurantId}/menu/categories/${categoryId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    deleteCategory: (
      restaurantId: string,
      categoryId: string,
      reassignToCategoryId?: string
    ) =>
      requestJson<any>(
        `/restaurants/${restaurantId}/menu/categories/${categoryId}${
          reassignToCategoryId ? `?reassignToCategoryId=${reassignToCategoryId}` : ''
        }`,
        { method: 'DELETE' }
      ),
    createMenuItem: (restaurantId: string, payload: Record<string, unknown>) =>
      requestJson<any>(`/restaurants/${restaurantId}/menu/items`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateMenuItem: (restaurantId: string, itemId: string, payload: Record<string, unknown>) =>
      requestJson<any>(`/restaurants/${restaurantId}/menu/items/${itemId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    updateItemAvailability: (
      restaurantId: string,
      itemId: string,
      availabilityStatus: 'AVAILABLE' | 'SOLD_OUT' | 'UNAVAILABLE'
    ) =>
      requestJson<any>(`/restaurants/${restaurantId}/menu/items/${itemId}/availability`, {
        method: 'PATCH',
        body: JSON.stringify({ availabilityStatus }),
      }),
    deleteMenuItem: (restaurantId: string, itemId: string) =>
      requestJson<any>(`/restaurants/${restaurantId}/menu/items/${itemId}`, {
        method: 'DELETE',
      }),
    createModifierGroup: (
      restaurantId: string,
      payload: {
        name: string;
        minSelect: number;
        maxSelect: number;
        isRequired: boolean;
        options: { name: string; priceDelta: number; isAvailable?: boolean; sortOrder?: number }[];
      }
    ) =>
      requestJson<any>(`/restaurants/${restaurantId}/menu/modifier-groups`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateModifierGroup: (
      restaurantId: string,
      groupId: string,
      payload: {
        name?: string;
        minSelect?: number;
        maxSelect?: number;
        isRequired?: boolean;
        options?: { name: string; priceDelta: number; isAvailable?: boolean; sortOrder?: number }[];
      }
    ) =>
      requestJson<any>(`/restaurants/${restaurantId}/menu/modifier-groups/${groupId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    createTaxRule: (
      restaurantId: string,
      payload: {
        name: string;
        branchId?: string | null;
        rate: number;
        calculationType?: 'PERCENTAGE' | 'FIXED';
        isActive?: boolean;
      }
    ) =>
      requestJson<any>(`/restaurants/${restaurantId}/menu/tax-rules`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateTaxRule: (
      restaurantId: string,
      taxRuleId: string,
      payload: {
        name?: string;
        rate?: number;
        calculationType?: 'PERCENTAGE' | 'FIXED';
        isActive?: boolean;
      }
    ) =>
      requestJson<any>(`/restaurants/${restaurantId}/menu/tax-rules/${taxRuleId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    listOrders: (restaurantId: string, activeOnly = false, page?: { limit: number; offset: number; unpaidOnly?: boolean }) =>
      requestJson<{ items: any[]; total: number; filter?: string }>(
        `/restaurants/${restaurantId}/orders?activeOnly=${activeOnly}${page ? `&limit=${page.limit}&offset=${page.offset}${page.unpaidOnly ? '&unpaidOnly=true' : ''}` : ''}`
      ),
    transitionOrderStatus: (
      restaurantId: string,
      orderId: string,
      payload: { toStatus: string; reason?: string; estimatedPrepMinutes?: number }
    ) =>
      requestJson<any>(`/restaurants/${restaurantId}/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    updateOrderEstimate: (restaurantId: string, orderId: string, estimatedPrepMinutes: number) =>
      requestJson<any>(`/restaurants/${restaurantId}/orders/${orderId}/estimate`, {
        method: 'PATCH',
        body: JSON.stringify({ estimatedPrepMinutes }),
      }),
    settleOfflinePayment: (
      restaurantId: string,
      orderId: string,
      payload: {
        channel: 'CASH' | 'UPI_COUNTER' | 'CARD_POS';
        amount?: number;
        reference?: string;
        idempotencyKey?: string;
      }
    ) =>
      requestJson<any>(`/restaurants/${restaurantId}/payments/orders/${orderId}/settle-offline`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    settleCombinedOfflinePayment: (
      restaurantId: string,
      payload: {
        orderIds: string[];
        channel: 'CASH' | 'UPI_COUNTER' | 'CARD_POS';
        amount?: number;
        discountPercent?: number;
        reference?: string;
        idempotencyKey?: string;
      }
    ) =>
      requestJson<{
        idempotentReplay: boolean;
        totalCollected: string;
        totalRemainingBalance: string;
        paymentStatus: 'PAID' | 'PARTIALLY_PAID' | 'UNPAID' | 'REFUNDED';
        discountPercent: number;
        orders: Array<{
          orderId: string;
          orderNumber: string;
          subtotal: string;
          discountTotal: string;
          taxTotal: string;
          grandTotal: string;
          paidAmount: string;
          remainingBalance: string;
          paymentStatus: string;
          allocatedAmount: string;
        }>;
        payments: any[];
      }>(`/restaurants/${restaurantId}/payments/settle-combined-offline`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    getPaymentSummary: (restaurantId: string, branchId?: string) =>
      requestJson<any>(
        `/restaurants/${restaurantId}/payments/summary${branchId ? `?branchId=${branchId}` : ''}`
      ),
    getPaymentSettings: (restaurantId: string) =>
      requestJson<any>(`/restaurants/${restaurantId}/payments/settings`),
    updatePaymentSettings: (
      restaurantId: string,
      payload: { onlinePaymentEnabled?: boolean; payAtRestaurantEnabled?: boolean }
    ) =>
      requestJson<any>(`/restaurants/${restaurantId}/payments/settings`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    connectRouteAccount: (restaurantId: string, payload: Record<string, unknown>) =>
      requestJson<any>(`/restaurants/${restaurantId}/payments/connect`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    syncRouteOnboarding: (restaurantId: string) =>
      requestJson<any>(`/restaurants/${restaurantId}/payments/sync`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    disconnectRouteAccount: (restaurantId: string) =>
      requestJson<any>(`/restaurants/${restaurantId}/payments/disconnect`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    listPaymentTransactions: (restaurantId: string, limit = 25, offset = 0) =>
      requestJson<{ items: any[]; total: number; limit: number; offset: number }>(
        `/restaurants/${restaurantId}/payments/transactions?limit=${limit}&offset=${offset}`
      ),
    signMediaUpload: (
      restaurantId: string,
      purpose: 'menu-item' | 'restaurant-logo'
    ) =>
      requestJson<{
        configured: boolean;
        provider: 'cloudinary';
        uploadUrl?: string;
        cloudName?: string;
        apiKey?: string;
        timestamp?: number;
        folder?: string;
        signature?: string;
      }>(`/restaurants/${restaurantId}/media/sign-upload`, {
        method: 'POST',
        body: JSON.stringify({ purpose }),
      }),
  },

  guest: {
    getDemoQrs: () =>
      requestJson<{
        lanHost: string | null;
        lanHosts: string[];
        restaurants: {
          id: string;
          name: string;
          slug: string;
          branchId: string;
          branchName: string;
          city: string;
          tables: {
            id: string;
            tableCode: string;
            displayName?: string | null;
            branchId: string;
            qrPath: string;
          }[];
        }[];
      }>('/guest/demo-qr', { authMode: 'none' }),
    async createSession(payload: { token: string; restaurantSlug?: string; tableCode?: string }) {
      const data = await requestJson<{
        session: { id: string; expiresAt: string };
        accessToken: string;
        restaurant: Record<string, unknown>;
        branch: Record<string, unknown>;
        table: Record<string, unknown>;
        availablePaymentMethods: string[];
      }>('/guest/sessions', {
        method: 'POST',
        authMode: 'none',
        body: JSON.stringify(payload),
      });
      tokenStore.setGuestToken(data.accessToken);
      return data;
    },
    getMenu: (options?: { signal?: AbortSignal }) =>
      requestJson<any>('/guest/menu', { authMode: 'guest', signal: options?.signal }),
    getPaymentMethods: (options?: { signal?: AbortSignal }) =>
      requestJson<{
        restaurantId: string;
        onlinePaymentAvailable: boolean;
        payAtRestaurantAvailable: boolean;
        availablePaymentMethods: ('ONLINE' | 'PAY_AT_RESTAURANT')[];
        unavailableReason: string | null;
      }>('/guest/payment-methods', { authMode: 'guest', signal: options?.signal }),
    getCart: () => requestJson<any>('/guest/cart', { authMode: 'guest' }),
    addCartItem: (payload: {
      menuItemId: string;
      quantity: number;
      modifierOptionIds?: string[];
      notes?: string;
    }) =>
      requestJson<any>('/guest/cart/items', {
        method: 'POST',
        authMode: 'guest',
        body: JSON.stringify(payload),
      }),
    updateCartItem: (cartItemId: string, payload: { quantity?: number; notes?: string }) =>
      requestJson<any>(`/guest/cart/items/${cartItemId}`, {
        method: 'PATCH',
        authMode: 'guest',
        body: JSON.stringify(payload),
      }),
    removeCartItem: (cartItemId: string) =>
      requestJson<any>(`/guest/cart/items/${cartItemId}`, {
        method: 'DELETE',
        authMode: 'guest',
      }),
    clearCart: () => requestJson<any>('/guest/cart', { method: 'DELETE', authMode: 'guest' }),
    placeOrder: (payload: {
      customerName: string;
      customerPhone: string;
      paymentMethod: 'ONLINE' | 'PAY_AT_RESTAURANT';
      notes?: string;
      idempotencyKey?: string;
      acceptPriceChanges?: boolean;
      quotedGrandTotal?: string;
      quoteFingerprint?: string;
      items?: {
        menuItemId: string;
        quantity: number;
        modifierOptionIds?: string[];
        notes?: string;
      }[];
    }) =>
      requestJson<any>('/guest/orders', {
        method: 'POST',
        authMode: 'guest',
        body: JSON.stringify(payload),
      }),
    listOrders: (options?: { signal?: AbortSignal }) =>
      requestJson<any[]>('/guest/orders', { authMode: 'guest', signal: options?.signal }),
    getOrder: (orderId: string, options?: { signal?: AbortSignal }) =>
      requestJson<any>(`/guest/orders/${orderId}`, { authMode: 'guest', signal: options?.signal }),
    sendOtp: (phone: string) =>
      requestJson<{
        challengeId: string;
        channel: 'SMS';
        expiresInSeconds: number;
        resendCooldownSeconds: number;
        deliveryProvider: string;
        devOtp?: string;
      }>('/guest/otp/send', {
        method: 'POST',
        authMode: 'guest',
        body: JSON.stringify({ phone }),
      }),
    verifyOtp: (phone: string, code: string) =>
      requestJson<{
        verified: boolean;
        verificationId: string;
        target: string;
        verifiedAt: string;
      }>('/guest/otp/verify', {
        method: 'POST',
        authMode: 'guest',
        body: JSON.stringify({ phone, code }),
      }),
    createRazorpayOrder: (orderId: string) =>
      requestJson<any>('/guest/payments/create-order', {
        method: 'POST',
        authMode: 'guest',
        body: JSON.stringify({ orderId }),
      }),
    verifyRazorpayPayment: (payload: {
      orderId: string;
      razorpayOrderId: string;
      razorpayPaymentId: string;
      razorpaySignature: string;
    }) =>
      requestJson<any>('/guest/payments/verify', {
        method: 'POST',
        authMode: 'guest',
        body: JSON.stringify(payload),
      }),
    getPaymentStatus: (paymentId: string) =>
      requestJson<{
        paymentId: string;
        orderId: string;
        orderNumber: string;
        orderStatus: string;
        method: string;
        status: string;
        amount: string;
        currency: string;
        providerOrderRef: string | null;
        providerPaymentRef: string | null;
        failureReason: string | null;
        verifiedAt: string | null;
        paymentSummary: {
          paidAmount: string;
          remainingBalance: string;
          paymentStatus: string;
        };
      }>(`/guest/payments/${encodeURIComponent(paymentId)}/status`, {
        authMode: 'guest',
      }),
    recordPaymentFailure: (
      paymentId: string,
      payload: { code?: string; reason?: string; cancelled?: boolean }
    ) =>
      requestJson<{
        recorded: boolean;
        paymentId: string;
        orderId: string;
        status: string;
        failureReason: string | null;
        paymentSummary: {
          paidAmount: string;
          remainingBalance: string;
          paymentStatus: string;
        };
      }>(`/guest/payments/${encodeURIComponent(paymentId)}/failure`, {
        method: 'POST',
        authMode: 'guest',
        body: JSON.stringify(payload),
      }),
  },

  billing: {
    // Super Admin (Payment Receiver + Gateway Owner + Full Subscription Management)
    getAdminOverview: (params?: {
      status?: string;
      restaurantId?: string;
      month?: string;
      limit?: number;
    }) => {
      const qs = new URLSearchParams();
      if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
      if (params?.restaurantId) qs.set('restaurantId', params.restaurantId);
      if (params?.month) qs.set('month', params.month);
      if (params?.limit) qs.set('limit', String(params.limit));
      const q = qs.toString();
      return requestJson<BillingAdminOverviewDto>(`/billing/admin/overview${q ? `?${q}` : ''}`);
    },
    getAdminGateway: () => requestJson<BillingGatewayStatusDto>('/billing/admin/gateway'),
    updateAdminGateway: (payload: {
      billingReceiverName?: string;
      billingSupportEmail?: string;
      billingGstin?: string | null;
      allowRestaurantSelfCancel?: boolean;
      allowRestaurantOnlinePay?: boolean;
      razorpayKeyId?: string;
      razorpayKeySecret?: string;
      razorpayWebhookSecret?: string;
      clearCustomCredentials?: boolean;
    }) =>
      requestJson<BillingGatewayStatusDto>('/billing/admin/gateway', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    verifyAdminGateway: () =>
      requestJson<BillingGatewayStatusDto>('/billing/admin/gateway/verify', {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    createAdminPlan: (payload: {
      name: string;
      code: string;
      price: number;
      annualPrice?: number;
      billingPeriod?: 'MONTHLY' | 'ANNUAL';
      status?: 'ACTIVE' | 'INACTIVE';
      featureConfig?: Record<string, unknown>;
      publicListing?: { visible: boolean; description: string; features: string[] };
    }) =>
      requestJson<any>('/billing/admin/plans', {
        method: 'POST',
        body: JSON.stringify(payload),
      }).then(notifyPlanChange),
    recordManualPayment: (payload: {
      restaurantId: string;
      planCode: string;
      billingCycle: 'MONTHLY' | 'ANNUAL';
      amount?: number;
      status: 'SUCCEEDED' | 'PENDING' | 'FAILED';
      paymentMethod?: string;
      providerReference?: string;
      failureReason?: string;
    }) =>
      requestJson<SubscriptionPaymentRecordDto>('/billing/admin/payments/record', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    toggleSubscriptionLifecycle: (
      restaurantId: string,
      payload: { action: 'SUSPEND' | 'REACTIVATE'; reason?: string }
    ) =>
      requestJson<any>(
        `/billing/admin/restaurants/${encodeURIComponent(restaurantId)}/subscription/lifecycle`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      ),
    getAdminInvoice: (invoiceNumber: string) =>
      requestJson<BillingInvoiceDto>(
        `/billing/admin/invoices/${encodeURIComponent(invoiceNumber)}`
      ),

    // Restaurant Admin (Payment Sender + Own Subscription & Billing Details Only)
    getTenantBilling: (restaurantId: string) =>
      requestJson<TenantBillingSummaryDto>(`/restaurants/${encodeURIComponent(restaurantId)}/billing`),
    createCheckoutOrder: (
      restaurantId: string,
      payload: { billingCycle?: 'MONTHLY' | 'ANNUAL'; planCode?: string; idempotencyKey?: string } = {}
    ) =>
      requestJson<{
        invoiceNumber: string;
        providerOrderId: string;
        keyId: string;
        amountInr: number;
        amountPaise: number;
        currency: string;
        receiverName: string;
        planName: string;
        planCode: string;
        billingCycle: string;
        prefill: { name: string; email: string; contact: string };
      }>(`/restaurants/${encodeURIComponent(restaurantId)}/billing/create-order`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    verifyCheckoutPayment: (
      restaurantId: string,
      payload: { razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string }
    ) =>
      requestJson<{
        verified: boolean;
        idempotentReplay: boolean;
        payment: SubscriptionPaymentRecordDto;
        subscription: {
          status: string;
          endsAt: string | null;
          nextBillingAt: string | null;
          paymentMethodLabel: string | null;
        } | null;
      }>(`/restaurants/${encodeURIComponent(restaurantId)}/billing/verify`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    recordPaymentFailure: (
      restaurantId: string,
      payload: {
        razorpayOrderId?: string;
        razorpaySubscriptionId?: string;
        failureCode?: string;
        failureReason?: string;
      }
    ) =>
      requestJson<SubscriptionPaymentRecordDto>(
        `/restaurants/${encodeURIComponent(restaurantId)}/billing/payment-failed`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      ),
    createRecurringSubscription: (
      restaurantId: string,
      payload: { billingCycle?: 'MONTHLY' | 'ANNUAL'; planCode?: string; idempotencyKey?: string } = {}
    ) =>
      requestJson<{
        invoiceNumber: string;
        subscriptionRecordId: string | null;
        providerSubscriptionId: string;
        providerPlanId: string;
        shortUrl: string | null;
        status: string;
        keyId: string;
        amountInr: number;
        amountPaise: number;
        currency: string;
        receiverName: string;
        planName: string;
        planCode: string;
        billingCycle: string;
        prefill: { name: string; email: string; contact: string };
      }>(`/restaurants/${encodeURIComponent(restaurantId)}/billing/subscriptions/create`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    verifySubscriptionMandate: (
      restaurantId: string,
      payload: {
        razorpaySubscriptionId: string;
        razorpayPaymentId: string;
        razorpaySignature: string;
      }
    ) =>
      requestJson<{
        verified: boolean;
        idempotentReplay: boolean;
        payment: SubscriptionPaymentRecordDto;
        subscription: {
          id: string;
          providerSubscriptionId: string | null;
          status: string;
          mandateStatus: string;
          endsAt: string | null;
          nextBillingAt: string | null;
          paymentMethodLabel: string | null;
        } | null;
      }>(`/restaurants/${encodeURIComponent(restaurantId)}/billing/subscriptions/verify`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    getSubscriptionStatus: (restaurantId: string, subscriptionId: string) =>
      requestJson<{
        id: string;
        providerSubscriptionId: string | null;
        planCode: string;
        planName: string;
        billingCycle: string;
        status: string;
        mandateStatus: string | null;
        paymentStatus: string;
        autoRenew: boolean;
        cancelAtPeriodEnd: boolean;
        startsAt: string;
        endsAt: string | null;
        nextBillingAt: string | null;
        shortUrl: string | null;
      }>(
        `/restaurants/${encodeURIComponent(restaurantId)}/billing/subscriptions/${encodeURIComponent(subscriptionId)}/status`
      ),
    cancelOrResumeSubscription: (
      restaurantId: string,
      payload: { action: 'CANCEL_AT_PERIOD_END' | 'RESUME'; reason?: string }
    ) =>
      requestJson<{
        planCode: string;
        status: string;
        autoRenew: boolean;
        cancelAtPeriodEnd: boolean;
        cancelledAt: string | null;
        endsAt: string | null;
        nextBillingAt: string | null;
      }>(`/restaurants/${encodeURIComponent(restaurantId)}/billing/cancel`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    getTenantInvoice: (restaurantId: string, invoiceNumber: string) =>
      requestJson<BillingInvoiceDto>(
        `/restaurants/${encodeURIComponent(restaurantId)}/billing/invoices/${encodeURIComponent(invoiceNumber)}`
      ),
  },

  saas: {
    getPublicPlans: (options?: { signal?: AbortSignal }) => {
      const timeoutSignal = AbortSignal.timeout(90000);
      const signal =
        options?.signal && typeof AbortSignal.any === 'function'
          ? AbortSignal.any([options.signal, timeoutSignal])
          : options?.signal ?? timeoutSignal;
      return requestJson<PublicPlanCatalogDto>('/public/plans', {
        authMode: 'none',
        cache: 'no-store',
        // Render Free can take up to a minute to wake up before responding.
        signal,
      });
    },
    submitDemoRequest: (payload: DemoRequestPayload) =>
      requestJson<{ referenceCode: string; status: string; createdAt: string; duplicate?: boolean }>(
        '/public/demo-requests',
        { method: 'POST', authMode: 'none', body: JSON.stringify(payload) }
      ),
    getSubscriptionAccess: (restaurantId: string, options?: { signal?: AbortSignal }) =>
      requestJson<SubscriptionAccessDto>(
        `/restaurants/${encodeURIComponent(restaurantId)}/subscription-access`,
        options?.signal ? { signal: options.signal } : {}
      ),
    listDemoRequests: (query: { status?: DemoRequestStatus; search?: string; page?: number; pageSize?: number } = {}) => {
      const params = new URLSearchParams();
      if (query.status) params.set('status', query.status);
      if (query.search) params.set('search', query.search);
      if (query.page) params.set('page', String(query.page));
      if (query.pageSize) params.set('pageSize', String(query.pageSize));
      const q = params.toString();
      return requestJson<DemoRequestListDto>(`/super-admin/demo-requests${q ? `?${q}` : ''}`);
    },
    getDemoRequest: (id: string) =>
      requestJson<DemoRequestDto>(`/super-admin/demo-requests/${encodeURIComponent(id)}`),
    updateDemoRequestNotes: (id: string, internalNotes: string) =>
      requestJson<DemoRequestDto>(`/super-admin/demo-requests/${encodeURIComponent(id)}/notes`, {
        method: 'PATCH',
        body: JSON.stringify({ internalNotes }),
      }),
    approveDemoRequest: (
      id: string,
      payload: { restaurantName?: string; slug?: string; internalNotes?: string } = {}
    ) =>
      requestJson<DemoApprovalResultDto>(`/super-admin/demo-requests/${encodeURIComponent(id)}/approve`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    rejectDemoRequest: (id: string, payload: { reason?: string; notifyCustomer?: boolean; internalNotes?: string }) =>
      requestJson<DemoRequestDto>(`/super-admin/demo-requests/${encodeURIComponent(id)}/reject`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    resendActivation: (id: string) =>
      requestJson<ActivationDispatchDto>(
        `/super-admin/demo-requests/${encodeURIComponent(id)}/resend-activation`,
        { method: 'POST', body: JSON.stringify({}) }
      ),
  },
};

export type DemoRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface DemoRequestPayload {
  businessName: string;
  ownerName: string;
  email: string;
  phone: string;
  branchCount: number;
  restaurantType: string;
  requirements?: string;
  website?: string;
}

export interface PublicPlanDto {
  code: string;
  name: string;
  monthlyPriceInr: number | null;
  annualPriceInr: number | null;
  description: string;
  features: string[];
  displayFeatures?: string[];
  featureConfig: Record<string, unknown>;
}

export interface PublicPlanCatalogDto {
  trialDays: number;
  currency: string;
  restaurantTypes: string[];
  plans: PublicPlanDto[];
}

export type LifecycleStatus =
  | 'FREE_TRIAL'
  | 'ACTIVE'
  | 'PAST_DUE'
  | 'EXPIRED'
  | 'CANCELLED'
  | 'SUSPENDED'
  | 'NONE';

export interface SubscriptionAccessDto {
  restaurantId: string;
  restaurantPublicId: string;
  restaurantName: string;
  status: LifecycleStatus;
  rawStatus: string | null;
  accessAllowed: boolean;
  isTrial: boolean;
  planCode: string | null;
  planName: string | null;
  billingCycle: string | null;
  startsAt: string | null;
  endsAt: string | null;
  trialStartsAt: string | null;
  trialEndsAt: string | null;
  daysRemaining: number | null;
  autoRenew: boolean;
  showReminder: boolean;
  trialDurationDays: number;
  canManageBilling: boolean;
}

export interface DemoRequestDto {
  id: string;
  referenceCode: string;
  businessName: string;
  ownerName: string;
  email: string;
  phone: string;
  branchCount: number;
  restaurantType: string;
  requirements: string | null;
  status: DemoRequestStatus;
  internalNotes: string | null;
  decisionReason: string | null;
  reviewedAt: string | null;
  reviewedBy: { id: string; displayName: string; email: string } | null;
  restaurant: { id: string; publicId: string; name: string; slug: string; activated: boolean } | null;
  emails: { id: string; type: string; recipient: string; status: string; createdAt: string; sentAt: string | null }[];
  createdAt: string;
  updatedAt: string;
}

export interface DemoRequestListDto {
  items: DemoRequestDto[];
  total: number;
  page: number;
  pageSize: number;
  counts: Record<DemoRequestStatus | 'ALL', number>;
}

export interface ActivationDispatchDto {
  emailStatus: 'SENT' | 'FAILED' | 'SKIPPED' | 'DUPLICATE';
  expiresAt: string;
  activationUrl: string | null;
}

export interface DemoApprovalResultDto {
  demoRequest: DemoRequestDto;
  restaurant: { id: string; publicId: string; name: string; slug: string; branchId: string };
  owner: { email: string; displayName: string };
  trial: { status: string; planCode: string; startsAt: string; endsAt: string; days: number };
  activation: ActivationDispatchDto;
}
