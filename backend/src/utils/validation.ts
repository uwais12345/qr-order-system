import { z } from 'zod';

const DATA_IMAGE_REGEX = /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/;

/**
 * Validates HTTP(S) URLs, relative asset paths (/assets/...), or inline image data URIs
 * while blocking executable schemes (e.g., javascript:, data:text/html).
 */
export function isSafeMediaUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//');
  }
  if (trimmed.startsWith('data:')) {
    if (!DATA_IMAGE_REGEX.test(trimmed)) return false;
    if (trimmed.startsWith('data:image/svg+xml;base64,')) {
      try {
        const b64 = trimmed.slice('data:image/svg+xml;base64,'.length);
        const decoded = Buffer.from(b64, 'base64').toString('utf8');
        if (/<script\b|<foreignObject\b|javascript:|on[a-z]+\s*=/i.test(decoded)) {
          return false;
        }
      } catch {
        return false;
      }
    }
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function safeMediaUrlSchema(label = 'URL', maxLength = 200_000) {
  return z
    .string()
    .max(maxLength, `${label} exceeds maximum allowed size`)
    .refine(isSafeMediaUrl, {
      message: `Invalid ${label}: must be an http(s) URL, relative asset path, or base64 image data URI`,
    });
}
