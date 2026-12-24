import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getPublicPlansPayload,
  invalidatePublicPlansCache,
} from '../../src/modules/demo/publicPlansCache.js';

describe('publicPlansCache', () => {
  beforeEach(() => {
    invalidatePublicPlansCache();
  });

  it('serves cached payload within TTL and avoids repeat loader calls', async () => {
    let clock = 1000;
    const loader = vi.fn(async () => ({ plans: [{ code: 'BASIC', monthlyPriceInr: 1999 }] }));

    const first = await getPublicPlansPayload(loader, { ttlMs: 30_000, now: () => clock });
    clock += 15_000;
    const second = await getPublicPlansPayload(loader, { ttlMs: 30_000, now: () => clock });

    expect(loader).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);

    clock += 20_000;
    await getPublicPlansPayload(loader, { ttlMs: 30_000, now: () => clock });
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('coalesces concurrent cold misses into a single database query', async () => {
    let resolveLoader!: (value: { ok: number }) => void;
    const loader = vi.fn(() => new Promise<{ ok: number }>((resolve) => {
      resolveLoader = resolve;
    }));

    const p1 = getPublicPlansPayload(loader);
    const p2 = getPublicPlansPayload(loader);
    const p3 = getPublicPlansPayload(loader);
    expect(loader).toHaveBeenCalledTimes(1);

    resolveLoader({ ok: 1 });
    await expect(Promise.all([p1, p2, p3])).resolves.toEqual([{ ok: 1 }, { ok: 1 }, { ok: 1 }]);
  });

  it('invalidates immediately and ignores stale in-flight reads from before mutation', async () => {
    let resolveStale!: (value: { price: number }) => void;
    const staleLoader = vi.fn(() => new Promise<{ price: number }>((resolve) => {
      resolveStale = resolve;
    }));
    const freshLoader = vi.fn(async () => ({ price: 2499 }));

    const stalePromise = getPublicPlansPayload(staleLoader);
    invalidatePublicPlansCache();

    // Mutated read completes before stale read finishes.
    const fresh = await getPublicPlansPayload(freshLoader);
    expect(fresh).toEqual({ price: 2499 });

    // Stale read resolving late must NOT overwrite the invalidated cache.
    resolveStale({ price: 1999 });
    await stalePromise;

    const after = await getPublicPlansPayload(freshLoader);
    expect(after).toEqual({ price: 2499 });
    expect(freshLoader).toHaveBeenCalledTimes(1);
  });

  it('falls back to last-known-good snapshot during a transient database error', async () => {
    let clock = 1000;
    const loader = vi
      .fn<() => Promise<{ price: number }>>()
      .mockResolvedValueOnce({ price: 999 })
      .mockRejectedValueOnce(new Error('DB temporarily unavailable'));

    const first = await getPublicPlansPayload(loader, { ttlMs: 1000, now: () => clock });
    expect(first).toEqual({ price: 999 });

    clock += 2000;
    const fallback = await getPublicPlansPayload(loader, { ttlMs: 1000, now: () => clock });
    expect(fallback).toEqual({ price: 999 });
  });
});
