import crypto from 'crypto';
import { env } from '../config/env.js';

/**
 * Generates a cryptographically strong URL-safe token.
 */
export function generateSecureToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

/**
 * Computes a server-peppered HMAC-SHA256 digest of a raw QR token.
 * Only the hash is stored in the database; raw tokens are returned once at creation.
 */
export function hashQrToken(rawToken: string): string {
  return crypto.createHmac('sha256', env.QR_TOKEN_PEPPER).update(rawToken).digest('hex');
}

const SIGNED_QR_PREFIX = 'sq1';

function computeSignedQrDigest(qrTokenId: string): string {
  return crypto
    .createHmac('sha256', env.QR_TOKEN_PEPPER)
    .update(`${SIGNED_QR_PREFIX}:${qrTokenId}`)
    .digest('base64url');
}

/**
 * Produces a deterministic, server-signed capability token bound to a specific QRToken record ID.
 * Enables persistent printable/openable table QR links across refreshes without requiring rotation,
 * while immediately invalidating if that QRToken row is revoked or rotated.
 */
export function signTableQrToken(qrTokenId: string): string {
  return `${SIGNED_QR_PREFIX}.${qrTokenId}.${computeSignedQrDigest(qrTokenId)}`;
}

/**
 * Verifies a signed table QR capability token and returns the underlying QRToken ID if authentic.
 */
export function verifySignedTableQrToken(token: string): string | null {
  const parts = token.trim().split('.');
  if (parts.length !== 3 || parts[0] !== SIGNED_QR_PREFIX || !parts[1] || !parts[2]) {
    return null;
  }
  const [, qrTokenId, providedSig] = parts;
  const expectedSig = computeSignedQrDigest(qrTokenId);
  const providedBuf = Buffer.from(providedSig);
  const expectedBuf = Buffer.from(expectedSig);
  if (providedBuf.length !== expectedBuf.length) {
    return null;
  }
  return crypto.timingSafeEqual(providedBuf, expectedBuf) ? qrTokenId : null;
}

/**
 * Computes a server-peppered HMAC-SHA256 digest of a guest session token.
 */
export function hashGuestToken(rawToken: string): string {
  return crypto.createHmac('sha256', env.GUEST_TOKEN_SECRET).update(rawToken).digest('hex');
}

/**
 * Builds the customer-facing QR menu path containing restaurant slug, table code, and token.
 */
export function buildQrMenuPath(
  restaurantSlug: string,
  tableCode: string,
  rawToken: string,
  branchId?: string
): string {
  const params = new URLSearchParams({
    table: tableCode,
    token: rawToken,
  });
  if (branchId) {
    params.set('branch', branchId);
  }
  return `/menu/${encodeURIComponent(restaurantSlug)}?${params.toString()}`;
}
