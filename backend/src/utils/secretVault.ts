import crypto from 'crypto';
import { env } from '../config/env.js';

const VAULT_PREFIX = 'enc:v1:';

function getVaultKey(): Buffer {
  return crypto
    .createHash('sha256')
    .update(`${env.JWT_REFRESH_SECRET}|${env.QR_TOKEN_PEPPER}|serveqr-billing-vault`)
    .digest();
}

export function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getVaultKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${VAULT_PREFIX}${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(ciphertext: string): string {
  if (!ciphertext.startsWith(VAULT_PREFIX)) {
    throw new Error('Unsupported encrypted secret format');
  }
  const rest = ciphertext.slice(VAULT_PREFIX.length);
  const [ivHex, authTagHex, encryptedHex] = rest.split(':');
  if (!ivHex || !authTagHex || !encryptedHex) {
    throw new Error('Malformed encrypted secret payload');
  }
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getVaultKey(),
    Buffer.from(ivHex, 'hex')
  );
  decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encryptedHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function maskRazorpayKeyId(keyId?: string | null): string | null {
  const trimmed = keyId?.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 12) {
    return `${trimmed.slice(0, 4)}••••${trimmed.slice(-2)}`;
  }
  const prefix = trimmed.startsWith('rzp_live_')
    ? 'rzp_live_'
    : trimmed.startsWith('rzp_test_')
    ? 'rzp_test_'
    : trimmed.slice(0, 4);
  return `${prefix}••••••${trimmed.slice(-4)}`;
}
