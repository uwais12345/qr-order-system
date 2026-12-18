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
import { subscriptionLifecycleService } from '../subscription-lifecycle/lifecycle.service.js';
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
  VerifySubscriptionMandateInput,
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
    providerInvoiceRef?: string | null;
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
      providerInvoiceRef: input.providerInvoiceRef ?? null,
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
      billingReceiverName: 'Buffet QR Platform Billing',
      billingSupportEmail: 'billing@serveqr.io',
      billingGstin: null,
      allowRestaurantSelfCancel: true,
      allowRestaurantOnlinePay: true,
    };
  }

  /**
   * Resolves the plan a restaurant may self-purchase. Only ACTIVE catalogue plans are payable;
   * internal plans (e.g. FREE_TRIAL) are rejected, and a restaurant currently on an internal
   * plan defaults to the cheapest ACTIVE plan when no plan code is supplied.
   */
  private async resolveSelfServicePlan(
    requestedPlanCode: string | undefined,
    currentPlan: ({ status?: string } & Record<string, any>) | null
  ) {
    if (requestedPlanCode) {
      const requested = await prisma.subscriptionPlan.findUnique({ where: { code: requestedPlanCode } });
      if (requested && (requested.status ?? 'ACTIVE') !== 'ACTIVE') {
        throw new BadRequestError('This plan is not available for self-service purchase.');
      }
      return requested;
    }
    if (currentPlan && (currentPlan.status ?? 'ACTIVE') === 'ACTIVE') {
      return currentPlan as Awaited<ReturnType<typeof prisma.subscriptionPlan.findFirst>>;
    }
    return prisma.subscriptionPlan.findFirst({
      where: { status: 'ACTIVE' },
      orderBy: { price: 'asc' },
    });
  }

  private async applyVerifiedPaymentTx(
    tx: any,
    payment: any,
    options: {
      providerPaymentId: string;
      methodSummary?: { paymentMethod: string; methodSummary: string } | null;
      actorUserId?: string | null;
      source: 'CHECKOUT_VERIFY' | 'WEBHOOK';
      recurringMeta?: {
        providerSubscriptionId?: string | null;
        mandateStatus?: string | null;
        shortUrl?: string | null;
        endsAtOverride?: Date | null;
      };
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
    const periodEnd = options.recurringMeta?.endsAtOverride
      ? options.recurringMeta.endsAtOverride
      : payment.periodEnd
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
          ...(options.recurringMeta?.providerSubscriptionId
            ? { providerSubscriptionId: options.recurringMeta.providerSubscriptionId }
            : {}),
          ...(options.recurringMeta?.mandateStatus
            ? { mandateStatus: options.recurringMeta.mandateStatus }
            : {}),
          ...(options.recurringMeta?.shortUrl !== undefined
            ? { shortUrl: options.recurringMeta.shortUrl }
            : {}),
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
          data: {
            status: SubscriptionStatus.CANCELLED,
            ...(options.recurringMeta?.providerSubscriptionId
              ? { providerSubscriptionId: null }
              : {}),
          },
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
          providerSubscriptionId: options.recurringMeta?.providerSubscriptionId ?? null,
          mandateStatus: options.recurringMeta?.mandateStatus ?? null,
          shortUrl: options.recurringMeta?.shortUrl ?? null,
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
        providerSubscriptionId: sub?.providerSubscriptionId ?? null,
        mandateStatus: sub?.mandateStatus ?? null,
        shortUrl: sub?.shortUrl ?? null,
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
        billingReceiverName: input.billingReceiverName ?? 'Buffet QR Platform Billing',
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
            id: currentSub.id,
            planCode: plan?.code ?? 'PROFESSIONAL',
            planName: plan?.name ?? 'Professional',
            status: currentSub.status,
            billingCycle: cycle,
            paymentStatus: currentSub.paymentStatus,
            providerSubscriptionId: currentSub.providerSubscriptionId ?? null,
            mandateStatus: currentSub.mandateStatus ?? null,
            shortUrl: currentSub.shortUrl ?? null,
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
        'Self-service online subscription payments are disabled by platform policy. Please contact Buffet QR billing support.'
      );
    }
    if (!gatewayStatus.configured) {
      throw new BadRequestError(
        'Platform billing receiver is not yet configured. Please contact Buffet QR Super Admin.'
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
    const plan = await this.resolveSelfServicePlan(requestedPlanCode, currentSub?.plan ?? null);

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
    if (!verifiedResult.idempotentReplay) {
      subscriptionLifecycleService.notifyPaymentVerified(restaurantId);
    }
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

  async createRecurringSubscription(
    restaurantId: string,
    input: CreateSubscriptionCheckoutInput,
    actorUserId: string
  ) {
    const gateway = getBillingGatewayAdapter();
    const gatewayStatus = await gateway.getPublicStatus();

    if (!gatewayStatus.allowRestaurantOnlinePay) {
      throw new ForbiddenError(
        'Self-service online subscription payments are disabled by platform policy. Please contact Buffet QR billing support.'
      );
    }
    if (!gatewayStatus.configured) {
      throw new BadRequestError(
        'Platform billing receiver is not yet configured. Please contact Buffet QR Super Admin.'
      );
    }
    if (!gateway.createPlan || !gateway.createSubscription) {
      throw new BadRequestError('Recurring Razorpay subscriptions are not supported by the active billing gateway.');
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
    const plan = await this.resolveSelfServicePlan(requestedPlanCode, currentSub?.plan ?? null);

    if (!plan) {
      throw new NotFoundError('Subscription plan not found');
    }

    const billingCycle = (
      input.billingCycle ??
      currentSub?.billingCycle ??
      'MONTHLY'
    ).toUpperCase();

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

    if (
      currentSub &&
      currentSub.providerSubscriptionId &&
      currentSub.mandateStatus === 'ACTIVE' &&
      currentSub.status === SubscriptionStatus.ACTIVE &&
      currentSub.planId === plan.id &&
      currentSub.billingCycle.toUpperCase() === billingCycle &&
      !currentSub.cancelAtPeriodEnd
    ) {
      throw new ConflictError(
        'Auto-pay recurring subscription is already active for this plan and billing cycle.'
      );
    }

    const idempotencyKey =
      input.idempotencyKey?.trim() || `sub_rec_${crypto.randomUUID()}`;

    if (input.idempotencyKey) {
      const existingByKey = await prisma.subscriptionPayment.findFirst({
        where: {
          restaurantId: restaurant.id,
          idempotencyKey,
        },
      });
      const existingMeta = existingByKey?.metadata as Record<string, any> | null;
      const existingSubId =
        typeof existingMeta?.providerSubscriptionId === 'string'
          ? existingMeta.providerSubscriptionId
          : currentSub?.providerSubscriptionId;
      if (
        existingByKey &&
        existingSubId &&
        (existingByKey.status === SubscriptionChargeStatus.PENDING ||
          existingByKey.status === SubscriptionChargeStatus.INITIATED)
      ) {
        const ownerUser = restaurant.memberships[0]?.user;
        return {
          invoiceNumber: existingByKey.invoiceNumber,
          subscriptionRecordId: existingByKey.subscriptionId ?? currentSub?.id ?? null,
          providerSubscriptionId: existingSubId,
          providerPlanId:
            typeof existingMeta?.providerPlanId === 'string'
              ? existingMeta.providerPlanId
              : null,
          shortUrl:
            typeof existingMeta?.shortUrl === 'string'
              ? existingMeta.shortUrl
              : currentSub?.shortUrl ?? null,
          status: 'created',
          keyId: await gateway.getPublicKeyId(),
          amountInr: Number(existingByKey.amount),
          amountPaise,
          currency: existingByKey.currency,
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
    }

    // Ensure Razorpay Plan exists for catalog pricing or create custom plan for custom pricing
    let providerPlanId = !pricing.hasCustomPricing
      ? billingCycle === 'ANNUAL'
        ? plan.providerAnnualPlanId
        : plan.providerMonthlyPlanId
      : null;

    if (!providerPlanId) {
      const createdPlan = await gateway.createPlan({
        name: pricing.hasCustomPricing
          ? `${plan.name} (${restaurant.publicId} ${billingCycle})`
          : `${plan.name} (${billingCycle})`,
        description: `Buffet QR ${plan.name} ${billingCycle.toLowerCase()} SaaS plan`,
        amountPaise,
        currency: 'INR',
        period: billingCycle === 'ANNUAL' ? 'yearly' : 'monthly',
        interval: 1,
        notes: {
          planCode: plan.code,
          billingCycle,
          ...(pricing.hasCustomPricing ? { restaurantPublicId: restaurant.publicId } : {}),
        },
      });
      providerPlanId = createdPlan.providerPlanId;

      if (!pricing.hasCustomPricing) {
        await prisma.subscriptionPlan.update({
          where: { id: plan.id },
          data:
            billingCycle === 'ANNUAL'
              ? { providerAnnualPlanId: providerPlanId }
              : { providerMonthlyPlanId: providerPlanId },
        });
      }
    }

    const now = new Date();
    const startBase =
      currentSub &&
      currentSub.status === SubscriptionStatus.ACTIVE &&
      currentSub.endsAt &&
      currentSub.endsAt > now
        ? currentSub.endsAt
        : now;
    const periodStart = now;
    const periodEnd = addCycleMonths(startBase, billingCycle);

    const subResult = await gateway.createSubscription({
      providerPlanId,
      totalCount: billingCycle === 'ANNUAL' ? 10 : 120,
      customerNotify: 1,
      notes: {
        purpose: 'SAAS_SUBSCRIPTION',
        restaurantId: restaurant.id,
        restaurantPublicId: restaurant.publicId,
        planCode: plan.code,
        billingCycle,
      },
    });

    const created = await prisma.$transaction(async (tx) => {
      let linkedSubId = currentSub?.id ?? null;

      if (!currentSub) {
        const subRow = await tx.restaurantSubscription.create({
          data: {
            restaurantId: restaurant.id,
            planId: plan.id,
            status: SubscriptionStatus.PAST_DUE,
            billingCycle,
            paymentStatus: 'PENDING',
            startsAt: now,
            endsAt: null,
            nextBillingAt: null,
            autoRenew: true,
            cancelAtPeriodEnd: false,
            providerSubscriptionId: subResult.providerSubscriptionId,
            mandateStatus: 'PENDING_AUTH',
            shortUrl: subResult.shortUrl,
            providerReference: `Razorpay Sub (${subResult.providerSubscriptionId})`,
          },
        });
        linkedSubId = subRow.id;
      } else {
        await tx.restaurantSubscription.update({
          where: { id: currentSub.id },
          data: {
            providerSubscriptionId: subResult.providerSubscriptionId,
            mandateStatus: 'PENDING_AUTH',
            shortUrl: subResult.shortUrl,
            providerReference: `Razorpay Sub (${subResult.providerSubscriptionId})`,
          },
        });
      }

      const ledger = await recordSubscriptionLedgerTx(tx, {
        restaurantId: restaurant.id,
        publicId: restaurant.publicId,
        subscriptionId: linkedSubId,
        planId: plan.id,
        amountInr: pricing.amountInr,
        billingCycle,
        status: SubscriptionChargeStatus.PENDING,
        paymentMethod: 'RAZORPAY_SUBSCRIPTION',
        methodSummary: 'Auto-Pay Mandate Pending',
        periodStart,
        periodEnd,
        initiatedByUserId: actorUserId,
        idempotencyKey,
        metadata: {
          flow: 'RECURRING_MANDATE',
          planCode: plan.code,
          billingCycle,
          providerPlanId,
          providerSubscriptionId: subResult.providerSubscriptionId,
          shortUrl: subResult.shortUrl,
          receiverName: gatewayStatus.receiverName,
        },
      });

      await recordAuditLog(tx, {
        actorUserId,
        restaurantId: restaurant.id,
        action: 'SUBSCRIPTION_MANDATE_CREATED',
        entityType: 'RestaurantSubscription',
        entityId: linkedSubId ?? subResult.providerSubscriptionId,
        metadata: {
          planCode: plan.code,
          billingCycle,
          providerPlanId,
          providerSubscriptionId: subResult.providerSubscriptionId,
          amountInr: pricing.amountInr,
        },
      });

      return { ledger, linkedSubId };
    });

    if (!created.ledger) {
      throw new BadRequestError('Unable to create subscription mandate ledger record.');
    }

    const ownerUser = restaurant.memberships[0]?.user;
    const keyId = await gateway.getPublicKeyId();

    return {
      invoiceNumber: created.ledger.invoiceNumber,
      subscriptionRecordId: created.linkedSubId,
      providerSubscriptionId: subResult.providerSubscriptionId,
      providerPlanId,
      shortUrl: subResult.shortUrl,
      status: subResult.status,
      keyId,
      amountInr: pricing.amountInr,
      amountPaise,
      currency: 'INR',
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

  async verifySubscriptionMandate(
    restaurantId: string,
    input: VerifySubscriptionMandateInput,
    actorUserId: string
  ) {
    const gateway = getBillingGatewayAdapter();
    if (!gateway.verifySubscriptionSignature) {
      throw new BadRequestError('Subscription signature verification is not supported.');
    }

    const sub = await prisma.restaurantSubscription.findFirst({
      where: {
        restaurantId,
        providerSubscriptionId: input.razorpaySubscriptionId,
      },
      include: { plan: true },
    });

    const candidatePayments = await prisma.subscriptionPayment.findMany({
      where: { restaurantId },
      orderBy: { createdAt: 'desc' },
      take: 25,
      include: { plan: true },
    });

    const matchedPayment =
      candidatePayments.find((p) => p.providerPaymentRef === input.razorpayPaymentId) ??
      candidatePayments.find((p) => {
        const meta = p.metadata as Record<string, any> | null;
        return meta?.providerSubscriptionId === input.razorpaySubscriptionId;
      }) ??
      candidatePayments.find(
        (p) =>
          p.status === SubscriptionChargeStatus.PENDING ||
          p.status === SubscriptionChargeStatus.INITIATED
      ) ??
      null;

    if (!sub && !matchedPayment) {
      throw new NotFoundError('No matching recurring subscription mandate found');
    }

    if (
      matchedPayment &&
      matchedPayment.status === SubscriptionChargeStatus.SUCCEEDED &&
      matchedPayment.providerPaymentRef === input.razorpayPaymentId &&
      sub?.mandateStatus === 'ACTIVE'
    ) {
      return {
        verified: true,
        idempotentReplay: true,
        payment: serializeTenantSubscriptionPayment(matchedPayment),
        subscription: {
          id: sub.id,
          providerSubscriptionId: sub.providerSubscriptionId,
          status: sub.status,
          mandateStatus: sub.mandateStatus,
          endsAt: sub.endsAt?.toISOString() ?? null,
          nextBillingAt: (sub.nextBillingAt ?? sub.endsAt)?.toISOString() ?? null,
          paymentMethodLabel: sub.paymentMethodLabel ?? null,
        },
      };
    }

    const signatureValid = await gateway.verifySubscriptionSignature({
      providerSubscriptionId: input.razorpaySubscriptionId,
      providerPaymentId: input.razorpayPaymentId,
      signature: input.razorpaySignature,
    });

    if (!signatureValid) {
      logger.warn(
        {
          restaurantId,
          providerSubscriptionId: input.razorpaySubscriptionId,
        },
        'Rejected subscription mandate verification due to invalid cryptographic signature'
      );
      throw new BadRequestError('Subscription signature verification failed');
    }

    const methodDetails = await gateway.fetchPaymentMethodDetails(input.razorpayPaymentId);
    const remoteSub = gateway.fetchSubscription
      ? await gateway.fetchSubscription(input.razorpaySubscriptionId).catch(() => null)
      : null;
    const remoteEndDate =
      remoteSub?.currentEnd && remoteSub.currentEnd > 0
        ? new Date(remoteSub.currentEnd * 1000)
        : null;

    const verifiedResult = await prisma.$transaction(async (tx) => {
      let paymentToApply = matchedPayment;
      if (!paymentToApply && sub) {
        const pricing = computeAuthoritativePlanPriceInr(
          sub.plan,
          sub,
          sub.billingCycle
        );
        const restaurant = await tx.restaurant.findUniqueOrThrow({
          where: { id: restaurantId },
          select: { publicId: true },
        });
        paymentToApply = await recordSubscriptionLedgerTx(tx, {
          restaurantId,
          publicId: restaurant.publicId,
          subscriptionId: sub.id,
          planId: sub.planId,
          amountInr: pricing.amountInr,
          billingCycle: sub.billingCycle,
          status: SubscriptionChargeStatus.PENDING,
          paymentMethod: 'RAZORPAY_SUBSCRIPTION',
          methodSummary: 'Auto-Pay Mandate Pending',
          periodStart: new Date(),
          periodEnd: remoteEndDate ?? addCycleMonths(new Date(), sub.billingCycle),
          initiatedByUserId: actorUserId,
          idempotencyKey: `sub_auth_${input.razorpaySubscriptionId}_${input.razorpayPaymentId}`,
          metadata: {
            flow: 'RECURRING_MANDATE',
            providerSubscriptionId: input.razorpaySubscriptionId,
          },
        });
      }

      const applied = await this.applyVerifiedPaymentTx(tx, paymentToApply, {
        providerPaymentId: input.razorpayPaymentId,
        methodSummary: methodDetails ?? {
          paymentMethod: 'RAZORPAY_SUBSCRIPTION',
          methodSummary: 'Razorpay Auto-Pay Mandate',
        },
        actorUserId,
        source: 'CHECKOUT_VERIFY',
        recurringMeta: {
          providerSubscriptionId: input.razorpaySubscriptionId,
          mandateStatus: 'ACTIVE',
          shortUrl: remoteSub?.shortUrl ?? sub?.shortUrl ?? null,
          endsAtOverride: remoteEndDate,
        },
      });

      return applied;
    });

    invalidateGuestMenuCache(restaurantId);
    if (!verifiedResult.idempotentReplay) {
      subscriptionLifecycleService.notifyPaymentVerified(restaurantId);
    }
    realtimeEmitter.emitRestaurantUpdated(restaurantId, {
      action: 'SUBSCRIPTION_MANDATE_ACTIVATED',
      status: verifiedResult.subscription?.status ?? SubscriptionStatus.ACTIVE,
    });

    return {
      verified: true,
      idempotentReplay: verifiedResult.idempotentReplay,
      payment: serializeTenantSubscriptionPayment(verifiedResult.payment),
      subscription: verifiedResult.subscription
        ? {
            id: verifiedResult.subscription.id,
            providerSubscriptionId: verifiedResult.subscription.providerSubscriptionId ?? null,
            status: verifiedResult.subscription.status,
            mandateStatus: verifiedResult.subscription.mandateStatus ?? 'ACTIVE',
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

  async getRecurringSubscriptionStatus(restaurantId: string, subscriptionIdentifier: string) {
    let sub = await prisma.restaurantSubscription.findFirst({
      where: {
        restaurantId,
        OR: [{ id: subscriptionIdentifier }, { providerSubscriptionId: subscriptionIdentifier }],
      },
      include: { plan: true },
    });

    if (!sub) {
      throw new NotFoundError('Subscription not found for this restaurant');
    }

    const gateway = getBillingGatewayAdapter();
    if (sub.providerSubscriptionId && gateway.fetchSubscription) {
      const remote = await gateway
        .fetchSubscription(sub.providerSubscriptionId)
        .catch(() => null);
      if (remote) {
        const mappedMandateStatus =
          remote.status === 'active'
            ? 'ACTIVE'
            : remote.status === 'authenticated'
            ? 'AUTHENTICATED'
            : remote.status === 'halted'
            ? 'HALTED'
            : remote.status === 'cancelled'
            ? 'CANCELLED'
            : remote.status === 'completed'
            ? 'COMPLETED'
            : sub.mandateStatus;

        if (mappedMandateStatus && mappedMandateStatus !== sub.mandateStatus) {
          sub = await prisma.restaurantSubscription.update({
            where: { id: sub.id },
            data: {
              mandateStatus: mappedMandateStatus,
              ...(remote.shortUrl ? { shortUrl: remote.shortUrl } : {}),
            },
            include: { plan: true },
          });
        }
      }
    }

    return {
      id: sub.id,
      providerSubscriptionId: sub.providerSubscriptionId ?? null,
      planCode: sub.plan?.code ?? 'PROFESSIONAL',
      planName: sub.plan?.name ?? 'Professional',
      billingCycle: sub.billingCycle,
      status: sub.status,
      mandateStatus: sub.mandateStatus ?? null,
      paymentStatus: sub.paymentStatus,
      autoRenew: sub.autoRenew,
      cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
      startsAt: sub.startsAt.toISOString(),
      endsAt: sub.endsAt ? sub.endsAt.toISOString() : null,
      nextBillingAt: (sub.nextBillingAt ?? sub.endsAt)?.toISOString() ?? null,
      shortUrl: sub.shortUrl ?? null,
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
      : input.razorpaySubscriptionId
      ? await prisma.subscriptionPayment.findFirst({
          where: {
            restaurantId,
            status: { in: [SubscriptionChargeStatus.PENDING, SubscriptionChargeStatus.INITIATED] },
          },
          orderBy: { createdAt: 'desc' },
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
        'Self-service subscription cancellation is disabled. Please contact Buffet QR Super Admin.'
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
    if (!isCancel && latestSub.mandateStatus === 'CANCELLED') {
      throw new ConflictError(
        'This Razorpay recurring mandate has already been cancelled on the gateway. Please authorize a new Auto-Pay subscription.'
      );
    }

    if (isCancel && latestSub.providerSubscriptionId) {
      const gateway = getBillingGatewayAdapter();
      if (gateway.cancelSubscription) {
        await gateway
          .cancelSubscription(latestSub.providerSubscriptionId, true)
          .catch((err) => {
            logger.warn(
              {
                restaurantId,
                providerSubscriptionId: latestSub.providerSubscriptionId,
                error: err instanceof Error ? err.message : String(err),
              },
              'Razorpay cancelSubscription warning during tenant cancellation'
            );
          });
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const sub = await tx.restaurantSubscription.update({
        where: { id: latestSub.id },
        data: {
          cancelAtPeriodEnd: isCancel,
          autoRenew: !isCancel,
          cancelledAt: isCancel ? now : null,
          ...(isCancel && latestSub.providerSubscriptionId
            ? { mandateStatus: 'CANCEL_SCHEDULED' }
            : {}),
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
          description: `Buffet QR ${payment.plan.name} Subscription (${cycleLabel} Plan)`,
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
    const subscriptionEntity = parsed?.payload?.subscription?.entity;
    const invoiceEntity = parsed?.payload?.invoice?.entity;
    const providerOrderId: string | undefined = paymentEntity?.order_id ?? invoiceEntity?.order_id;
    const providerPaymentId: string | undefined = paymentEntity?.id ?? invoiceEntity?.payment_id;
    const providerSubscriptionId: string | undefined =
      subscriptionEntity?.id ?? invoiceEntity?.subscription_id ?? paymentEntity?.subscription_id;
    const providerInvoiceId: string | undefined = invoiceEntity?.id ?? paymentEntity?.invoice_id;
    const providerEventId =
      eventIdHeader?.trim() ||
      `sub_evt_${crypto
        .createHash('sha256')
        .update(
          `${eventType}:${providerOrderId ?? ''}:${providerSubscriptionId ?? ''}:${providerInvoiceId ?? ''}:${providerPaymentId ?? ''}:${paymentEntity?.status ?? subscriptionEntity?.status ?? ''}`
        )
        .digest('hex')}`;

    const result = await prisma.$transaction(async (tx) => {
      const existingEvent = await tx.subscriptionWebhookEvent.findUnique({
        where: { providerEventId },
      });
      if (existingEvent?.processedAt) {
        return { duplicate: true, eventType, providerEventId, restaurantId: null as string | null };
      }

      let payment = providerOrderId
        ? await tx.subscriptionPayment.findFirst({
            where: { providerOrderRef: providerOrderId },
            include: { plan: true },
          })
        : null;

      if (!payment && providerInvoiceId) {
        payment = await tx.subscriptionPayment.findFirst({
          where: { providerInvoiceRef: providerInvoiceId },
          include: { plan: true },
        });
      }

      if (!payment && providerPaymentId) {
        payment = await tx.subscriptionPayment.findFirst({
          where: { providerPaymentRef: providerPaymentId },
          include: { plan: true },
        });
      }

      const linkedSubscription = providerSubscriptionId
        ? await tx.restaurantSubscription.findFirst({
            where: { providerSubscriptionId },
            include: { plan: true, restaurant: { select: { id: true, publicId: true } } },
          })
        : payment?.subscriptionId
        ? await tx.restaurantSubscription.findUnique({
            where: { id: payment.subscriptionId },
            include: { plan: true, restaurant: { select: { id: true, publicId: true } } },
          })
        : null;

      if (!payment && linkedSubscription && (eventType === 'subscription.activated' || eventType === 'subscription.charged')) {
        payment = await tx.subscriptionPayment.findFirst({
          where: {
            restaurantId: linkedSubscription.restaurantId,
            status: { in: [SubscriptionChargeStatus.PENDING, SubscriptionChargeStatus.INITIATED] },
          },
          orderBy: { createdAt: 'desc' },
          include: { plan: true },
        });
      }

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
                providerSubscriptionId: providerSubscriptionId ?? null,
                providerInvoiceId: providerInvoiceId ?? null,
                amountPaise: paymentEntity?.amount ?? invoiceEntity?.amount_paid ?? null,
                status: paymentEntity?.status ?? subscriptionEntity?.status ?? null,
              },
            },
          });

      let affectedRestaurantId: string | null =
        payment?.restaurantId ?? linkedSubscription?.restaurantId ?? null;
      const now = new Date();
      const methodLabel =
        paymentEntity?.method === 'upi'
          ? `UPI${paymentEntity?.vpa ? ` · ${paymentEntity.vpa}` : ''}`
          : paymentEntity?.method === 'card'
          ? `Card${paymentEntity?.card?.last4 ? ` •••• ${paymentEntity.card.last4}` : ''}`
          : paymentEntity?.method === 'emandate'
          ? 'Auto-Pay eMandate'
          : 'Razorpay Auto-Pay';

      if (
        (eventType === 'subscription.charged' || eventType === 'invoice.paid') &&
        linkedSubscription
      ) {
        const currency = String(paymentEntity?.currency ?? invoiceEntity?.currency ?? 'INR').toUpperCase();
        if (currency === 'INR') {
          const remoteEnd =
            subscriptionEntity?.current_end && Number(subscriptionEntity.current_end) > 0
              ? new Date(Number(subscriptionEntity.current_end) * 1000)
              : invoiceEntity?.billing_end && Number(invoiceEntity.billing_end) > 0
              ? new Date(Number(invoiceEntity.billing_end) * 1000)
              : null;

          if (
            payment &&
            payment.status !== SubscriptionChargeStatus.SUCCEEDED &&
            providerPaymentId
          ) {
            if (providerInvoiceId && !payment.providerInvoiceRef) {
              await tx.subscriptionPayment.update({
                where: { id: payment.id },
                data: { providerInvoiceRef: providerInvoiceId },
              });
            }
            await this.applyVerifiedPaymentTx(tx, payment, {
              providerPaymentId,
              methodSummary: {
                paymentMethod: String(paymentEntity?.method ?? 'RAZORPAY_SUBSCRIPTION').toUpperCase(),
                methodSummary: methodLabel,
              },
              source: 'WEBHOOK',
              recurringMeta: {
                providerSubscriptionId: providerSubscriptionId ?? linkedSubscription.providerSubscriptionId,
                mandateStatus: 'ACTIVE',
                endsAtOverride: remoteEnd,
              },
            });
          } else if (!payment && (providerPaymentId || providerInvoiceId)) {
            const alreadyRecorded = await tx.subscriptionPayment.findFirst({
              where: {
                restaurantId: linkedSubscription.restaurantId,
                OR: [
                  ...(providerInvoiceId ? [{ providerInvoiceRef: providerInvoiceId }] : []),
                  ...(providerPaymentId ? [{ providerPaymentRef: providerPaymentId }] : []),
                ],
                status: SubscriptionChargeStatus.SUCCEEDED,
              },
            });

            if (!alreadyRecorded) {
              const pricing = computeAuthoritativePlanPriceInr(
                linkedSubscription.plan,
                linkedSubscription,
                linkedSubscription.billingCycle
              );
              const chargedInr =
                paymentEntity?.amount != null
                  ? Number(paymentEntity.amount) / 100
                  : invoiceEntity?.amount_paid != null
                  ? Number(invoiceEntity.amount_paid) / 100
                  : pricing.amountInr;
              const startBase =
                linkedSubscription.endsAt && linkedSubscription.endsAt > now
                  ? linkedSubscription.endsAt
                  : now;
              const periodEnd = remoteEnd ?? addCycleMonths(startBase, linkedSubscription.billingCycle);

              const renewalPayment = await recordSubscriptionLedgerTx(tx, {
                restaurantId: linkedSubscription.restaurantId,
                publicId: linkedSubscription.restaurant.publicId,
                subscriptionId: linkedSubscription.id,
                planId: linkedSubscription.planId,
                amountInr: chargedInr,
                billingCycle: linkedSubscription.billingCycle,
                status: SubscriptionChargeStatus.SUCCEEDED,
                paymentMethod: String(paymentEntity?.method ?? 'RAZORPAY_SUBSCRIPTION').toUpperCase(),
                methodSummary: `Auto-Renewal · ${methodLabel}`,
                providerOrderRef: providerOrderId ?? null,
                providerPaymentRef: providerPaymentId ?? null,
                providerInvoiceRef: providerInvoiceId ?? null,
                periodStart: now,
                periodEnd,
                paidAt: now,
                idempotencyKey: `sub_ren_${providerInvoiceId ?? providerPaymentId ?? providerEventId}`,
                metadata: {
                  flow: 'RECURRING_RENEWAL',
                  providerSubscriptionId: providerSubscriptionId ?? null,
                  providerInvoiceId: providerInvoiceId ?? null,
                  providerEventId,
                },
              });

              await tx.restaurantSubscription.update({
                where: { id: linkedSubscription.id },
                data: {
                  status: SubscriptionStatus.ACTIVE,
                  paymentStatus: 'PAID',
                  mandateStatus: 'ACTIVE',
                  autoRenew: true,
                  cancelAtPeriodEnd: false,
                  cancelledAt: null,
                  cancellationReason: null,
                  endsAt: periodEnd,
                  nextBillingAt: periodEnd,
                  paymentMethodLabel: methodLabel,
                  providerReference: `Renewed via Razorpay (${providerPaymentId ?? providerInvoiceId ?? providerSubscriptionId})`,
                },
              });

              if (renewalPayment) {
                await tx.subscriptionWebhookEvent.update({
                  where: { id: eventRecord.id },
                  data: { subscriptionPaymentId: renewalPayment.id },
                });
              }

              await recordAuditLog(tx, {
                actorUserId: null,
                restaurantId: linkedSubscription.restaurantId,
                action: 'SUBSCRIPTION_RENEWED_WEBHOOK',
                entityType: 'RestaurantSubscription',
                entityId: linkedSubscription.id,
                metadata: {
                  providerSubscriptionId: providerSubscriptionId ?? null,
                  providerInvoiceId: providerInvoiceId ?? null,
                  providerPaymentId: providerPaymentId ?? null,
                  amountInr: chargedInr,
                  periodEnd: periodEnd.toISOString(),
                },
              });
            }
          }
        }
      } else if (eventType === 'subscription.authenticated' && linkedSubscription) {
        await tx.restaurantSubscription.update({
          where: { id: linkedSubscription.id },
          data: { mandateStatus: 'AUTHENTICATED' },
        });
      } else if (eventType === 'subscription.activated' && linkedSubscription) {
        const remoteEnd =
          subscriptionEntity?.current_end && Number(subscriptionEntity.current_end) > 0
            ? new Date(Number(subscriptionEntity.current_end) * 1000)
            : null;
        const paidCount = Number(subscriptionEntity?.paid_count ?? 0);
        if (payment && payment.status !== SubscriptionChargeStatus.SUCCEEDED && providerPaymentId) {
          await this.applyVerifiedPaymentTx(tx, payment, {
            providerPaymentId,
            methodSummary: {
              paymentMethod: 'RAZORPAY_SUBSCRIPTION',
              methodSummary: methodLabel,
            },
            source: 'WEBHOOK',
            recurringMeta: {
              providerSubscriptionId: providerSubscriptionId ?? linkedSubscription.providerSubscriptionId,
              mandateStatus: 'ACTIVE',
              endsAtOverride: remoteEnd,
            },
          });
        } else {
          await tx.restaurantSubscription.update({
            where: { id: linkedSubscription.id },
            data: {
              mandateStatus: 'ACTIVE',
              autoRenew: true,
              cancelAtPeriodEnd: false,
              ...(paidCount >= 1
                ? {
                    status: SubscriptionStatus.ACTIVE,
                    paymentStatus: 'PAID',
                    ...(remoteEnd ? { endsAt: remoteEnd, nextBillingAt: remoteEnd } : {}),
                  }
                : {}),
            },
          });
        }
      } else if (
        (eventType === 'subscription.pending' ||
          eventType === 'subscription.halted' ||
          eventType === 'invoice.payment_failed') &&
        linkedSubscription
      ) {
        await tx.restaurantSubscription.update({
          where: { id: linkedSubscription.id },
          data: {
            paymentStatus: 'OVERDUE',
            mandateStatus: eventType === 'subscription.halted' ? 'HALTED' : 'PAST_DUE',
            ...(eventType === 'subscription.halted' ||
            !linkedSubscription.endsAt ||
            linkedSubscription.endsAt <= now
              ? { status: SubscriptionStatus.PAST_DUE }
              : {}),
          },
        });
        if (payment && payment.status !== SubscriptionChargeStatus.SUCCEEDED) {
          await tx.subscriptionPayment.update({
            where: { id: payment.id },
            data: {
              status: SubscriptionChargeStatus.FAILED,
              failedAt: now,
              failureCode: paymentEntity?.error_code ?? null,
              failureReason:
                paymentEntity?.error_description ?? `Recurring charge ${eventType} via Razorpay webhook`,
            },
          });
        }
      } else if (eventType === 'subscription.cancelled' && linkedSubscription) {
        const stillValid = Boolean(linkedSubscription.endsAt && linkedSubscription.endsAt > now);
        await tx.restaurantSubscription.update({
          where: { id: linkedSubscription.id },
          data: {
            autoRenew: false,
            cancelAtPeriodEnd: true,
            cancelledAt: linkedSubscription.cancelledAt ?? now,
            mandateStatus: 'CANCELLED',
            ...(stillValid ? {} : { status: SubscriptionStatus.CANCELLED }),
          },
        });
      } else if (eventType === 'subscription.completed' && linkedSubscription) {
        await tx.restaurantSubscription.update({
          where: { id: linkedSubscription.id },
          data: {
            autoRenew: false,
            mandateStatus: 'COMPLETED',
            status: SubscriptionStatus.EXPIRED,
          },
        });
      } else if (payment) {
        affectedRestaurantId = payment.restaurantId;
        if (
          (eventType === 'payment.captured' || eventType === 'order.paid') &&
          providerPaymentId
        ) {
          const expectedPaise = new Decimal(payment.amount).times(100).toDecimalPlaces(0).toNumber();
          const capturedPaise = Number(paymentEntity?.amount ?? 0);
          const currency = String(paymentEntity?.currency ?? '').toUpperCase();
          if (currency === 'INR' && capturedPaise >= expectedPaise) {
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
                failedAt: now,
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
      subscriptionLifecycleService.notifyPaymentVerified(result.restaurantId);
      realtimeEmitter.emitRestaurantUpdated(result.restaurantId, {
        action: 'SUBSCRIPTION_WEBHOOK_PROCESSED',
        eventType: result.eventType,
      });
    }

    return result;
  }
}

export const billingService = new BillingService();
