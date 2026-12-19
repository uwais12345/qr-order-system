import {
  MerchantOnboardingStatus,
  PaymentGatewayProvider,
  PaymentStatus,
  Prisma,
} from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { env } from '../../config/env.js';
import { realtimeEmitter } from '../../realtime/realtimeEmitter.js';
import { recordAuditLog } from '../../utils/audit.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { invalidateGuestMenuCache } from '../guest/guestSession.service.js';
import { PaymentGatewayAdapter, paymentGatewayAdapter } from './paymentProvider.js';
import {
  ConnectRouteAccountInput,
  SuperAdminPaymentAccessInput,
  UpdateRestaurantPaymentSettingsInput,
} from './payment.schema.js';
import {
  evaluateGuestPaymentMethods,
  mapRazorpayActivationStatus,
  maskLast4,
} from './paymentValidation.service.js';

export class PaymentConfigurationService {
  constructor(private readonly gateway: PaymentGatewayAdapter = paymentGatewayAdapter) {}

  private serializeConfigDto(
    restaurant: {
      id: string;
      name: string;
      slug: string;
      payAtRestaurantEnabled: boolean;
    },
    config: {
      id?: string;
      provider?: PaymentGatewayProvider;
      linkedAccountId?: string | null;
      onboardingStatus?: MerchantOnboardingStatus;
      onlinePaymentEnabled?: boolean;
      platformSuspended?: boolean;
      suspensionReason?: string | null;
      legalBusinessName?: string | null;
      businessType?: string | null;
      panLast4?: string | null;
      gstin?: string | null;
      contactEmail?: string | null;
      contactPhone?: string | null;
      bankBeneficiaryName?: string | null;
      bankAccountLast4?: string | null;
      bankIfsc?: string | null;
      pendingRequirements?: unknown;
      connectionError?: string | null;
      tncAccepted?: boolean;
      tncAcceptedAt?: Date | null;
      platformFeeBps?: number;
      settlementHoldHours?: number;
      lastVerifiedAt?: Date | null;
      lastPaymentSuccessAt?: Date | null;
      disconnectedAt?: Date | null;
      createdAt?: Date;
      updatedAt?: Date;
    } | null
  ) {
    const effectiveStatus = config?.onboardingStatus ?? MerchantOnboardingStatus.NOT_CONFIGURED;
    const onlinePaymentEnabled = Boolean(config?.onlinePaymentEnabled);
    const platformSuspended = Boolean(config?.platformSuspended);
    const availability = evaluateGuestPaymentMethods({
      payAtRestaurantEnabled: restaurant.payAtRestaurantEnabled,
      paymentConfig: config
        ? {
            onboardingStatus: effectiveStatus,
            linkedAccountId: config.linkedAccountId ?? null,
            onlinePaymentEnabled,
            platformSuspended,
            suspensionReason: config.suspensionReason,
          }
        : null,
    });

    return {
      restaurantId: restaurant.id,
      restaurantName: restaurant.name,
      restaurantSlug: restaurant.slug,
      provider: config?.provider ?? PaymentGatewayProvider.RAZORPAY,
      gatewayConfiguredOnServer: this.gateway.isGatewayConfigured(),
      customerOnlinePaymentsEnabled: env.IS_CUSTOMER_ONLINE_PAYMENTS_ENABLED,
      linkedAccountId: config?.linkedAccountId ?? null,
      onboardingStatus: effectiveStatus,
      onlinePaymentEnabled: env.IS_CUSTOMER_ONLINE_PAYMENTS_ENABLED ? onlinePaymentEnabled : false,
      payAtRestaurantEnabled: availability.payAtRestaurantAvailable,
      platformSuspended,
      suspensionReason: config?.suspensionReason ?? null,
      isOnlineCheckoutReady: availability.onlinePaymentAvailable,
      availablePaymentMethods: availability.availablePaymentMethods,
      unavailableReason: availability.unavailableReason,
      legalBusinessName: config?.legalBusinessName ?? null,
      businessType: config?.businessType ?? null,
      panLast4: config?.panLast4 ?? null,
      gstin: config?.gstin ?? null,
      contactEmail: config?.contactEmail ?? null,
      contactPhone: config?.contactPhone ?? null,
      bankBeneficiaryName: config?.bankBeneficiaryName ?? null,
      bankAccountLast4: config?.bankAccountLast4 ?? null,
      bankIfsc: config?.bankIfsc ?? null,
      pendingRequirements: Array.isArray(config?.pendingRequirements)
        ? config?.pendingRequirements
        : [],
      connectionError: config?.connectionError ?? null,
      tncAccepted: Boolean(config?.tncAccepted),
      tncAcceptedAt: config?.tncAcceptedAt ?? null,
      platformFeeBps: config?.platformFeeBps ?? 0,
      settlementHoldHours: config?.settlementHoldHours ?? 0,
      lastVerifiedAt: config?.lastVerifiedAt ?? null,
      lastPaymentSuccessAt: config?.lastPaymentSuccessAt ?? null,
      disconnectedAt: config?.disconnectedAt ?? null,
      updatedAt: config?.updatedAt ?? null,
    };
  }

  async getRestaurantPaymentSettings(restaurantId: string) {
    const restaurant = await prisma.restaurant.findUnique({
      where: { id: restaurantId },
      include: {
        paymentConfig: true,
        paymentAudits: {
          take: 15,
          orderBy: { createdAt: 'desc' },
          include: {
            actor: { select: { id: true, displayName: true, email: true } },
          },
        },
      },
    });

    if (!restaurant) {
      throw new NotFoundError('Restaurant not found');
    }

    const latestSucceeded = await prisma.payment.findFirst({
      where: { restaurantId, status: PaymentStatus.SUCCEEDED },
      orderBy: { verifiedAt: 'desc' },
      select: { verifiedAt: true },
    });

    const dto = this.serializeConfigDto(restaurant, restaurant.paymentConfig);
    return {
      ...dto,
      lastPaymentSuccessAt: dto.lastPaymentSuccessAt ?? latestSucceeded?.verifiedAt ?? null,
      auditLogs: restaurant.paymentAudits ?? [],
    };
  }

  async connectRazorpayRouteAccount(
    restaurantId: string,
    input: ConnectRouteAccountInput,
    actorUserId: string,
    clientIp?: string
  ) {
    if (!env.IS_CUSTOMER_ONLINE_PAYMENTS_ENABLED) {
      throw new BadRequestError(
        'Razorpay Route linked-account onboarding is disabled while Pay at Restaurant only mode is active.'
      );
    }

    const restaurant = await prisma.restaurant.findUnique({
      where: { id: restaurantId },
      include: { paymentConfig: true },
    });

    if (!restaurant) {
      throw new NotFoundError('Restaurant not found');
    }

    const existing = restaurant.paymentConfig;
    if (existing?.platformSuspended) {
      throw new ConflictError(
        'Online payment onboarding is blocked while platform suspension is active.'
      );
    }

    if (
      existing?.linkedAccountId &&
      existing.onboardingStatus === MerchantOnboardingStatus.ACTIVE
    ) {
      throw new ConflictError(
        'This restaurant already has an active linked Razorpay Route account.'
      );
    }

    const now = new Date();
    const panLast4 = maskLast4(input.pan);
    const bankLast4 = maskLast4(input.bankAccount.accountNumber);

    // Save non-sensitive masked onboarding metadata before provider call so audit/errors survive failures
    const baseData = {
      provider: PaymentGatewayProvider.RAZORPAY,
      legalBusinessName: input.legalBusinessName,
      businessType: input.businessType,
      panLast4,
      gstin: input.gstin ? input.gstin.toUpperCase() : null,
      contactEmail: input.contactEmail,
      contactPhone: input.contactPhone,
      bankBeneficiaryName: input.bankAccount.beneficiaryName,
      bankAccountLast4: bankLast4,
      bankIfsc: input.bankAccount.ifsc.toUpperCase(),
      tncAccepted: true,
      tncAcceptedAt: now,
      tncAcceptedIp: clientIp ?? null,
      disconnectedAt: null,
    };

    try {
      let linkedAccountId = existing?.linkedAccountId ?? null;
      let stakeholderId = existing?.stakeholderId ?? null;
      let productConfigId = existing?.productConfigId ?? null;
      let accountStatus: string | undefined;
      let productStatus = 'requested';
      let requirements: unknown[] = [];

      if (!linkedAccountId) {
        const accountRes = await this.gateway.createLinkedAccount({
          email: input.contactEmail,
          phone: input.contactPhone,
          referenceId: restaurant.id,
          legalBusinessName: input.legalBusinessName,
          customerFacingBusinessName: input.customerFacingBusinessName || restaurant.name,
          businessType: input.businessType,
          contactName: input.contactName,
          pan: input.pan,
          gstin: input.gstin || undefined,
          address: input.address,
        });
        linkedAccountId = accountRes.linkedAccountId;
        accountStatus = accountRes.accountStatus;
        requirements = accountRes.requirements ?? [];

        // Persist linkedAccountId immediately so retries never orphan sub-accounts in Razorpay
        await prisma.restaurantPaymentConfig.upsert({
          where: { restaurantId },
          create: {
            restaurantId,
            ...baseData,
            linkedAccountId,
            onboardingStatus: MerchantOnboardingStatus.ONBOARDING_PENDING,
            connectionError: null,
          },
          update: {
            ...baseData,
            linkedAccountId,
            onboardingStatus: MerchantOnboardingStatus.ONBOARDING_PENDING,
            connectionError: null,
          },
        });
      } else {
        const accountRes = await this.gateway.fetchLinkedAccount(linkedAccountId);
        accountStatus = accountRes.accountStatus;
        requirements = accountRes.requirements ?? [];
      }

      if (!stakeholderId) {
        const stakeholderRes = await this.gateway.createStakeholder(linkedAccountId, {
          name: input.contactName,
          email: input.contactEmail,
          phone: input.contactPhone,
          pan: input.pan,
          executive: true,
        });
        stakeholderId = stakeholderRes.stakeholderId;
      }

      if (!productConfigId) {
        const productReqRes = await this.gateway.requestRouteProduct(
          linkedAccountId,
          input.tncAccepted,
          clientIp
        );
        productConfigId = productReqRes.productConfigId;
        productStatus = productReqRes.activationStatus;
        if (productReqRes.requirements && productReqRes.requirements.length > 0) {
          requirements = productReqRes.requirements;
        }
      }

      const settledProductRes = await this.gateway.configureRouteSettlement(
        linkedAccountId,
        productConfigId,
        {
          beneficiaryName: input.bankAccount.beneficiaryName,
          accountNumber: input.bankAccount.accountNumber,
          ifsc: input.bankAccount.ifsc,
          tncAccepted: input.tncAccepted,
          ip: clientIp,
        }
      );
      productStatus = settledProductRes.activationStatus;
      if (settledProductRes.requirements && settledProductRes.requirements.length > 0) {
        requirements = settledProductRes.requirements;
      }

      const mappedStatus = mapRazorpayActivationStatus(productStatus, accountStatus);
      const canEnableOnline = mappedStatus === MerchantOnboardingStatus.ACTIVE;

      const updatedConfig = await prisma.$transaction(async (tx) => {
        const saved = await tx.restaurantPaymentConfig.upsert({
          where: { restaurantId },
          create: {
            restaurantId,
            ...baseData,
            linkedAccountId,
            stakeholderId,
            productConfigId,
            onboardingStatus: mappedStatus,
            onlinePaymentEnabled: canEnableOnline,
            pendingRequirements: requirements as Prisma.InputJsonValue,
            connectionError: null,
            lastVerifiedAt: now,
          },
          update: {
            ...baseData,
            linkedAccountId,
            stakeholderId,
            productConfigId,
            onboardingStatus: mappedStatus,
            onlinePaymentEnabled: canEnableOnline ? existing?.onlinePaymentEnabled ?? true : false,
            pendingRequirements: requirements as Prisma.InputJsonValue,
            connectionError: null,
            lastVerifiedAt: now,
          },
        });

        await tx.paymentAuditLog.create({
          data: {
            restaurantId,
            actorId: actorUserId,
            action: 'RAZORPAY_ROUTE_ONBOARDING_SUBMITTED',
            previousValue: existing
              ? { onboardingStatus: existing.onboardingStatus, linkedAccountId: existing.linkedAccountId }
              : Prisma.JsonNull,
            newValue: {
              onboardingStatus: saved.onboardingStatus,
              linkedAccountId: saved.linkedAccountId,
              bankAccountLast4: saved.bankAccountLast4,
              bankIfsc: saved.bankIfsc,
            },
          },
        });

        await recordAuditLog(tx, {
          actorUserId,
          restaurantId,
          action: 'PAYMENT_ONBOARDING_SUBMITTED',
          entityType: 'RestaurantPaymentConfig',
          entityId: saved.id,
          metadata: {
            provider: saved.provider,
            onboardingStatus: saved.onboardingStatus,
            linkedAccountId: saved.linkedAccountId,
          },
        });

        return saved;
      });

      invalidateGuestMenuCache(restaurantId);
      realtimeEmitter.emitRestaurantUpdated(restaurantId, {
        action: 'PAYMENT_CONFIG_UPDATED',
        onboardingStatus: updatedConfig.onboardingStatus,
      });

      return this.serializeConfigDto(restaurant, updatedConfig);
    } catch (error) {
      const errorMsg =
        error instanceof Error ? error.message : 'Unable to connect Razorpay Route account';

      await prisma.$transaction(async (tx) => {
        await tx.restaurantPaymentConfig.upsert({
          where: { restaurantId },
          create: {
            restaurantId,
            ...baseData,
            onboardingStatus: existing?.linkedAccountId
              ? existing.onboardingStatus
              : MerchantOnboardingStatus.NOT_CONFIGURED,
            connectionError: errorMsg,
          },
          update: {
            ...baseData,
            connectionError: errorMsg,
          },
        });

        await tx.paymentAuditLog.create({
          data: {
            restaurantId,
            actorId: actorUserId,
            action: 'RAZORPAY_ROUTE_ONBOARDING_FAILED',
            newValue: { error: errorMsg },
          },
        });
      });

      throw error;
    }
  }

  async syncOnboardingStatus(restaurantId: string, actorUserId: string) {
    const restaurant = await prisma.restaurant.findUnique({
      where: { id: restaurantId },
      include: { paymentConfig: true },
    });

    if (!restaurant) {
      throw new NotFoundError('Restaurant not found');
    }

    const config = restaurant.paymentConfig;
    if (!config || !config.linkedAccountId) {
      throw new BadRequestError('No Razorpay linked account is connected for this restaurant.');
    }

    if (config.onboardingStatus === MerchantOnboardingStatus.DISCONNECTED) {
      throw new BadRequestError('This linked account has been disconnected. Reconnect to sync status.');
    }

    const accountRes = await this.gateway.fetchLinkedAccount(config.linkedAccountId);
    let productRes = null;
    if (config.productConfigId) {
      productRes = await this.gateway.fetchRouteProduct(
        config.linkedAccountId,
        config.productConfigId
      );
    }

    const mappedStatus = mapRazorpayActivationStatus(
      productRes?.activationStatus,
      accountRes.accountStatus
    );
    const requirements = productRes?.requirements ?? accountRes.requirements ?? [];
    const now = new Date();

    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.restaurantPaymentConfig.update({
        where: { id: config.id },
        data: {
          onboardingStatus: mappedStatus,
          pendingRequirements: requirements as Prisma.InputJsonValue,
          connectionError: null,
          lastVerifiedAt: now,
          ...(mappedStatus !== MerchantOnboardingStatus.ACTIVE
            ? { onlinePaymentEnabled: false }
            : {}),
        },
      });

      if (saved.onboardingStatus !== config.onboardingStatus) {
        await tx.paymentAuditLog.create({
          data: {
            restaurantId,
            actorId: actorUserId,
            action: 'PAYMENT_ONBOARDING_STATUS_SYNCED',
            previousValue: { onboardingStatus: config.onboardingStatus },
            newValue: { onboardingStatus: saved.onboardingStatus },
          },
        });
      }

      return saved;
    });

    invalidateGuestMenuCache(restaurantId);
    realtimeEmitter.emitRestaurantUpdated(restaurantId, {
      action: 'PAYMENT_CONFIG_SYNCED',
      onboardingStatus: updated.onboardingStatus,
    });

    return this.serializeConfigDto(restaurant, updated);
  }

  async updateOwnerPaymentPreferences(
    restaurantId: string,
    input: UpdateRestaurantPaymentSettingsInput,
    actorUserId: string
  ) {
    const restaurant = await prisma.restaurant.findUnique({
      where: { id: restaurantId },
      include: { paymentConfig: true },
    });

    if (!restaurant) {
      throw new NotFoundError('Restaurant not found');
    }

    const existingConfig = restaurant.paymentConfig;
    if (!env.IS_CUSTOMER_ONLINE_PAYMENTS_ENABLED) {
      if (input.onlinePaymentEnabled === true) {
        throw new BadRequestError(
          'Customer online payments are currently disabled on the platform.'
        );
      }
      if (input.payAtRestaurantEnabled === false) {
        throw new BadRequestError(
          'Pay at Restaurant cannot be disabled while it is the only supported payment method.'
        );
      }
    }

    if (input.onlinePaymentEnabled === true) {
      if (existingConfig?.platformSuspended) {
        throw new BadRequestError(
          'Online payment cannot be enabled while platform suspension is active.'
        );
      }
      if (
        !existingConfig ||
        !existingConfig.linkedAccountId ||
        existingConfig.onboardingStatus !== MerchantOnboardingStatus.ACTIVE
      ) {
        throw new BadRequestError(
          'Complete and verify Razorpay Route merchant onboarding before enabling Online Payment.'
        );
      }
    }

    const result = await prisma.$transaction(async (tx) => {
      const nextPayAtRestaurant =
        input.payAtRestaurantEnabled !== undefined
          ? input.payAtRestaurantEnabled
          : restaurant.payAtRestaurantEnabled;

      const updatedRestaurant =
        input.payAtRestaurantEnabled !== undefined
          ? await tx.restaurant.update({
              where: { id: restaurantId },
              data: { payAtRestaurantEnabled: nextPayAtRestaurant },
            })
          : restaurant;

      const updatedConfig =
        input.onlinePaymentEnabled !== undefined
          ? await tx.restaurantPaymentConfig.upsert({
              where: { restaurantId },
              create: {
                restaurantId,
                onboardingStatus: MerchantOnboardingStatus.NOT_CONFIGURED,
                onlinePaymentEnabled: false,
              },
              update: {
                onlinePaymentEnabled: input.onlinePaymentEnabled,
              },
            })
          : existingConfig;

      await tx.paymentAuditLog.create({
        data: {
          restaurantId,
          actorId: actorUserId,
          action: 'PAYMENT_PREFERENCES_UPDATED',
          previousValue: {
            payAtRestaurantEnabled: restaurant.payAtRestaurantEnabled,
            onlinePaymentEnabled: existingConfig?.onlinePaymentEnabled ?? false,
          },
          newValue: {
            payAtRestaurantEnabled: updatedRestaurant.payAtRestaurantEnabled,
            onlinePaymentEnabled: updatedConfig?.onlinePaymentEnabled ?? false,
          },
        },
      });

      await recordAuditLog(tx, {
        actorUserId,
        restaurantId,
        action: 'PAYMENT_SETTINGS_UPDATED',
        entityType: 'RestaurantPaymentConfig',
        entityId: updatedConfig?.id ?? restaurantId,
        metadata: {
          payAtRestaurantEnabled: updatedRestaurant.payAtRestaurantEnabled,
          onlinePaymentEnabled: updatedConfig?.onlinePaymentEnabled ?? false,
        },
      });

      return { updatedRestaurant, updatedConfig };
    });

    invalidateGuestMenuCache(restaurantId);
    realtimeEmitter.emitRestaurantUpdated(restaurantId, {
      action: 'PAYMENT_PREFERENCES_UPDATED',
      payAtRestaurantEnabled: result.updatedRestaurant.payAtRestaurantEnabled,
      onlinePaymentEnabled: result.updatedConfig?.onlinePaymentEnabled ?? false,
    });

    return this.serializeConfigDto(result.updatedRestaurant, result.updatedConfig);
  }

  async disconnectLinkedAccount(restaurantId: string, actorUserId: string) {
    const restaurant = await prisma.restaurant.findUnique({
      where: { id: restaurantId },
      include: { paymentConfig: true },
    });

    if (!restaurant) {
      throw new NotFoundError('Restaurant not found');
    }

    const config = restaurant.paymentConfig;
    if (!config || config.onboardingStatus === MerchantOnboardingStatus.NOT_CONFIGURED) {
      throw new BadRequestError('No payment account is connected to disconnect.');
    }

    if (config.platformSuspended) {
      throw new ConflictError(
        'Cannot disconnect while account is suspended by platform administration.'
      );
    }

    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.restaurantPaymentConfig.update({
        where: { id: config.id },
        data: {
          onlinePaymentEnabled: false,
          onboardingStatus: MerchantOnboardingStatus.DISCONNECTED,
          disconnectedAt: now,
          connectionError: null,
        },
      });

      await tx.paymentAuditLog.create({
        data: {
          restaurantId,
          actorId: actorUserId,
          action: 'PAYMENT_ACCOUNT_DISCONNECTED',
          previousValue: {
            onboardingStatus: config.onboardingStatus,
            onlinePaymentEnabled: config.onlinePaymentEnabled,
            linkedAccountId: config.linkedAccountId,
          },
          newValue: {
            onboardingStatus: saved.onboardingStatus,
            onlinePaymentEnabled: false,
          },
        },
      });

      return saved;
    });

    invalidateGuestMenuCache(restaurantId);
    realtimeEmitter.emitRestaurantUpdated(restaurantId, {
      action: 'PAYMENT_ACCOUNT_DISCONNECTED',
      onboardingStatus: updated.onboardingStatus,
    });

    return this.serializeConfigDto(restaurant, updated);
  }

  async listRestaurantTransactions(restaurantId: string, limit = 25, offset = 0) {
    const where: Prisma.PaymentWhereInput = {
      order: { restaurantId },
    };

    const [items, total] = await Promise.all([
      prisma.payment.findMany({
        where,
        take: limit,
        skip: offset,
        orderBy: { createdAt: 'desc' },
        include: {
          order: {
            select: {
              id: true,
              orderNumber: true,
              status: true,
              grandTotal: true,
              customerName: true,
            },
          },
        },
      }),
      prisma.payment.count({ where }),
    ]);

    return {
      items: items.map((p) => ({
        id: p.id,
        orderId: p.orderId,
        orderNumber: p.order?.orderNumber ?? null,
        orderStatus: p.order?.status ?? null,
        customerName: p.order?.customerName ?? null,
        provider: p.provider,
        method: p.method,
        status: p.status,
        amount: p.amount.toString(),
        currency: p.currency,
        providerOrderRef: p.providerOrderRef,
        providerPaymentRef: p.providerPaymentRef,
        linkedAccountId: p.linkedAccountId,
        providerTransferRef: p.providerTransferRef,
        transferAmount: p.transferAmount?.toString() ?? null,
        platformFeeAmount: p.platformFeeAmount?.toString() ?? null,
        transferStatus: p.transferStatus,
        settlementStatus: p.settlementStatus,
        providerSettlementId: p.providerSettlementId,
        failureReason: p.failureReason,
        verifiedAt: p.verifiedAt,
        settledAt: p.settledAt,
        createdAt: p.createdAt,
      })),
      total,
      limit,
      offset,
    };
  }

  async listSuperAdminPaymentStatuses(filters: {
    onboardingStatus?: MerchantOnboardingStatus;
    platformSuspended?: boolean;
    search?: string;
  }) {
    const restaurants = await prisma.restaurant.findMany({
      where: filters.search
        ? {
            OR: [
              { name: { contains: filters.search, mode: 'insensitive' } },
              { slug: { contains: filters.search, mode: 'insensitive' } },
            ],
          }
        : undefined,
      orderBy: { createdAt: 'desc' },
      include: {
        paymentConfig: true,
      },
    });

    const lastPayments = await prisma.payment.groupBy({
      by: ['restaurantId'],
      where: {
        status: PaymentStatus.SUCCEEDED,
        restaurantId: { not: null },
      },
      _max: { verifiedAt: true },
      _sum: { amount: true },
      _count: { id: true },
    });

    const statsByRestaurant = new Map<
      string,
      { lastPaymentSuccessAt: Date | null; totalVolume: string; count: number }
    >();
    for (const row of lastPayments) {
      if (row.restaurantId) {
        statsByRestaurant.set(row.restaurantId, {
          lastPaymentSuccessAt: row._max.verifiedAt ?? null,
          totalVolume: row._sum.amount?.toString() ?? '0.00',
          count: row._count.id,
        });
      }
    }

    return restaurants
      .map((r) => {
        const dto = this.serializeConfigDto(r, r.paymentConfig);
        const stat = statsByRestaurant.get(r.id);
        return {
          ...dto,
          lastPaymentSuccessAt: dto.lastPaymentSuccessAt ?? stat?.lastPaymentSuccessAt ?? null,
          verifiedOnlineVolume: stat?.totalVolume ?? '0.00',
          verifiedPaymentCount: stat?.count ?? 0,
        };
      })
      .filter((row) => {
        if (filters.onboardingStatus && row.onboardingStatus !== filters.onboardingStatus) {
          return false;
        }
        if (
          filters.platformSuspended !== undefined &&
          row.platformSuspended !== filters.platformSuspended
        ) {
          return false;
        }
        return true;
      });
  }

  async updatePlatformPaymentAccess(
    restaurantId: string,
    input: SuperAdminPaymentAccessInput,
    actorUserId: string
  ) {
    const restaurant = await prisma.restaurant.findUnique({
      where: { id: restaurantId },
      include: { paymentConfig: true },
    });

    if (!restaurant) {
      throw new NotFoundError('Restaurant not found');
    }

    const existing = restaurant.paymentConfig;
    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      const nextSuspended =
        input.platformSuspended !== undefined
          ? input.platformSuspended
          : existing?.platformSuspended ?? false;

      const saved = await tx.restaurantPaymentConfig.upsert({
        where: { restaurantId },
        create: {
          restaurantId,
          onboardingStatus: MerchantOnboardingStatus.NOT_CONFIGURED,
          platformSuspended: nextSuspended,
          suspensionReason: nextSuspended ? input.suspensionReason ?? 'Suspended by Super Admin' : null,
          suspendedAt: nextSuspended ? now : null,
          suspendedByUserId: nextSuspended ? actorUserId : null,
          platformFeeBps: input.platformFeeBps ?? 0,
          settlementHoldHours: input.settlementHoldHours ?? 0,
        },
        update: {
          ...(input.platformSuspended !== undefined
            ? {
                platformSuspended: input.platformSuspended,
                suspensionReason: input.platformSuspended
                  ? input.suspensionReason ?? 'Suspended by Super Admin'
                  : null,
                suspendedAt: input.platformSuspended ? now : null,
                suspendedByUserId: input.platformSuspended ? actorUserId : null,
              }
            : {}),
          ...(input.platformFeeBps !== undefined ? { platformFeeBps: input.platformFeeBps } : {}),
          ...(input.settlementHoldHours !== undefined
            ? { settlementHoldHours: input.settlementHoldHours }
            : {}),
        },
      });

      await tx.paymentAuditLog.create({
        data: {
          restaurantId,
          actorId: actorUserId,
          action:
            input.platformSuspended === true
              ? 'PLATFORM_PAYMENT_SUSPENDED'
              : input.platformSuspended === false
              ? 'PLATFORM_PAYMENT_RESTORED'
              : 'PLATFORM_PAYMENT_GOVERNANCE_UPDATED',
          previousValue: existing
            ? {
                platformSuspended: existing.platformSuspended,
                suspensionReason: existing.suspensionReason,
                platformFeeBps: existing.platformFeeBps,
                settlementHoldHours: existing.settlementHoldHours,
              }
            : Prisma.JsonNull,
          newValue: {
            platformSuspended: saved.platformSuspended,
            suspensionReason: saved.suspensionReason,
            platformFeeBps: saved.platformFeeBps,
            settlementHoldHours: saved.settlementHoldHours,
          },
        },
      });

      await recordAuditLog(tx, {
        actorUserId,
        restaurantId,
        action:
          input.platformSuspended === true
            ? 'SUPER_ADMIN_PAYMENT_SUSPENDED'
            : input.platformSuspended === false
            ? 'SUPER_ADMIN_PAYMENT_RESTORED'
            : 'SUPER_ADMIN_PAYMENT_GOVERNANCE_UPDATED',
        entityType: 'RestaurantPaymentConfig',
        entityId: saved.id,
        metadata: {
          platformSuspended: saved.platformSuspended,
          suspensionReason: saved.suspensionReason,
          platformFeeBps: saved.platformFeeBps,
          settlementHoldHours: saved.settlementHoldHours,
        },
      });

      return saved;
    });

    invalidateGuestMenuCache(restaurantId);
    realtimeEmitter.emitRestaurantUpdated(restaurantId, {
      action: 'PLATFORM_PAYMENT_ACCESS_UPDATED',
      platformSuspended: updated.platformSuspended,
    });

    return this.serializeConfigDto(restaurant, updated);
  }
}

export const paymentConfigurationService = new PaymentConfigurationService();
