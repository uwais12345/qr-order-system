import crypto from 'crypto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import {
  GuestSessionStatus,
  OtpPurpose,
  OtpStatus,
  PlatformRole,
  RestaurantStatus,
  SubscriptionStatus,
  TableStatus,
} from '@prisma/client';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/config/prisma.js';
import { generateAccessToken } from '../../src/utils/jwt.js';
import { hashPassword, verifyPassword } from '../../src/utils/password.js';
import { hashGuestToken } from '../../src/utils/token.js';
import { otpNotifier } from '../../src/modules/otp/otp.notifier.js';
import {
  generateNumericOtp,
  hashOtpCode,
  verifyOtpHash,
} from '../../src/modules/otp/otp.service.js';

const {
  challenges,
  users,
  guestSessions,
  auditLogs,
  rstId,
  branchId,
  tableId,
  sessionId,
  rawGuestToken,
  superAdminId,
  ownerUserId,
  txClient,
} = vi.hoisted(() => {
  const challengeRows: any[] = [];
  const userMap = new Map<string, any>();
  const guestSessionMap = new Map<string, any>();
  const auditLogRows: any[] = [];

  const mockRstId = '11111111-1111-4111-8111-111111111111';
  const mockBranchId = '22222222-2222-4222-8222-222222222222';
  const mockTableId = '33333333-3333-4333-8333-333333333333';
  const mockSessionId = '44444444-4444-4444-8444-444444444444';
  const mockGuestToken = 'guest-otp-capability-token-999';
  const mockSuperAdminId = '55555555-5555-4555-8555-555555555555';
  const mockOwnerUserId = '66666666-6666-4666-8666-666666666666';

  let seq = 0;
  const nextUuid = () => {
    seq += 1;
    const hex = seq.toString(16).padStart(12, '0');
    return `99999999-9999-4999-8999-${hex}`;
  };

  const matchChallengeWhere = (row: any, where: Record<string, any> | undefined): boolean => {
    if (!where) return true;
    if (where.id && row.id !== where.id) return false;
    if (where.purpose && row.purpose !== where.purpose) return false;
    if (where.target && row.target !== where.target) return false;
    if (where.status && row.status !== where.status) return false;
    if (where.guestSessionId && row.guestSessionId !== where.guestSessionId) return false;
    if (Object.prototype.hasOwnProperty.call(where, 'consumedAt') && where.consumedAt === null) {
      if (row.consumedAt !== null) return false;
    }
    if (where.expiresAt?.gt && !(row.expiresAt > where.expiresAt.gt)) return false;
    return true;
  };

  const client: any = {
    otpChallenge: {
      findFirst: vi.fn(async ({ where }: any) => {
        const matches = challengeRows
          .filter((c) => matchChallengeWhere(c, where))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return matches[0] ?? null;
      }),
      findUnique: vi.fn(async ({ where }: any) => {
        return challengeRows.find((c) => c.id === where.id) ?? null;
      }),
      create: vi.fn(async ({ data }: any) => {
        const row = {
          id: nextUuid(),
          purpose: data.purpose,
          channel: data.channel,
          target: data.target,
          codeHash: data.codeHash,
          status: data.status,
          attempts: data.attempts ?? 0,
          maxAttempts: data.maxAttempts ?? 5,
          expiresAt: data.expiresAt,
          lastSentAt: data.lastSentAt,
          verifiedAt: null,
          consumedAt: null,
          guestSessionId: data.guestSessionId ?? null,
          userId: data.userId ?? null,
          createdAt: new Date(),
        };
        challengeRows.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const row = challengeRows.find((c) => c.id === where.id);
        if (!row) throw new Error('Challenge not found');
        Object.assign(row, data);
        return row;
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const row of challengeRows) {
          if (matchChallengeWhere(row, where)) {
            Object.assign(row, data);
            count += 1;
          }
        }
        return { count };
      }),
    },
    guestSession: {
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.id) return guestSessionMap.get(where.id) ?? null;
        if (where.accessTokenHash) {
          for (const s of guestSessionMap.values()) {
            if (s.accessTokenHash === where.accessTokenHash) return s;
          }
        }
        return null;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const session = guestSessionMap.get(where.id);
        if (!session) throw new Error('Guest session not found');
        Object.assign(session, data);
        return session;
      }),
    },
    user: {
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.id) return userMap.get(where.id) ?? null;
        if (where.email) {
          for (const u of userMap.values()) {
            if (u.email === where.email) return u;
          }
        }
        return null;
      }),
      create: vi.fn(async ({ data }: any) => {
        const row = {
          id: nextUuid(),
          email: data.email,
          displayName: data.displayName,
          passwordHash: data.passwordHash,
          platformRole: data.platformRole,
          status: 'ACTIVE',
          tokenVersion: 1,
          memberships: [],
        };
        userMap.set(row.id, row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const user = userMap.get(where.id);
        if (!user) throw new Error('User not found');
        const nextData = { ...data };
        if (
          data.tokenVersion &&
          typeof data.tokenVersion === 'object' &&
          'increment' in data.tokenVersion
        ) {
          nextData.tokenVersion = (user.tokenVersion ?? 1) + Number(data.tokenVersion.increment || 1);
        }
        Object.assign(user, nextData);
        return user;
      }),
    },
    restaurant: {
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.id === mockRstId) {
          return {
            id: mockRstId,
            name: 'ABC Restaurant',
            slug: 'abc-restaurant',
            status: 'ACTIVE',
            payAtRestaurantEnabled: false,
            otpVerificationEnabled: true,
            paymentConfig: {
              id: 'cfg-otp-1',
              provider: 'RAZORPAY',
              linkedAccountId: 'acc_otp_test_001',
              onboardingStatus: 'ACTIVE',
              onlinePaymentEnabled: true,
              platformSuspended: false,
              platformFeeBps: 0,
              settlementHoldHours: 0,
            },
            subscriptions: [
              {
                status: 'ACTIVE',
                endsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
              },
            ],
          };
        }
        return null;
      }),
      create: vi.fn(async ({ data }: any) => ({
        id: nextUuid(),
        ...data,
      })),
    },
    tenant: {
      create: vi.fn(async ({ data }: any) => ({ id: nextUuid(), ...data })),
    },
    branch: {
      create: vi.fn(async ({ data }: any) => ({ id: nextUuid(), ...data })),
    },
    restaurantMembership: {
      create: vi.fn(async ({ data }: any) => ({ id: nextUuid(), ...data })),
    },
    restaurantSubscription: {
      create: vi.fn(async ({ data }: any) => ({ id: nextUuid(), ...data })),
    },
    taxRule: {
      createMany: vi.fn(async () => ({ count: 2 })),
    },
    subscriptionPlan: {
      findUnique: vi.fn(async ({ where }: any) => ({
        id: 'plan-pro',
        code: where.code,
        billingPeriod: 'MONTHLY',
      })),
    },
    cart: {
      findFirst: vi.fn(async () => null),
    },
    auditLog: {
      create: vi.fn(async ({ data }: any) => {
        auditLogRows.push(data);
        return { id: nextUuid(), ...data };
      }),
    },
  };

  return {
    challenges: challengeRows,
    users: userMap,
    guestSessions: guestSessionMap,
    auditLogs: auditLogRows,
    rstId: mockRstId,
    branchId: mockBranchId,
    tableId: mockTableId,
    sessionId: mockSessionId,
    rawGuestToken: mockGuestToken,
    superAdminId: mockSuperAdminId,
    ownerUserId: mockOwnerUserId,
    txClient: client,
  };
});

vi.mock('../../src/config/prisma.js', () => ({
  prisma: {
    otpChallenge: txClient.otpChallenge,
    guestSession: txClient.guestSession,
    user: txClient.user,
    restaurant: txClient.restaurant,
    subscriptionPlan: txClient.subscriptionPlan,
    auditLog: txClient.auditLog,
    $transaction: vi.fn(async (cb: any) => {
      const snapshot = challenges.map((c) => ({ ...c }));
      try {
        return await cb(txClient);
      } catch (err) {
        challenges.splice(0, challenges.length, ...snapshot);
        throw err;
      }
    }),
    $queryRaw: vi.fn(async () => [{ '?column?': 1 }]),
  },
}));

describe('OTP Verification End-to-End Scenarios', () => {
  const app = createApp();

  const superAdminToken = generateAccessToken({
    userId: superAdminId,
    email: 'admin@serveqr.io',
    platformRole: PlatformRole.SUPER_ADMIN,
  });

  const staffToken = generateAccessToken({
    userId: ownerUserId,
    email: 'owner@abc.in',
    platformRole: PlatformRole.RESTAURANT_USER,
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    challenges.length = 0;
    users.clear();
    guestSessions.clear();
    auditLogs.length = 0;

    users.set(superAdminId, {
      id: superAdminId,
      email: 'admin@serveqr.io',
      displayName: 'Super Admin',
      passwordHash: await hashPassword('serveqr2026'),
      platformRole: PlatformRole.SUPER_ADMIN,
      status: 'ACTIVE',
      tokenVersion: 1,
      memberships: [],
    });

    users.set(ownerUserId, {
      id: ownerUserId,
      email: 'owner@abc.in',
      displayName: 'Owner ABC',
      passwordHash: await hashPassword('InitialPass#1'),
      platformRole: PlatformRole.RESTAURANT_USER,
      status: 'ACTIVE',
      tokenVersion: 1,
      memberships: [],
    });

    guestSessions.set(sessionId, {
      id: sessionId,
      qrTokenId: 'qr-1',
      diningTableId: tableId,
      accessTokenHash: hashGuestToken(rawGuestToken),
      customerName: null,
      customerPhone: null,
      verifiedPhone: null,
      phoneVerifiedAt: null,
      status: GuestSessionStatus.ACTIVE,
      startedAt: new Date(),
      expiresAt: new Date(Date.now() + 6 * 60 * 60 * 1000),
      diningTable: {
        id: tableId,
        tableCode: 'T01',
        displayName: 'Table T01',
        status: TableStatus.ACTIVE,
        branch: {
          id: branchId,
          name: 'Main Branch',
          status: 'ACTIVE',
          restaurant: {
            id: rstId,
            name: 'ABC Restaurant',
            slug: 'abc-restaurant',
            logoUrl: null,
            status: RestaurantStatus.ACTIVE,
            payAtRestaurantEnabled: false,
            otpVerificationEnabled: true,
            paymentConfig: {
              id: 'cfg-otp-1',
              provider: 'RAZORPAY',
              linkedAccountId: 'acc_otp_test_001',
              onboardingStatus: 'ACTIVE',
              onlinePaymentEnabled: true,
              platformSuspended: false,
              platformFeeBps: 0,
              settlementHoldHours: 0,
            },
            subscriptions: [
              {
                status: SubscriptionStatus.ACTIVE,
                endsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
              },
            ],
          },
        },
      },
    });
  });

  it('generates 6-digit OTPs and validates HMAC-SHA256 hashes with timing-safe comparison', () => {
    const code = generateNumericOtp();
    expect(code).toMatch(/^\d{6}$/);

    const digest = hashOtpCode(OtpPurpose.CUSTOMER_PHONE_CHECKOUT, '9876543210', code);
    expect(digest).not.toBe(code);
    expect(digest).toHaveLength(64);

    expect(
      verifyOtpHash(OtpPurpose.CUSTOMER_PHONE_CHECKOUT, '9876543210', code, digest)
    ).toBe(true);
    expect(
      verifyOtpHash(OtpPurpose.CUSTOMER_PHONE_CHECKOUT, '9876543210', '000000', digest)
    ).toBe(false);
    expect(
      verifyOtpHash(OtpPurpose.OWNER_ONBOARDING_EMAIL, '9876543210', code, digest)
    ).toBe(false);
  });

  it('enforces guest SMS OTP cooldown, 5-attempt lockout, and server-side checkout phone gate', async () => {
    // 1. Send SMS OTP for customer mobile
    const sendRes = await request(app)
      .post('/api/v1/guest/otp/send')
      .set('x-guest-token', rawGuestToken)
      .send({ phone: '+91 9876543210' });

    expect(sendRes.status).toBe(200);
    expect(sendRes.body.data.channel).toBe('SMS');
    expect(sendRes.body.data.devOtp).toMatch(/^\d{6}$/);

    // 2. Immediate resend within 30s cooldown fails with 429
    const resendTooFast = await request(app)
      .post('/api/v1/guest/otp/send')
      .set('x-guest-token', rawGuestToken)
      .send({ phone: '9876543210' });
    expect(resendTooFast.status).toBe(429);

    // 3. Checkout blocked before phone OTP verification
    const blockedCheckout = await request(app)
      .post('/api/v1/guest/orders')
      .set('x-guest-token', rawGuestToken)
      .send({
        customerName: 'Aarav',
        customerPhone: '9876543210',
        paymentMethod: 'PAY_AT_RESTAURANT',
      });
    expect(blockedCheckout.status).toBe(400);
    expect(blockedCheckout.body.error.message).toMatch(/Mobile OTP verification is required/i);

    // 4. Five incorrect attempts lock out challenge with 429
    const wrongOtp = sendRes.body.data.devOtp === '111111' ? '222222' : '111111';
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const badVerify = await request(app)
        .post('/api/v1/guest/otp/verify')
        .set('x-guest-token', rawGuestToken)
        .send({ phone: '9876543210', code: wrongOtp });
      expect(badVerify.status).toBe(400);
    }
    const fifthVerify = await request(app)
      .post('/api/v1/guest/otp/verify')
      .set('x-guest-token', rawGuestToken)
      .send({ phone: '9876543210', code: wrongOtp });
    expect(fifthVerify.status).toBe(429);
    expect(challenges[0].status).toBe(OtpStatus.LOCKED);

    // 5. Re-issue fresh SMS OTP and verify successfully
    const freshSend = await request(app)
      .post('/api/v1/guest/otp/send')
      .set('x-guest-token', rawGuestToken)
      .send({ phone: '9876543210' });
    expect(freshSend.status).toBe(200);

    const verifyOk = await request(app)
      .post('/api/v1/guest/otp/verify')
      .set('x-guest-token', rawGuestToken)
      .send({ phone: '9876543210', code: freshSend.body.data.devOtp });
    expect(verifyOk.status).toBe(200);
    expect(verifyOk.body.data.verified).toBe(true);
    expect(guestSessions.get(sessionId).verifiedPhone).toBe('9876543210');

    // 6. Mismatched phone still blocked; verified phone passes OTP gate onto cart validation
    const mismatchedPhoneOrder = await request(app)
      .post('/api/v1/guest/orders')
      .set('x-guest-token', rawGuestToken)
      .send({
        customerName: 'Aarav',
        customerPhone: '9876500000',
        paymentMethod: 'PAY_AT_RESTAURANT',
      });
    expect(mismatchedPhoneOrder.status).toBe(400);
    expect(mismatchedPhoneOrder.body.error.message).toMatch(/Mobile OTP verification is required/i);

    const verifiedPhoneOrder = await request(app)
      .post('/api/v1/guest/orders')
      .set('x-guest-token', rawGuestToken)
      .send({
        customerName: 'Aarav',
        customerPhone: '9876543210',
        paymentMethod: 'PAY_AT_RESTAURANT',
      });
    expect(verifiedPhoneOrder.body.error.message).not.toMatch(/Mobile OTP verification/i);
  });

  it('requires Super Admin auth for onboarding email OTP and atomically prevents verificationId replay', async () => {
    const emailSpy = vi
      .spyOn(otpNotifier, 'sendEmailOtp')
      .mockImplementation(async (_email, code) => ({ provider: 'console', devOtp: code }));
    const unauthorized = await request(app)
      .post('/api/v1/super-admin/otp/email/send')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ email: 'priya@greenleaf.in' });
    expect(unauthorized.status).toBe(403);

    const sendRes = await request(app)
      .post('/api/v1/super-admin/otp/email/send')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ email: 'Priya@GreenLeaf.in' });
    emailSpy.mockRestore();
    expect(sendRes.status).toBe(200);
    expect(sendRes.body.data.devOtp).toMatch(/^\d{6}$/);

    const verifyRes = await request(app)
      .post('/api/v1/super-admin/otp/email/verify')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ email: 'priya@greenleaf.in', code: sendRes.body.data.devOtp });
    expect(verifyRes.status).toBe(200);
    const verificationId = verifyRes.body.data.verificationId;
    expect(verificationId).toBeTruthy();

    const basePayload = {
      name: 'GreenLeaf Bistro',
      ownerName: 'Priya Nair',
      ownerEmail: 'priya@greenleaf.in',
      ownerPassword: 'Password#123',
      branchName: 'Main Branch',
      addressLine1: '12 MG Road',
      city: 'Bengaluru',
      state: 'Karnataka',
      pincode: '560001',
      planCode: 'PROFESSIONAL',
      emailVerificationId: verificationId,
    };

    // Mismatched email cannot consume another address's verificationId
    const mismatchRes = await request(app)
      .post('/api/v1/super-admin/restaurants')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ ...basePayload, ownerEmail: 'other@greenleaf.in' });
    expect(mismatchRes.status).toBe(400);

    // Valid email consumes verificationId
    const createdRes = await request(app)
      .post('/api/v1/super-admin/restaurants')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send(basePayload);
    expect(createdRes.status).toBe(201);
    expect(auditLogs.at(-1)?.metadata?.emailVerified).toBe(true);

    // Clear newly created user so duplicate-email 409 doesn't mask verificationId replay guard
    for (const [uid, u] of users.entries()) {
      if (u.email === 'priya@greenleaf.in') users.delete(uid);
    }

    // Replaying the same verificationId is blocked with 400
    const replayRes = await request(app)
      .post('/api/v1/super-admin/restaurants')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ ...basePayload, name: 'GreenLeaf Two' });
    expect(replayRes.status).toBe(400);
    expect(replayRes.body.error.message).toMatch(/verified email OTP confirmation/i);
  });

  it('keeps password-reset requests enumeration-safe, resets password via email OTP, and supports authenticated change-password', async () => {
    const emailSpy = vi.spyOn(otpNotifier, 'sendEmailOtp');

    const unknownRes = await request(app)
      .post('/api/v1/auth/password-reset/request')
      .send({ email: 'nobody@serveqr.in' });
    const knownRes = await request(app)
      .post('/api/v1/auth/password-reset/request')
      .send({ email: 'owner@abc.in' });

    expect(unknownRes.status).toBe(200);
    expect(knownRes.status).toBe(200);
    expect(knownRes.body.data).toEqual(unknownRes.body.data);
    expect(knownRes.body.data.devOtp).toBeUndefined();

    expect(emailSpy).toHaveBeenCalledTimes(1);
    const issuedCode = emailSpy.mock.calls[0][1];
    expect(issuedCode).toMatch(/^\d{6}$/);
    expect(JSON.stringify(knownRes.body)).not.toContain(issuedCode);

    // Confirm reset updates password hash and writes audit log
    const confirmRes = await request(app)
      .post('/api/v1/auth/password-reset/confirm')
      .send({
        email: 'owner@abc.in',
        code: issuedCode,
        newPassword: 'UpdatedPassword#99',
      });
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.data.reset).toBe(true);

    const updatedUser = users.get(ownerUserId)!;
    expect(await verifyPassword('UpdatedPassword#99', updatedUser.passwordHash)).toBe(true);
    expect(auditLogs.some((l) => l.action === 'PASSWORD_RESET_COMPLETED')).toBe(true);

    // OTP replay fails
    const replayConfirm = await request(app)
      .post('/api/v1/auth/password-reset/confirm')
      .send({
        email: 'owner@abc.in',
        code: issuedCode,
        newPassword: 'AnotherPassword#99',
      });
    expect(replayConfirm.status).toBe(400);

    // Prior access token is immediately rejected after password reset (F-02 tokenVersion bump)
    const staleMeRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(staleMeRes.status).toBe(401);

    const postResetStaffToken = generateAccessToken({
      userId: ownerUserId,
      email: 'owner@abc.in',
      platformRole: PlatformRole.RESTAURANT_USER,
      tokenVersion: updatedUser.tokenVersion,
    });

    // Change password checks current password and uniqueness
    const wrongCurrent = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${postResetStaffToken}`)
      .send({
        currentPassword: 'WrongPassword',
        newPassword: 'FinalPassword#22',
      });
    expect(wrongCurrent.status).toBe(401);

    const samePassword = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${postResetStaffToken}`)
      .send({
        currentPassword: 'UpdatedPassword#99',
        newPassword: 'UpdatedPassword#99',
      });
    expect(samePassword.status).toBe(400);

    const changedOk = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${postResetStaffToken}`)
      .send({
        currentPassword: 'UpdatedPassword#99',
        newPassword: 'FinalPassword#22',
      });
    expect(changedOk.status).toBe(200);
    expect(await verifyPassword('FinalPassword#22', updatedUser.passwordHash)).toBe(true);
    expect(auditLogs.some((l) => l.action === 'PASSWORD_CHANGED')).toBe(true);
  });

  it('prevents enumeration when email provider fails, persists lockout attempts, and handles concurrent & rollback reset safely', async () => {
    // 1. Provider failure on active account still returns identical enumeration-safe 200 response
    const failSpy = vi
      .spyOn(otpNotifier, 'sendEmailOtp')
      .mockRejectedValueOnce(new Error('Resend 502 gateway error'));
    const failKnownRes = await request(app)
      .post('/api/v1/auth/password-reset/request')
      .send({ email: 'owner@abc.in' });
    const unknownRes = await request(app)
      .post('/api/v1/auth/password-reset/request')
      .send({ email: 'missing@abc.in' });
    expect(failKnownRes.status).toBe(200);
    expect(failKnownRes.body.data).toEqual(unknownRes.body.data);
    failSpy.mockRestore();

    // Clear challenge from failed dispatch so cooldown doesn't block next test step
    challenges.length = 0;

    // 2. Resend invalidates previous OTP, and 5 wrong attempts lock the new OTP
    const emailSpy = vi
      .spyOn(otpNotifier, 'sendEmailOtp')
      .mockImplementation(async () => ({ provider: 'resend' }));
    await request(app).post('/api/v1/auth/password-reset/request').send({ email: 'owner@abc.in' });
    const firstCode = emailSpy.mock.calls[0][1];

    // Simulate cooldown elapsed so resend issues a new OTP and supersedes the first
    challenges[0].lastSentAt = new Date(Date.now() - 31_000);
    await request(app).post('/api/v1/auth/password-reset/request').send({ email: 'owner@abc.in' });
    const secondCode = emailSpy.mock.calls[1][1];
    expect(challenges[0].status).toBe('SUPERSEDED');

    // Old OTP is rejected even though it was previously valid
    const oldOtpRes = await request(app)
      .post('/api/v1/auth/password-reset/confirm')
      .send({ email: 'owner@abc.in', code: firstCode, newPassword: 'NewPassword#111' });
    expect(oldOtpRes.status).toBe(400);

    // 3. Transient DB error during reset keeps OTP PENDING (does not strand in VERIFIED)
    const userUpdateSpy = vi
      .spyOn(txClient.user, 'update')
      .mockRejectedValueOnce(new Error('Transient DB error'));
    const failedTxRes = await request(app)
      .post('/api/v1/auth/password-reset/confirm')
      .send({ email: 'owner@abc.in', code: secondCode, newPassword: 'NewPassword#111' });
    expect(failedTxRes.status).toBe(500);
    expect(challenges[1].status).toBe('PENDING');
    expect(challenges[1].consumedAt).toBeNull();
    userUpdateSpy.mockRestore();

    // 4. Concurrent valid confirmPasswordReset requests: strictly 1 succeeds, 1 is rejected
    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/v1/auth/password-reset/confirm')
        .send({ email: 'owner@abc.in', code: secondCode, newPassword: 'ConcurrentPass#1' }),
      request(app)
        .post('/api/v1/auth/password-reset/confirm')
        .send({ email: 'owner@abc.in', code: secondCode, newPassword: 'ConcurrentPass#2' }),
    ]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 400]);

    // 5. Failed-attempt counter & 5-attempt lockout persist cleanly
    challenges.length = 0;
    await request(app).post('/api/v1/auth/password-reset/request').send({ email: 'owner@abc.in' });
    const thirdCode = emailSpy.mock.calls[2][1];
    const wrongCode = thirdCode === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i += 1) {
      const wrongRes = await request(app)
        .post('/api/v1/auth/password-reset/confirm')
        .send({ email: 'owner@abc.in', code: wrongCode, newPassword: 'LockoutPass#1' });
      expect(wrongRes.status).toBe(400);
    }
    const fifthRes = await request(app)
      .post('/api/v1/auth/password-reset/confirm')
      .send({ email: 'owner@abc.in', code: wrongCode, newPassword: 'LockoutPass#1' });
    expect(fifthRes.status).toBe(429);
    expect(challenges[0].status).toBe('LOCKED');
    emailSpy.mockRestore();
  });
});

describe('DefaultOtpNotifier External Provider Reliability', () => {
  it('handles provider timeouts and network errors safely without leaking secrets', async () => {
    vi.resetModules();
    vi.doMock('../../src/config/env.js', () => ({
      env: {
        NODE_ENV: 'production',
        IS_SMS_OTP_CONFIGURED: true,
        TWILIO_ACCOUNT_SID: 'AC_test_sid',
        TWILIO_AUTH_TOKEN: 'secret_twilio_token',
        TWILIO_FROM_NUMBER: '+15550001111',
        IS_EMAIL_OTP_CONFIGURED: true,
        RESEND_API_KEY: 're_secret_key',
        OTP_EMAIL_FROM: 'noreply@serveqr.in',
      },
    }));

    const timeoutErr = new Error('The operation timed out');
    timeoutErr.name = 'TimeoutError';
    const fetchMock = vi.fn().mockRejectedValueOnce(timeoutErr).mockRejectedValueOnce(new Error('ECONNRESET'));
    vi.stubGlobal('fetch', fetchMock);

    try {
      const { DefaultOtpNotifier } = await import('../../src/modules/otp/otp.notifier.js');
      const notifier = new DefaultOtpNotifier();

      await expect(notifier.sendSmsOtp('9876543210', '123456', 5)).rejects.toMatchObject({
        statusCode: 503,
        message: 'SMS OTP delivery timed out. Please try again.',
      });
      expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeDefined();

      await expect(
        notifier.sendEmailOtp('owner@serveqr.in', '654321', 'Verification', 10)
      ).rejects.toMatchObject({
        statusCode: 503,
        message: 'Email OTP delivery failed due to a network error.',
      });
      expect(fetchMock.mock.calls[1]?.[1]?.signal).toBeDefined();
    } finally {
      vi.unstubAllGlobals();
      vi.doUnmock('../../src/config/env.js');
      vi.resetModules();
    }
  });

  it('fails explicitly with 503 in production when OTP provider credentials are not configured', async () => {
    vi.resetModules();
    vi.doMock('../../src/config/env.js', () => ({
      env: {
        NODE_ENV: 'production',
        IS_SMS_OTP_CONFIGURED: false,
        IS_EMAIL_OTP_CONFIGURED: false,
      },
    }));

    try {
      const { DefaultOtpNotifier } = await import('../../src/modules/otp/otp.notifier.js');
      const notifier = new DefaultOtpNotifier();

      await expect(notifier.sendSmsOtp('9876543210', '123456', 5)).rejects.toMatchObject({
        statusCode: 503,
        message: 'SMS OTP delivery service is not configured in production',
      });

      await expect(
        notifier.sendEmailOtp('owner@serveqr.in', '654321', 'Verification', 10)
      ).rejects.toMatchObject({
        statusCode: 503,
        message: 'Email OTP delivery service is not configured in production',
      });
    } finally {
      vi.doUnmock('../../src/config/env.js');
      vi.resetModules();
    }
  });
});
