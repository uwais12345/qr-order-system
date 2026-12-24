import crypto from 'crypto';
import { Decimal } from 'decimal.js';
import {
  OtpPurpose,
  PlatformRole,
  Prisma,
  RestaurantRole,
  RestaurantStatus,
  SubscriptionChargeStatus,
  SubscriptionStatus,
  TaxCalculationType,
} from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { isRestaurantSubdomain } from '../../utils/tenantHostname.js';
import { hashPassword } from '../../utils/password.js';
import { ConflictError, NotFoundError } from '../../utils/errors.js';
import { recordAuditLog } from '../../utils/audit.js';
import { invalidateGuestMenuCache } from '../guest/guestSession.service.js';
import { invalidatePublicPlansCache } from '../demo/publicPlansCache.js';
import { otpService } from '../otp/otp.service.js';
import { realtimeEmitter } from '../../realtime/realtimeEmitter.js';
import {
  computeAuthoritativePlanPriceInr,
  recordSubscriptionLedgerTx,
} from '../billing/billing.service.js';
import {
  AssignSubscriptionInput,
  CreatePlanInput,
  CreateRestaurantInput,
  PUBLIC_RESTAURANT_ID_REGEX,
  UpdatePlanInput,
  UpdatePlatformSettingsInput,
  UpdateRestaurantInput,
} from './superAdmin.schema.js';
import {
  serializeSuperAdminAuditLog,
  serializeSuperAdminPlan,
  serializeSuperAdminRestaurant,
  serializeSuperAdminSubscription,
} from './superAdmin.serializer.js';

const CURRENCY_SYMBOL_BY_CODE: Record<'INR' | 'USD' | 'EUR', string> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
};

function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function resolveEffectiveRestaurantStatus(
  accountStatus?: string,
  legacyStatus?: RestaurantStatus
): RestaurantStatus {
  if (accountStatus) {
    return accountStatus === 'ACTIVE' ? RestaurantStatus.ACTIVE : RestaurantStatus.INACTIVE;
  }
  return legacyStatus ?? RestaurantStatus.ACTIVE;
}

export class SuperAdminService {
  async resolveRestaurantId(identifier: string): Promise<string> {
    const trimmed = identifier.trim();
    if (!PUBLIC_RESTAURANT_ID_REGEX.test(trimmed)) {
      return trimmed;
    }
    const found = await prisma.restaurant.findUnique({
      where: { publicId: trimmed.toUpperCase() },
      select: { id: true },
    });
    if (!found) {
      throw new NotFoundError('Restaurant not found');
    }
    return found.id;
  }

  async resolveRestaurantIdentity(
    identifier: string
  ): Promise<{ id: string; publicId: string }> {
    const trimmed = identifier.trim();
    const found = PUBLIC_RESTAURANT_ID_REGEX.test(trimmed)
      ? await prisma.restaurant.findUnique({
          where: { publicId: trimmed.toUpperCase() },
          select: { id: true, publicId: true },
        })
      : await prisma.restaurant.findUnique({
          where: { id: trimmed },
          select: { id: true, publicId: true },
        });
    if (!found) {
      throw new NotFoundError('Restaurant not found');
    }
    return {
      id: found.id,
      publicId: found.publicId ?? found.id,
    };
  }

  async getPublicIdMapByInternalIds(): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    if (typeof prisma.restaurant?.findMany !== 'function') {
      return map;
    }
    const rows = await prisma.restaurant.findMany({
      select: { id: true, publicId: true },
    });
    if (!Array.isArray(rows)) {
      return map;
    }
    for (const r of rows) {
      if (r?.id) {
        map.set(r.id, r.publicId ?? r.id);
      }
    }
    return map;
  }

  async getPlatformSettings() {
    const model = (prisma as any).platformSettings;
    if (!model || typeof model.findUnique !== 'function') {
      return {
        id: 'default',
        defaultCurrencyCode: 'INR' as const,
        defaultCurrencySymbol: '₹',
        defaultTaxRate: 5,
      };
    }

    let settings = await model.findUnique({ where: { id: 'default' } });
    if (!settings && typeof model.create === 'function') {
      settings = await model.create({
        data: {
          id: 'default',
          defaultCurrencyCode: 'INR',
          defaultCurrencySymbol: '₹',
          defaultTaxRate: 5,
        },
      });
    }

    return {
      id: settings?.id ?? 'default',
      defaultCurrencyCode: (settings?.defaultCurrencyCode ?? 'INR') as 'INR' | 'USD' | 'EUR',
      defaultCurrencySymbol: settings?.defaultCurrencySymbol ?? '₹',
      defaultTaxRate: Number(settings?.defaultTaxRate ?? 5),
    };
  }

  async updatePlatformSettings(input: UpdatePlatformSettingsInput, actorUserId: string) {
    const currencySymbol = CURRENCY_SYMBOL_BY_CODE[input.defaultCurrencyCode];
    return prisma.$transaction(async (tx) => {
      const updated = await (tx as any).platformSettings.upsert({
        where: { id: 'default' },
        create: {
          id: 'default',
          defaultCurrencyCode: input.defaultCurrencyCode,
          defaultCurrencySymbol: currencySymbol,
          defaultTaxRate: input.defaultTaxRate,
          updatedByUserId: actorUserId,
        },
        update: {
          defaultCurrencyCode: input.defaultCurrencyCode,
          defaultCurrencySymbol: currencySymbol,
          defaultTaxRate: input.defaultTaxRate,
          updatedByUserId: actorUserId,
        },
      });

      await recordAuditLog(tx, {
        actorUserId,
        action: 'PLATFORM_SETTINGS_UPDATED',
        entityType: 'PlatformSettings',
        entityId: 'default',
        metadata: {
          defaultCurrencyCode: updated.defaultCurrencyCode,
          defaultTaxRate: Number(updated.defaultTaxRate),
        },
      });

      return {
        id: updated.id,
        defaultCurrencyCode: updated.defaultCurrencyCode as 'INR' | 'USD' | 'EUR',
        defaultCurrencySymbol: updated.defaultCurrencySymbol,
        defaultTaxRate: Number(updated.defaultTaxRate),
      };
    });
  }

  async getDashboardMetrics() {
    const hasTableModel = typeof (prisma as any).diningTable?.count === 'function';
    const hasOrderGroupBy = typeof (prisma.customerOrder as any)?.groupBy === 'function';

    const [
      totalRestaurants,
      activeRestaurants,
      totalOrders,
      verifiedRevenueAgg,
      subscriptionsByStatus,
      recentAuditLogs,
      activeTablesCount,
      orderGroups,
    ] = await Promise.all([
      prisma.restaurant.count(),
      prisma.restaurant.count({ where: { status: RestaurantStatus.ACTIVE } }),
      prisma.customerOrder.count(),
      prisma.payment.aggregate({
        where: { status: 'SUCCEEDED', isReconciliationExcess: false },
        _sum: { amount: true, refundedAmount: true },
      }),
      prisma.restaurantSubscription.groupBy({
        by: ['status'],
        _count: { id: true },
      }),
      prisma.auditLog.findMany({
        take: 20,
        orderBy: { createdAt: 'desc' },
        include: {
          actorUser: { select: { id: true, email: true, displayName: true } },
          restaurant: { select: { id: true, publicId: true, name: true, slug: true } },
        },
      }),
      hasTableModel ? (prisma as any).diningTable.count() : Promise.resolve(0),
      hasOrderGroupBy
        ? (prisma.customerOrder as any).groupBy({
            by: ['restaurantId'],
            where: { status: { not: 'CANCELLED' } },
            _count: { id: true },
            _sum: { grandTotal: true },
          })
        : Promise.resolve([]),
    ]);

    const publicIdMap =
      orderGroups.length > 0 ? await this.getPublicIdMapByInternalIds() : new Map<string, string>();

    const ordersByRestaurant = (orderGroups as any[]).map((g) => ({
      restaurantId: publicIdMap.get(g.restaurantId) ?? (g.restaurantId as string),
      orderCount: Number(g._count?.id ?? 0),
      orderRevenue: Number(g._sum?.grandTotal ?? 0),
    }));
    const validOrdersCount =
      ordersByRestaurant.length > 0
        ? ordersByRestaurant.reduce((sum, item) => sum + item.orderCount, 0)
        : totalOrders;
    const grossOrderVolume = ordersByRestaurant.reduce((sum, item) => sum + item.orderRevenue, 0);

    const grossVerified = new Decimal((verifiedRevenueAgg._sum?.amount as any) ?? 0);
    const refundedVerified = new Decimal((verifiedRevenueAgg._sum?.refundedAmount as any) ?? 0);
    const netVerified = grossVerified.minus(refundedVerified);
    const verifiedPaymentRevenue = (netVerified.isNegative() ? new Decimal(0) : netVerified).toFixed(
      2
    );

    return {
      restaurants: {
        total: totalRestaurants,
        active: activeRestaurants,
        inactive: totalRestaurants - activeRestaurants,
      },
      orders: {
        total: validOrdersCount,
      },
      verifiedPaymentRevenue,
      grossOrderVolume: Number(grossOrderVolume.toFixed(2)),
      activeTablesCount: Number(activeTablesCount ?? 0),
      ordersByRestaurant,
      subscriptionsByStatus: subscriptionsByStatus.map((s) => ({
        status: s.status,
        count: s._count.id,
      })),
      recentAuditLogs: (recentAuditLogs ?? []).map((log: any) =>
        serializeSuperAdminAuditLog(log, publicIdMap)
      ),
    };
  }

  async listRestaurants(filters: { status?: RestaurantStatus; search?: string }) {
    const where: Prisma.RestaurantWhereInput = {};
    if (filters.status) {
      where.status = filters.status;
    }
    if (filters.search) {
      where.OR = [
        { name: { contains: filters.search, mode: 'insensitive' } },
        { slug: { contains: filters.search, mode: 'insensitive' } },
        { publicId: { contains: filters.search, mode: 'insensitive' } },
      ];
    }

    const hasOrderGroupBy = typeof (prisma.customerOrder as any)?.groupBy === 'function';

    const [restaurants, orderGroups] = await Promise.all([
      prisma.restaurant.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        include: {
          branches: {
            select: {
              id: true,
              name: true,
              addressLine1: true,
              city: true,
              state: true,
              pincode: true,
              status: true,
              _count: { select: { tables: true } },
            },
          },
          subscriptions: {
            take: 15,
            orderBy: { createdAt: 'desc' },
            include: {
              plan: {
                select: {
                  id: true,
                  name: true,
                  code: true,
                  price: true,
                  annualPrice: true,
                  billingPeriod: true,
                },
              },
            },
          },
          memberships: {
            where: { role: RestaurantRole.OWNER, status: 'ACTIVE' },
            include: { user: { select: { id: true, email: true, displayName: true } } },
          },
          taxRules: {
            where: { isActive: true },
            select: { id: true, name: true, rate: true, calculationType: true, isActive: true },
          },
          paymentConfig: {
            select: {
              provider: true,
              linkedAccountId: true,
              onboardingStatus: true,
              onlinePaymentEnabled: true,
              platformSuspended: true,
              suspensionReason: true,
              connectionError: true,
              lastVerifiedAt: true,
              lastPaymentSuccessAt: true,
            },
          },
          _count: { select: { orders: true, menuCategories: true } },
        },
      }),
      hasOrderGroupBy
        ? (prisma.customerOrder as any).groupBy({
            by: ['restaurantId'],
            where: { status: { not: 'CANCELLED' } },
            _count: { id: true },
            _sum: { grandTotal: true },
          })
        : Promise.resolve([]),
    ]);

    const orderStatsByRestId = new Map<string, { orderCount: number; orderRevenue: number }>();
    for (const group of orderGroups as any[]) {
      orderStatsByRestId.set(group.restaurantId, {
        orderCount: Number(group._count?.id ?? 0),
        orderRevenue: Number(group._sum?.grandTotal ?? 0),
      });
    }

    return restaurants.map((r) => {
      const tableCount = (r.branches ?? []).reduce(
        (sum, b: any) => sum + Number(b?._count?.tables ?? 0),
        0
      );
      const orderStats = orderStatsByRestId.get(r.id);
      return serializeSuperAdminRestaurant({
        ...r,
        analytics: {
          tableCount,
          orderCount: orderStats?.orderCount ?? 0,
          orderRevenue: orderStats?.orderRevenue ?? 0,
        },
      });
    });
  }

  async getRestaurantById(restaurantIdentifier: string) {
    const restaurantId = await this.resolveRestaurantId(restaurantIdentifier);
    const hasMenuItemCount = typeof (prisma as any).menuItem?.count === 'function';
    const hasOrderAgg = typeof (prisma.customerOrder as any)?.aggregate === 'function';
    const hasOrderFindMany = typeof (prisma.customerOrder as any)?.findMany === 'function';

    const restaurant = await prisma.restaurant.findUnique({
      where: { id: restaurantId },
      include: {
        branches: {
          include: {
            _count: { select: { tables: true } },
            tables: {
              orderBy: { tableCode: 'asc' },
              select: {
                id: true,
                tableCode: true,
                displayName: true,
                capacity: true,
                status: true,
                occupancyStatus: true,
                createdAt: true,
                _count: { select: { qrTokens: { where: { status: 'ACTIVE' } } } },
              },
            },
          },
        },
        subscriptions: {
          take: 15,
          orderBy: { createdAt: 'desc' },
          include: { plan: true },
        },
        memberships: {
          include: {
            user: { select: { id: true, email: true, displayName: true, status: true } },
          },
        },
        taxRules: true,
        paymentConfig: {
          select: {
            provider: true,
            linkedAccountId: true,
            onboardingStatus: true,
            onlinePaymentEnabled: true,
            platformSuspended: true,
            suspensionReason: true,
            connectionError: true,
            lastVerifiedAt: true,
            lastPaymentSuccessAt: true,
          },
        },
        auditLogs: {
          take: 25,
          orderBy: { createdAt: 'desc' },
          include: {
            actorUser: { select: { email: true, displayName: true } },
          },
        },
      },
    });

    if (!restaurant) {
      throw new NotFoundError('Restaurant not found');
    }

    const [menuItemCount, orderAgg, paymentAgg, recentOrders] = await Promise.all([
      hasMenuItemCount
        ? (prisma as any).menuItem.count({
            where: { category: { restaurantId } },
          })
        : Promise.resolve(0),
      hasOrderAgg
        ? (prisma.customerOrder as any).aggregate({
            where: { restaurantId, status: { not: 'CANCELLED' } },
            _count: { id: true },
            _sum: { grandTotal: true },
          })
        : Promise.resolve({ _count: { id: 0 }, _sum: { grandTotal: 0 } }),
      typeof prisma.payment?.aggregate === 'function'
        ? prisma.payment.aggregate({
            where: { restaurantId, status: 'SUCCEEDED' },
            _count: { id: true },
            _sum: { amount: true },
          })
        : Promise.resolve({ _count: { id: 0 }, _sum: { amount: 0 } }),
      hasOrderFindMany
        ? (prisma.customerOrder as any).findMany({
            where: { restaurantId },
            take: 10,
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              orderNumber: true,
              customerName: true,
              status: true,
              grandTotal: true,
              createdAt: true,
              diningTable: { select: { tableCode: true } },
            },
          })
        : Promise.resolve([]),
    ]);

    const tableCount = (restaurant.branches ?? []).reduce(
      (sum, b: any) => sum + Number(b?._count?.tables ?? b?.tables?.length ?? 0),
      0
    );
    const activeQrCount = (restaurant.branches ?? []).reduce(
      (sum, b: any) =>
        sum +
        (Array.isArray(b?.tables)
          ? b.tables.filter((t: any) => Number(t?._count?.qrTokens ?? 0) > 0 || t.status === 'ACTIVE').length
          : Number(b?._count?.tables ?? 0)),
      0
    );

    return serializeSuperAdminRestaurant({
      ...restaurant,
      inspectionStats: {
        tableCount,
        activeQrCount,
        menuItemCount: Number(menuItemCount ?? 0),
        totalOrders: Number(orderAgg?._count?.id ?? 0),
        grossOrderValue: Number(orderAgg?._sum?.grandTotal ?? 0),
        settledBillsCount: Number((paymentAgg as any)?._count?.id ?? 0),
        settledAmount: Number((paymentAgg as any)?._sum?.amount ?? 0),
        recentOrders: (recentOrders as any[]).map((o) => ({
          orderNumber: o.orderNumber,
          customerName: o.customerName,
          tableCode: o.diningTable?.tableCode ?? 'T01',
          status: o.status,
          grandTotal: Number(o.grandTotal ?? 0),
          createdAt: o.createdAt,
        })),
      },
    });
  }

  async createRestaurant(input: CreateRestaurantInput, actorUserId: string) {
    const slug = input.slug || slugify(input.name);
    if (!isRestaurantSubdomain(slug)) throw new ConflictError('Choose a valid, non-reserved restaurant subdomain');
    const normalizedEmail = input.ownerEmail.toLowerCase().trim();

    const [existingSlug, existingUser, plan, platformSettings] = await Promise.all([
      prisma.restaurant.findUnique({ where: { slug } }),
      prisma.user.findUnique({ where: { email: normalizedEmail } }),
      prisma.subscriptionPlan.findUnique({ where: { code: input.planCode.toUpperCase() } }),
      this.getPlatformSettings(),
    ]);

    if (existingSlug) {
      throw new ConflictError(`Restaurant slug "${slug}" is already in use`);
    }
    if (existingUser) {
      throw new ConflictError(`Owner email "${normalizedEmail}" is already registered`);
    }
    if (!plan) {
      throw new NotFoundError(`Subscription plan "${input.planCode}" not found`);
    }

    const usesInviteSetup = !input.ownerPassword;
    const rawInitialPassword =
      input.ownerPassword ?? crypto.randomBytes(18).toString('base64url');
    const passwordHash = await hashPassword(rawInitialPassword);

    const accountStatus = input.accountStatus ?? 'ACTIVE';
    const effectiveStatus = resolveEffectiveRestaurantStatus(accountStatus);
    const inviteToken = usesInviteSetup
      ? `INV-${crypto.randomBytes(6).toString('hex').toUpperCase()}`
      : null;

    const billingCycle = input.billingCycle ?? 'MONTHLY';
    const startsAt = input.subscriptionStartsAt
      ? new Date(input.subscriptionStartsAt)
      : new Date();
    const endsAt = input.subscriptionEndsAt
      ? new Date(input.subscriptionEndsAt)
      : new Date(
          new Date(startsAt).setMonth(
            startsAt.getMonth() + (billingCycle === 'ANNUAL' || plan.billingPeriod === 'ANNUAL' ? 12 : 1)
          )
        );

    const defaultTaxRate = Number(platformSettings.defaultTaxRate ?? 5);
    const taxRulesData =
      platformSettings.defaultCurrencyCode === 'INR'
        ? [
            {
              name: 'CGST',
              rate: Number((defaultTaxRate / 2).toFixed(2)),
              calculationType: TaxCalculationType.PERCENTAGE,
            },
            {
              name: 'SGST',
              rate: Number((defaultTaxRate / 2).toFixed(2)),
              calculationType: TaxCalculationType.PERCENTAGE,
            },
          ]
        : [
            {
              name: 'Tax',
              rate: Number(defaultTaxRate.toFixed(2)),
              calculationType: TaxCalculationType.PERCENTAGE,
            },
          ];

    return prisma.$transaction(async (tx) => {
      if (input.emailVerificationId) {
        await otpService.consumeVerifiedChallengeById(
          tx,
          input.emailVerificationId,
          OtpPurpose.OWNER_ONBOARDING_EMAIL,
          normalizedEmail
        );
      }

      const tenant = await tx.tenant.create({
        data: {
          name: input.tenantName || input.name,
        },
      });

      const restaurant = await tx.restaurant.create({
        data: {
          tenantId: tenant.id,
          name: input.name,
          slug,
          logoUrl: input.logoUrl ?? null,
          businessType: input.businessType ?? 'Dining Restaurant',
          contactEmail: input.contactEmail ?? normalizedEmail,
          contactPhone: input.contactPhone ?? input.ownerPhone ?? null,
          ownerPhone: input.ownerPhone ?? null,
          status: effectiveStatus,
          accountStatus,
          currencyCode: platformSettings.defaultCurrencyCode,
          currencySymbol: platformSettings.defaultCurrencySymbol,
          inviteToken,
          inviteSetupCompleted: !usesInviteSetup,
          mustChangePassword: usesInviteSetup,
          payAtRestaurantEnabled: input.payAtRestaurantEnabled,
        },
      });

      const branch = await tx.branch.create({
        data: {
          restaurantId: restaurant.id,
          name: input.branchName,
          addressLine1: input.addressLine1,
          city: input.city,
          state: input.state,
          pincode: input.pincode,
        },
      });

      const ownerUser = await tx.user.create({
        data: {
          email: normalizedEmail,
          passwordHash,
          displayName: input.ownerName,
          platformRole: PlatformRole.RESTAURANT_USER,
        },
      });

      await tx.restaurantMembership.create({
        data: {
          restaurantId: restaurant.id,
          userId: ownerUser.id,
          role: RestaurantRole.OWNER,
        },
      });

      const subscription = await tx.restaurantSubscription.create({
        data: {
          restaurantId: restaurant.id,
          planId: plan.id,
          status: input.subscriptionStatus,
          billingCycle,
          customMonthlyPrice: input.customMonthlyPrice ?? null,
          customAnnualPrice: input.customAnnualPrice ?? null,
          paymentStatus: input.subscriptionPaymentStatus ?? 'PAID',
          providerReference: input.invoiceNote ?? null,
          startsAt,
          endsAt,
          nextBillingAt: endsAt,
        },
      });

      const initialPricing = computeAuthoritativePlanPriceInr(plan, subscription, billingCycle);
      const initialChargeStatus =
        (input.subscriptionPaymentStatus ?? 'PAID').toUpperCase() === 'OVERDUE'
          ? SubscriptionChargeStatus.FAILED
          : (input.subscriptionPaymentStatus ?? 'PAID').toUpperCase() === 'PENDING'
          ? SubscriptionChargeStatus.PENDING
          : SubscriptionChargeStatus.SUCCEEDED;
      await recordSubscriptionLedgerTx(tx, {
        restaurantId: restaurant.id,
        publicId: restaurant.publicId ?? restaurant.id,
        subscriptionId: subscription.id,
        planId: plan.id,
        amountInr: initialPricing.amountInr,
        billingCycle,
        status: initialChargeStatus,
        paymentMethod: 'MANUAL_SUPER_ADMIN',
        methodSummary: input.invoiceNote?.trim() || `${plan.name} Plan (${billingCycle}) Initial Billing`,
        periodStart: startsAt,
        periodEnd: endsAt,
        paidAt: initialChargeStatus === SubscriptionChargeStatus.SUCCEEDED ? startsAt : null,
        failedAt: initialChargeStatus === SubscriptionChargeStatus.FAILED ? startsAt : null,
        initiatedByUserId: actorUserId,
      });

      await tx.taxRule.createMany({
        data: taxRulesData.map((rule) => ({
          restaurantId: restaurant.id,
          branchId: null,
          name: rule.name,
          rate: rule.rate,
          calculationType: rule.calculationType,
        })),
      });

      await recordAuditLog(tx, {
        actorUserId,
        restaurantId: restaurant.id,
        action: 'RESTAURANT_CREATED',
        entityType: 'Restaurant',
        entityId: restaurant.id,
        metadata: {
          name: restaurant.name,
          slug: restaurant.slug,
          planCode: plan.code,
          billingCycle,
          accountStatus,
          ownerEmail: ownerUser.email,
          emailVerified: Boolean(input.emailVerificationId),
        },
      });

      const serializedRestaurant = serializeSuperAdminRestaurant({
        ...restaurant,
        branches: [branch],
        subscriptions: [{ ...subscription, plan }],
        memberships: [
          {
            role: RestaurantRole.OWNER,
            user: {
              email: ownerUser.email,
              displayName: ownerUser.displayName,
            },
          },
        ],
        taxRules: taxRulesData,
      });

      return {
        restaurant: serializedRestaurant,
        branch: serializedRestaurant?.branches?.[0] ?? {
          id: `${serializedRestaurant?.publicId ?? restaurant.id}-B1`,
          name: branch.name,
        },
        owner: {
          email: ownerUser.email,
          displayName: ownerUser.displayName,
        },
        subscription: serializeSuperAdminSubscription(
          subscription,
          serializedRestaurant?.publicId ?? restaurant.id,
          0
        ),
      };
    });
  }

  async updateRestaurant(
    restaurantIdentifier: string,
    input: UpdateRestaurantInput,
    actorUserId: string
  ) {
    const restaurantId = await this.resolveRestaurantId(restaurantIdentifier);
    const existing = await prisma.restaurant.findUnique({
      where: { id: restaurantId },
      include: {
        branches: { take: 1, orderBy: { createdAt: 'asc' } },
        memberships: {
          where: { role: RestaurantRole.OWNER, status: 'ACTIVE' },
          include: { user: true },
        },
        subscriptions: {
          take: 1,
          orderBy: { createdAt: 'desc' },
          include: { plan: true },
        },
      },
    });
    if (!existing) {
      throw new NotFoundError('Restaurant not found');
    }

    const slugChanged = input.slug !== undefined && input.slug !== existing.slug;
    if (slugChanged) {
      if (!input.confirmSlugChange) {
        throw new ConflictError('Confirm the URL change before saving. Existing links and QR codes may stop working.');
      }
      const occupiedSlug = await prisma.restaurant.findUnique({ where: { slug: input.slug } });
      if (occupiedSlug) {
        throw new ConflictError('This restaurant URL is already in use.');
      }
    }

    const nextAccountStatus =
      input.accountStatus ??
      (input.status ? (input.status === RestaurantStatus.ACTIVE ? 'ACTIVE' : 'INACTIVE') : undefined);
    const nextStatus =
      input.status || input.accountStatus
        ? resolveEffectiveRestaurantStatus(nextAccountStatus, input.status)
        : undefined;

    const requestedOwnerEmail = input.ownerEmail?.toLowerCase().trim();
    const ownerMembership = existing.memberships?.[0];
    if (
      requestedOwnerEmail &&
      ownerMembership?.user &&
      requestedOwnerEmail !== ownerMembership.user.email.toLowerCase()
    ) {
      const duplicateUser = await prisma.user.findUnique({
        where: { email: requestedOwnerEmail },
      });
      if (duplicateUser && duplicateUser.id !== ownerMembership.user.id) {
        throw new ConflictError(`Owner email "${requestedOwnerEmail}" is already registered`);
      }
    }

    let nextPlan: { id: string; code: string; price: Prisma.Decimal; billingPeriod: string } | null =
      null;
    if (input.subscriptionPlanCode) {
      nextPlan = await prisma.subscriptionPlan.findUnique({
        where: { code: input.subscriptionPlanCode.toUpperCase() },
      });
      if (!nextPlan) {
        throw new NotFoundError(`Subscription plan "${input.subscriptionPlanCode}" not found`);
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const updatedRestaurant = await tx.restaurant.update({
        where: { id: restaurantId },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(slugChanged ? { slug: input.slug } : {}),
          ...(input.logoUrl !== undefined ? { logoUrl: input.logoUrl } : {}),
          ...(input.businessType !== undefined ? { businessType: input.businessType } : {}),
          ...(input.contactEmail !== undefined ? { contactEmail: input.contactEmail } : {}),
          ...(input.contactPhone !== undefined ? { contactPhone: input.contactPhone } : {}),
          ...(input.ownerPhone !== undefined ? { ownerPhone: input.ownerPhone } : {}),
          ...(nextStatus !== undefined ? { status: nextStatus } : {}),
          ...(nextAccountStatus !== undefined ? { accountStatus: nextAccountStatus } : {}),
          ...(input.payAtRestaurantEnabled !== undefined
            ? { payAtRestaurantEnabled: input.payAtRestaurantEnabled }
            : {}),
          ...(input.otpVerificationEnabled !== undefined
            ? { otpVerificationEnabled: input.otpVerificationEnabled }
            : {}),
        },
      });

      const primaryBranch = existing.branches?.[0];
      if (
        primaryBranch &&
        (input.city !== undefined ||
          input.addressLine1 !== undefined ||
          input.state !== undefined ||
          input.pincode !== undefined)
      ) {
        await tx.branch.update({
          where: { id: primaryBranch.id },
          data: {
            ...(input.city !== undefined ? { city: input.city } : {}),
            ...(input.addressLine1 !== undefined ? { addressLine1: input.addressLine1 } : {}),
            ...(input.state !== undefined ? { state: input.state } : {}),
            ...(input.pincode !== undefined ? { pincode: input.pincode } : {}),
          },
        });
      }

      if (ownerMembership?.user && (input.ownerName !== undefined || requestedOwnerEmail !== undefined)) {
        await tx.user.update({
          where: { id: ownerMembership.user.id },
          data: {
            ...(input.ownerName !== undefined ? { displayName: input.ownerName } : {}),
            ...(requestedOwnerEmail !== undefined ? { email: requestedOwnerEmail } : {}),
          },
        });
      }

      const latestSub = existing.subscriptions?.[0];
      if ((nextPlan || input.billingCycle) && latestSub) {
        const planIdToUse = nextPlan?.id ?? latestSub.planId;
        const cycleToUse = input.billingCycle ?? latestSub.billingCycle ?? 'MONTHLY';
        const changedPlanOrCycle =
          planIdToUse !== latestSub.planId || cycleToUse !== latestSub.billingCycle;

        if (changedPlanOrCycle) {
          if (latestSub.status === SubscriptionStatus.ACTIVE || latestSub.status === SubscriptionStatus.TRIAL) {
            await tx.restaurantSubscription.updateMany({
              where: {
                restaurantId,
                status: { in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL] },
              },
              data: { status: SubscriptionStatus.CANCELLED },
            });
          }

          const startsAt = new Date();
          const endsAt = new Date(
            new Date(startsAt).setMonth(startsAt.getMonth() + (cycleToUse === 'ANNUAL' ? 12 : 1))
          );

          await tx.restaurantSubscription.create({
            data: {
              restaurantId,
              planId: planIdToUse,
              status: latestSub.status,
              billingCycle: cycleToUse,
              customMonthlyPrice: nextPlan ? null : latestSub.customMonthlyPrice,
              customAnnualPrice: nextPlan ? null : latestSub.customAnnualPrice,
              paymentStatus: latestSub.paymentStatus ?? 'PAID',
              startsAt,
              endsAt,
              providerReference: 'Updated from restaurant workspace settings',
            },
          });
        }
      }

      const action =
        nextStatus && nextStatus !== existing.status
          ? 'RESTAURANT_STATUS_CHANGED'
          : 'RESTAURANT_UPDATED';

      await recordAuditLog(tx, {
        actorUserId,
        restaurantId,
        action,
        entityType: 'Restaurant',
        entityId: restaurantId,
        metadata: {
          previousStatus: existing.status,
          newStatus: updatedRestaurant.status,
          accountStatus: updatedRestaurant.accountStatus,
          ...(slugChanged ? { previousSlug: existing.slug, newSlug: updatedRestaurant.slug } : {}),
          changes: input as Prisma.InputJsonValue,
        },
      });

      invalidateGuestMenuCache(restaurantId);
      return updatedRestaurant;
    });
    realtimeEmitter.emitRestaurantUpdated(restaurantId, {
      action: nextStatus && nextStatus !== existing.status ? 'RESTAURANT_STATUS_CHANGED' : 'RESTAURANT_UPDATED',
      status: updated.status,
      payAtRestaurantEnabled: updated.payAtRestaurantEnabled,
    });
    if (
      updated.status !== existing.status &&
      updated.status === RestaurantStatus.INACTIVE &&
      typeof (realtimeEmitter as any).evictRestaurantStaffSockets === 'function'
    ) {
      await realtimeEmitter.evictRestaurantStaffSockets(restaurantId, 'RESTAURANT_SUSPENDED');
    }
    return serializeSuperAdminRestaurant(updated);
  }

  async listPlans() {
    const plans = await prisma.subscriptionPlan.findMany({
      orderBy: { price: 'asc' },
      include: {
        _count: { select: { subscriptions: true } },
      },
    });
    return plans.map((plan) => serializeSuperAdminPlan(plan));
  }

  async createPlan(input: CreatePlanInput, actorUserId: string) {
    const existing = await prisma.subscriptionPlan.findUnique({ where: { code: input.code } });
    if (existing) {
      throw new ConflictError(`Plan code "${input.code}" already exists`);
    }

    const plan = await prisma.$transaction(async (tx) => {
      const mergedFeatureConfig = {
        ...(input.featureConfig ?? {}),
        ...(input.publicListing ? { publicListing: input.publicListing } : {}),
      };
      const created = await tx.subscriptionPlan.create({
        data: {
          name: input.name,
          code: input.code,
          price: input.price,
          annualPrice: input.annualPrice ?? input.price * 10,
          billingPeriod: input.billingPeriod,
          status: input.status ?? 'ACTIVE',
          featureConfig: mergedFeatureConfig as Prisma.InputJsonValue,
        },
        include: {
          _count: { select: { subscriptions: true } },
        },
      });

      await recordAuditLog(tx, {
        actorUserId,
        action: 'SUBSCRIPTION_PLAN_CREATED',
        entityType: 'SubscriptionPlan',
        entityId: created.id,
        metadata: { code: created.code, price: created.price.toString() },
      });

      return created;
    });
    invalidatePublicPlansCache();
    return serializeSuperAdminPlan(plan);
  }

  async deletePlan(planIdentifier: string, actorUserId: string) {
    const trimmed = planIdentifier.trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed);
    const existing = await prisma.subscriptionPlan.findUnique({
      where: isUuid ? { id: trimmed } : { code: trimmed.toUpperCase() },
      include: { _count: { select: { subscriptions: true } } },
    });
    if (!existing) {
      throw new NotFoundError('Subscription plan not found');
    }
    if (existing.code === 'FREE_TRIAL') {
      throw new ConflictError('The system FREE_TRIAL plan cannot be deleted.');
    }
    if (existing._count.subscriptions > 0) {
      throw new ConflictError(
        `Cannot delete "${existing.name}" because ${existing._count.subscriptions} restaurant subscription(s) reference it. Set it to Inactive instead.`
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.subscriptionPlan.delete({ where: { id: existing.id } });
      await recordAuditLog(tx, {
        actorUserId,
        action: 'SUBSCRIPTION_PLAN_DELETED',
        entityType: 'SubscriptionPlan',
        entityId: existing.id,
        metadata: { code: existing.code, name: existing.name },
      });
    });

    invalidatePublicPlansCache();
    return { deleted: true, code: existing.code, name: existing.name };
  }

  async updatePlan(planIdentifier: string, input: UpdatePlanInput, actorUserId: string) {
    const trimmed = planIdentifier.trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed);
    const existing = await prisma.subscriptionPlan.findUnique({
      where: isUuid ? { id: trimmed } : { code: trimmed.toUpperCase() },
    });
    if (!existing) {
      throw new NotFoundError('Subscription plan not found');
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (input.publicListing || input.featureConfig || input.featureConfigPatch) {
        // Keep publication consent independent from entitlement replacements. A stale
        // feature editor must never republish a tier that another admin has hidden.
        const config = input.featureConfig
          ? Prisma.sql`(${JSON.stringify(input.featureConfig)}::jsonb - 'publicListing')`
          : Prisma.sql`CASE WHEN jsonb_typeof(feature_config) = 'object' THEN feature_config ELSE '{}'::jsonb END`;
        const listing = input.publicListing
          ? Prisma.sql`jsonb_build_object('publicListing', ${JSON.stringify(input.publicListing)}::jsonb)`
          : Prisma.sql`CASE WHEN feature_config ? 'publicListing'
              THEN jsonb_build_object('publicListing', feature_config->'publicListing') ELSE '{}'::jsonb END`;
        const patch = Prisma.sql`${JSON.stringify(input.featureConfigPatch ?? {})}::jsonb`;
        await tx.$executeRaw`
          UPDATE subscription_plans
          SET feature_config = ${config} || ${patch} || ${listing}
          WHERE id = ${existing.id}`;
      }
      const nextPlan = await tx.subscriptionPlan.update({
        where: { id: existing.id },
        data: {
          name: input.name,
          price: input.price,
          ...(input.annualPrice !== undefined ? { annualPrice: input.annualPrice } : {}),
          billingPeriod: input.billingPeriod,
          status: input.status,
        },
      });

      await recordAuditLog(tx, {
        actorUserId,
        action: 'SUBSCRIPTION_PLAN_UPDATED',
        entityType: 'SubscriptionPlan',
        entityId: existing.id,
        metadata: {
          code: existing.code,
          previousPrice: existing.price.toString(),
          newPrice: nextPlan.price.toString(),
          annualPrice: nextPlan.annualPrice?.toString() ?? null,
          changedFields: Object.keys(input),
          featureFields: Object.keys(input.featureConfigPatch ?? {}),
        },
      });

      return nextPlan;
    });
    invalidatePublicPlansCache();
    return serializeSuperAdminPlan(updated);
  }

  async assignSubscription(
    restaurantIdentifier: string,
    input: AssignSubscriptionInput,
    actorUserId: string
  ) {
    const restaurantId = await this.resolveRestaurantId(restaurantIdentifier);
    const planKey = (input.planId ?? input.planCode ?? '').trim();
    const isPlanUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(planKey);

    const [restaurant, plan] = await Promise.all([
      prisma.restaurant.findUnique({ where: { id: restaurantId } }),
      prisma.subscriptionPlan.findUnique({
        where: isPlanUuid ? { id: planKey } : { code: planKey.toUpperCase() },
      }),
    ]);

    if (!restaurant) {
      throw new NotFoundError('Restaurant not found');
    }
    if (!plan) {
      throw new NotFoundError('Subscription plan not found');
    }

    const billingCycle = input.billingCycle ?? (plan.billingPeriod === 'ANNUAL' ? 'ANNUAL' : 'MONTHLY');
    const startsAt = input.startsAt ? new Date(input.startsAt) : new Date();
    const endsAt =
      input.endsAt === null
        ? null
        : input.endsAt
        ? new Date(input.endsAt)
        : new Date(new Date(startsAt).setMonth(startsAt.getMonth() + (billingCycle === 'ANNUAL' ? 12 : 1)));

    const subscription = await prisma.$transaction(async (tx) => {
      if (input.status === SubscriptionStatus.ACTIVE || input.status === SubscriptionStatus.TRIAL) {
        await tx.restaurantSubscription.updateMany({
          where: {
            restaurantId,
            status: { in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL] },
          },
          data: { status: SubscriptionStatus.CANCELLED },
        });
      }

      const subscription = await tx.restaurantSubscription.create({
        data: {
          restaurantId,
          planId: plan.id,
          status: input.status,
          billingCycle,
          customMonthlyPrice: input.customMonthlyPrice ?? null,
          customAnnualPrice: input.customAnnualPrice ?? null,
          paymentStatus: input.paymentStatus ?? 'PAID',
          startsAt,
          endsAt,
          nextBillingAt: endsAt,
          providerReference: input.providerReference ?? null,
        },
        include: { plan: true },
      });

      const assignedPricing = computeAuthoritativePlanPriceInr(plan, subscription, billingCycle);
      const assignedPaymentStatus = (input.paymentStatus ?? 'PAID').toUpperCase();
      const chargeStatus =
        assignedPaymentStatus === 'OVERDUE'
          ? SubscriptionChargeStatus.FAILED
          : assignedPaymentStatus === 'PENDING'
          ? SubscriptionChargeStatus.PENDING
          : SubscriptionChargeStatus.SUCCEEDED;

      await recordSubscriptionLedgerTx(tx, {
        restaurantId,
        publicId: (restaurant as any).publicId ?? restaurant.id,
        subscriptionId: subscription.id,
        planId: plan.id,
        amountInr: assignedPricing.amountInr,
        billingCycle,
        status: chargeStatus,
        paymentMethod: 'MANUAL_SUPER_ADMIN',
        methodSummary:
          input.providerReference?.trim() ||
          `${plan.name} Plan (${billingCycle}) Assigned by Super Admin`,
        periodStart: startsAt,
        periodEnd: endsAt,
        paidAt: chargeStatus === SubscriptionChargeStatus.SUCCEEDED ? new Date() : null,
        failedAt: chargeStatus === SubscriptionChargeStatus.FAILED ? new Date() : null,
        failureReason: chargeStatus === SubscriptionChargeStatus.FAILED ? 'Marked overdue by Super Admin' : null,
        initiatedByUserId: actorUserId,
      });

      await recordAuditLog(tx, {
        actorUserId,
        restaurantId,
        action: 'SUBSCRIPTION_ASSIGNED',
        entityType: 'RestaurantSubscription',
        entityId: subscription.id,
        metadata: {
          planCode: plan.code,
          billingCycle,
          status: subscription.status,
          paymentStatus: subscription.paymentStatus,
          endsAt: subscription.endsAt?.toISOString() ?? null,
        },
      });

      invalidateGuestMenuCache(restaurantId);
      return subscription;
    });
    realtimeEmitter.emitRestaurantUpdated(restaurantId, {
      action: 'SUBSCRIPTION_ASSIGNED',
      status: subscription.status,
    });
    return serializeSuperAdminSubscription(
      subscription,
      (restaurant as any).publicId ?? restaurant.id,
      0
    );
  }

  async listAuditLogs(query: { restaurantId?: string; limit: number; offset: number }) {
    const resolvedRestaurantId = query.restaurantId
      ? await this.resolveRestaurantId(query.restaurantId)
      : undefined;
    const where: Prisma.AuditLogWhereInput = resolvedRestaurantId
      ? { restaurantId: resolvedRestaurantId }
      : {};

    const [items, total, publicIdMap] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        take: query.limit,
        skip: query.offset,
        orderBy: { createdAt: 'desc' },
        include: {
          actorUser: { select: { id: true, email: true, displayName: true } },
          restaurant: { select: { id: true, publicId: true, name: true, slug: true } },
        },
      }),
      prisma.auditLog.count({ where }),
      this.getPublicIdMapByInternalIds(),
    ]);

    return {
      items: items.map((log: any) => serializeSuperAdminAuditLog(log, publicIdMap)),
      total,
      limit: query.limit,
      offset: query.offset,
    };
  }
}

export const superAdminService = new SuperAdminService();
