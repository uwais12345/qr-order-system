import crypto from 'crypto';
import {
  PlatformRole,
  Prisma,
  RestaurantRole,
  RestaurantStatus,
  SubscriptionChargeStatus,
  SubscriptionStatus,
} from '@prisma/client';
import { Decimal } from 'decimal.js';
import { prisma } from '../../config/prisma.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import { recordAuditLog } from '../../utils/audit.js';
import { encryptSecret } from '../../utils/secretVault.js';
import { invalidateGuestMenuCache } from '../guest/guestSession.service.js';
import { realtimeEmitter } from '../../realtime/realtimeEmitter.js';
import { PUBLIC_RESTAURANT_ID_REGEX } from '../super-admin/superAdmin.schema.js';
import { serializeSuperAdminPlan } from '../super-admin/superAdmin.serializer.js';
import {
  getBillingGatewayAdapter,
  PublicBillingGatewayStatus,
} from './billingGateway.js';
import type {
  BillingOverviewQuery,
  CancelRestaurantSubscriptionInput,
  CreateSubscriptionCheckoutInput,
  RecordManualPaymentInput,
  RecordSubscriptionFailureInput,
  SuspendReactivateSubscriptionInput,
  UpdateGatewayConfigInput,
  VerifySubscriptionCheckoutInput,
} from './billing.schema.js';

function addCycleMonths(baseDate: Date, billingCycle: string): Date {
  const next = new Date(baseDate.getTime());
  next.setMonth(next.getMonth() + (billingCycle.toUpperCase() === 'ANNUAL' ? 12 : 1));
  return next;
}

export function computeAuthoritativePlanPriceInr(
  plan: { price: Prisma.Decimal | string | number; annualPrice?: Prisma.Decimal | string | number | null },
  subscription: {
    customMonthlyPrice?: Prisma.Decimal | string | number | null;
    customAnnualPrice?: Prisma.Decimal | string | number | null;
  } | null | undefined,
  billingCycle: string
): {
  amountInr: number;
  monthlyRateInr: number;
  annualRateInr: number;
  hasCustomPricing: boolean;
} {
  const catalogMonthly = Number(plan.price ?? 0);
  const catalogAnnual =
    plan.annualPrice != null ? Number(plan.annualPrice) : catalogMonthly * 10;
  const monthlyRateInr =
    subscription?.customMonthlyPrice != null
      ? Number(subscription.customMonthlyPrice)
      : catalogMonthly;
  const annualRateInr =
    subscription?.customAnnualPrice != null
      ? Number(subscription.customAnnualPrice)
      : catalogAnnual;
  const hasCustomPricing =
    (subscription?.customMonthlyPrice != null && monthlyRateInr !== catalogMonthly) ||
    (subscription?.customAnnualPrice != null && annualRateInr !== catalogAnnual);
  const amountInr =
    billingCycle.toUpperCase() === 'ANNUAL' ? annualRateInr : monthlyRateInr;

  return { amountInr, monthlyRateInr, annualRateInr, hasCustomPricing };
}

export async function generateNextInvoiceNumberTx(
  tx: any,
  restaurantId: string,
  publicId: string
): Promise<string> {
  const existingCount =
    typeof tx?.subscriptionPayment?.count === 'function'
      ? await tx.subscriptionPayment.count({ where: { restaurantId } })
      : 0;
  const candidate = `INV-${publicId}-${String(existingCount + 1).padStart(3, '0')}`;
  if (typeof tx?.subscriptionPayment?.findUnique !== 'function') {
    return candidate;
  }
  const clash = await tx.subscriptionPayment.findUnique({
    where: { invoiceNumber: candidate },
    select: { id: true },
  });
  if (!clash) return candidate;
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `INV-${publicId}-${String(existingCount + 1).padStart(3, '0')}-${suffix}`;
}

export async function recordSubscriptionLedgerTx(
  tx: any,
  input: {
    restaurantId: string;
    publicId: string;
    subscriptionId?: string | null;
    planId: string;
    amountInr: number;
    billingCycle: string;
    status: SubscriptionChargeStatus;
    paymentMethod?: string | null;
    methodSummary?: string | null;
    providerOrderRef?: string | null;
    providerPaymentRef?: string | null;
    failureReason?: string | null;
    failureCode?: string | null;
    periodStart?: Date | null;
    periodEnd?: Date | null;
    paidAt?: Date | null;
    failedAt?: Date | null;
    initiatedByUserId?: string | null;
    idempotencyKey?: string;
    metadata?: Prisma.InputJsonValue;
  }
) {
  if (typeof tx?.subscriptionPayment?.create !== 'function') {
    return null;
  }
  const invoiceNumber = await generateNextInvoiceNumberTx(
    tx,
    input.restaurantId,
    input.publicId
  );
  return tx.subscriptionPayment.create({
    data: {
      invoiceNumber,
      restaurantId: input.restaurantId,
      subscriptionId: input.subscriptionId ?? null,
      planId: input.planId,
      amount: new Decimal(Math.max(0, input.amountInr)).toFixed(2),
      currency: 'INR',
      billingCycle: input.billingCycle.toUpperCase(),
      status: input.status,
      paymentMethod: input.paymentMethod ?? 'MANUAL_SUPER_ADMIN',
      methodSummary: input.methodSummary ?? null,
      provider: 'RAZORPAY',
      providerOrderRef: input.providerOrderRef ?? null,
      providerPaymentRef: input.providerPaymentRef ?? null,
      failureReason: input.failureReason ?? null,
      failureCode: input.failureCode ?? null,
      periodStart: input.periodStart ?? null,
      periodEnd: input.periodEnd ?? null,
      paidAt: input.paidAt ?? null,
      failedAt: input.failedAt ?? null,
      initiatedByUserId: input.initiatedByUserId ?? null,
      idempotencyKey: input.idempotencyKey ?? `sub_pay_${crypto.randomUUID()}`,
      metadata: input.metadata ?? undefined,
    },
  });
}

function serializeAdminSubscriptionPayment(payment: any) {
  const publicId = String(payment.restaurant?.publicId ?? payment.restaurantId);
  return {
    invoiceNumber: payment.invoiceNumber,
    restaurantId: publicId,
    restaurantName: payment.restaurant?.name ?? 'Restaurant',
    planCode: payment.plan?.code ?? 'PROFESSIONAL',
    planName: payment.plan?.name ?? 'Professional',
    billingCycle: payment.billingCycle,
    amountInr: Number(payment.amount ?? 0),
    currency: payment.currency ?? 'INR',
    status: payment.status,
    paymentMethod: payment.paymentMethod ?? 'RAZORPAY_CHECKOUT',
    methodSummary: payment.methodSummary ?? null,
    provider: payment.provider ?? 'RAZORPAY',
    providerOrderRef: payment.providerOrderRef ?? null,
    providerPaymentRef: payment.providerPaymentRef ?? null,
    failureReason: payment.failureReason ?? null,
    failureCode: payment.failureCode ?? null,
    periodStart: payment.periodStart ? new Date(payment.periodStart).toISOString() : null,
    periodEnd: payment.periodEnd ? new Date(payment.periodEnd).toISOString() : null,
    paidAt: payment.paidAt ? new Date(payment.paidAt).toISOString() : null,
    failedAt: payment.failedAt ? new Date(payment.failedAt).toISOString() : null,
    createdAt: payment.createdAt ? new Date(payment.createdAt).toISOString() : new Date().toISOString(),
  };
}

function serializeTenantSubscriptionPayment(payment: any) {
  return {
    invoiceNumber: payment.invoiceNumber,
    planCode: payment.plan?.code ?? 'PROFESSIONAL',
    planName: payment.plan?.name ?? 'Professional',
    billingCycle: payment.billingCycle,
    amountInr: Number(payment.amount ?? 0),
    currency: payment.currency ?? 'INR',
    status: payment.status,
    paymentMethod: payment.paymentMethod ?? 'RAZORPAY_CHECKOUT',
    methodSummary: payment.methodSummary ?? null,
    providerOrderRef: payment.providerOrderRef ?? null,
    providerPaymentRef: payment.providerPaymentRef ?? null,
    failureReason: payment.failureReason ?? null,
    periodStart: payment.periodStart ? new Date(payment.periodStart).toISOString() : null,
    periodEnd: payment.periodEnd ? new Date(payment.periodEnd).toISOString() : null,
    paidAt: payment.paidAt ? new Date(payment.paidAt).toISOString() : null,
    failedAt: payment.failedAt ? new Date(payment.failedAt).toISOString() : null,
    createdAt: payment.createdAt ? new Date(payment.createdAt).toISOString() : new Date().toISOString(),
  };
}

export class BillingService {
  private async resolveRestaurantInternal(identifier: string): Promise<{
    id: string;
    publicId: string;
    name: string;
    slug: string;
    accountStatus: string;
    status: RestaurantStatus;
    contactEmail: string | null;
    contactPhone: string | null;
    ownerPhone: string | null;
  }> {
    const trimmed = identifier.trim();
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed);
    const isPublic = PUBLIC_RESTAURANT_ID_REGEX.test(trimmed);

    const rest = await prisma.restaurant.findFirst({
      where: isUuid
        ? { id: trimmed }
        : isPublic
        ? { publicId: trimmed.toUpperCase() }
        : { slug: trimmed },
      select: {
        id: true,
        publicId: true,
        name: true,
        slug: true,
        accountStatus: true,
        status: true,
        contactEmail: true,
        contactPhone: true,
        ownerPhone: true,
      },
    });
    if (!rest) {
      throw new NotFoundError('Restaurant not found');
    }
    return rest;
  }

  private async ensurePlatformSettings() {
    const existing = await prisma.platformSettings?.findUnique?.({ where: { id: 'default' } });
    if (existing) return existing;
    if (typeof prisma.platformSettings?.upsert === 'function') {
      return prisma.platformSettings.upsert({
        where: { id: 'default' },
        update: {},
        create: {
          id: 'default',
          defaultCurrencyCode: 'INR',
          defaultCurrencySymbol: '₹',
          defaultTaxRate: 5,
        },
      });
    }
    return {
      id: 'default',
      billingReceiverName: 'ServeQR Platform Billing',
      billingSupportEmail: 'billing@serveqr.io',
      billingGstin: null,
      allowRestaurantSelfCancel: true,
      allowRestaurantOnlinePay: true,
    };
  }

  private async applyVerifiedPaymentTx(
    tx: any,
    payment: any,
    options: {
      providerPaymentId: string;
      methodSummary?: { paymentMethod: string; methodSummary: string } | null;
      actorUserId?: string | null;
      source: 'CHECKOUT_VERIFY' | 'WEBHOOK';
    }
  ) {
    const now = new Date();
    const transitioned = await tx.subscriptionPayment.updateMany({
      where: {
        id: payment.id,
        status: {
          in: [
            SubscriptionChargeStatus.INITIATED,
            SubscriptionChargeStatus.PENDING,
            SubscriptionChargeStatus.FAILED,
          ],
        },
      },
      data: {
        status: SubscriptionChargeStatus.SUCCEEDED,
        providerPaymentRef: options.providerPaymentId,
        paidAt: now,
        failedAt: null,
        failureReason: null,
        failureCode: null,
        ...(options.methodSummary
          ? {
              paymentMethod: options.methodSummary.paymentMethod,
              methodSummary: options.methodSummary.methodSummary,
            }
          : {}),
      },
    });

    const latestPayment = await tx.subscriptionPayment.findUnique({
      where: { id: payment.id },
      include: { plan: true },
    });

    if (transitioned.count === 0) {
      return {
        idempotentReplay: true,
        payment: latestPayment,
        subscription: payment.subscriptionId
          ? await tx.restaurantSubscription.findUnique({
              where: { id: payment.subscriptionId },
              include: { plan: true },
            })
          : null,
      };
    }

    const existingActiveSub = await tx.restaurantSubscription.findFirst({
      where: { restaurantId: payment.restaurantId },
      orderBy: { createdAt: 'desc' },
    });

    const cycle = (payment.billingCycle || 'MONTHLY').toUpperCase();
    const methodLabel =
      options.methodSummary?.methodSummary ??
      latestPayment?.methodSummary ??
      'Razorpay Checkout';

    let startBase = now;
    if (
      existingActiveSub &&
      existingActiveSub.status === SubscriptionStatus.ACTIVE &&
      existingActiveSub.endsAt &&
      existingActiveSub.endsAt > now
    ) {
      startBase = existingActiveSub.endsAt;
    }

    const periodStart = payment.periodStart ? new Date(payment.periodStart) : now;
    const periodEnd = payment.periodEnd
      ? new Date(payment.periodEnd)
      : addCycleMonths(startBase, cycle);

    // Keep linked subscription updated cleanly (extend validity and activate)
    let updatedSub: any;
    if (
      existingActiveSub &&
      existingActiveSub.planId === payment.planId
    ) {
      updatedSub = await tx.restaurantSubscription.update({
        where: { id: existingActiveSub.id },
        data: {
          status: SubscriptionStatus.ACTIVE,
          billingCycle: cycle,
          paymentStatus: 'PAID',
          endsAt: periodEnd,
          nextBillingAt: periodEnd,
          autoRenew: true,
          cancelAtPeriodEnd: false,
          cancelledAt: null,
          cancellationReason: null,
          paymentMethodLabel: methodLabel,
          providerReference: `Paid via Razorpay (${options.providerPaymentId})`,
        },
        include: { plan: true },
      });
    } else {
      if (existingActiveSub) {
        await tx.restaurantSubscription.updateMany({
          where: {
            restaurantId: payment.restaurantId,
            status: { in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL, SubscriptionStatus.PAST_DUE] },
          },
          data: { status: SubscriptionStatus.CANCELLED },
        });
      }
      updatedSub = await tx.restaurantSubscription.create({
        data: {
          restaurantId: payment.restaurantId,
          planId: payment.planId,
          status: SubscriptionStatus.ACTIVE,
          billingCycle: cycle,
          customMonthlyPrice: existingActiveSub?.customMonthlyPrice ?? null,
          customAnnualPrice: existingActiveSub?.customAnnualPrice ?? null,
          paymentStatus: 'PAID',
          startsAt: periodStart,
          endsAt: periodEnd,
          nextBillingAt: periodEnd,
          autoRenew: true,
          cancelAtPeriodEnd: false,
          paymentMethodLabel: methodLabel,
          providerReference: `Paid via Razorpay (${options.providerPaymentId})`,
        },
        include: { plan: true },
      });

      await tx.subscriptionPayment.update({
        where: { id: payment.id },
        data: { subscriptionId: updatedSub.id },
      });
    }

    await tx.subscriptionPayment.update({
      where: { id: payment.id },
      data: {
        periodStart,
        periodEnd,
      },
    });

    await recordAuditLog(tx, {
      actorUserId: options.actorUserId ?? null,
      restaurantId: payment.restaurantId,
      action:
        options.source === 'WEBHOOK'
          ? 'SUBSCRIPTION_PAYMENT_WEBHOOK_CAPTURED'
          : 'SUBSCRIPTION_PAYMENT_VERIFIED',
      entityType: 'SubscriptionPayment',
      entityId: payment.id,
      metadata: {
        invoiceNumber: payment.invoiceNumber,
        amountInr: Number(payment.amount),
        billingCycle: cycle,
        providerPaymentId: options.providerPaymentId,
        methodLabel,
        nextBillingAt: periodEnd.toISOString(),
      },
    });

    return {
      idempotentReplay: false,
      payment: await tx.subscriptionPayment.findUnique({
        where: { id: payment.id },
        include: { plan: true },
      }),
      subscription: updatedSub,
    };
  }

  // =========================================================================
  // SUPER ADMIN ROLE ENDPOINTS (Payment Receiver + Subscription Management)
  // =========================================================================

  async getAdminOverview(query: BillingOverviewQuery) {
    const gatewayStatus = await getBillingGatewayAdapter().getPublicStatus();

    const filterRestaurantInternalId = query.restaurantId
      ? (await this.resolveRestaurantInternal(query.restaurantId)).id
      : undefined;

    const paymentWhere: Prisma.SubscriptionPaymentWhereInput = {};
    if (query.status && query.status !== 'ALL') {
      paymentWhere.status = query.status as SubscriptionChargeStatus;
    }
    if (filterRestaurantInternalId) {
      paymentWhere.restaurantId = filterRestaurantInternalId;
    }
    if (query.month) {
      const [yearStr, monStr] = query.month.split('-');
      const year = Number(yearStr);
      const monIdx = Number(monStr) - 1;
      const start = new Date(Date.UTC(year, monIdx, 1, 0, 0, 0, 0));
      const end = new Date(Date.UTC(year, monIdx + 1, 1, 0, 0, 0, 0));
      paymentWhere.createdAt = { gte: start, lt: end };
    }

    const sixMonthsAgo = new Date();
    sixMonthsAgo.setUTCMonth(sixMonthsAgo.getUTCMonth() - 5);
    sixMonthsAgo.setUTCDate(1);
    sixMonthsAgo.setUTCHours(0, 0, 0, 0);

    const [plans, restaurants, filteredPayments, trendPayments] = await Promise.all([
      prisma.subscriptionPlan.findMany({
        orderBy: { price: 'asc' },
        include: { _count: { select: { subscriptions: true } } },
      }),
      prisma.restaurant.findMany({
        orderBy: { createdAt: 'desc' },
        include: {
          subscriptions: {
            take: 1,
            orderBy: { createdAt: 'desc' },
            include: { plan: true },
          },
          subscriptionPayments: {
            take: 1,
            orderBy: { createdAt: 'desc' },
            include: { plan: true },
          },
        },
      }),
      prisma.subscriptionPayment.findMany({
        where: paymentWhere,
        take: query.limit ?? 50,
        orderBy: { createdAt: 'desc' },
        include: {
          restaurant: { select: { publicId: true, name: true, slug: true } },
          plan: { select: { code: true, name: true } },
        },
      }),
      prisma.subscriptionPayment.findMany({
        where: { createdAt: { gte: sixMonthsAgo } },
        orderBy: { createdAt: 'asc' },
        select: {
          amount: true,
          status: true,
          paidAt: true,
          createdAt: true,
        },
      }),
    ]);

    const now = new Date();
    const curMonthKey = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    const prevDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const prevMonthKey = `${prevDate.getUTCFullYear()}-${String(prevDate.getUTCMonth() + 1).padStart(2, '0')}`;

    const monthBuckets = new Map<
      string,
      { month: string; label: string; collectedInr: number; succeededCount: number; failedCount: number }
    >();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('en-IN', {
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      });
      monthBuckets.set(key, {
        month: key,
        label,
        collectedInr: 0,
        succeededCount: 0,
        failedCount: 0,
      });
    }

    let totalCollectedRevenueInr = 0;
    let currentMonthRevenueInr = 0;
    let previousMonthRevenueInr = 0;
    let failedPaymentsCount = 0;

    for (const row of trendPayments) {
      const refDate = row.paidAt ?? row.createdAt;
      const key = `${refDate.getUTCFullYear()}-${String(refDate.getUTCMonth() + 1).padStart(2, '0')}`;
      const bucket = monthBuckets.get(key);
      const amt = Number(row.amount ?? 0);

      if (row.status === SubscriptionChargeStatus.SUCCEEDED) {
        if (bucket) {
          bucket.collectedInr = Math.round((bucket.collectedInr + amt) * 100) / 100;
          bucket.succeededCount += 1;
        }
        if (key === curMonthKey) currentMonthRevenueInr += amt;
        if (key === prevMonthKey) previousMonthRevenueInr += amt;
      } else if (row.status === SubscriptionChargeStatus.FAILED) {
        if (bucket) bucket.failedCount += 1;
      }
    }

    const [succeededAgg, totalFailedCount] = await Promise.all([
      prisma.subscriptionPayment.aggregate({
        where: { status: SubscriptionChargeStatus.SUCCEEDED },
        _sum: { amount: true },
      }),
      prisma.subscriptionPayment.count({
        where: { status: SubscriptionChargeStatus.FAILED },
      }),
    ]);
    totalCollectedRevenueInr = Number(succeededAgg._sum.amount ?? 0);
    failedPaymentsCount = totalFailedCount;

    let mrrInr = 0;
    let activeSubscriptionsCount = 0;
    let pastDueCount = 0;
    let cancelledCount = 0;
    let cancelScheduledCount = 0;

    const subscriptions = restaurants.map((r) => {
      const sub = r.subscriptions[0] ?? null;
      const latestCharge = r.subscriptionPayments[0] ?? null;
      const plan = sub?.plan ?? plans[0];
      const pricing = plan
        ? computeAuthoritativePlanPriceInr(plan, sub, sub?.billingCycle ?? 'MONTHLY')
        : { amountInr: 0, monthlyRateInr: 0, annualRateInr: 0, hasCustomPricing: false };

      if (sub) {
        if (sub.status === SubscriptionStatus.ACTIVE || sub.status === SubscriptionStatus.TRIAL) {
          activeSubscriptionsCount += 1;
          mrrInr +=
            sub.billingCycle === 'ANNUAL'
              ? Math.round(pricing.annualRateInr / 12)
              : pricing.monthlyRateInr;
        } else if (sub.status === SubscriptionStatus.PAST_DUE) {
          pastDueCount += 1;
        } else if (sub.status === SubscriptionStatus.CANCELLED || sub.status === SubscriptionStatus.EXPIRED) {
          cancelledCount += 1;
        }
        if (sub.cancelAtPeriodEnd) {
          cancelScheduledCount += 1;
        }
      }

      return {
        restaurantId: r.publicId,
        restaurantName: r.name,
        slug: r.slug,
        logoUrl: r.logoUrl ?? null,
        restaurantStatus: r.accountStatus ?? r.status,
        planCode: sub?.plan?.code ?? 'PROFESSIONAL',
        planName: sub?.plan?.name ?? 'Professional',
        billingCycle: sub?.billingCycle ?? 'MONTHLY',
        effectiveMonthlyRateInr: pricing.monthlyRateInr,
        effectiveAnnualRateInr: pricing.annualRateInr,
        hasCustomPricing: pricing.hasCustomPricing,
        status: sub?.status ?? SubscriptionStatus.EXPIRED,
        paymentStatus: sub?.paymentStatus ?? 'PENDING',
        startsAt: sub?.startsAt ? sub.startsAt.toISOString() : null,
        endsAt: sub?.endsAt ? sub.endsAt.toISOString() : null,
        nextBillingAt: (sub?.nextBillingAt ?? sub?.endsAt)
          ? new Date((sub?.nextBillingAt ?? sub?.endsAt)!).toISOString()
          : null,
        autoRenew: sub?.autoRenew ?? true,
        cancelAtPeriodEnd: Boolean(sub?.cancelAtPeriodEnd),
        cancelledAt: sub?.cancelledAt ? sub.cancelledAt.toISOString() : null,
        paymentMethodLabel: sub?.paymentMethodLabel ?? latestCharge?.methodSummary ?? null,
        latestPayment: latestCharge
          ? serializeAdminSubscriptionPayment({
              ...latestCharge,
              restaurant: { publicId: r.publicId, name: r.name },
            })
          : null,
      };
    });

    return {
      metrics: {
        currentMonthRevenueInr: Math.round(currentMonthRevenueInr),
        previousMonthRevenueInr: Math.round(previousMonthRevenueInr),
        totalCollectedRevenueInr: Math.round(totalCollectedRevenueInr),
        mrrInr: Math.round(mrrInr),
        activeSubscriptionsCount,
        pastDueCount,
        failedPaymentsCount,
        cancelledCount,
        cancelScheduledCount,
      },
      monthlyRevenueTrend: Array.from(monthBuckets.values()),
      gateway: gatewayStatus,
      plans: plans.map((p) => serializeSuperAdminPlan(p)),
      subscriptions,
      recentPayments: filteredPayments.map((p) => serializeAdminSubscriptionPayment(p)),
    };
  }

  async getGatewayStatus(): Promise<PublicBillingGatewayStatus> {
    return getBillingGatewayAdapter().getPublicStatus();
  }

  async updateGatewayConfig(input: UpdateGatewayConfigInput, actorUserId: string) {
    const settings = await this.ensurePlatformSettings();
    const updateData: Prisma.PlatformSettingsUpdateInput = {
      updatedByUserId: actorUserId,
    };

    if (input.billingReceiverName !== undefined) {
      updateData.billingReceiverName = input.billingReceiverName;
    }
    if (input.billingSupportEmail !== undefined) {
      updateData.billingSupportEmail = input.billingSupportEmail;
    }
    if (input.billingGstin !== undefined) {
      updateData.billingGstin = input.billingGstin ? input.billingGstin.toUpperCase() : null;
    }
    if (input.allowRestaurantSelfCancel !== undefined) {
      updateData.allowRestaurantSelfCancel = input.allowRestaurantSelfCancel;
    }
    if (input.allowRestaurantOnlinePay !== undefined) {
      updateData.allowRestaurantOnlinePay = input.allowRestaurantOnlinePay;
    }

    if (input.clearCustomCredentials) {
      updateData.billingRazorpayKeyId = null;
      updateData.billingRazorpayKeySecretEnc = null;
      updateData.billingRazorpayWebhookSecretEnc = null;
      updateData.billingRazorpayVerifiedAt = null;
    } else {
      if (input.razorpayKeyId && input.razorpayKeySecret) {
        updateData.billingRazorpayKeyId = input.razorpayKeyId;
        updateData.billingRazorpayKeySecretEnc = encryptSecret(input.razorpayKeySecret);
        updateData.billingRazorpayVerifiedAt = null;
      }
      if (input.razorpayWebhookSecret) {
        updateData.billingRazorpayWebhookSecretEnc = encryptSecret(input.razorpayWebhookSecret);
      }
    }

    await prisma.platformSettings.upsert({
      where: { id: settings.id ?? 'default' },
      update: updateData,
      create: {
        id: 'default',
        defaultCurrencyCode: 'INR',
        defaultCurrencySymbol: '₹',
        defaultTaxRate: 5,
        billingReceiverName: input.billingReceiverName ?? 'ServeQR Platform Billing',
        billingSupportEmail: input.billingSupportEmail ?? 'billing@serveqr.io',
        billingGstin: input.billingGstin ? input.billingGstin.toUpperCase() : null,
        allowRestaurantSelfCancel: input.allowRestaurantSelfCancel ?? true,
        allowRestaurantOnlinePay: input.allowRestaurantOnlinePay ?? true,
        ...(input.razorpayKeyId && input.razorpayKeySecret
          ? {
              billingRazorpayKeyId: input.razorpayKeyId,
              billingRazorpayKeySecretEnc: encryptSecret(input.razorpayKeySecret),
            }
          : {}),
        ...(input.razorpayWebhookSecret
          ? {
              billingRazorpayWebhookSecretEnc: encryptSecret(input.razorpayWebhookSecret),
            }
          : {}),
        updatedByUserId: actorUserId,
      },
    });

    await recordAuditLog(prisma, {
      actorUserId,
      action: 'PLATFORM_BILLING_GATEWAY_UPDATED',
      entityType: 'PlatformSettings',
      entityId: 'default',
      metadata: {
        updatedCredentials: Boolean(input.razorpayKeyId),
        updatedWebhookSecret: Boolean(input.razorpayWebhookSecret),
        clearedCustomCredentials: Boolean(input.clearCustomCredentials),
        allowRestaurantOnlinePay: input.allowRestaurantOnlinePay,
        allowRestaurantSelfCancel: input.allowRestaurantSelfCancel,
      },
    });

    return getBillingGatewayAdapter().getPublicStatus();
  }

  async verifyGatewayConnection(actorUserId: string) {
    const status = await getBillingGatewayAdapter().verifyGatewayCredentials();
    await recordAuditLog(prisma, {
      actorUserId,
      action: 'PLATFORM_BILLING_GATEWAY_VERIFIED',
      entityType: 'PlatformSettings',
      entityId: 'default',
      metadata: {
        mode: status.mode,
        source: status.source,
        keyIdMasked: status.keyIdMasked,
      },
    });
    return status;
  }

  async recordManualPayment(input: RecordManualPaymentInput, actorUserId: string) {
    const restaurant = await this.resolveRestaurantInternal(input.restaurantId);
    const plan = await prisma.subscriptionPlan.findUnique({
      where: { code: input.planCode.toUpperCase() },
    });
    if (!plan) {
      throw new NotFoundError(`Subscription plan "${input.planCode}" not found`);
    }

    const latestSub = await prisma.restaurantSubscription.findFirst({
      where: { restaurantId: restaurant.id },
      orderBy: { createdAt: 'desc' },
    });

    const pricing = computeAuthoritativePlanPriceInr(plan, latestSub, input.billingCycle);
    const finalAmount =
      typeof input.amount === 'number' && Number.isFinite(input.amount)
        ? input.amount
        : pricing.amountInr;

    const now = new Date();
    const periodStart = now;
    const periodEnd = addCycleMonths(now, input.billingCycle);

    const created = await prisma.$transaction(async (tx) => {
      let targetSub = latestSub;
      if (input.status === 'SUCCEEDED' && targetSub) {
        targetSub = await tx.restaurantSubscription.update({
          where: { id: targetSub.id },
          data: {
            status: SubscriptionStatus.ACTIVE,
            paymentStatus: 'PAID',
            billingCycle: input.billingCycle,
            endsAt: periodEnd,
            nextBillingAt: periodEnd,
            cancelAtPeriodEnd: false,
            cancelledAt: null,
            providerReference: input.providerReference ?? 'Settled via Super Admin',
          },
        });
      } else if (input.status === 'FAILED' && targetSub) {
        targetSub = await tx.restaurantSubscription.update({
          where: { id: targetSub.id },
          data: { paymentStatus: 'OVERDUE' },
        });
      }

      const chargeStatus =
        input.status === 'FAILED'
          ? SubscriptionChargeStatus.FAILED
          : input.status === 'PENDING'
          ? SubscriptionChargeStatus.PENDING
          : SubscriptionChargeStatus.SUCCEEDED;

      const paymentRow = await recordSubscriptionLedgerTx(tx, {
        restaurantId: restaurant.id,
        publicId: restaurant.publicId,
        subscriptionId: targetSub?.id ?? null,
        planId: plan.id,
        amountInr: finalAmount,
        billingCycle: input.billingCycle,
        status: chargeStatus,
        paymentMethod: input.paymentMethod ?? 'MANUAL_SUPER_ADMIN',
        methodSummary:
          input.providerReference?.trim() ||
          (input.status === 'FAILED'
            ? input.failureReason || 'Payment marked failed by Super Admin'
            : 'Recorded by Super Admin'),
        failureReason: input.status === 'FAILED' ? input.failureReason ?? 'Payment failed' : null,
        periodStart,
        periodEnd,
        paidAt: chargeStatus === SubscriptionChargeStatus.SUCCEEDED ? now : null,
        failedAt: chargeStatus === SubscriptionChargeStatus.FAILED ? now : null,
        initiatedByUserId: actorUserId,
      });

      await recordAuditLog(tx, {
        actorUserId,
        restaurantId: restaurant.id,
        action: 'SUBSCRIPTION_MANUAL_PAYMENT_RECORDED',
        entityType: 'SubscriptionPayment',
        entityId: paymentRow?.id ?? null,
        metadata: {
          invoiceNumber: paymentRow?.invoiceNumber ?? null,
          amountInr: finalAmount,
          status: chargeStatus,
          billingCycle: input.billingCycle,
        },
      });

      return paymentRow;
    });

    invalidateGuestMenuCache(restaurant.id);
    realtimeEmitter.emitRestaurantUpdated(restaurant.id, {
      action: 'SUBSCRIPTION_PAYMENT_RECORDED',
      status: input.status,
    });

    return serializeAdminSubscriptionPayment({
      ...created,
      restaurant: { publicId: restaurant.publicId, name: restaurant.name },
      plan: { code: plan.code, name: plan.name },
    });
  }

  async suspendOrReactivateSubscription(
    restaurantIdentifier: string,
    input: SuspendReactivateSubscriptionInput,
    actorUserId: string
  ) {
    const restaurant = await this.resolveRestaurantInternal(restaurantIdentifier);
    const latestSub = await prisma.restaurantSubscription.findFirst({
      where: { restaurantId: restaurant.id },
      orderBy: { createdAt: 'desc' },
      include: { plan: true },
    });
    if (!latestSub) {
      throw new NotFoundError('No subscription found for this restaurant');
    }

    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      const nextStatus =
        input.action === 'SUSPEND' ? SubscriptionStatus.CANCELLED : SubscriptionStatus.ACTIVE;
      const nextEndsAt =
        input.action === 'REACTIVATE' && (!latestSub.endsAt || latestSub.endsAt <= now)
          ? addCycleMonths(now, latestSub.billingCycle)
          : latestSub.endsAt;

      const sub = await tx.restaurantSubscription.update({
        where: { id: latestSub.id },
        data: {
          status: nextStatus,
          ...(nextEndsAt ? { endsAt: nextEndsAt, nextBillingAt: nextEndsAt } : {}),
          ...(input.action === 'SUSPEND'
            ? {
                autoRenew: false,
                cancelledAt: now,
                cancellationReason: input.reason?.trim() || 'Suspended by Super Admin',
              }
            : {
                autoRenew: true,
                cancelAtPeriodEnd: false,
                cancelledAt: null,
                cancellationReason: null,
              }),
        },
        include: { plan: true },
      });

      await recordAuditLog(tx, {
        actorUserId,
        restaurantId: restaurant.id,
        action:
          input.action === 'SUSPEND'
            ? 'SUBSCRIPTION_SUSPENDED_BY_ADMIN'
            : 'SUBSCRIPTION_REACTIVATED_BY_ADMIN',
        entityType: 'RestaurantSubscription',
        entityId: sub.id,
        metadata: {
          planCode: sub.plan?.code ?? null,
          reason: input.reason?.trim() || null,
          status: sub.status,
        },
      });

      return sub;
    });

    invalidateGuestMenuCache(restaurant.id);
    realtimeEmitter.emitRestaurantUpdated(restaurant.id, {
      action: input.action === 'SUSPEND' ? 'SUBSCRIPTION_SUSPENDED' : 'SUBSCRIPTION_REACTIVATED',
      status: updated.status,
    });

    return {
      restaurantId: restaurant.publicId,
      status: updated.status,
      endsAt: updated.endsAt ? updated.endsAt.toISOString() : null,
      nextBillingAt: (updated.nextBillingAt ?? updated.endsAt)?.toISOString() ?? null,
      cancelAtPeriodEnd: updated.cancelAtPeriodEnd,
    };
  }

  // =========================================================================
  // RESTAURANT ADMIN ROLE ENDPOINTS (Payment Sender + Subscription User)
  // =========================================================================

  async getTenantBillingSummary(restaurantId: string) {
    const [restaurant, plans, gatewayStatus] = await Promise.all([
      prisma.restaurant.findUnique({
        where: { id: restaurantId },
        include: {
          branches: { take: 1, orderBy: { createdAt: 'asc' } },
          subscriptions: {
            take: 10,
            orderBy: { createdAt: 'desc' },
            include: { plan: true },
          },
          subscriptionPayments: {
            take: 30,
            orderBy: { createdAt: 'desc' },
            include: { plan: true },
          },
        },
      }),
      prisma.subscriptionPlan.findMany({
        where: { status: 'ACTIVE' },
        orderBy: { price: 'asc' },
      }),
      getBillingGatewayAdapter().getPublicStatus(),
    ]);

    if (!restaurant) {
      throw new NotFoundError('Restaurant not found');
    }

    const currentSub = restaurant.subscriptions[0] ?? null;
    const plan = currentSub?.plan ?? plans[0] ?? null;
    const cycle = (currentSub?.billingCycle ?? 'MONTHLY').toUpperCase();
    const pricing = plan
      ? computeAuthoritativePlanPriceInr(plan, currentSub, cycle)
      : { amountInr: 0, monthlyRateInr: 0, annualRateInr: 0, hasCustomPricing: false };

    const latestFailedPayment =
      restaurant.subscriptionPayments.find((p) => p.status === SubscriptionChargeStatus.FAILED) ?? null;

    return {
      restaurantId: restaurant.publicId,
      restaurantName: restaurant.name,
      currentSubscription: currentSub
        ? {
            planCode: plan?.code ?? 'PROFESSIONAL',
            planName: plan?.name ?? 'Professional',
            status: currentSub.status,
            billingCycle: cycle,
            paymentStatus: currentSub.paymentStatus,
            monthlyRateInr: pricing.monthlyRateInr,
            annualRateInr: pricing.annualRateInr,
            effectiveAmountInr: pricing.amountInr,
            hasCustomPricing: pricing.hasCustomPricing,
            startsAt: currentSub.startsAt.toISOString(),
            endsAt: currentSub.endsAt ? currentSub.endsAt.toISOString() : null,
            nextBillingAt: (currentSub.nextBillingAt ?? currentSub.endsAt)?.toISOString() ?? null,
            autoRenew: currentSub.autoRenew,
            cancelAtPeriodEnd: currentSub.cancelAtPeriodEnd,
            cancelledAt: currentSub.cancelledAt ? currentSub.cancelledAt.toISOString() : null,
            cancellationReason: currentSub.cancellationReason ?? null,
            paymentMethodLabel: currentSub.paymentMethodLabel ?? null,
            featureConfig: plan?.featureConfig ?? null,
          }
        : null,
      nextPayment: {
        amountInr: pricing.amountInr,
        monthlyRateInr: pricing.monthlyRateInr,
        annualRateInr: pricing.annualRateInr,
        currency: 'INR',
        billingCycle: cycle,
        dueDate: (currentSub?.nextBillingAt ?? currentSub?.endsAt)?.toISOString() ?? null,
        canPayOnline:
          gatewayStatus.configured &&
          gatewayStatus.allowRestaurantOnlinePay &&
          pricing.amountInr >= 1 &&
          restaurant.accountStatus !== 'SUSPENDED',
        latestFailedInvoice: latestFailedPayment
          ? serializeTenantSubscriptionPayment(latestFailedPayment)
          : null,
      },
      gateway: {
        onlinePaymentAvailable: gatewayStatus.configured && gatewayStatus.allowRestaurantOnlinePay,
        allowSelfCancel: gatewayStatus.allowRestaurantSelfCancel,
        mode: gatewayStatus.mode,
        receiverName: gatewayStatus.receiverName,
        supportEmail: gatewayStatus.supportEmail,
        gstin: gatewayStatus.gstin,
      },
      availablePlans: plans.map((p) => serializeSuperAdminPlan(p)),
      paymentHistory: restaurant.subscriptionPayments.map((p) =>
        serializeTenantSubscriptionPayment(p)
      ),
    };
  }

  async createSubscriptionCheckoutOrder(
    restaurantId: string,
    input: CreateSubscriptionCheckoutInput,
    actorUserId: string
  ) {
    const gateway = getBillingGatewayAdapter();
    const gatewayStatus = await gateway.getPublicStatus();

    if (!gatewayStatus.allowRestaurantOnlinePay) {
      throw new ForbiddenError(
        'Self-service online subscription payments are disabled by platform policy. Please contact ServeQR billing support.'
      );
    }
    if (!gatewayStatus.configured) {
      throw new BadRequestError(
        'Platform billing receiver is not yet configured. Please contact ServeQR Super Admin.'
      );
    }

    const restaurant = await prisma.restaurant.findUnique({
      where: { id: restaurantId },
      include: {
        subscriptions: {
          take: 1,
          orderBy: { createdAt: 'desc' },
          include: { plan: true },
        },
        memberships: {
          where: { role: RestaurantRole.OWNER, status: 'ACTIVE' },
          take: 1,
          include: { user: { select: { email: true, displayName: true } } },
        },
      },
    });
    if (!restaurant) {
      throw new NotFoundError('Restaurant not found');
    }
    if (restaurant.accountStatus === 'SUSPENDED') {
      throw new ForbiddenError(
        'This restaurant workspace is suspended by Super Admin. Please contact support to restore access.'
      );
    }

    const currentSub = restaurant.subscriptions[0] ?? null;
    const requestedPlanCode = input.planCode?.trim().toUpperCase();
    const plan = requestedPlanCode
      ? await prisma.subscriptionPlan.findUnique({ where: { code: requestedPlanCode } })
      : currentSub?.plan ??
        (await prisma.subscriptionPlan.findFirst({
          where: { status: 'ACTIVE' },
          orderBy: { price: 'asc' },
        }));

    if (!plan) {
      throw new NotFoundError('Subscription plan not found');
    }

    const billingCycle = (
      input.billingCycle ??
      currentSub?.billingCycle ??
      'MONTHLY'
    ).toUpperCase();

    // Server computes authoritative charge strictly from assigned custom rate or plan rate
    const pricing = computeAuthoritativePlanPriceInr(
      plan,
      currentSub && currentSub.planId === plan.id ? currentSub : null,
      billingCycle
    );
    const amountPaise = new Decimal(pricing.amountInr)
      .times(100)
      .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
      .toNumber();

    if (amountPaise < 100) {
      throw new BadRequestError('Subscription payment amount must be at least ₹1.00');
    }

    const idempotencyKey =
      input.idempotencyKey?.trim() || `sub_chk_${crypto.randomUUID()}`;

    if (input.idempotencyKey) {
      const existingByKey = await prisma.subscriptionPayment.findFirst({
        where: {
          restaurantId: restaurant.id,
          idempotencyKey,
        },
      });
      if (
        existingByKey &&
        existingByKey.providerOrderRef &&
        (existingByKey.status === SubscriptionChargeStatus.PENDING ||
          existingByKey.status === SubscriptionChargeStatus.INITIATED)
      ) {
        const ownerUser = restaurant.memberships[0]?.user;
        return {
          invoiceNumber: existingByKey.invoiceNumber,
          providerOrderId: existingByKey.providerOrderRef,
          amountInr: Number(existingByKey.amount),
          amountPaise,
          currency: existingByKey.currency,
          receiverName: gatewayStatus.receiverName,
          planName: plan.name,
          planCode: plan.code,
          billingCycle,
          keyId: await gateway.getPublicKeyId(),
          prefill: {
            name: ownerUser?.displayName || restaurant.name,
            email: ownerUser?.email || restaurant.contactEmail || '',
            contact: restaurant.ownerPhone || restaurant.contactPhone || '',
          },
        };
      }
    }

    const now = new Date();
    const startBase =
      currentSub && currentSub.status === SubscriptionStatus.ACTIVE && currentSub.endsAt && currentSub.endsAt > now
        ? currentSub.endsAt
        : now;
    const periodStart = now;
    const periodEnd = addCycleMonths(startBase, billingCycle);

    const pendingRecord = await prisma.$transaction(async (tx) => {
      return recordSubscriptionLedgerTx(tx, {
        restaurantId: restaurant.id,
        publicId: restaurant.publicId,
        subscriptionId: currentSub?.id ?? null,
        planId: plan.id,
        amountInr: pricing.amountInr,
        billingCycle,
        status: SubscriptionChargeStatus.PENDING,
        paymentMethod: 'RAZORPAY_CHECKOUT',
        methodSummary: 'Checkout Initiated',
        periodStart,
        periodEnd,
        initiatedByUserId: actorUserId,
        idempotencyKey,
        metadata: {
          planCode: plan.code,
          billingCycle,
          receiverName: gatewayStatus.receiverName,
        },
      });
    });

    if (!pendingRecord) {
      throw new BadRequestError('Unable to create subscription invoice record.');
    }

    let orderResult;
    try {
      orderResult = await gateway.createOrder({
        amountPaise,
        currency: 'INR',
        receipt: pendingRecord.invoiceNumber,
        notes: {
          purpose: 'SAAS_SUBSCRIPTION',
          invoiceNumber: pendingRecord.invoiceNumber,
          restaurantPublicId: restaurant.publicId,
          planCode: plan.code,
          billingCycle,
        },
      });
    } catch (err) {
      await prisma.subscriptionPayment.update({
        where: { id: pendingRecord.id },
        data: {
          status: SubscriptionChargeStatus.FAILED,
          failedAt: new Date(),
          failureReason:
            err instanceof Error ? err.message : 'Unable to create Razorpay checkout order.',
        },
      });
      throw err;
    }

    await prisma.subscriptionPayment.update({
      where: { id: pendingRecord.id },
      data: { providerOrderRef: orderResult.providerOrderId },
    });

    const ownerUser = restaurant.memberships[0]?.user;

    return {
      invoiceNumber: pendingRecord.invoiceNumber,
      providerOrderId: orderResult.providerOrderId,
      keyId: orderResult.keyId,
      amountInr: pricing.amountInr,
      amountPaise: orderResult.amountPaise,
      currency: orderResult.currency,
      receiverName: gatewayStatus.receiverName,
      planName: plan.name,
      planCode: plan.code,
      billingCycle,
      prefill: {
        name: ownerUser?.displayName || restaurant.name,
        email: ownerUser?.email || restaurant.contactEmail || '',
        contact: restaurant.ownerPhone || restaurant.contactPhone || '',
      },
    };
  }

  async verifySubscriptionCheckoutPayment(
    restaurantId: string,
    input: VerifySubscriptionCheckoutInput,
    actorUserId: string
  ) {
    const payment = await prisma.subscriptionPayment.findFirst({
      where: {
        restaurantId,
        providerOrderRef: input.razorpayOrderId,
      },
      include: { plan: true },
    });

    if (!payment) {
      throw new NotFoundError('No matching subscription checkout session found');
    }

    if (payment.status === SubscriptionChargeStatus.REFUNDED) {
      throw new ConflictError('This subscription payment has already been refunded');
    }

    if (payment.status === SubscriptionChargeStatus.SUCCEEDED) {
      const sub = payment.subscriptionId
        ? await prisma.restaurantSubscription.findUnique({
            where: { id: payment.subscriptionId },
            include: { plan: true },
          })
        : null;
      return {
        verified: true,
        idempotentReplay: true,
        payment: serializeTenantSubscriptionPayment(payment),
        subscription: sub
          ? {
              status: sub.status,
              endsAt: sub.endsAt?.toISOString() ?? null,
              nextBillingAt: (sub.nextBillingAt ?? sub.endsAt)?.toISOString() ?? null,
              paymentMethodLabel: sub.paymentMethodLabel ?? null,
            }
          : null,
      };
    }

    const gateway = getBillingGatewayAdapter();
    const signatureValid = await gateway.verifyCheckoutSignature({
      providerOrderId: input.razorpayOrderId,
      providerPaymentId: input.razorpayPaymentId,
      signature: input.razorpaySignature,
    });

    if (!signatureValid) {
      logger.warn(
        {
          restaurantId,
          invoiceNumber: payment.invoiceNumber,
          providerOrderRef: input.razorpayOrderId,
        },
        'Rejected subscription payment verification due to invalid cryptographic signature'
      );
      throw new BadRequestError('Payment signature verification failed');
    }

    const methodDetails = await gateway.fetchPaymentMethodDetails(input.razorpayPaymentId);

    const verifiedResult = await prisma.$transaction(async (tx) => {
      return this.applyVerifiedPaymentTx(tx, payment, {
        providerPaymentId: input.razorpayPaymentId,
        methodSummary: methodDetails,
        actorUserId,
        source: 'CHECKOUT_VERIFY',
      });
    });

    invalidateGuestMenuCache(restaurantId);
    realtimeEmitter.emitRestaurantUpdated(restaurantId, {
      action: 'SUBSCRIPTION_PAYMENT_VERIFIED',
      status: verifiedResult.subscription?.status ?? SubscriptionStatus.ACTIVE,
    });

    return {
      verified: true,
      idempotentReplay: verifiedResult.idempotentReplay,
      payment: serializeTenantSubscriptionPayment(verifiedResult.payment),
      subscription: verifiedResult.subscription
        ? {
            status: verifiedResult.subscription.status,
            endsAt: verifiedResult.subscription.endsAt?.toISOString() ?? null,
            nextBillingAt:
              (
                verifiedResult.subscription.nextBillingAt ??
                verifiedResult.subscription.endsAt
              )?.toISOString() ?? null,
            paymentMethodLabel: verifiedResult.subscription.paymentMethodLabel ?? null,
          }
        : null,
    };
  }

  async recordCheckoutFailure(
    restaurantId: string,
    input: RecordSubscriptionFailureInput,
    actorUserId: string
  ) {
    const payment = input.razorpayOrderId
      ? await prisma.subscriptionPayment.findFirst({
          where: { restaurantId, providerOrderRef: input.razorpayOrderId },
          include: { plan: true },
        })
      : await prisma.subscriptionPayment.findFirst({
          where: {
            restaurantId,
            status: { in: [SubscriptionChargeStatus.PENDING, SubscriptionChargeStatus.INITIATED] },
          },
          orderBy: { createdAt: 'desc' },
          include: { plan: true },
        });

    if (!payment) {
      throw new NotFoundError('No pending subscription payment attempt found');
    }
    if (payment.status === SubscriptionChargeStatus.SUCCEEDED) {
      return serializeTenantSubscriptionPayment(payment);
    }

    const now = new Date();
    const reasonText = input.failureReason?.trim() || 'Checkout payment was cancelled or declined';

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.subscriptionPayment.update({
        where: { id: payment.id },
        data: {
          status: SubscriptionChargeStatus.FAILED,
          failedAt: now,
          failureCode: input.failureCode ?? null,
          failureReason: reasonText,
          methodSummary: `Failed: ${reasonText.slice(0, 80)}`,
        },
        include: { plan: true },
      });

      if (payment.subscriptionId) {
        const sub = await tx.restaurantSubscription.findUnique({
          where: { id: payment.subscriptionId },
        });
        if (sub && (!sub.endsAt || sub.endsAt <= now || sub.paymentStatus === 'PENDING')) {
          await tx.restaurantSubscription.update({
            where: { id: sub.id },
            data: { paymentStatus: 'OVERDUE' },
          });
        }
      }

      await recordAuditLog(tx, {
        actorUserId,
        restaurantId,
        action: 'SUBSCRIPTION_PAYMENT_FAILED',
        entityType: 'SubscriptionPayment',
        entityId: payment.id,
        metadata: {
          invoiceNumber: payment.invoiceNumber,
          failureCode: input.failureCode ?? null,
          failureReason: reasonText,
        },
      });

      return row;
    });

    return serializeTenantSubscriptionPayment(updated);
  }

  async cancelOrResumeSubscription(
    restaurantId: string,
    input: CancelRestaurantSubscriptionInput,
    actorUserId: string
  ) {
    const settings = await this.ensurePlatformSettings();
    if (
      input.action === 'CANCEL_AT_PERIOD_END' &&
      settings.allowRestaurantSelfCancel === false
    ) {
      throw new ForbiddenError(
        'Self-service subscription cancellation is disabled. Please contact ServeQR Super Admin.'
      );
    }

    const latestSub = await prisma.restaurantSubscription.findFirst({
      where: { restaurantId },
      orderBy: { createdAt: 'desc' },
      include: { plan: true },
    });
    if (!latestSub) {
      throw new NotFoundError('No active subscription found for this restaurant');
    }

    const now = new Date();
    const isCancel = input.action === 'CANCEL_AT_PERIOD_END';
    const updated = await prisma.$transaction(async (tx) => {
      const sub = await tx.restaurantSubscription.update({
        where: { id: latestSub.id },
        data: {
          cancelAtPeriodEnd: isCancel,
          autoRenew: !isCancel,
          cancelledAt: isCancel ? now : null,
          cancellationReason: isCancel
            ? input.reason?.trim() || 'Cancelled by restaurant administrator'
            : null,
        },
        include: { plan: true },
      });

      await recordAuditLog(tx, {
        actorUserId,
        restaurantId,
        action: isCancel
          ? 'SUBSCRIPTION_CANCEL_SCHEDULED'
          : 'SUBSCRIPTION_AUTORENEW_RESUMED',
        entityType: 'RestaurantSubscription',
        entityId: sub.id,
        metadata: {
          planCode: sub.plan?.code ?? null,
          reason: sub.cancellationReason,
          endsAt: sub.endsAt?.toISOString() ?? null,
        },
      });

      return sub;
    });

    return {
      planCode: updated.plan?.code ?? 'PROFESSIONAL',
      status: updated.status,
      autoRenew: updated.autoRenew,
      cancelAtPeriodEnd: updated.cancelAtPeriodEnd,
      cancelledAt: updated.cancelledAt?.toISOString() ?? null,
      endsAt: updated.endsAt?.toISOString() ?? null,
      nextBillingAt: (updated.nextBillingAt ?? updated.endsAt)?.toISOString() ?? null,
    };
  }

  // =========================================================================
  // SHARED ROLE-SCOPED INVOICE & WEBHOOK HANDLERS
  // =========================================================================

  async getInvoiceByNumber(
    invoiceNumber: string,
    scope: { platformRole: PlatformRole; tenantRestaurantId?: string }
  ) {
    const payment = await prisma.subscriptionPayment.findUnique({
      where: { invoiceNumber: invoiceNumber.trim() },
      include: {
        restaurant: {
          include: {
            branches: { take: 1, orderBy: { createdAt: 'asc' } },
            memberships: {
              where: { role: RestaurantRole.OWNER, status: 'ACTIVE' },
              take: 1,
              include: { user: { select: { email: true, displayName: true } } },
            },
          },
        },
        plan: true,
      },
    });

    if (!payment) {
      throw new NotFoundError('Subscription invoice not found');
    }

    if (scope.platformRole !== PlatformRole.SUPER_ADMIN) {
      if (!scope.tenantRestaurantId || payment.restaurantId !== scope.tenantRestaurantId) {
        throw new ForbiddenError('You do not have access to this subscription invoice');
      }
    }

    const gatewayStatus = await getBillingGatewayAdapter().getPublicStatus();
    const branch = payment.restaurant.branches[0];
    const owner = payment.restaurant.memberships[0]?.user;
    const cycleLabel = payment.billingCycle === 'ANNUAL' ? 'Annual' : 'Monthly';

    return {
      invoiceNumber: payment.invoiceNumber,
      status: payment.status,
      currency: payment.currency,
      amountInr: Number(payment.amount),
      billingCycle: cycleLabel,
      issuedAt: payment.createdAt.toISOString(),
      paidAt: payment.paidAt ? payment.paidAt.toISOString() : null,
      failedAt: payment.failedAt ? payment.failedAt.toISOString() : null,
      periodStart: payment.periodStart ? payment.periodStart.toISOString() : null,
      periodEnd: payment.periodEnd ? payment.periodEnd.toISOString() : null,
      paymentMethod: payment.paymentMethod ?? 'RAZORPAY_CHECKOUT',
      methodSummary: payment.methodSummary ?? null,
      providerOrderRef: payment.providerOrderRef ?? null,
      providerPaymentRef: payment.providerPaymentRef ?? null,
      failureReason: payment.failureReason ?? null,
      seller: {
        name: gatewayStatus.receiverName,
        email: gatewayStatus.supportEmail,
        gstin: gatewayStatus.gstin,
      },
      buyer: {
        restaurantId: payment.restaurant.publicId,
        restaurantName: payment.restaurant.name,
        ownerName: owner?.displayName ?? 'Restaurant Owner',
        email: owner?.email ?? payment.restaurant.contactEmail ?? '',
        phone: payment.restaurant.ownerPhone ?? payment.restaurant.contactPhone ?? '',
        address: [branch?.addressLine1, branch?.city, branch?.state, branch?.pincode]
          .filter(Boolean)
          .join(', '),
      },
      lineItems: [
        {
          description: `ServeQR ${payment.plan.name} Subscription (${cycleLabel} Plan)`,
          planCode: payment.plan.code,
          periodStart: payment.periodStart ? payment.periodStart.toISOString().slice(0, 10) : null,
          periodEnd: payment.periodEnd ? payment.periodEnd.toISOString().slice(0, 10) : null,
          amountInr: Number(payment.amount),
        },
      ],
    };
  }

  async processSubscriptionWebhook(
    rawBody: Buffer,
    signatureHeader: string,
    eventIdHeader?: string
  ) {
    const gateway = getBillingGatewayAdapter();
    const signatureValid = await gateway.verifyWebhookSignature(rawBody, signatureHeader);
    if (!signatureValid) {
      throw new ForbiddenError('Invalid Razorpay subscription webhook signature');
    }

    let parsed: any;
    try {
      parsed = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw new BadRequestError('Malformed JSON webhook payload');
    }

    const eventType = String(parsed?.event ?? '');
    const paymentEntity = parsed?.payload?.payment?.entity;
    const providerOrderId: string | undefined = paymentEntity?.order_id;
    const providerPaymentId: string | undefined = paymentEntity?.id;
    const providerEventId =
      eventIdHeader?.trim() ||
      `sub_evt_${crypto
        .createHash('sha256')
        .update(`${eventType}:${providerOrderId ?? ''}:${providerPaymentId ?? ''}:${paymentEntity?.status ?? ''}`)
        .digest('hex')}`;

    const result = await prisma.$transaction(async (tx) => {
      const existingEvent = await tx.subscriptionWebhookEvent.findUnique({
        where: { providerEventId },
      });
      if (existingEvent?.processedAt) {
        return { duplicate: true, eventType, providerEventId, restaurantId: null as string | null };
      }

      const payment = providerOrderId
        ? await tx.subscriptionPayment.findFirst({
            where: { providerOrderRef: providerOrderId },
            include: { plan: true },
          })
        : null;

      const eventRecord = existingEvent
        ? existingEvent
        : await tx.subscriptionWebhookEvent.create({
            data: {
              subscriptionPaymentId: payment?.id ?? null,
              providerEventId,
              eventType,
              signatureVerified: true,
              payloadReference: {
                eventType,
                providerOrderId: providerOrderId ?? null,
                providerPaymentId: providerPaymentId ?? null,
                amountPaise: paymentEntity?.amount ?? null,
                status: paymentEntity?.status ?? null,
              },
            },
          });

      let affectedRestaurantId: string | null = null;
      if (payment) {
        affectedRestaurantId = payment.restaurantId;
        if (
          (eventType === 'payment.captured' || eventType === 'order.paid') &&
          providerPaymentId
        ) {
          const expectedPaise = new Decimal(payment.amount).times(100).toDecimalPlaces(0).toNumber();
          const capturedPaise = Number(paymentEntity?.amount ?? 0);
          const currency = String(paymentEntity?.currency ?? '').toUpperCase();
          if (currency === 'INR' && capturedPaise >= expectedPaise) {
            const methodLabel =
              paymentEntity?.method === 'upi'
                ? `UPI${paymentEntity?.vpa ? ` · ${paymentEntity.vpa}` : ''}`
                : paymentEntity?.method === 'card'
                ? `Card${paymentEntity?.card?.last4 ? ` •••• ${paymentEntity.card.last4}` : ''}`
                : 'Razorpay Checkout';

            await this.applyVerifiedPaymentTx(tx, payment, {
              providerPaymentId,
              methodSummary: {
                paymentMethod: String(paymentEntity?.method ?? 'RAZORPAY_CHECKOUT').toUpperCase(),
                methodSummary: methodLabel,
              },
              source: 'WEBHOOK',
            });
          }
        } else if (eventType === 'payment.failed') {
          if (payment.status !== SubscriptionChargeStatus.SUCCEEDED) {
            await tx.subscriptionPayment.update({
              where: { id: payment.id },
              data: {
                status: SubscriptionChargeStatus.FAILED,
                failedAt: new Date(),
                failureCode: paymentEntity?.error_code ?? null,
                failureReason:
                  paymentEntity?.error_description ?? 'Payment declined via Razorpay webhook',
              },
            });
          }
        }
      }

      await tx.subscriptionWebhookEvent.update({
        where: { id: eventRecord.id },
        data: { processedAt: new Date() },
      });

      return {
        duplicate: false,
        eventType,
        providerEventId,
        restaurantId: affectedRestaurantId,
      };
    });

    if (result.restaurantId) {
      invalidateGuestMenuCache(result.restaurantId);
      realtimeEmitter.emitRestaurantUpdated(result.restaurantId, {
        action: 'SUBSCRIPTION_WEBHOOK_PROCESSED',
        eventType: result.eventType,
      });
    }

    return result;
  }
}

export const billingService = new BillingService();
