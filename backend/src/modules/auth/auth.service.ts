import crypto from 'crypto';
import { OtpPurpose } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { hashPassword, verifyPassword } from '../../utils/password.js';
import { generateAccessToken, generateRefreshToken, verifyRefreshToken } from '../../utils/jwt.js';
import { BadRequestError, TooManyRequestsError, UnauthorizedError } from '../../utils/errors.js';
import { recordAuditLog } from '../../utils/audit.js';
import { otpService } from '../otp/otp.service.js';
import {
  ChangePasswordInput,
  ConfirmPasswordResetInput,
  LoginInput,
} from './auth.schema.js';

const revokedRefreshTokens = new Map<string, number>();

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function pruneRevokedTokens(nowMs: number): void {
  if (revokedRefreshTokens.size < 500) return;
  for (const [key, expMs] of revokedRefreshTokens.entries()) {
    if (expMs <= nowMs) {
      revokedRefreshTokens.delete(key);
    }
  }
}

export class AuthService {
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

    const tokenPayload = {
      userId: user.id,
      email: user.email,
      platformRole: user.platformRole,
    };

    const accessToken = generateAccessToken(tokenPayload);
    const refreshToken = generateRefreshToken(tokenPayload);

    return {
      tokens: {
        accessToken,
        refreshToken,
      },
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        platformRole: user.platformRole,
        memberships: user.memberships.map((m) => ({
          membershipId: m.id,
          restaurantId: m.restaurantId,
          restaurantName: m.restaurant.name,
          restaurantSlug: m.restaurant.slug,
          role: m.role,
          subscription: m.restaurant.subscriptions[0] || null,
        })),
      },
    };
  }

  revokeRefreshToken(refreshToken?: string): void {
    if (!refreshToken || typeof refreshToken !== 'string') return;
    const trimmed = refreshToken.trim();
    if (!trimmed) return;
    const nowMs = Date.now();
    pruneRevokedTokens(nowMs);
    let expiresAtMs = nowMs + 7 * 24 * 60 * 60 * 1000;
    try {
      const payload = verifyRefreshToken(trimmed) as { exp?: number };
      if (typeof payload.exp === 'number') {
        expiresAtMs = payload.exp * 1000;
      }
    } catch {
      // Still record hash briefly if token format was passed on logout
    }
    revokedRefreshTokens.set(hashToken(trimmed), expiresAtMs);
  }

  async refreshToken(refreshToken: string) {
    const tokenHash = hashToken(refreshToken);
    const revokedUntil = revokedRefreshTokens.get(tokenHash);
    if (revokedUntil && revokedUntil > Date.now()) {
      throw new UnauthorizedError('Refresh token has been revoked');
    }

    const payload = verifyRefreshToken(refreshToken);

    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
      select: {
        id: true,
        email: true,
        platformRole: true,
        status: true,
      },
    });

    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthorizedError('User account not found or deactivated');
    }

    const tokenPayload = {
      userId: user.id,
      email: user.email,
      platformRole: user.platformRole,
    };

    const newAccessToken = generateAccessToken(tokenPayload);
    const newRefreshToken = generateRefreshToken(tokenPayload);
    this.revokeRefreshToken(refreshToken);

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
          subject: 'ServeQR Password Reset Verification Code',
          allowDevOtp: false,
        });
      } catch (error) {
        if (!(error instanceof TooManyRequestsError)) {
          throw error;
        }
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
      throw new BadRequestError('No active verification OTP found. Please request a new OTP.');
    }

    const verified = await otpService.verifyChallenge({
      purpose: OtpPurpose.AUTH_PASSWORD_RESET,
      rawTarget: normalizedEmail,
      code: input.code,
    });

    const passwordHash = await hashPassword(input.newPassword);
    await prisma.$transaction(async (tx) => {
      await otpService.consumeVerifiedChallengeById(
        tx,
        verified.verificationId,
        OtpPurpose.AUTH_PASSWORD_RESET,
        normalizedEmail
      );
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash },
      });
      await recordAuditLog(tx, {
        actorUserId: user.id,
        action: 'PASSWORD_RESET_COMPLETED',
        entityType: 'User',
        entityId: user.id,
        metadata: { email: normalizedEmail },
      });
    });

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
      await recordAuditLog(tx, {
        actorUserId: user.id,
        action: 'PASSWORD_CHANGED',
        entityType: 'User',
        entityId: user.id,
        metadata: { email: user.email },
      });
    });

    return { changed: true };
  }
}

export const authService = new AuthService();
