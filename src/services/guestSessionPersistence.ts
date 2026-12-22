export type PersistedCustomerTab = 'menu' | 'categories' | 'search' | 'cart' | 'orders';

export interface PendingCheckoutAttempt {
  idempotencyKey: string;
  payloadDigest: string;
  customerName: string;
  customerPhone: string;
  quotedGrandTotal?: string;
  createdAt: string;
}

export interface PersistedGuestSessionRecord {
  restaurantSlug: string;
  tableNumber: string;
  branchId?: string;
  qrToken?: string;
  accessToken?: string;
  expiresAt?: string;
  enteredMenu: boolean;
  activeTab: PersistedCustomerTab;
  confirmedOrderId?: string | null;
  pendingCheckout?: PendingCheckoutAttempt | null;
  updatedAt: string;
}

const GUEST_SESSION_RECORDS_KEY = 'serveqr_guest_ui_sessions_v1';
const VALID_TABS: readonly PersistedCustomerTab[] = ['menu', 'categories', 'search', 'cart', 'orders'];

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getDefaultStorage(): StorageLike | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export function buildGuestContextKey(restaurantSlug: string, tableNumber: string): string {
  return `${restaurantSlug.trim().toLowerCase()}::${tableNumber.trim().toUpperCase()}`;
}

function readAllRecords(storage: StorageLike | undefined): Record<string, PersistedGuestSessionRecord> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(GUEST_SESSION_RECORDS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, PersistedGuestSessionRecord>) : {};
  } catch {
    return {};
  }
}

function writeAllRecords(
  storage: StorageLike | undefined,
  records: Record<string, PersistedGuestSessionRecord>
): void {
  if (!storage) return;
  try {
    storage.setItem(GUEST_SESSION_RECORDS_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage quota / restricted environment errors
  }
}

export function isGuestSessionExpired(
  record: Pick<PersistedGuestSessionRecord, 'expiresAt'> | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!record?.expiresAt) return false;
  const expiresMs = Date.parse(record.expiresAt);
  if (!Number.isFinite(expiresMs)) return true;
  return expiresMs <= nowMs;
}

export function loadGuestSessionRecord(
  restaurantSlug: string,
  tableNumber: string,
  storage: StorageLike | undefined = getDefaultStorage()
): PersistedGuestSessionRecord | null {
  const key = buildGuestContextKey(restaurantSlug, tableNumber);
  const all = readAllRecords(storage);
  const record = all[key];
  if (!record) return null;

  // Enforce strict tenant & table isolation
  if (
    record.restaurantSlug.trim().toLowerCase() !== restaurantSlug.trim().toLowerCase() ||
    record.tableNumber.trim().toUpperCase() !== tableNumber.trim().toUpperCase()
  ) {
    return null;
  }

  const normalizedTab: PersistedCustomerTab = VALID_TABS.includes(record.activeTab)
    ? record.activeTab
    : 'menu';

  return {
    ...record,
    activeTab: normalizedTab,
    enteredMenu: Boolean(record.enteredMenu),
  };
}

export function saveGuestSessionRecord(
  restaurantSlug: string,
  tableNumber: string,
  patch: Partial<Omit<PersistedGuestSessionRecord, 'restaurantSlug' | 'tableNumber' | 'updatedAt'>>,
  storage: StorageLike | undefined = getDefaultStorage()
): PersistedGuestSessionRecord {
  const key = buildGuestContextKey(restaurantSlug, tableNumber);
  const all = readAllRecords(storage);
  const existing = loadGuestSessionRecord(restaurantSlug, tableNumber, storage);

  const next: PersistedGuestSessionRecord = {
    restaurantSlug: restaurantSlug.trim().toLowerCase(),
    tableNumber: tableNumber.trim().toUpperCase(),
    branchId: patch.branchId !== undefined ? patch.branchId : existing?.branchId,
    qrToken: patch.qrToken !== undefined ? patch.qrToken : existing?.qrToken,
    accessToken: patch.accessToken !== undefined ? patch.accessToken : existing?.accessToken,
    expiresAt: patch.expiresAt !== undefined ? patch.expiresAt : existing?.expiresAt,
    enteredMenu: patch.enteredMenu !== undefined ? patch.enteredMenu : existing?.enteredMenu ?? false,
    activeTab:
      patch.activeTab && VALID_TABS.includes(patch.activeTab)
        ? patch.activeTab
        : existing?.activeTab ?? 'menu',
    confirmedOrderId:
      patch.confirmedOrderId !== undefined ? patch.confirmedOrderId : existing?.confirmedOrderId,
    pendingCheckout:
      patch.pendingCheckout === null
        ? undefined
        : patch.pendingCheckout !== undefined
          ? patch.pendingCheckout
          : existing?.pendingCheckout,
    updatedAt: new Date().toISOString(),
  };

  all[key] = next;
  writeAllRecords(storage, all);
  return next;
}

export function clearGuestAccessTokenForContext(
  restaurantSlug: string,
  tableNumber: string,
  storage: StorageLike | undefined = getDefaultStorage()
): void {
  const key = buildGuestContextKey(restaurantSlug, tableNumber);
  const all = readAllRecords(storage);
  const existing = all[key];
  if (!existing) return;

  all[key] = {
    ...existing,
    accessToken: undefined,
    expiresAt: undefined,
    updatedAt: new Date().toISOString(),
  };
  writeAllRecords(storage, all);
}

export function shouldReuseStoredAccessToken(
  record: PersistedGuestSessionRecord | null | undefined,
  incomingQrToken?: string,
  nowMs: number = Date.now()
): boolean {
  if (!record?.accessToken) return false;
  if (isGuestSessionExpired(record, nowMs)) return false;
  if (incomingQrToken && record.qrToken && record.qrToken !== incomingQrToken) {
    return false;
  }
  return true;
}

const CHECKOUT_LOCK_PREFIX = 'serveqr_guest_checkout_lock_v1:';
const CHECKOUT_LOCK_TTL_MS = 30_000;

export function buildCheckoutPayloadDigest(input: {
  customerPhone: string;
  paymentMethod: string;
  items: { menuItemId: string; quantity: number; modifierOptionIds?: string[]; notes?: string }[];
}): string {
  const normalizedPhone = input.customerPhone.replace(/\D/g, '').slice(-10);
  const normalizedItems = input.items
    .map((item) => ({
      menuItemId: item.menuItemId,
      quantity: item.quantity,
      modifierOptionIds: [...(item.modifierOptionIds ?? [])].sort(),
      notes: (item.notes ?? '').trim(),
    }))
    .sort((a, b) => a.menuItemId.localeCompare(b.menuItemId));
  return JSON.stringify({
    phone: normalizedPhone,
    method: input.paymentMethod,
    items: normalizedItems,
  });
}

export function acquireCheckoutLock(
  restaurantSlug: string,
  tableNumber: string,
  ownerId: string,
  nowMs: number = Date.now(),
  storage: StorageLike | undefined = getDefaultStorage()
): boolean {
  if (!storage) return true;
  const key = `${CHECKOUT_LOCK_PREFIX}${buildGuestContextKey(restaurantSlug, tableNumber)}`;
  try {
    const raw = storage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as { ownerId?: string; expiresAt?: number };
      if (parsed.ownerId && parsed.ownerId !== ownerId && (parsed.expiresAt ?? 0) > nowMs) {
        return false;
      }
    }
    storage.setItem(
      key,
      JSON.stringify({ ownerId, expiresAt: nowMs + CHECKOUT_LOCK_TTL_MS })
    );
    const verify = storage.getItem(key);
    if (!verify) return true;
    const parsedVerify = JSON.parse(verify) as { ownerId?: string };
    return parsedVerify.ownerId === ownerId;
  } catch {
    return true;
  }
}

export function releaseCheckoutLock(
  restaurantSlug: string,
  tableNumber: string,
  ownerId: string,
  storage: StorageLike | undefined = getDefaultStorage()
): void {
  if (!storage) return;
  const key = `${CHECKOUT_LOCK_PREFIX}${buildGuestContextKey(restaurantSlug, tableNumber)}`;
  try {
    const raw = storage.getItem(key);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { ownerId?: string };
    if (parsed.ownerId === ownerId) {
      storage.removeItem(key);
    }
  } catch {
    // Ignore storage lock cleanup failures
  }
}
