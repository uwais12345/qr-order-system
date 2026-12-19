export interface AuthSession {
  superAdminLoggedIn: boolean;
  superAdminEmail: string;
  restaurantOwnerLoggedIn: boolean;
  restaurantId: string | null;
  restaurantPublicId?: string | null;
  ownerEmail: string;
  staffRole?: 'OWNER' | 'KITCHEN';
}

export const DEFAULT_AUTH_SESSION: AuthSession = {
  superAdminLoggedIn: false,
  superAdminEmail: 'admin@serveqr.io',
  restaurantOwnerLoggedIn: false,
  restaurantId: null,
  restaurantPublicId: null,
  ownerEmail: '',
};

export interface BackendAuthMembership {
  id?: string;
  restaurantId: string;
  restaurantPublicId?: string | null;
  restaurant?: {
    id?: string;
    publicId?: string | null;
  } | null;
  role: string;
  status?: string;
}

export interface BackendMeUser {
  id: string;
  email: string;
  platformRole: string | null;
  status?: string;
  memberships?: BackendAuthMembership[];
}

export function deriveAuthSessionFromUser(
  user: BackendMeUser | null | undefined,
  defaultAuth: AuthSession = DEFAULT_AUTH_SESSION
): { ok: boolean; auth: AuthSession; error?: string } {
  if (!user || !user.email) {
    return { ok: false, auth: defaultAuth, error: 'Missing authenticated user profile' };
  }

  if (user.status && user.status !== 'ACTIVE') {
    return { ok: false, auth: defaultAuth, error: 'Account is not active' };
  }

  if (user.platformRole === 'SUPER_ADMIN') {
    return {
      ok: true,
      auth: {
        ...defaultAuth,
        superAdminLoggedIn: true,
        superAdminEmail: user.email,
        restaurantOwnerLoggedIn: false,
        restaurantId: null,
        ownerEmail: '',
        staffRole: undefined,
      },
    };
  }

  const memberships = Array.isArray(user.memberships) ? user.memberships : [];
  const activeMembership =
    memberships.find((m) => !m.status || m.status === 'ACTIVE') ?? null;

  if (!activeMembership || !activeMembership.restaurantId) {
    return {
      ok: false,
      auth: defaultAuth,
      error: 'No active restaurant workspace membership found',
    };
  }

  return {
    ok: true,
    auth: {
      ...defaultAuth,
      superAdminLoggedIn: false,
      superAdminEmail: '',
      restaurantOwnerLoggedIn: true,
      restaurantId: activeMembership.restaurantId,
      restaurantPublicId:
        activeMembership.restaurantPublicId ?? activeMembership.restaurant?.publicId ?? null,
      ownerEmail: user.email,
      staffRole: activeMembership.role === 'KITCHEN' ? 'KITCHEN' : 'OWNER',
    },
  };
}

export interface VerifyStaffSessionDeps {
  getAccessToken: () => string | null;
  getRefreshToken: () => string | null;
  refreshSessionTokens: () => Promise<boolean>;
  fetchCurrentUser: () => Promise<BackendMeUser>;
  clearTokens: () => void;
  disconnectSocket?: () => void;
  defaultAuth?: AuthSession;
}

/**
 * Validates and/or refreshes a backend staff session before restoring any protected UI portal.
 * Token presence alone in browser storage is never treated as sufficient.
 */
export async function verifyStaffSessionWithBackend(
  deps: VerifyStaffSessionDeps
): Promise<{ ok: boolean; auth: AuthSession; error?: string }> {
  const fallback = deps.defaultAuth ?? DEFAULT_AUTH_SESSION;
  const accessToken = deps.getAccessToken();
  const refreshToken = deps.getRefreshToken();

  if (!accessToken && !refreshToken) {
    deps.clearTokens();
    return { ok: false, auth: fallback };
  }

  try {
    if (!accessToken && refreshToken) {
      const refreshed = await deps.refreshSessionTokens();
      if (!refreshed) {
        deps.clearTokens();
        deps.disconnectSocket?.();
        return { ok: false, auth: fallback, error: 'Session expired' };
      }
    }

    const user = await deps.fetchCurrentUser();
    const derived = deriveAuthSessionFromUser(user, fallback);
    if (!derived.ok) {
      deps.clearTokens();
      deps.disconnectSocket?.();
    }
    return derived;
  } catch (err) {
    deps.clearTokens();
    deps.disconnectSocket?.();
    return {
      ok: false,
      auth: fallback,
      error: err instanceof Error ? err.message : 'Session validation failed',
    };
  }
}
