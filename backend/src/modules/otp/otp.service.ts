import crypto from 'crypto';
import { OtpPurpose, OtpStatus, Prisma } from '@prisma/client';
import { env } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';
import { BadRequestError, TooManyRequestsError } from '../../utils/errors.js';
import { normalizeIndianMobile } from '../../utils/phone.js';
import { otpNotifier } from './otp.notifier.js';

const DEFAULT_OTP_TTL_MINUTES = 5;
const DEFAULT_EMAIL_OTP_TTL_MINUTES = 10;
const DEFAULT_COOLDOWN_SECONDS = 30;
const VERIFICATION_CONSUMPTION_WINDOW_MS = 60 * 60 * 1000;

export function generateNumericOtp(): string {
  return crypto.randomInt(100_000, 1_000_000).toString();
}

export function normalizeOtpTarget(purpose: OtpPurpose, rawTarget: string): string {
  if (purpose === OtpPurpose.CUSTOMER_PHONE_CHECKOUT) {
    return normalizeIndianMobile(rawTarget);
  }
  return rawTarget.trim().toLowerCase();
}

export function hashOtpCode(purpose: OtpPurpose, target: string, code: string): string {
  const pepper = env.EFFECTIVE_OTP_PEPPER || env.QR_TOKEN_PEPPER;
  return crypto.createHmac('sha256', pepper).update(`${purpose}:${target}:${code}`).digest('hex');
}

export function verifyOtpHash(
  purpose: OtpPurpose,
  target: string,
  code: string,
  storedHash: string
): boolean {
  const actualBuf = Buffer.from(hashOtpCode(purpose, target, code), 'hex');
  const expectedBuf = Buffer.from(storedHash, 'hex');
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export interface IssueOtpParams {
  purpose: OtpPurpose;
  channel: 'SMS' | 'EMAIL';
  rawTarget: string;
  guestSessionId?: string;
  userId?: string;
  subject?: string;
  ttlMinutes?: number;
  cooldownSeconds?: number;
  allowDevOtp?: boolean;
}

export interface VerifyOtpParams {
  purpose: OtpPurpose;
  rawTarget: string;
  code: string;
  guestSessionId?: string;
}

export class OtpService {
  async issueChallenge(params: IssueOtpParams) {
    const now = new Date();
    const target = normalizeOtpTarget(params.purpose, params.rawTarget);
    const ttlMinutes =
      params.ttlMinutes ??
      (params.channel === 'SMS' ? DEFAULT_OTP_TTL_MINUTES : DEFAULT_EMAIL_OTP_TTL_MINUTES);
    const cooldownSeconds = params.cooldownSeconds ?? DEFAULT_COOLDOWN_SECONDS;

    const latestPending = await prisma.otpChallenge.findFirst({
      where: {
        purpose: params.purpose,
        target,
        status: OtpStatus.PENDING,
        ...(params.guestSessionId ? { guestSessionId: params.guestSessionId } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });

    if (latestPending) {
      const nextAllowedMs = latestPending.lastSentAt.getTime() + cooldownSeconds * 1000;
      if (nextAllowedMs > now.getTime()) {
        const retryAfterSeconds = Math.max(1, Math.ceil((nextAllowedMs - now.getTime()) / 1000));
        throw new TooManyRequestsError(
          `Please wait ${retryAfterSeconds}s before requesting another OTP.`
        );
      }
    }

    const code = generateNumericOtp();
    const codeHash = hashOtpCode(params.purpose, target, code);
    const expiresAt = new Date(now.getTime() + ttlMinutes * 60 * 1000);

    const created = await prisma.$transaction(async (tx) => {
      await tx.otpChallenge.updateMany({
        where: {
          purpose: params.purpose,
          target,
          status: OtpStatus.PENDING,
          ...(params.guestSessionId ? { guestSessionId: params.guestSessionId } : {}),
        },
        data: { status: OtpStatus.SUPERSEDED },
      });

      return tx.otpChallenge.create({
        data: {
          purpose: params.purpose,
          channel: params.channel,
          target,
          codeHash,
          status: OtpStatus.PENDING,
          attempts: 0,
          maxAttempts: 5,
          expiresAt,
          lastSentAt: now,
          guestSessionId: params.guestSessionId ?? null,
          userId: params.userId ?? null,
        },
      });
    });

    const dispatch =
      params.channel === 'SMS'
        ? await otpNotifier.sendSmsOtp(target, code, ttlMinutes)
        : await otpNotifier.sendEmailOtp(
            target,
            code,
            params.subject ?? 'Your Buffet QR Verification Code',
            ttlMinutes,
            { allowDevOtp: params.allowDevOtp }
          );

    return {
      challengeId: created.id,
      channel: params.channel,
      expiresInSeconds: ttlMinutes * 60,
      resendCooldownSeconds: cooldownSeconds,
      deliveryProvider: dispatch.provider,
      ...(dispatch.devOtp ? { devOtp: dispatch.devOtp } : {}),
    };
  }

  async verifyChallenge(params: VerifyOtpParams) {
    const now = new Date();
    const target = normalizeOtpTarget(params.purpose, params.rawTarget);
    const cleanCode = params.code.trim();

    const challenge = await prisma.otpChallenge.findFirst({
      where: {
        purpose: params.purpose,
        target,
        status: OtpStatus.PENDING,
        ...(params.guestSessionId ? { guestSessionId: params.guestSessionId } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!challenge) {
      throw new BadRequestError('No active verification OTP found. Please request a new OTP.');
    }

    if (challenge.expiresAt <= now) {
      await prisma.otpChallenge.update({
        where: { id: challenge.id },
        data: { status: OtpStatus.EXPIRED },
      });
      throw new BadRequestError('This OTP has expired. Please request a new OTP.');
    }

    if (challenge.attempts >= challenge.maxAttempts) {
      await prisma.otpChallenge.update({
        where: { id: challenge.id },
        data: { status: OtpStatus.LOCKED },
      });
      throw new TooManyRequestsError(
        'Maximum OTP verification attempts exceeded. Please request a new OTP.'
      );
    }

    const isMatch = verifyOtpHash(params.purpose, target, cleanCode, challenge.codeHash);
    if (!isMatch) {
      const nextAttempts = challenge.attempts + 1;
      const locked = nextAttempts >= challenge.maxAttempts;
      await prisma.otpChallenge.update({
        where: { id: challenge.id },
        data: {
          attempts: nextAttempts,
          status: locked ? OtpStatus.LOCKED : OtpStatus.PENDING,
        },
      });
      if (locked) {
        throw new TooManyRequestsError(
          'Maximum OTP verification attempts exceeded. Please request a new OTP.'
        );
      }
      const remaining = challenge.maxAttempts - nextAttempts;
      throw new BadRequestError(`Invalid OTP code. ${remaining} attempt(s) remaining.`);
    }

    await prisma.$transaction(async (tx) => {
      await tx.otpChallenge.update({
        where: { id: challenge.id },
        data: {
          status: OtpStatus.VERIFIED,
          verifiedAt: now,
        },
      });

      if (params.purpose === OtpPurpose.CUSTOMER_PHONE_CHECKOUT && params.guestSessionId) {
        await tx.guestSession.update({
          where: { id: params.guestSessionId },
          data: {
            customerPhone: target,
            verifiedPhone: target,
            phoneVerifiedAt: now,
          },
        });
      }
    });

    return {
      verified: true,
      verificationId: challenge.id,
      target,
      verifiedAt: now.toISOString(),
    };
  }

  async consumeVerifiedChallengeById(
    tx: Prisma.TransactionClient,
    verificationId: string,
    purpose: OtpPurpose,
    rawExpectedTarget: string
  ): Promise<void> {
    const now = new Date();
    const expectedTarget = normalizeOtpTarget(purpose, rawExpectedTarget);
    const challenge = await tx.otpChallenge.findUnique({
      where: { id: verificationId },
    });

    if (
      !challenge ||
      challenge.purpose !== purpose ||
      challenge.target !== expectedTarget ||
      challenge.status !== OtpStatus.VERIFIED ||
      challenge.consumedAt ||
      !challenge.verifiedAt
    ) {
      throw new BadRequestError('Valid verified email OTP confirmation is required.');
    }

    if (now.getTime() - challenge.verifiedAt.getTime() > VERIFICATION_CONSUMPTION_WINDOW_MS) {
      throw new BadRequestError('Email verification has expired. Please re-verify the email OTP.');
    }

    const updated = await tx.otpChallenge.updateMany({
      where: { id: verificationId, consumedAt: null },
      data: { consumedAt: now },
    });

    if (updated.count !== 1) {
      throw new BadRequestError('Verification OTP has already been used.');
    }
  }

  /**
   * Verifies a PENDING OTP challenge (persisting failed attempts, lockouts, and expiry outside the
   * commit transaction) and, only once the code matches, atomically claims + consumes the challenge
   * inside `prisma.$transaction` alongside the caller's state-mutating callback.
   */
  async verifyAndConsumeChallengeAtomic<T>(
    params: VerifyOtpParams,
    onVerifiedTx: (
      tx: Prisma.TransactionClient,
      ctx: { challengeId: string; target: string; verifiedAt: Date }
    ) => Promise<T>
  ): Promise<T> {
    const now = new Date();
    const target = normalizeOtpTarget(params.purpose, params.rawTarget);
    const cleanCode = params.code.trim();

    const challenge = await prisma.otpChallenge.findFirst({
      where: {
        purpose: params.purpose,
        target,
        status: OtpStatus.PENDING,
        ...(params.guestSessionId ? { guestSessionId: params.guestSessionId } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!challenge) {
      throw new BadRequestError('No active verification OTP found. Please request a new OTP.');
    }

    if (challenge.expiresAt <= now) {
      await prisma.otpChallenge.update({
        where: { id: challenge.id },
        data: { status: OtpStatus.EXPIRED },
      });
      throw new BadRequestError('This OTP has expired. Please request a new OTP.');
    }

    if (challenge.attempts >= challenge.maxAttempts) {
      await prisma.otpChallenge.update({
        where: { id: challenge.id },
        data: { status: OtpStatus.LOCKED },
      });
      throw new TooManyRequestsError(
        'Maximum OTP verification attempts exceeded. Please request a new OTP.'
      );
    }

    const isMatch = verifyOtpHash(params.purpose, target, cleanCode, challenge.codeHash);
    if (!isMatch) {
      const nextAttempts = challenge.attempts + 1;
      const locked = nextAttempts >= challenge.maxAttempts;
      await prisma.otpChallenge.update({
        where: { id: challenge.id },
        data: {
          attempts: nextAttempts,
          status: locked ? OtpStatus.LOCKED : OtpStatus.PENDING,
        },
      });
      if (locked) {
        throw new TooManyRequestsError(
          'Maximum OTP verification attempts exceeded. Please request a new OTP.'
        );
      }
      const remaining = challenge.maxAttempts - nextAttempts;
      throw new BadRequestError(`Invalid OTP code. ${remaining} attempt(s) remaining.`);
    }

    return prisma.$transaction(async (tx) => {
      const claimed = await tx.otpChallenge.updateMany({
        where: {
          id: challenge.id,
          purpose: params.purpose,
          target,
          status: OtpStatus.PENDING,
          consumedAt: null,
          expiresAt: { gt: now },
        },
        data: {
          status: OtpStatus.VERIFIED,
          verifiedAt: now,
          consumedAt: now,
        },
      });

      if (claimed.count !== 1) {
        throw new BadRequestError(
          'This verification OTP has already been used or superseded. Please request a new OTP.'
        );
      }

      return onVerifiedTx(tx, {
        challengeId: challenge.id,
        target,
        verifiedAt: now,
      });
    });
  }
}

export const otpService = new OtpService();
