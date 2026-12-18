import crypto from 'crypto';
import { env } from '../config/env.js';

/**
 * Owner account-activation (password setup) links.
 *
 * - The raw token (`act_<43 url-safe chars>`, 256 bits) is only ever placed in the emailed link.
 * - Only a peppered HMAC-SHA256 digest is stored (in `restaurants.invite_token`, prefixed `ACTH-`),
 *   so a database leak cannot be replayed into a working link.
 * - Links expire (`restaurants.invite_token_expires_at`) and are cleared after a single use.
 */

const RAW_PREFIX = 'act_';
const STORED_PREFIX = 'ACTH-';

export function generateActivationToken(ttlHours: number = env.ACTIVATION_LINK_TTL_HOURS): {
  rawToken: string;
  storedToken: string;
  expiresAt: Date;
} {
  const rawToken = `${RAW_PREFIX}${crypto.randomBytes(32).toString('base64url')}`;
  return {
    rawToken,
    storedToken: hashActivationToken(rawToken),
    expiresAt: new Date(Date.now() + ttlHours * 60 * 60 * 1000),
  };
}

export function hashActivationToken(rawToken: string): string {
  const digest = crypto
    .createHmac('sha256', env.EFFECTIVE_OTP_PEPPER)
    .update(`owner-activation:${rawToken.trim()}`)
    .digest('hex');
  return `${STORED_PREFIX}${digest}`;
}

export function isHashedActivationTokenFormat(rawToken: string): boolean {
  return rawToken.trim().startsWith(RAW_PREFIX);
}

/**
 * Returns the value to look up in `restaurants.invite_token` for a presented token.
 * New activation links are matched by digest; legacy `INV-...` invite codes (issued by the
 * Super Admin "Add Restaurant" wizard before this change) are matched as-is.
 */
export function resolveStoredInviteToken(presentedToken: string): string {
  const trimmed = presentedToken.trim();
  return isHashedActivationTokenFormat(trimmed) ? hashActivationToken(trimmed) : trimmed;
}

export const appUrls = {
  base: () => env.EFFECTIVE_APP_PUBLIC_URL,
  home: () => `${env.EFFECTIVE_APP_PUBLIC_URL}/`,
  contact: () => `${env.EFFECTIVE_APP_PUBLIC_URL}/contact`,
  login: () => `${env.EFFECTIVE_APP_PUBLIC_URL}/login`,
  restaurantDashboard: () => `${env.EFFECTIVE_APP_PUBLIC_URL}/restaurant/dashboard`,
  subscription: () => `${env.EFFECTIVE_APP_PUBLIC_URL}/subscription`,
  superAdminDemoRequests: (id?: string) =>
    `${env.EFFECTIVE_APP_PUBLIC_URL}/super-admin/demo-requests${id ? `?id=${encodeURIComponent(id)}` : ''}`,
  activateAccount: (rawToken: string) =>
    `${env.EFFECTIVE_APP_PUBLIC_URL}/activate-account?token=${encodeURIComponent(rawToken)}`,
};
