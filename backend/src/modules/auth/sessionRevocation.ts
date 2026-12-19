import crypto from 'crypto';
import { Prisma, PrismaClient } from '@prisma/client';

type DbClient = PrismaClient | Prisma.TransactionClient;

export function hashRefreshToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export interface RevokeSingleSessionResult {
  count: number;
  sessionId?: string;
  found?: boolean;
  foreign?: boolean;
}

/**
 * Revokes ONLY the specified refresh token session (normal device logout).
 * Does not bump User.tokenVersion or terminate sibling sessions on other devices.
 */
export async function revokeSingleRefreshSession(
  db: DbClient,
  refreshToken: string,
  actorUserId?: string
): Promise<RevokeSingleSessionResult> {
  const tokenHash = hashRefreshToken(refreshToken);
  const existing =
    typeof (db as any).refreshSession?.findUnique === 'function'
      ? await (db as any).refreshSession.findUnique({
          where: { tokenHash },
          select: { id: true, userId: true, revokedAt: true },
        })
      : null;

  if (!existing) {
    return { count: 0, found: false, foreign: false };
  }

  if (actorUserId && existing.userId !== actorUserId) {
    return { count: 0, found: false, foreign: true };
  }

  const res = await (db as any).refreshSession.updateMany({
    where: {
      id: existing.id,
      ...(actorUserId ? { userId: actorUserId } : {}),
      revokedAt: null,
    },
    data: { revokedAt: new Date() },
  });
  return {
    count: res?.count ?? 0,
    sessionId: existing.id,
    found: true,
    foreign: false,
  };
}

/**
 * Revokes ONLY the identified RefreshSession by ID (used when logout is called without a body refreshToken
 * while carrying a session-bound access token).
 */
export async function revokeRefreshSessionById(
  db: DbClient,
  sessionId: string,
  actorUserId: string
): Promise<RevokeSingleSessionResult> {
  const existing =
    typeof (db as any).refreshSession?.findUnique === 'function'
      ? await (db as any).refreshSession.findUnique({
          where: { id: sessionId },
          select: { id: true, userId: true, revokedAt: true },
        })
      : null;

  if (!existing) {
    return { count: 0, found: false, foreign: false };
  }

  if (existing.userId !== actorUserId) {
    return { count: 0, found: false, foreign: true };
  }

  const res = await (db as any).refreshSession.updateMany({
    where: {
      id: sessionId,
      userId: actorUserId,
      revokedAt: null,
    },
    data: { revokedAt: new Date() },
  });
  return {
    count: res?.count ?? 0,
    sessionId: existing.id,
    found: true,
    foreign: false,
  };
}

/**
 * Globally invalidates all active sessions for a user inside a transaction:
 * bumps `User.tokenVersion` (immediately invalidating outstanding access tokens on HTTP & Socket.IO)
 * and revokes every active RefreshSession belonging to that user.
 */
export async function revokeAllUserSessionsTx(tx: DbClient, userId: string): Promise<void> {
  if (typeof (tx as any).user?.update === 'function') {
    await (tx as any).user.update({
      where: { id: userId },
      data: { tokenVersion: { increment: 1 } },
    });
  }

  if (typeof (tx as any).refreshSession?.updateMany === 'function') {
    await (tx as any).refreshSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
