import { RestaurantRole, SubscriptionChargeStatus, SubscriptionStatus } from '@prisma/client';
import { env } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';
import { NotFoundError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import { recordAuditLog } from '../../utils/audit.js';
import { isSubscriptionCurrentlyActive } from '../../utils/subscription.js';
import { appUrls } from '../../utils/activationToken.js';
import { invalidateGuestMenuCache } from '../guest/guestSession.service.js';
import { realtimeEmitter } from '../../realtime/realtimeEmitter.js';
import { sendTransactionalEmail } from '../notifications/email.service.js';
import {
  EMAIL_TYPES,
  paymentSuccessEmail,
  subscriptionRenewalReminderEmail,
  trialExpiredEmail,
  trialExpiryReminderEmail,
} from '../notifications/email.templates.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Auto-pay (Razorpay mandate) subscriptions get a grace window for the renewal webhook to land. */
const RECURRING_RENEWAL_GRACE_MS = 3 * DAY_MS;
const SWEEP_BATCH_SIZE = 500;

/** Lifecycle status vocabulary exposed to clients. DB `TRIAL` is presented as `FREE_TRIAL`. */
export type LifecycleStatus = 'FREE_TRIAL' | 'ACTIVE' | 'PAST_DUE' | 'EXPIRED' | 'CANCELLED' | 'SUSPENDED' | 'NONE';

export function toLifecycleStatus(
  status: SubscriptionStatus | null | undefined,
  accountStatus?: string | null,
  endsAt?: Date | null,
  now: Date = new Date()
): LifecycleStatus {
  if (accountStatus === 'SUSPENDED') return 'SUSPENDED';
  if (!status) return 'NONE';
  // A trial/paid period that has run out is EXPIRED even before the sweep job flips the row.
  if ((status === SubscriptionStatus.TRIAL || status === SubscriptionStatus.ACTIVE) && endsAt && endsAt < now) {
    return 'EXPIRED';
  }
  if (status === SubscriptionStatus.TRIAL) return 'FREE_TRIAL';
  return status as LifecycleStatus;
}

export function computeDaysRemaining(endsAt: Date | null | undefined, now: Date = new Date()): number | null {
  if (!endsAt) return null;
  const diff = endsAt.getTime() - now.getTime();
  return diff <= 0 ? 0 : Math.ceil(diff / DAY_MS);
}

/** Smallest configured reminder threshold that the remaining days fall into (e.g. [7,3,1], 2 → 3). */
export function pickReminderThreshold(daysRemaining: number, thresholds: number[]): number | null {
  const eligible = thresholds.filter((d) => daysRemaining <= d);
  return eligible.length ? Math.min(...eligible) : null;
}

async function resolveOwnerContact(restaurantId: string) {
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
    select: {
      id: true,
      name: true,
      contactEmail: true,
      memberships: {
        where: { role: RestaurantRole.OWNER, status: 'ACTIVE' },
        take: 1,
        select: { user: { select: { email: true, displayName: true, status: true } } },
      },
    },
  });
  if (!restaurant) return null;
  const owner = restaurant.memberships[0]?.user;
  const email = owner?.status === 'ACTIVE' ? owner.email : restaurant.contactEmail;
  if (!email) return null;
  return { restaurantName: restaurant.name, ownerName: owner?.displayName ?? 'there', email };
}

export interface LifecycleSweepResult {
  trialsExpired: number;
  paidExpired: number;
  trialReminders: number;
  renewalReminders: number;
  paymentEmails: number;
}

export class SubscriptionLifecycleService {
  /** Access state for the restaurant dashboard (banner, redirects). Tenant-scoped by the caller. */
  async getAccessState(restaurantId: string, now: Date = new Date()) {
    const restaurant = await prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: {
        id: true,
        publicId: true,
        name: true,
        accountStatus: true,
        subscriptions: {
          take: 1,
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            status: true,
            startsAt: true,
            endsAt: true,
            billingCycle: true,
            autoRenew: true,
            cancelAtPeriodEnd: true,
            plan: { select: { code: true, name: true } },
          },
        },
      },
    });
    if (!restaurant) throw new NotFoundError('Restaurant not found');

    const sub = restaurant.subscriptions[0] ?? null;
    const status = toLifecycleStatus(sub?.status, restaurant.accountStatus, sub?.endsAt, now);
    const accessAllowed = isSubscriptionCurrentlyActive(sub, now);
    const daysRemaining = computeDaysRemaining(sub?.endsAt, now);
    const isTrial = sub?.status === SubscriptionStatus.TRIAL;
    const reminderWindow = Math.max(...(isTrial ? env.TRIAL_REMINDER_DAY_LIST : env.RENEWAL_REMINDER_DAY_LIST), 7);

    return {
      restaurantId: restaurant.id,
      restaurantPublicId: restaurant.publicId,
      restaurantName: restaurant.name,
      status,
      rawStatus: sub?.status ?? null,
      accessAllowed,
      isTrial,
      planCode: sub?.plan.code ?? null,
      planName: sub?.plan.name ?? null,
      billingCycle: sub?.billingCycle ?? null,
      startsAt: sub?.startsAt.toISOString() ?? null,
      endsAt: sub?.endsAt?.toISOString() ?? null,
      trialStartsAt: isTrial ? sub?.startsAt.toISOString() ?? null : null,
      trialEndsAt: isTrial ? sub?.endsAt?.toISOString() ?? null : null,
      daysRemaining,
      autoRenew: sub?.autoRenew ?? false,
      showReminder: accessAllowed && daysRemaining !== null && daysRemaining <= reminderWindow,
      trialDurationDays: env.TRIAL_DURATION_DAYS,
    };
  }

  /** Flips lapsed TRIAL/ACTIVE subscriptions to EXPIRED. Data is never deleted. */
  async expireLapsedSubscriptions(now: Date = new Date()) {
    let trialsExpired = 0;
    let paidExpired = 0;

    const lapsed = await prisma.restaurantSubscription.findMany({
      where: {
        endsAt: { lte: now },
        OR: [
          { status: SubscriptionStatus.TRIAL },
          {
            status: SubscriptionStatus.ACTIVE,
            OR: [
              { providerSubscriptionId: null },
              { autoRenew: false },
              { endsAt: { lte: new Date(now.getTime() - RECURRING_RENEWAL_GRACE_MS) } },
            ],
          },
        ],
      },
      orderBy: { endsAt: 'asc' },
      take: SWEEP_BATCH_SIZE,
      select: { id: true, restaurantId: true, status: true, endsAt: true },
    });

    for (const sub of lapsed) {
      try {
        const flipped = await prisma.$transaction(async (tx) => {
          const res = await tx.restaurantSubscription.updateMany({
            where: { id: sub.id, status: sub.status, endsAt: { lte: now } },
            data: { status: SubscriptionStatus.EXPIRED, paymentStatus: sub.status === SubscriptionStatus.TRIAL ? 'TRIAL_ENDED' : 'OVERDUE' },
          });
          if (res.count !== 1) return false;
          await recordAuditLog(tx, {
            restaurantId: sub.restaurantId,
            action: sub.status === SubscriptionStatus.TRIAL ? 'TRIAL_EXPIRED' : 'SUBSCRIPTION_EXPIRED',
            entityType: 'RestaurantSubscription',
            entityId: sub.id,
            metadata: { endedAt: sub.endsAt?.toISOString() ?? null, source: 'LIFECYCLE_JOB' },
          });
          return true;
        });
        if (!flipped) continue;

        if (sub.status === SubscriptionStatus.TRIAL) trialsExpired += 1;
        else paidExpired += 1;

        invalidateGuestMenuCache(sub.restaurantId);
        realtimeEmitter.emitRestaurantUpdated(sub.restaurantId, {
          action: 'SUBSCRIPTION_EXPIRED',
          status: SubscriptionStatus.EXPIRED,
        });

        if (sub.status === SubscriptionStatus.TRIAL) {
          const contact = await resolveOwnerContact(sub.restaurantId);
          if (contact) {
            await sendTransactionalEmail({
              type: EMAIL_TYPES.TRIAL_EXPIRED,
              to: contact.email,
              email: trialExpiredEmail({
                ownerName: contact.ownerName,
                restaurantName: contact.restaurantName,
                trialEndedAt: sub.endsAt ?? now,
                subscribeUrl: appUrls.subscription(),
              }),
              restaurantId: sub.restaurantId,
              dedupeKey: `TRIAL_EXPIRED:${sub.id}`,
            });
          }
        }
      } catch (err) {
        logger.error({ subscriptionId: sub.id, err: err instanceof Error ? err.message : err }, 'Failed to expire subscription');
      }
    }

    return { trialsExpired, paidExpired };
  }

  async sendTrialReminders(now: Date = new Date()) {
    const thresholds = env.TRIAL_REMINDER_DAY_LIST;
    if (!thresholds.length) return 0;
    const horizon = new Date(now.getTime() + Math.max(...thresholds) * DAY_MS);

    const subs = await prisma.restaurantSubscription.findMany({
      where: { status: SubscriptionStatus.TRIAL, endsAt: { gt: now, lte: horizon } },
      take: SWEEP_BATCH_SIZE,
      select: { id: true, restaurantId: true, endsAt: true },
    });

    let sent = 0;
    for (const sub of subs) {
      const daysRemaining = computeDaysRemaining(sub.endsAt, now) ?? 0;
      const threshold = pickReminderThreshold(daysRemaining, thresholds);
      if (threshold === null) continue;
      const contact = await resolveOwnerContact(sub.restaurantId);
      if (!contact) continue;
      const res = await sendTransactionalEmail({
        type: EMAIL_TYPES.TRIAL_EXPIRY_REMINDER,
        to: contact.email,
        email: trialExpiryReminderEmail({
          ownerName: contact.ownerName,
          restaurantName: contact.restaurantName,
          daysRemaining,
          trialEndsAt: sub.endsAt!,
          subscribeUrl: appUrls.subscription(),
        }),
        restaurantId: sub.restaurantId,
        dedupeKey: `TRIAL_REMINDER:${sub.id}:${threshold}`,
      });
      if (res.status === 'SENT' || res.status === 'SKIPPED') sent += 1;
    }
    return sent;
  }

  async sendRenewalReminders(now: Date = new Date()) {
    const thresholds = env.RENEWAL_REMINDER_DAY_LIST;
    if (!thresholds.length) return 0;
    const horizon = new Date(now.getTime() + Math.max(...thresholds) * DAY_MS);

    const subs = await prisma.restaurantSubscription.findMany({
      where: {
        status: SubscriptionStatus.ACTIVE,
        endsAt: { gt: now, lte: horizon },
        cancelAtPeriodEnd: false,
      },
      take: SWEEP_BATCH_SIZE,
      select: { id: true, restaurantId: true, endsAt: true, autoRenew: true, plan: { select: { name: true } } },
    });

    let sent = 0;
    for (const sub of subs) {
      const daysRemaining = computeDaysRemaining(sub.endsAt, now) ?? 0;
      const threshold = pickReminderThreshold(daysRemaining, thresholds);
      if (threshold === null) continue;
      const contact = await resolveOwnerContact(sub.restaurantId);
      if (!contact) continue;
      const periodKey = sub.endsAt!.toISOString().slice(0, 10);
      const res = await sendTransactionalEmail({
        type: EMAIL_TYPES.SUBSCRIPTION_RENEWAL_REMINDER,
        to: contact.email,
        email: subscriptionRenewalReminderEmail({
          ownerName: contact.ownerName,
          restaurantName: contact.restaurantName,
          planName: sub.plan.name,
          daysRemaining,
          endsAt: sub.endsAt!,
          autoRenew: sub.autoRenew,
          subscribeUrl: appUrls.subscription(),
        }),
        restaurantId: sub.restaurantId,
        dedupeKey: `RENEWAL_REMINDER:${sub.id}:${periodKey}:${threshold}`,
      });
      if (res.status === 'SENT' || res.status === 'SKIPPED') sent += 1;
    }
    return sent;
  }

  /**
   * Sends payment confirmation emails for recorded successful subscription payments.
   * Driven only by SUCCEEDED ledger rows (set exclusively after server-side signature /
   * webhook verification), and idempotent per payment via the dedupe key.
   */
  async sendPaymentConfirmations(options: { restaurantId?: string; now?: Date } = {}) {
    const now = options.now ?? new Date();
    const payments = await prisma.subscriptionPayment.findMany({
      where: {
        status: SubscriptionChargeStatus.SUCCEEDED,
        OR: [{ provider: 'MANUAL' }, { provider: 'RAZORPAY', providerPaymentRef: { not: null } }],
        paidAt: { gte: new Date(now.getTime() - 3 * DAY_MS) },
        ...(options.restaurantId ? { restaurantId: options.restaurantId } : {}),
      },
      orderBy: { paidAt: 'desc' },
      take: 100,
      select: {
        id: true,
        restaurantId: true,
        invoiceNumber: true,
        amount: true,
        billingCycle: true,
        paidAt: true,
        periodEnd: true,
        plan: { select: { name: true } },
      },
    });

    let sent = 0;
    for (const p of payments) {
      if (Number(p.amount) <= 0) continue;
      const contact = await resolveOwnerContact(p.restaurantId);
      if (!contact) continue;
      const res = await sendTransactionalEmail({
        type: EMAIL_TYPES.PAYMENT_SUCCESS,
        to: contact.email,
        email: paymentSuccessEmail({
          ownerName: contact.ownerName,
          restaurantName: contact.restaurantName,
          invoiceNumber: p.invoiceNumber,
          planName: p.plan.name,
          billingCycle: p.billingCycle,
          amountInr: Number(p.amount),
          paidAt: p.paidAt,
          validUntil: p.periodEnd,
          dashboardUrl: appUrls.restaurantDashboard(),
        }),
        restaurantId: p.restaurantId,
        dedupeKey: `PAYMENT_SUCCESS:${p.id}`,
      });
      if (res.status === 'SENT' || res.status === 'SKIPPED') sent += 1;
    }
    return sent;
  }

  /** Fire-and-forget hook used right after a verified payment. */
  notifyPaymentVerified(restaurantId: string): void {
    void this.sendPaymentConfirmations({ restaurantId }).catch((err) =>
      logger.error({ restaurantId, err: err instanceof Error ? err.message : err }, 'Payment confirmation email dispatch failed')
    );
  }

  async runSweep(now: Date = new Date()): Promise<LifecycleSweepResult> {
    const { trialsExpired, paidExpired } = await this.expireLapsedSubscriptions(now);
    const trialReminders = await this.sendTrialReminders(now);
    const renewalReminders = await this.sendRenewalReminders(now);
    const paymentEmails = await this.sendPaymentConfirmations({ now });
    return { trialsExpired, paidExpired, trialReminders, renewalReminders, paymentEmails };
  }
}

export const subscriptionLifecycleService = new SubscriptionLifecycleService();
