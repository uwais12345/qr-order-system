import { logger } from '../../utils/logger.js';

export const PUBLIC_PLANS_CACHE_TTL_MS = 30_000;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

let cachedEntry: CacheEntry<unknown> | null = null;
let inFlightPromise: Promise<unknown> | null = null;
let cacheGeneration = 0;

/**
 * Invalidates the in-memory public plans cache immediately after any Super Admin
 * create/update/delete operation so callers never observe stale data.
 * Bumping `cacheGeneration` prevents an in-flight read started before the write
 * from repopulating the cache with pre-mutation data.
 */
export function invalidatePublicPlansCache(): void {
  cacheGeneration += 1;
  cachedEntry = null;
  inFlightPromise = null;
}

/**
 * Serves the public plan catalogue from a single-flight in-memory cache:
 * - Fresh hits return immediately with zero database queries.
 * - Concurrent cold misses coalesce onto a single database query.
 * - Transient DB errors fall back to the last known good snapshot instead of 5xx.
 */
export async function getPublicPlansPayload<T>(
  loader: () => Promise<T>,
  options: { ttlMs?: number; now?: () => number } = {}
): Promise<T> {
  const ttlMs = options.ttlMs ?? PUBLIC_PLANS_CACHE_TTL_MS;
  const now = options.now ?? (() => Date.now());
  const currentTime = now();

  if (cachedEntry && cachedEntry.expiresAt > currentTime) {
    return cachedEntry.value as T;
  }

  if (inFlightPromise) {
    return inFlightPromise as Promise<T>;
  }

  const generationAtStart = cacheGeneration;
  const promise = (async () => {
    try {
      const value = await loader();
      if (generationAtStart === cacheGeneration) {
        cachedEntry = { value, expiresAt: now() + ttlMs };
      }
      return value;
    } catch (err) {
      if (cachedEntry && generationAtStart === cacheGeneration) {
        logger.warn(
          { module: 'public-plans-cache' },
          'Serving last-known-good public plans snapshot after transient database error'
        );
        return cachedEntry.value as T;
      }
      throw err;
    } finally {
      if (generationAtStart === cacheGeneration) {
        inFlightPromise = null;
      }
    }
  })();

  inFlightPromise = promise;
  return promise;
}
