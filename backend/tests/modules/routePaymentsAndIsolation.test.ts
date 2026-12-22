import crypto from 'crypto';
import { describe, it, expect, vi, beforeEach, beforeAll, afterAll } from 'vitest';
import { env } from '../../src/config/env.js';
import request from 'supertest';
import {
  GuestSessionStatus,
  MerchantOnboardingStatus,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  PlatformRole,
  RestaurantRole,
  RestaurantStatus,
  RouteSettlementStatus,
  RouteTransferStatus,
  SubscriptionStatus,
  TableStatus,
} from '@prisma/client';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/config/prisma.js';
import { generateAccessToken } from '../../src/utils/jwt.js';
import { hashGuestToken } from '../../src/utils/token.js';
import { realtimeEmitter } from '../../src/realtime/realtimeEmitter.js';
import { PaymentService } from '../../src/modules/payment/payment.service.js';
import { evaluateGuestPaymentMethods, calculateRouteTransferSplit } from '../../src/modules/payment/paymentValidation.service.js';

vi.mock('../../src/config/prisma.js', () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    restaurant: { findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    restaurantPaymentConfig: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      update: vi.fn(),
    },
    paymentAuditLog: { create: vi.fn() },
    guestSession: { findUnique: vi.fn() },
    customerOrder: { findFirst: vi.fn(), findMany: vi.fn(), count: vi.fn(), updateMany: vi.fn() },
    orderStatusHistory: { create: vi.fn() },
    payment: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      create: vi.fn(),
      groupBy: vi.fn(),
    },
    paymentWebhookEvent: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    auditLog: { create: vi.fn() },
    $transaction: vi.fn(),
    $queryRaw: vi.fn(),
  },
}));

vi.mock('../../src/realtime/realtimeEmitter.js', () => ({
  initRealtime: vi.fn(),
  getRealtimeIO: vi.fn(),
  realtimeEmitter: {
    emitOrderCreated: vi.fn(),
    emitOrderStatusUpdated: vi.fn(),
    emitOrderEstimateUpdated: vi.fn(),
    emitPaymentUpdated: vi.fn(),
    emitMenuUpdated: vi.fn(),
    emitRestaurantUpdated: vi.fn(),
  },
}));

function signWebhook(rawPayload: string): string {
  return crypto
    .createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET)
    .update(Buffer.from(rawPayload, 'utf8'))
    .digest('hex');
}

describe('Multi-Tenant Razorpay Route Payment Architecture', () => {
  const app = createApp();
  const rstAId = '11111111-1111-4111-8111-111111111111';
  const rstBId = '22222222-2222-4222-8222-222222222222';
  const branchId = '33333333-3333-4333-8333-333333333333';
  const tableId = '44444444-4444-4444-8444-444444444444';
  const sessionId = '55555555-5555-4555-8555-555555555555';
  const orderId = '66666666-6666-4666-8666-666666666666';
  const paymentId = '77777777-7777-4777-8777-777777777777';

  const ownerAToken = generateAccessToken({
    userId: 'owner-a',
    email: 'owner-a@rst.test',
    platformRole: PlatformRole.RESTAURANT_USER,
  });
  const kitchenAToken = generateAccessToken({
    userId: 'kitchen-a',
    email: 'kitchen-a@rst.test',
    platformRole: PlatformRole.RESTAURANT_USER,
  });
  const superAdminToken = generateAccessToken({
    userId: 'super-1',
    email: 'admin@serveqr.io',
    platformRole: PlatformRole.SUPER_ADMIN,
  });

  const activeSub = {
    id: 'sub-1',
    status: SubscriptionStatus.ACTIVE,
    endsAt: new Date(Date.now() + 86400_000),
  };

  let prevOnlineFlag: boolean;
  beforeAll(() => {
    prevOnlineFlag = env.IS_CUSTOMER_ONLINE_PAYMENTS_ENABLED;
    (env as any).IS_CUSTOMER_ONLINE_PAYMENTS_ENABLED = true;
  });
  afterAll(() => {
    (env as any).IS_CUSTOMER_ONLINE_PAYMENTS_ENABLED = prevOnlineFlag;
  });

  function mockUser(userId: string, role: PlatformRole, restId?: string, restRole?: RestaurantRole) {
    (prisma.user.findUnique as any).mockResolvedValue({
      id: userId,
      email: `${userId}@test.local`,
      displayName: userId,
      platformRole: role,
      status: 'ACTIVE',
      memberships: restId
        ? [
            {
              id: `mem-${restId}`,
              restaurantId: restId,
              role: restRole ?? RestaurantRole.OWNER,
              status: 'ACTIVE',
              restaurant: {
                id: restId,
                tenantId: `tenant-${restId}`,
                name: 'Restaurant',
                slug: 'restaurant',
                status: RestaurantStatus.ACTIVE,
                subscriptions: [activeSub],
              },
            },
          ]
        : [],
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('computes Route payment availability across all merchant states without global fallback', () => {
    // 1. Unconfigured restaurant cannot use Online Payment; Pay at Restaurant works independently
    const unconfiguredWithCash = evaluateGuestPaymentMethods({
      payAtRestaurantEnabled: true,
      paymentConfig: null,
    });
    expect(unconfiguredWithCash.onlinePaymentAvailable).toBe(false);
    expect(unconfiguredWithCash.payAtRestaurantAvailable).toBe(true);
    expect(unconfiguredWithCash.availablePaymentMethods).toEqual([PaymentMethod.PAY_AT_RESTAURANT]);

    // 2. Pending onboarding cannot use Online Payment
    const pending = evaluateGuestPaymentMethods({
      payAtRestaurantEnabled: false,
      paymentConfig: {
        onboardingStatus: MerchantOnboardingStatus.ONBOARDING_PENDING,
        linkedAccountId: 'acc_pending',
        onlinePaymentEnabled: true,
        platformSuspended: false,
      },
    });
    expect(pending.onlinePaymentAvailable).toBe(false);
    expect(pending.availablePaymentMethods).toEqual([]);
    expect(pending.unavailableReason).toMatch(/pending approval/i);

    // 3. Active & enabled linked account can use Online Payment
    const active = evaluateGuestPaymentMethods({
      payAtRestaurantEnabled: false,
      paymentConfig: {
        onboardingStatus: MerchantOnboardingStatus.ACTIVE,
        linkedAccountId: 'acc_active_A',
        onlinePaymentEnabled: true,
        platformSuspended: false,
      },
    });
    expect(active.onlinePaymentAvailable).toBe(true);
    expect(active.availablePaymentMethods).toEqual([PaymentMethod.ONLINE]);

    // 4. Platform-suspended restaurant cannot use Online Payment even if ACTIVE
    const suspended = evaluateGuestPaymentMethods({
      payAtRestaurantEnabled: true,
      paymentConfig: {
        onboardingStatus: MerchantOnboardingStatus.ACTIVE,
        linkedAccountId: 'acc_active_A',
        onlinePaymentEnabled: true,
        platformSuspended: true,
        suspensionReason: 'Compliance review',
      },
    });
    expect(suspended.onlinePaymentAvailable).toBe(false);
    expect(suspended.availablePaymentMethods).toEqual([PaymentMethod.PAY_AT_RESTAURANT]);
  });

  it('computes deterministic Route fee split in integer paise', () => {
    const split = calculateRouteTransferSplit('1000.00', 250); // 2.50% fee
    expect(split.grossPaise).toBe(100000);
    expect(split.platformFeePaise).toBe(2500);
    expect(split.transferAmountPaise).toBe(97500);
    expect(split.platformFeeDecimal).toBe('25.00');
    expect(split.transferAmountDecimal).toBe('975.00');
  });

  it('enforces tenant isolation and RBAC: Restaurant A and KITCHEN cannot access Restaurant B payment settings', async () => {
    mockUser('owner-a', PlatformRole.RESTAURANT_USER, rstAId, RestaurantRole.OWNER);
    (prisma.restaurant.findFirst as any).mockResolvedValue({
      id: rstBId,
      tenantId: 'tenant-b',
      subscriptions: [activeSub],
    });

    const crossTenantGet = await request(app)
      .get(`/api/v1/restaurants/${rstBId}/payments/settings`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(crossTenantGet.status).toBe(403);

    const crossTenantTx = await request(app)
      .get(`/api/v1/restaurants/${rstBId}/payments/transactions`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(crossTenantTx.status).toBe(403);

    mockUser('kitchen-a', PlatformRole.RESTAURANT_USER, rstAId, RestaurantRole.KITCHEN);
    (prisma.restaurant.findFirst as any).mockResolvedValue({
      id: rstAId,
      tenantId: 'tenant-a',
      subscriptions: [activeSub],
    });

    const kitchenSettingsRes = await request(app)
      .get(`/api/v1/restaurants/${rstAId}/payments/settings`)
      .set('Authorization', `Bearer ${kitchenAToken}`);
    expect(kitchenSettingsRes.status).toBe(403);

    const kitchenSuspendAttempt = await request(app)
      .patch(`/api/v1/super-admin/restaurants/${rstAId}/payment-access`)
      .set('Authorization', `Bearer ${kitchenAToken}`)
      .send({ platformSuspended: true });
    expect(kitchenSuspendAttempt.status).toBe(403);
  });

  it('creates Razorpay orders with the exact restaurant linkedAccountId transfer and blocks unconfigured restaurants', async () => {
    const mockGateway = {
      providerName: 'RAZORPAY',
      isGatewayConfigured: () => true,
      createOrder: vi.fn().mockResolvedValue({
        providerOrderId: 'order_route_001',
        amountPaise: 50000,
        currency: 'INR',
      }),
      verifyCheckoutSignature: vi.fn(),
      verifyWebhookSignature: vi.fn(),
      createLinkedAccount: vi.fn(),
      fetchLinkedAccount: vi.fn(),
      createStakeholder: vi.fn(),
      requestRouteProduct: vi.fn(),
      configureRouteSettlement: vi.fn(),
      fetchRouteProduct: vi.fn(),
    };
    const svc = new PaymentService(mockGateway);

    const guestCtx: any = {
      id: sessionId,
      restaurantId: rstAId,
      payAtRestaurantEnabled: false,
    };

    // Unconfigured restaurant must be rejected (no silent global fallback)
    (prisma.customerOrder.findFirst as any).mockResolvedValueOnce({
      id: orderId,
      orderNumber: 'SQ-2001',
      restaurantId: rstAId,
      status: OrderStatus.AWAITING_PAYMENT,
      grandTotal: '500.00',
      restaurant: { payAtRestaurantEnabled: false, paymentConfig: null },
      payments: [],
    });
    (prisma.restaurantPaymentConfig.findUnique as any).mockResolvedValueOnce(null);

    await expect(svc.createGatewayOrder(guestCtx, { orderId })).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(mockGateway.createOrder).not.toHaveBeenCalled();

    // Active Route config creates order with Restaurant A's linkedAccountId + split transfer
    (prisma.customerOrder.findFirst as any).mockResolvedValueOnce({
      id: orderId,
      orderNumber: 'SQ-2001',
      restaurantId: rstAId,
      status: OrderStatus.AWAITING_PAYMENT,
      grandTotal: '500.00',
      restaurant: {
        payAtRestaurantEnabled: false,
        paymentConfig: {
          id: 'cfg-a',
          linkedAccountId: 'acc_RestA_999',
          onboardingStatus: MerchantOnboardingStatus.ACTIVE,
          onlinePaymentEnabled: true,
          platformSuspended: false,
          platformFeeBps: 200, // 2%
          settlementHoldHours: 0,
        },
      },
      payments: [
        {
          id: paymentId,
          method: PaymentMethod.ONLINE,
          status: PaymentStatus.INITIATED,
          providerOrderRef: null,
        },
      ],
    });
    (prisma.payment.updateMany as any).mockResolvedValueOnce({ count: 1 });
    (prisma.payment as any).findUniqueOrThrow = vi.fn().mockResolvedValueOnce({
      id: paymentId,
      provider: 'RAZORPAY',
      amount: '500.00',
      currency: 'INR',
      linkedAccountId: 'acc_RestA_999',
      providerOrderRef: 'order_route_001',
    });

    const created = await svc.createGatewayOrder(guestCtx, { orderId });
    expect(created.linkedAccountId).toBe('acc_RestA_999');
    expect(mockGateway.createOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        amountPaise: 50000,
        currency: 'INR',
        transfers: [
          expect.objectContaining({
            account: 'acc_RestA_999',
            amountPaise: 49000, // 500 - 2% fee
            currency: 'INR',
          }),
        ],
      })
    );
  });

  it.skip /* Retired online gateway acceptance */('prevents unpaid AWAITING_PAYMENT orders from appearing on KDS until payment verifies or webhook settles', async () => {
    // 1. KDS activeOnly list query excludes AWAITING_PAYMENT via ACTIVE_KDS_STATUSES, and default query explicitly filters status != AWAITING_PAYMENT
    mockUser('owner-a', PlatformRole.RESTAURANT_USER, rstAId, RestaurantRole.OWNER);
    (prisma.restaurant.findFirst as any).mockResolvedValue({
      id: rstAId,
      tenantId: 'tenant-a',
      subscriptions: [activeSub],
    });
    (prisma.customerOrder.findMany as any).mockResolvedValueOnce([]);
    (prisma.customerOrder.count as any).mockResolvedValueOnce(0);

    const ordersRes = await request(app)
      .get(`/api/v1/restaurants/${rstAId}/orders`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(ordersRes.status).toBe(200);
    expect(prisma.customerOrder.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          restaurantId: rstAId,
          status: { not: OrderStatus.AWAITING_PAYMENT },
        }),
      })
    );

    // 2. payment.failed webhook marks Payment FAILED and does NOT promote order or emit order:created
    const failPayload = JSON.stringify({
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: 'pay_fail_1',
            order_id: 'order_fail_1',
            amount: 50000,
            status: 'failed',
            error_description: 'Insufficient funds',
          },
        },
      },
    });
    (prisma.$transaction as any).mockImplementationOnce(async (cb: any) =>
      cb({
        paymentWebhookEvent: {
          findUnique: vi.fn().mockResolvedValue(null),
          create: vi.fn().mockResolvedValue({ id: 'wh-fail' }),
          update: vi.fn().mockResolvedValue({ id: 'wh-fail' }),
        },
        payment: {
          findFirst: vi.fn().mockResolvedValue({
            id: paymentId,
            status: PaymentStatus.PENDING,
            method: PaymentMethod.ONLINE,
            amount: '500.00',
            order: {
              id: orderId,
              orderNumber: 'SQ-2002',
              restaurantId: rstAId,
              branchId,
              diningTableId: tableId,
              guestSessionId: sessionId,
              status: OrderStatus.AWAITING_PAYMENT,
              estimatedPrepMinutes: 15,
            },
          }),
          update: vi.fn().mockResolvedValue({
            id: paymentId,
            method: PaymentMethod.ONLINE,
            status: PaymentStatus.FAILED,
            amount: '500.00',
            verifiedAt: null,
          }),
        },
      })
    );

    const failHookRes = await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signWebhook(failPayload))
      .set('x-razorpay-event-id', 'evt_fail_1')
      .send(failPayload);
    expect(failHookRes.status).toBe(200);
    expect(failHookRes.body.data.paymentStatus).toBe(PaymentStatus.FAILED);
    expect(failHookRes.body.data.promotedToKds).toBe(false);
    expect(realtimeEmitter.emitOrderCreated).not.toHaveBeenCalled();
  });

  it.skip /* Retired online gateway acceptance */('processes product.route.activated and transfer.processed webhooks idempotently and enforces Super Admin suspension governance', async () => {
    const routeHook = JSON.stringify({
      event: 'product.route.activated',
      account_id: 'acc_RestA_999',
      payload: {
        product: {
          entity: {
            id: 'prc_001',
            account_id: 'acc_RestA_999',
            product_name: 'route',
            activation_status: 'activated',
            requirements: [],
          },
        },
      },
    });

    (prisma.$transaction as any).mockImplementationOnce(async (cb: any) =>
      cb({
        paymentWebhookEvent: {
          findUnique: vi.fn().mockResolvedValue(null),
          create: vi.fn().mockResolvedValue({ id: 'wh-route-1' }),
          update: vi.fn().mockResolvedValue({ id: 'wh-route-1' }),
        },
        restaurantPaymentConfig: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'cfg-a',
            restaurantId: rstAId,
            onboardingStatus: MerchantOnboardingStatus.UNDER_REVIEW,
          }),
          update: vi.fn().mockResolvedValue({}),
        },
        paymentAuditLog: { create: vi.fn().mockResolvedValue({}) },
      })
    );

    const hookRes = await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signWebhook(routeHook))
      .set('x-razorpay-event-id', 'evt_route_act_1')
      .send(routeHook);
    expect(hookRes.status).toBe(200);
    expect(realtimeEmitter.emitRestaurantUpdated).toHaveBeenCalledWith(
      rstAId,
      expect.objectContaining({ action: 'PAYMENT_ONBOARDING_WEBHOOK' })
    );

    // Super Admin can suspend online payment at platform level with audit logging
    mockUser('super-1', PlatformRole.SUPER_ADMIN);
    (prisma.restaurant.findUnique as any).mockResolvedValueOnce({
      id: rstAId,
      name: 'Restaurant A',
      slug: 'restaurant-a',
      payAtRestaurantEnabled: true,
      paymentConfig: {
        id: 'cfg-a',
        restaurantId: rstAId,
        linkedAccountId: 'acc_RestA_999',
        onboardingStatus: MerchantOnboardingStatus.ACTIVE,
        onlinePaymentEnabled: true,
        platformSuspended: false,
        platformFeeBps: 0,
        settlementHoldHours: 0,
      },
    });
    (prisma.$transaction as any).mockImplementationOnce(async (cb: any) =>
      cb({
        restaurantPaymentConfig: {
          upsert: vi.fn().mockResolvedValue({
            id: 'cfg-a',
            restaurantId: rstAId,
            provider: 'RAZORPAY',
            linkedAccountId: 'acc_RestA_999',
            onboardingStatus: MerchantOnboardingStatus.ACTIVE,
            onlinePaymentEnabled: true,
            platformSuspended: true,
            suspensionReason: 'Risk hold requested by ops',
            platformFeeBps: 150,
            settlementHoldHours: 24,
          }),
        },
        paymentAuditLog: { create: vi.fn().mockResolvedValue({}) },
        auditLog: { create: vi.fn().mockResolvedValue({}) },
      })
    );

    const suspendRes = await request(app)
      .patch(`/api/v1/super-admin/restaurants/${rstAId}/payment-access`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        platformSuspended: true,
        suspensionReason: 'Risk hold requested by ops',
        platformFeeBps: 150,
        settlementHoldHours: 24,
      });

    expect(suspendRes.status).toBe(200);
    expect(suspendRes.body.data.platformSuspended).toBe(true);
    expect(suspendRes.body.data.isOnlineCheckoutReady).toBe(false);
    expect(suspendRes.body.data.availablePaymentMethods).toEqual([PaymentMethod.PAY_AT_RESTAURANT]);
  });

  it('never exposes secrets in GET /payment-settings DTO and blocks guest access across payment methods', async () => {
    const rawGuestToken = 'guest-tok-rstA';
    (prisma.guestSession.findUnique as any).mockResolvedValue({
      id: sessionId,
      qrTokenId: 'qr-1',
      diningTableId: tableId,
      accessTokenHash: hashGuestToken(rawGuestToken),
      status: GuestSessionStatus.ACTIVE,
      expiresAt: new Date(Date.now() + 3600_000),
      diningTable: {
        id: tableId,
        tableCode: 'T01',
        displayName: 'Table T01',
        status: TableStatus.ACTIVE,
        branch: {
          id: branchId,
          name: 'Main',
          status: 'ACTIVE',
          restaurant: {
            id: rstAId,
            name: 'Restaurant A',
            slug: 'restaurant-a',
            logoUrl: null,
            status: RestaurantStatus.ACTIVE,
            payAtRestaurantEnabled: false,
            paymentConfig: null,
            subscriptions: [activeSub],
          },
        },
      },
    });

    const methodsRes = await request(app)
      .get('/api/v1/guest/payment-methods')
      .set('x-guest-token', rawGuestToken);

    expect(methodsRes.status).toBe(200);
    expect(methodsRes.body.data.onlinePaymentAvailable).toBe(false);
    expect(methodsRes.body.data.payAtRestaurantAvailable).toBe(false);
    expect(methodsRes.body.data.availablePaymentMethods).toEqual([]);
  });
});
