import { describe, it, expect, vi, beforeEach } from 'vitest';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { env } from '../../src/config/env.js';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/config/prisma.js';
import { realtimeEmitter } from '../../src/realtime/realtimeEmitter.js';
import { generateAccessToken, generateRefreshToken } from '../../src/utils/jwt.js';

import { hashRefreshToken } from '../../src/modules/auth/sessionRevocation.js';

const { refreshSessionStore, mockUsers } = vi.hoisted(() => ({
  refreshSessionStore: new Map<string, any>(),
  mockUsers: new Map<string, any>(),
}));

vi.mock('../../src/config/prisma.js', () => {
  const userApi = {
    findUnique: vi.fn(async ({ where }: any) => {
      if (where.id) return mockUsers.get(where.id) ?? null;
      return null;
    }),
    update: vi.fn(async ({ where, data }: any) => {
      const u = mockUsers.get(where.id);
      if (!u) return null;
      if (data.tokenVersion?.increment) {
        u.tokenVersion = (u.tokenVersion ?? 1) + Number(data.tokenVersion.increment);
      }
      return u;
    }),
  };

  const refreshSessionApi = {
    findUnique: vi.fn(async ({ where }: any) => {
      for (const s of refreshSessionStore.values()) {
        if (where.tokenHash && s.tokenHash === where.tokenHash) return s;
        if (where.id && s.id === where.id) return s;
      }
      return null;
    }),
    create: vi.fn(async ({ data }: any) => {
      const row = {
        id: data.id ?? `rs-${refreshSessionStore.size + 1}`,
        userId: data.userId,
        tokenHash: data.tokenHash,
        tokenFamilyId: data.tokenFamilyId,
        expiresAt: data.expiresAt,
        revokedAt: null,
        replacedBySessionId: null,
      };
      refreshSessionStore.set(row.id, row);
      return row;
    }),
    updateMany: vi.fn(async ({ where, data }: any) => {
      let count = 0;
      for (const s of refreshSessionStore.values()) {
        if (where.id && s.id !== where.id) continue;
        if (where.tokenHash && s.tokenHash !== where.tokenHash) continue;
        if (where.userId && s.userId !== where.userId) continue;
        if (where.tokenFamilyId && s.tokenFamilyId !== where.tokenFamilyId) continue;
        if (where.revokedAt === null && s.revokedAt !== null) continue;
        if (where.replacedBySessionId === null && s.replacedBySessionId !== null) continue;
        Object.assign(s, data);
        count += 1;
      }
      return { count };
    }),
  };

  const txClient = {
    user: userApi,
    refreshSession: refreshSessionApi,
    auditLog: { create: vi.fn().mockResolvedValue({}) },
  };

  return {
    prisma: {
      user: userApi,
      refreshSession: refreshSessionApi,
      $transaction: vi.fn(async (cb: any) => cb(txClient)),
      $queryRaw: vi.fn(),
    },
  };
});

describe('Auth API Integration & Validation', () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
    refreshSessionStore.clear();
    mockUsers.clear();
  });

  it('should reject login request with missing body or invalid email format', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'not-an-email', password: '' });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.message).toBe('Validation failed');
    expect(res.body.error.issues).toBeDefined();
  });

  it('should reject login with non-existent credentials with 401', async () => {
    (prisma.user.findUnique as any).mockResolvedValueOnce(null);

    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'unknown@user.com', password: 'randompassword123' });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.message).toBe('Invalid email or password');
  });

  it('should return 401 on /api/v1/auth/me without authorization header', async () => {
    const res = await request(app).get('/api/v1/auth/me');

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('should return 404 for an unknown endpoint', async () => {
    const res = await request(app).get('/api/v1/unknown-endpoint');

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });

  it('should revoke refresh token on logout and reject reuse (BUG-002)', async () => {
    const payload = {
      userId: '11111111-1111-1111-1111-111111111111',
      email: 'owner@serveqr.io',
      platformRole: 'RESTAURANT_USER' as const,
    };
    const accessToken = generateAccessToken(payload);
    const refreshToken = generateRefreshToken(payload);

    (prisma.user.findUnique as any).mockResolvedValueOnce({
      id: payload.userId,
      email: payload.email,
      platformRole: payload.platformRole,
      status: 'ACTIVE',
      tokenVersion: 1,
    });
    await (prisma as any).refreshSession.create({
      data: {
        id: 'sess-logout-1',
        userId: payload.userId,
        tokenHash: hashRefreshToken(refreshToken),
        tokenFamilyId: 'fam-logout-1',
        expiresAt: new Date(Date.now() + 60_000),
      },
    });

    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ refreshToken });

    expect(logoutRes.status).toBe(200);

    const reuseRes = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken });

    expect(reuseRes.status).toBe(401);
    expect(reuseRes.body.success).toBe(false);
  });

  it('should return 400 on malformed JSON instead of 500 (BUG-006)', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{bad-json');

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.message).toBe('Invalid JSON payload');
  });

  it('should return 413 on oversized >1MB JSON payload instead of 500 (BUG-007)', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@serveqr.io', password: 'x'.repeat(1_100_000) });

    expect(res.status).toBe(413);
    expect(res.body.success).toBe(false);
    expect(res.body.error.message).toBe('Request payload too large');
  });

  it('normal logout revokes ONLY the current refresh session while keeping another device session active, and reuse revokes user sessions + sockets (F-02)', async () => {
    const userId = '22222222-2222-4222-8222-222222222222';
    mockUsers.set(userId, {
      id: userId,
      email: 'owner@abc.in',
      platformRole: 'RESTAURANT_USER',
      status: 'ACTIVE',
      tokenVersion: 1,
    });
    const accessDeviceA = generateAccessToken({
      userId,
      email: 'owner@abc.in',
      platformRole: 'RESTAURANT_USER',
      tokenVersion: 1,
      sessionId: 'sess-dev-a',
    });
    const accessDeviceB = generateAccessToken({
      userId,
      email: 'owner@abc.in',
      platformRole: 'RESTAURANT_USER',
      tokenVersion: 1,
      sessionId: 'sess-dev-b',
    });
    const refreshDeviceA = generateRefreshToken({
      userId,
      email: 'owner@abc.in',
      platformRole: 'RESTAURANT_USER',
      tokenVersion: 1,
      sessionId: 'sess-dev-a',
    });
    const refreshDeviceB = generateRefreshToken({
      userId,
      email: 'owner@abc.in',
      platformRole: 'RESTAURANT_USER',
      tokenVersion: 1,
      sessionId: 'sess-dev-b',
    });

    await (prisma as any).refreshSession.create({
      data: {
        id: 'sess-dev-a',
        userId,
        tokenHash: hashRefreshToken(refreshDeviceA),
        tokenFamilyId: 'fam-dev-a',
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });
    await (prisma as any).refreshSession.create({
      data: {
        id: 'sess-dev-b',
        userId,
        tokenHash: hashRefreshToken(refreshDeviceB),
        tokenFamilyId: 'fam-dev-b',
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });

    const discSessionSpy = vi.spyOn(realtimeEmitter, 'disconnectSessionSockets');
    const discUserSpy = vi.spyOn(realtimeEmitter, 'disconnectUserSockets');

    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${accessDeviceA}`)
      .send({ refreshToken: refreshDeviceA });
    expect(logoutRes.status).toBe(200);
    expect(discSessionSpy).toHaveBeenCalledWith(userId, 'sess-dev-a', 'LOGOUT');
    expect(discUserSpy).not.toHaveBeenCalled();

    // Device A's session-bound access token is immediately rejected
    const deviceAAfterLogout = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessDeviceA}`);
    expect(deviceAAfterLogout.status).toBe(401);

    // Device B keeps working cleanly and rotates single-use refresh token BEFORE any reuse occurs
    const refreshBRes = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: refreshDeviceB });
    expect(refreshBRes.status).toBe(200);
    expect(refreshBRes.body.data.refreshToken).toBeTruthy();
    expect(refreshBRes.body.data.refreshToken).not.toBe(refreshDeviceB);

    // Reusing Device B's ALREADY ROTATED token revokes family, bumps tokenVersion, invalidates access JWTs, and evicts sockets
    const rotatedB = refreshBRes.body.data.refreshToken;
    const reuseOldB = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: refreshDeviceB });
    expect(reuseOldB.status).toBe(401);
    expect(mockUsers.get(userId).tokenVersion).toBe(2);
    expect(discUserSpy).toHaveBeenCalledWith(userId, 'REFRESH_TOKEN_REUSE');

    // Existing Device B access JWT & successor refresh token are now invalid
    const deviceBAccessAfterReuse = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessDeviceB}`);
    expect(deviceBAccessAfterReuse.status).toBe(401);

    const useSuccessorAfterCompromise = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: rotatedB });
    expect(useSuccessorAfterCompromise.status).toBe(401);
  });

  it('rejects logout without refreshToken or sessionId (400) and revokes caller session when sessionId is in JWT (F-02)', async () => {
    const userId = '33333333-3333-4333-8333-333333333333';
    mockUsers.set(userId, {
      id: userId,
      email: 'staff@abc.in',
      platformRole: 'RESTAURANT_USER',
      status: 'ACTIVE',
      tokenVersion: 1,
    });

    const unboundAccess = generateAccessToken({
      userId,
      email: 'staff@abc.in',
      platformRole: 'RESTAURANT_USER',
      tokenVersion: 1,
    });
    const discSessionSpy = vi.spyOn(realtimeEmitter, 'disconnectSessionSockets');

    // Missing both refreshToken and sessionId claim -> 400 validation error, no silent 200
    const missingRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${unboundAccess}`)
      .send({});
    expect(missingRes.status).toBe(400);
    expect(discSessionSpy).not.toHaveBeenCalled();

    // Bound sessionId in accessToken allows revoking ONLY caller's session without refreshToken in body
    const boundAccess = generateAccessToken({
      userId,
      email: 'staff@abc.in',
      platformRole: 'RESTAURANT_USER',
      tokenVersion: 1,
      sessionId: 'sess-bound-1',
    });
    const refreshBound = generateRefreshToken({
      userId,
      email: 'staff@abc.in',
      platformRole: 'RESTAURANT_USER',
      tokenVersion: 1,
      sessionId: 'sess-bound-1',
    });
    const refreshSibling = generateRefreshToken({
      userId,
      email: 'staff@abc.in',
      platformRole: 'RESTAURANT_USER',
      tokenVersion: 1,
      sessionId: 'sess-sibling-2',
    });
    await (prisma as any).refreshSession.create({
      data: {
        id: 'sess-bound-1',
        userId,
        tokenHash: hashRefreshToken(refreshBound),
        tokenFamilyId: 'fam-bound-1',
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });
    await (prisma as any).refreshSession.create({
      data: {
        id: 'sess-sibling-2',
        userId,
        tokenHash: hashRefreshToken(refreshSibling),
        tokenFamilyId: 'fam-sibling-2',
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });

    const boundLogoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${boundAccess}`)
      .send({});
    expect(boundLogoutRes.status).toBe(200);
    expect(refreshSessionStore.get('sess-bound-1').revokedAt).not.toBeNull();
    expect(refreshSessionStore.get('sess-sibling-2').revokedAt).toBeNull();
    expect(discSessionSpy).toHaveBeenCalledWith(userId, 'sess-bound-1', 'LOGOUT');
  });

  it('does NOT disconnect sockets if refresh reuse DB transaction fails (F-02)', async () => {
    const userId = '44444444-4444-4444-8444-444444444444';
    const refreshTok = generateRefreshToken({
      userId,
      email: 'txfail@abc.in',
      platformRole: 'RESTAURANT_USER',
      tokenVersion: 1,
      sessionId: 'sess-txfail-1',
    });
    refreshSessionStore.set('sess-txfail-1', {
      id: 'sess-txfail-1',
      userId,
      tokenHash: hashRefreshToken(refreshTok),
      tokenFamilyId: 'fam-txfail-1',
      expiresAt: new Date(Date.now() + 3600_000),
      revokedAt: new Date(),
      replacedBySessionId: null,
    });

    const discUserSpy = vi.spyOn(realtimeEmitter, 'disconnectUserSockets');
    (prisma.$transaction as any).mockRejectedValueOnce(new Error('DB transient error'));

    const res = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: refreshTok });
    expect(res.status).toBe(500);
    expect(discUserSpy).not.toHaveBeenCalled();
  });

  it('rejects unknown/random refreshToken on logout with 401 and preserves caller session & socket (H-01)', async () => {
    const userId = '55555555-5555-4555-8555-555555555555';
    mockUsers.set(userId, {
      id: userId,
      email: 'caller@abc.in',
      platformRole: 'RESTAURANT_USER',
      status: 'ACTIVE',
      tokenVersion: 1,
    });
    const callerAccess = generateAccessToken({
      userId,
      email: 'caller@abc.in',
      platformRole: 'RESTAURANT_USER',
      tokenVersion: 1,
      sessionId: 'sess-caller-keep',
    });
    const callerRefresh = generateRefreshToken({
      userId,
      email: 'caller@abc.in',
      platformRole: 'RESTAURANT_USER',
      tokenVersion: 1,
      sessionId: 'sess-caller-keep',
    });
    await (prisma as any).refreshSession.create({
      data: {
        id: 'sess-caller-keep',
        userId,
        tokenHash: hashRefreshToken(callerRefresh),
        tokenFamilyId: 'fam-caller-keep',
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });

    const discSessionSpy = vi.spyOn(realtimeEmitter, 'disconnectSessionSockets');
    const discUserSpy = vi.spyOn(realtimeEmitter, 'disconnectUserSockets');

    const res = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${callerAccess}`)
      .send({ refreshToken: 'not-a-valid-refresh-token' });

    expect(res.status).toBe(401);
    expect(refreshSessionStore.get('sess-caller-keep').revokedAt).toBeNull();
    expect(discSessionSpy).not.toHaveBeenCalled();
    expect(discUserSpy).not.toHaveBeenCalled();
  });

  it('rejects foreign user refreshToken on logout with 401 without revoking caller or foreign session (H-01)', async () => {
    const callerId = '66666666-6666-4666-8666-666666666666';
    const victimId = '77777777-7777-4777-8777-777777777777';
    mockUsers.set(callerId, {
      id: callerId,
      email: 'caller@abc.in',
      platformRole: 'RESTAURANT_USER',
      status: 'ACTIVE',
      tokenVersion: 1,
    });
    mockUsers.set(victimId, {
      id: victimId,
      email: 'victim@abc.in',
      platformRole: 'RESTAURANT_USER',
      status: 'ACTIVE',
      tokenVersion: 1,
    });

    const callerAccess = generateAccessToken({
      userId: callerId,
      email: 'caller@abc.in',
      platformRole: 'RESTAURANT_USER',
      tokenVersion: 1,
      sessionId: 'sess-caller-own',
    });
    const callerRefresh = generateRefreshToken({
      userId: callerId,
      email: 'caller@abc.in',
      platformRole: 'RESTAURANT_USER',
      tokenVersion: 1,
      sessionId: 'sess-caller-own',
    });
    const victimRefresh = generateRefreshToken({
      userId: victimId,
      email: 'victim@abc.in',
      platformRole: 'RESTAURANT_USER',
      tokenVersion: 1,
      sessionId: 'sess-victim-own',
    });

    await (prisma as any).refreshSession.create({
      data: {
        id: 'sess-caller-own',
        userId: callerId,
        tokenHash: hashRefreshToken(callerRefresh),
        tokenFamilyId: 'fam-caller-own',
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });
    await (prisma as any).refreshSession.create({
      data: {
        id: 'sess-victim-own',
        userId: victimId,
        tokenHash: hashRefreshToken(victimRefresh),
        tokenFamilyId: 'fam-victim-own',
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });

    const discSessionSpy = vi.spyOn(realtimeEmitter, 'disconnectSessionSockets');
    const discUserSpy = vi.spyOn(realtimeEmitter, 'disconnectUserSockets');

    const res = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${callerAccess}`)
      .send({ refreshToken: victimRefresh });

    expect(res.status).toBe(401);
    expect(refreshSessionStore.get('sess-caller-own').revokedAt).toBeNull();
    expect(refreshSessionStore.get('sess-victim-own').revokedAt).toBeNull();
    expect(discSessionSpy).not.toHaveBeenCalled();
    expect(discUserSpy).not.toHaveBeenCalled();
  });

  it('rejects non-string or empty refreshToken types on logout with 400 and rejects expired refreshToken with 401 without revoking sessions (P2 / H-01)', async () => {
    const userId = '88888888-8888-4888-8888-888888888888';
    mockUsers.set(userId, {
      id: userId,
      email: 'logout-val@abc.in',
      platformRole: 'RESTAURANT_USER',
      status: 'ACTIVE',
      tokenVersion: 1,
    });
    const callerAccess = generateAccessToken({
      userId,
      email: 'logout-val@abc.in',
      platformRole: 'RESTAURANT_USER',
      tokenVersion: 1,
      sessionId: 'sess-val-1',
    });
    const callerRefresh = generateRefreshToken({
      userId,
      email: 'logout-val@abc.in',
      platformRole: 'RESTAURANT_USER',
      tokenVersion: 1,
      sessionId: 'sess-val-1',
    });
    await (prisma as any).refreshSession.create({
      data: {
        id: 'sess-val-1',
        userId,
        tokenHash: hashRefreshToken(callerRefresh),
        tokenFamilyId: 'fam-val-1',
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });

    const discSessionSpy = vi.spyOn(realtimeEmitter, 'disconnectSessionSockets');

    for (const badBody of [
      { refreshToken: 12345 },
      { refreshToken: null },
      { refreshToken: '   ' },
      { refreshToken: { nested: true } },
      { refreshToken: ['arr'] },
    ]) {
      const badRes = await request(app)
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${callerAccess}`)
        .send(badBody as any);
      expect(badRes.status).toBe(400);
      expect(refreshSessionStore.get('sess-val-1').revokedAt).toBeNull();
      expect(discSessionSpy).not.toHaveBeenCalled();
    }

    // Expired refreshToken returns 401 and does NOT fall back to authSessionId
    const expiredRefresh = jwt.sign(
      {
        userId,
        email: 'logout-val@abc.in',
        platformRole: 'RESTAURANT_USER',
        tokenVersion: 1,
        sessionId: 'sess-exp-9',
      },
      env.JWT_REFRESH_SECRET,
      { expiresIn: '-10s', issuer: 'serveqr-auth' }
    );
    const expRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${callerAccess}`)
      .send({ refreshToken: expiredRefresh });
    expect(expRes.status).toBe(401);
    expect(refreshSessionStore.get('sess-val-1').revokedAt).toBeNull();
    expect(discSessionSpy).not.toHaveBeenCalled();
  });
});
