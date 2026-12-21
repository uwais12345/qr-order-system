import crypto from 'crypto';
import { OtpPurpose, PlatformRole, RestaurantRole, RestaurantStatus } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { hashPassword, verifyPassword } from '../../utils/password.js';
import {
  generateAccessToken,
  generateRefreshToken,
  getTokenExpiryDate,
  verifyRefreshToken,
} from '../../utils/jwt.js';
import {
  AppError,
  BadRequestError,
  NotFoundError,
  TooManyRequestsError,
  UnauthorizedError,
} from '../../utils/errors.js';
import {
  appUrls,
  isHashedActivationTokenFormat,
  resolveStoredInviteToken,
} from '../../utils/activationToken.js';
import { logger } from '../../utils/logger.js';
import { sendTransactionalEmail } from '../notifications/email.service.js';
import { EMAIL_TYPES, welcomeActivatedEmail } from '../notifications/email.templates.js';
import { recordAuditLog } from '../../utils/audit.js';
import { realtimeEmitter } from '../../realtime/realtimeEmitter.js';
import { otpService, hashOtpCode } from '../otp/otp.service.js';
import { env } from '../../config/env.js';
import {
  hashRefreshToken,
  revokeAllUserSessionsTx,
  revokeRefreshSessionById,
  revokeSingleRefreshSession,
} from './sessionRevocation.js';
import {
  AcceptInviteInput,
  ChangePasswordInput,
  ConfirmPasswordResetInput,
  LoginInput,
} from './auth.schema.js';

class ActivationLinkExpiredError extends AppError {
  constructor() {
    super(
      'This activation link has expired. Please contact Buffet QR support or ask your account manager to send a new link.',
      410,
      { code: 'ACTIVATION_LINK_EXPIRED' }
    );
  }
}

export class AuthService {
  private async issueSessionTokens(user: {
    id: string;
    email: string;
    platformRole: PlatformRole;
    tokenVersion?: number | null;
  }) {
    const sessionId = crypto.randomUUID();
    const tokenVersion = user.tokenVersion ?? 1;
    const tokenPayload = {
      userId: user.id,
      email: user.email,
      platformRole: user.platformRole,
      tokenVersion,
      sessionId,
    };

    const accessToken = generateAccessToken(tokenPayload);
    const refreshToken = generateRefreshToken(tokenPayload);
    const tokenFamilyId = crypto.randomUUID();

    if (typeof (prisma as any).refreshSession?.create === 'function') {
      await (prisma as any).refreshSession.create({
        data: {
          id: sessionId,
          userId: user.id,
          tokenHash: hashRefreshToken(refreshToken),
          tokenFamilyId,
          expiresAt: getTokenExpiryDate(refreshToken),
        },
      });
    }

    return { accessToken, refreshToken };
  }

  async login(input: LoginInput) {
    const user = await prisma.user.findUnique({
      where: { email: input.email.toLowerCase().trim() },
      include: {
        memberships: {
          where: { status: 'ACTIVE' },
          include: {
            restaurant: {
              select: {
                id: true,
                publicId: true,
                name: true,
                slug: true,
                status: true,
                subscriptions: {
                  take: 1,
                  orderBy: { createdAt: 'desc' },
                  select: {
                    id: true,
                    status: true,
                    endsAt: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!user) {
      throw new UnauthorizedError('Invalid email or password');
    }

    if (user.status !== 'ACTIVE') {
      throw new UnauthorizedError('Account has been deactivated. Please contact support.');
    }

    const isValidPassword = await verifyPassword(input.password, user.passwordHash);
    if (!isValidPassword) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const tokens = await this.issueSessionTokens(user);

    return {
      tokens,
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        platformRole: user.platformRole,
        memberships: user.memberships.map((m) => ({
          membershipId: m.id,
          restaurantId: m.restaurantId,
          restaurantPublicId: m.restaurant.publicId ?? null,
          restaurantName: m.restaurant.name,
          restaurantSlug: m.restaurant.slug,
          role: m.role,
          subscription: m.restaurant.subscriptions[0] || null,
        })),
      },
    };
  }

  async revokeRefreshToken(
    refreshToken?: string,
    actorUserId?: string,
    authSessionId?: string
  ): Promise<void> {
    const trimmed = typeof refreshToken === 'string' ? refreshToken.trim() : undefined;
    if (refreshToken !== undefined && !trimmed) {
      throw new BadRequestError('Refresh token cannot be empty');
    }

    if (!trimmed && !authSessionId) {
      throw new BadRequestError('Refresh token or active session identifier is required to log out');
    }

    if (typeof (prisma as any).refreshSession?.updateMany !== 'function') return;

    if (trimmed) {
      // Verify cryptographic refresh JWT before trusting or matching DB session
      const refreshPayload = verifyRefreshToken(trimmed);
      if (actorUserId && refreshPayload.userId !== actorUserId) {
        throw new UnauthorizedError('Refresh token does not belong to the authenticated user');
      }

      const result = await revokeSingleRefreshSession(prisma, trimmed, actorUserId);
      if (!result.found || result.foreign) {
        throw new UnauthorizedError('Invalid or unrecognized refresh token for this account');
      }

      if (
        result.sessionId &&
        typeof (realtimeEmitter as any).disconnectSessionSockets === 'function'
      ) {
        realtimeEmitter.disconnectSessionSockets(actorUserId ?? '', result.sessionId, 'LOGOUT');
      }
      return;
    }

    if (!authSessionId || !actorUserId) {
      throw new BadRequestError('Active session identifier is required to log out');
    }

    const byIdResult = await revokeRefreshSessionById(prisma, authSessionId, actorUserId);
    if (!byIdResult.found || byIdResult.foreign) {
      throw new UnauthorizedError('Active session not found or already invalid');
    }

    if (
      byIdResult.sessionId &&
      typeof (realtimeEmitter as any).disconnectSessionSockets === 'function'
    ) {
      realtimeEmitter.disconnectSessionSockets(actorUserId, byIdResult.sessionId, 'LOGOUT');
    }
  }

  async refreshToken(refreshToken: string) {
    const payload = verifyRefreshToken(refreshToken);
    const tokenHash = hashRefreshToken(refreshToken);
    const now = new Date();

    const existingSession = await (prisma as any).refreshSession.findUnique({
      where: { tokenHash },
    });

    if (!existingSession) {
      throw new UnauthorizedError('Refresh session not found or revoked');
    }

    if (existingSession.revokedAt || existingSession.replacedBySessionId) {
      // Reuse of a rotated/logged-out refresh token compromises the session family:
      // revoke family, bump User.tokenVersion (revoking all access JWTs), and record security audit atomically.
      await prisma.$transaction(async (tx) => {
        await (tx as any).refreshSession.updateMany({
          where: {
            tokenFamilyId: existingSession.tokenFamilyId,
            revokedAt: null,
          },
          data: { revokedAt: now },
        });
        await revokeAllUserSessionsTx(tx, existingSession.userId);
        if (typeof (tx as any).auditLog?.create === 'function') {
          await recordAuditLog(tx, {
            actorUserId: existingSession.userId,
            action: 'REFRESH_TOKEN_REUSE_DETECTED',
            entityType: 'RefreshSession',
            entityId: existingSession.id,
            metadata: { tokenFamilyId: existingSession.tokenFamilyId },
          });
        }
      });

      if (typeof (realtimeEmitter as any).disconnectUserSockets === 'function') {
        realtimeEmitter.disconnectUserSockets(existingSession.userId, 'REFRESH_TOKEN_REUSE');
      }

      throw new UnauthorizedError('Refresh token has been revoked');
    }

    if (existingSession.expiresAt <= now) {
      await (prisma as any).refreshSession.updateMany({
        where: { id: existingSession.id, revokedAt: null },
        data: { revokedAt: now },
      });
      throw new UnauthorizedError('Refresh token expired');
    }

    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
      select: {
        id: true,
        email: true,
        platformRole: true,
        status: true,
        tokenVersion: true,
      },
    });

    if (!user || user.status !== 'ACTIVE') {
      await (prisma as any).refreshSession.updateMany({
        where: { userId: existingSession.userId, revokedAt: null },
        data: { revokedAt: now },
      });
      throw new UnauthorizedError('User account not found or deactivated');
    }

    const dbTokenVersion = (user as { tokenVersion?: number }).tokenVersion ?? 1;
    const jwtTokenVersion = payload.tokenVersion ?? 1;
    if (dbTokenVersion !== jwtTokenVersion) {
      await (prisma as any).refreshSession.updateMany({
        where: { id: existingSession.id, revokedAt: null },
        data: { revokedAt: now },
      });
      throw new UnauthorizedError('Refresh token has been revoked');
    }

    const nextSessionId = crypto.randomUUID();
    const tokenPayload = {
      userId: user.id,
      email: user.email,
      platformRole: user.platformRole,
      tokenVersion: dbTokenVersion,
      sessionId: nextSessionId,
    };

    const newAccessToken = generateAccessToken(tokenPayload);
    const newRefreshToken = generateRefreshToken(tokenPayload);

    const rotateResult = await prisma.$transaction(async (tx) => {
      const claimed = await (tx as any).refreshSession.updateMany({
        where: {
          id: existingSession.id,
          revokedAt: null,
          replacedBySessionId: null,
        },
        data: {
          revokedAt: now,
          replacedBySessionId: nextSessionId,
        },
      });

      if (!claimed || claimed.count === 0) {
        await (tx as any).refreshSession.updateMany({
          where: {
            tokenFamilyId: existingSession.tokenFamilyId,
            revokedAt: null,
          },
          data: { revokedAt: now },
        });
        await revokeAllUserSessionsTx(tx, existingSession.userId);
        if (typeof (tx as any).auditLog?.create === 'function') {
          await recordAuditLog(tx, {
            actorUserId: existingSession.userId,
            action: 'REFRESH_TOKEN_REUSE_DETECTED',
            entityType: 'RefreshSession',
            entityId: existingSession.id,
            metadata: { tokenFamilyId: existingSession.tokenFamilyId },
          });
        }
        return { compromiseDetected: true as const };
      }

      await (tx as any).refreshSession.create({
        data: {
          id: nextSessionId,
          userId: user.id,
          tokenHash: hashRefreshToken(newRefreshToken),
          tokenFamilyId: existingSession.tokenFamilyId,
          expiresAt: getTokenExpiryDate(newRefreshToken),
        },
      });
      return { compromiseDetected: false as const };
    });

    if (rotateResult?.compromiseDetected) {
      if (typeof (realtimeEmitter as any).disconnectUserSockets === 'function') {
        realtimeEmitter.disconnectUserSockets(existingSession.userId, 'REFRESH_TOKEN_REUSE');
      }
      throw new UnauthorizedError('Refresh token has been revoked');
    }

    return {
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
    };
  }

  async getCurrentUser(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        displayName: true,
        platformRole: true,
        status: true,
        createdAt: true,
        memberships: {
          where: { status: 'ACTIVE' },
          include: {
            restaurant: {
              select: {
                id: true,
                publicId: true,
                name: true,
                slug: true,
                status: true,
                logoUrl: true,
                payAtRestaurantEnabled: true,
                subscriptions: {
                  take: 1,
                  orderBy: { createdAt: 'desc' },
                  select: {
                    id: true,
                    status: true,
                    startsAt: true,
                    endsAt: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!user) {
      throw new UnauthorizedError('User not found');
    }

    return user;
  }

  async requestPasswordReset(rawEmail: string) {
    const startedAt = Date.now();
    const normalizedEmail = rawEmail.toLowerCase().trim();
    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true, status: true },
    });

    if (user && user.status === 'ACTIVE') {
      try {
        await otpService.issueChallenge({
          purpose: OtpPurpose.AUTH_PASSWORD_RESET,
          channel: 'EMAIL',
          rawTarget: normalizedEmail,
          userId: user.id,
          subject: 'Buffet QR Password Reset Verification Code',
          allowDevOtp: false,
        });
      } catch (error) {
        if (!(error instanceof TooManyRequestsError)) {
          logger.error(
            {
              userId: user.id,
              errName: error instanceof Error ? error.name : 'UnknownError',
              errMessage: error instanceof Error ? error.message : 'Dispatch error',
            },
            'Password reset OTP dispatch failed'
          );
        }
      }
    } else {
      // Perform equivalent hashing work to avoid timing discrepancy on non-existent/inactive emails.
      hashOtpCode(OtpPurpose.AUTH_PASSWORD_RESET, normalizedEmail, '000000');
    }

    if (env.NODE_ENV !== 'test') {
      const elapsedMs = Date.now() - startedAt;
      const minResponseMs = 250;
      if (elapsedMs < minResponseMs) {
        await new Promise((resolve) => setTimeout(resolve, minResponseMs - elapsedMs));
      }
    }

    return {
      sent: true,
      message: 'If an active account exists for that email, a password reset OTP has been sent.',
    };
  }

  async confirmPasswordReset(input: ConfirmPasswordResetInput) {
    const normalizedEmail = input.email.toLowerCase().trim();
    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true, status: true },
    });

    if (!user || user.status !== 'ACTIVE') {
      hashOtpCode(OtpPurpose.AUTH_PASSWORD_RESET, normalizedEmail, input.code.trim());
      throw new BadRequestError('No active verification OTP found. Please request a new OTP.');
    }

    await otpService.verifyAndConsumeChallengeAtomic(
      {
        purpose: OtpPurpose.AUTH_PASSWORD_RESET,
        rawTarget: normalizedEmail,
        code: input.code,
      },
      async (tx) => {
        const passwordHash = await hashPassword(input.newPassword);
        await tx.user.update({
          where: { id: user.id },
          data: { passwordHash },
        });
        await revokeAllUserSessionsTx(tx, user.id);
        await recordAuditLog(tx, {
          actorUserId: user.id,
          action: 'PASSWORD_RESET_COMPLETED',
          entityType: 'User',
          entityId: user.id,
          metadata: { email: normalizedEmail },
        });
      }
    );

    if (typeof (realtimeEmitter as any).disconnectUserSockets === 'function') {
      realtimeEmitter.disconnectUserSockets(user.id, 'PASSWORD_RESET');
    }

    return { reset: true };
  }

  async changePassword(userId: string, input: ChangePasswordInput) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, passwordHash: true, status: true },
    });

    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthorizedError('Account not found or deactivated');
    }

    const matches = await verifyPassword(input.currentPassword, user.passwordHash);
    if (!matches) {
      throw new UnauthorizedError('Current password is incorrect');
    }

    if (input.currentPassword === input.newPassword) {
      throw new BadRequestError('New password must be different from your current password');
    }

    const passwordHash = await hashPassword(input.newPassword);
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash },
      });
      if (typeof (tx as any).restaurant?.updateMany === 'function') {
        await (tx as any).restaurant.updateMany({
          where: {
            memberships: { some: { userId: user.id, role: RestaurantRole.OWNER, status: 'ACTIVE' } },
            mustChangePassword: true,
          },
          data: {
            mustChangePassword: false,
            inviteSetupCompleted: true,
          },
        });
      }
      await revokeAllUserSessionsTx(tx, user.id);
      await recordAuditLog(tx, {
        actorUserId: user.id,
        action: 'PASSWORD_CHANGED',
        entityType: 'User',
        entityId: user.id,
        metadata: { email: user.email },
      });
    });

    if (typeof (realtimeEmitter as any).disconnectUserSockets === 'function') {
      realtimeEmitter.disconnectUserSockets(user.id, 'PASSWORD_CHANGED');
    }

    return { changed: true };
  }

  async getInviteDetails(inviteToken: string) {
    const restaurant = await prisma.restaurant.findUnique({
      where: { inviteToken: resolveStoredInviteToken(inviteToken) },
      include: {
        memberships: {
          where: { role: RestaurantRole.OWNER, status: 'ACTIVE' },
          include: {
            user: { select: { id: true, email: true, displayName: true, status: true } },
          },
        },
      },
    });

    const ownerUser = restaurant?.memberships?.[0]?.user;
    if (!restaurant || restaurant.inviteSetupCompleted || !ownerUser || ownerUser.status !== 'ACTIVE') {
      throw new NotFoundError('Onboarding invitation link is invalid or has already been completed.');
    }
    if (restaurant.inviteTokenExpiresAt && restaurant.inviteTokenExpiresAt <= new Date()) {
      throw new ActivationLinkExpiredError();
    }

    return {
      restaurantId: restaurant.id,
      restaurantPublicId: restaurant.publicId ?? null,
      restaurantName: restaurant.name,
      ownerName: ownerUser.displayName,
      ownerEmail: ownerUser.email,
      expiresAt: restaurant.inviteTokenExpiresAt?.toISOString() ?? null,
    };
  }

  async acceptInvite(input: AcceptInviteInput) {
    const storedToken = resolveStoredInviteToken(input.inviteToken);
    const restaurant = await prisma.restaurant.findUnique({
      where: { inviteToken: storedToken },
      include: {
        memberships: {
          where: { role: RestaurantRole.OWNER, status: 'ACTIVE' },
          include: {
            user: true,
          },
        },
        subscriptions: {
          take: 1,
          orderBy: { createdAt: 'desc' },
          select: { id: true, status: true, endsAt: true },
        },
      },
    });

    if (restaurant?.inviteTokenExpiresAt && restaurant.inviteTokenExpiresAt <= new Date()) {
      throw new ActivationLinkExpiredError();
    }

    const ownerMembership = restaurant?.memberships?.[0];
    const ownerUser = ownerMembership?.user;
    if (!restaurant || restaurant.inviteSetupCompleted || !ownerUser || ownerUser.status !== 'ACTIVE') {
      throw new NotFoundError('Onboarding invitation link is invalid or has already been completed.');
    }

    const passwordHash = await hashPassword(input.newPassword);
    const shouldActivateRestaurant = restaurant.accountStatus === 'SETUP_PENDING';
    // Hashed activation links are single-use: the stored digest is cleared on success.
    const isSingleUseActivationLink = isHashedActivationTokenFormat(input.inviteToken);

    await prisma.$transaction(async (tx) => {
      // Conditional claim: a concurrent second submission of the same link cannot also succeed.
      const claimed = await tx.restaurant.updateMany({
        where: { id: restaurant.id, inviteToken: storedToken, inviteSetupCompleted: false },
        data: { inviteSetupCompleted: true },
      });
      if (claimed.count !== 1) {
        throw new NotFoundError('Onboarding invitation link is invalid or has already been completed.');
      }

      await tx.user.update({
        where: { id: ownerUser.id },
        data: { passwordHash },
      });

      await tx.restaurant.update({
        where: { id: restaurant.id },
        data: {
          ...(isSingleUseActivationLink ? { inviteToken: null, inviteTokenExpiresAt: null } : {}),
          inviteSetupCompleted: true,
          mustChangePassword: false,
          ...(shouldActivateRestaurant
            ? { accountStatus: 'ACTIVE', status: RestaurantStatus.ACTIVE }
            : {}),
        },
      });

      await recordAuditLog(tx, {
        actorUserId: ownerUser.id,
        restaurantId: restaurant.id,
        action: 'OWNER_INVITE_ACCEPTED',
        entityType: 'Restaurant',
        entityId: restaurant.id,
        metadata: { ownerEmail: ownerUser.email },
      });
    });

    const tokens = await this.issueSessionTokens(ownerUser);

    const latestSub = restaurant.subscriptions?.[0] ?? null;
    void sendTransactionalEmail({
      type: EMAIL_TYPES.WELCOME_ACTIVATED,
      to: ownerUser.email,
      email: welcomeActivatedEmail({
        ownerName: ownerUser.displayName,
        restaurantName: restaurant.name,
        restaurantPublicId: restaurant.publicId ?? restaurant.id,
        dashboardUrl: appUrls.restaurantDashboard(),
        trialEndsAt: latestSub?.status === 'TRIAL' ? latestSub.endsAt : null,
      }),
      restaurantId: restaurant.id,
      dedupeKey: `WELCOME_ACTIVATED:${restaurant.id}:${ownerUser.id}`,
    }).catch((err) => logger.error({ err: err instanceof Error ? err.message : err }, 'Welcome email dispatch failed'));

    return {
      tokens,
      user: {
        id: ownerUser.id,
        email: ownerUser.email,
        displayName: ownerUser.displayName,
        platformRole: ownerUser.platformRole,
        memberships: [
          {
            membershipId: ownerMembership.id,
            restaurantId: restaurant.id,
            restaurantPublicId: restaurant.publicId ?? null,
            restaurantName: restaurant.name,
            restaurantSlug: restaurant.slug,
            role: ownerMembership.role,
            subscription: restaurant.subscriptions?.[0] ?? null,
          },
        ],
      },
    };
  }
}

export const authService = new AuthService();
