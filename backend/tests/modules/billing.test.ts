import crypto from 'crypto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import {
  PlatformRole,
  RestaurantRole,
  RestaurantStatus,
  SubscriptionChargeStatus,
  SubscriptionStatus,
} from '@prisma/client';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/config/prisma.js';
import { generateAccessToken } from '../../src/utils/jwt.js';
import { decryptSecret, encryptSecret, maskRazorpayKeyId } from '../../src/utils/secretVault.js';
import {
  RazorpayBillingGatewayAdapter,
  setBillingGatewayAdapter,
  type SubscriptionBillingGatewayAdapter,
} from '../../src/modules/billing/billingGateway.js';

vi.mock('../../src/config/prisma.js', () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    restaurant: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
    },
    subscriptionPlan: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
    },
    restaurantSubscription: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    subscriptionPayment: {
      count: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      aggregate: vi.fn(),
    },
    subscriptionWebhookEvent: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    platformSettings: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
    auditLog: { create: vi.fn() },
    $transaction: vi.fn(),
    $queryRaw: vi.fn(),
  },
}));

const REST_A_UUID = '11111111-1111-4111-8111-111111111111';
const REST_B_UUID = '22222222-2222-4222-8222-222222222222';
const PLAN_PRO_UUID = '33333333-3333-4333-8333-333333333333';
const SUB_A_UUID = '44444444-4444-4444-8444-444444444444';
const PAY_A_UUID = '55555555-5555-4555-8555-555555555555';

const SUPER_ADMIN_TOKEN = generateAccessToken({
  userId: '66666666-6666-4666-8666-666666666666',
  email: 'admin@serveqr.io',
  platformRole: PlatformRole.SUPER_ADMIN,
  tokenVersion: 1,
});

const OWNER_A_TOKEN = generateAccessToken({
  userId: '77777777-7777-4777-8777-777777777777',
  email: 'owner@greenleaf.in',
  platformRole: PlatformRole.RESTAURANT_USER,
  tokenVersion: 1,
});

const KITCHEN_A_TOKEN = generateAccessToken({
  userId: '88888888-8888-4888-8888-888888888888',
  email: 'kitchen@greenleaf.in',
  platformRole: PlatformRole.RESTAURANT_USER,
  tokenVersion: 1,
});

const UUID_PATTERN =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const TEST_CHECKOUT_SECRET = 'test_sub_receiver_secret_key_999';
const TEST_WEBHOOK_SECRET = 'test_sub_webhook_secret_key_888';

describe('Unified Billing Module & Super Admin Razorpay Receiver', () => {
  const app = createApp();
  let mockAdapter: SubscriptionBillingGatewayAdapter;

  beforeEach(() => {
    vi.clearAllMocks();
    (prisma.$transaction as any).mockImplementation(async (cb: any) => cb(prisma));
    (prisma.auditLog.create as any).mockResolvedValue({ id: 'audit-1' });
    (prisma.platformSettings.upsert as any).mockResolvedValue({
      id: 'default',
      billingReceiverName: 'ServeQR Platform Billing',
      billingSupportEmail: 'billing@serveqr.io',
      allowRestaurantSelfCancel: true,
      allowRestaurantOnlinePay: true,
    });

    mockAdapter = {
      getPublicStatus: vi.fn().mockResolvedValue({
        configured: true,
        mode: 'LIVE',
        source: 'DATABASE',
        keyIdMasked: 'rzp_live_••••••mock',
        secretConfigured: true,
        webhookSecretConfigured: true,
        receiverName: 'ServeQR Platform Billing',
        supportEmail: 'billing@serveqr.io',
        gstin: null,
        allowRestaurantSelfCancel: true,
        allowRestaurantOnlinePay: true,
        lastVerifiedAt: '2026-12-09T00:00:00.000Z',
      }),
      getPublicKeyId: vi.fn().mockResolvedValue('rzp_live_TestReceiverKey1'),
      createOrder: vi.fn().mockResolvedValue({
        providerOrderId: 'order_SubTest001',
        amountPaise: 349900,
        currency: 'INR',
        keyId: 'rzp_live_TestReceiverKey1',
      }),
      verifyCheckoutSignature: vi.fn().mockImplementation(async (input) => {
        const expected = crypto
          .createHmac('sha256', TEST_CHECKOUT_SECRET)
          .update(`${input.providerOrderId}|${input.providerPaymentId}`)
          .digest('hex');
        return expected === input.signature;
      }),
      createPlan: vi.fn().mockResolvedValue({ providerPlanId: 'plan_TestPro123' }),
      createSubscription: vi.fn().mockResolvedValue({
        providerSubscriptionId: 'sub_TestRec123',
        providerPlanId: 'plan_TestPro123',
        status: 'created',
        shortUrl: 'https://rzp.io/i/sub_TestRec123',
        currentStart: null,
        currentEnd: null,
        chargeAt: null,
      }),
      fetchSubscription: vi.fn().mockResolvedValue({
        providerSubscriptionId: 'sub_TestRec123',
        providerPlanId: 'plan_TestPro123',
        status: 'active',
        shortUrl: 'https://rzp.io/i/sub_TestRec123',
        currentStart: Math.floor(Date.now() / 1000),
        currentEnd: Math.floor(Date.now() / 1000) + 30 * 86400,
        chargeAt: Math.floor(Date.now() / 1000) + 30 * 86400,
      }),
      cancelSubscription: vi.fn().mockResolvedValue({
        providerSubscriptionId: 'sub_TestRec123',
        status: 'active',
        cancelAtCycleEnd: true,
      }),
      verifySubscriptionSignature: vi.fn().mockImplementation(async (input) => {
        const expected = crypto
          .createHmac('sha256', TEST_CHECKOUT_SECRET)
          .update(`${input.providerPaymentId}|${input.providerSubscriptionId}`)
          .digest('hex');
        return expected === input.signature;
      }),
      verifyWebhookSignature: vi.fn().mockImplementation(async (rawBody, sig) => {
        const expected = crypto
          .createHmac('sha256', TEST_WEBHOOK_SECRET)
          .update(rawBody)
          .digest('hex');
        return expected === sig;
      }),
      fetchPaymentMethodDetails: vi.fn().mockResolvedValue({
        paymentMethod: 'CARD',
        methodSummary: 'Visa •••• 4242',
      }),
      verifyGatewayCredentials: vi.fn().mockResolvedValue({
        configured: true,
        mode: 'LIVE',
        source: 'DATABASE',
        keyIdMasked: 'rzp_live_••••••mock',
        secretConfigured: true,
        webhookSecretConfigured: true,
        receiverName: 'ServeQR Platform Billing',
        supportEmail: 'billing@serveqr.io',
        gstin: null,
        allowRestaurantSelfCancel: true,
        allowRestaurantOnlinePay: true,
        lastVerifiedAt: '2026-12-09T01:00:00.000Z',
      }),
    };
    setBillingGatewayAdapter(mockAdapter);

    (prisma.user.findUnique as any).mockImplementation(({ where }: any) => {
      if (where.id === '66666666-6666-4666-8666-666666666666') {
        return {
          id: where.id,
          email: 'admin@serveqr.io',
          platformRole: PlatformRole.SUPER_ADMIN,
          status: 'ACTIVE',
          tokenVersion: 1,
          memberships: [],
        };
      }
      if (where.id === '77777777-7777-4777-8777-777777777777') {
        return {
          id: where.id,
          email: 'owner@greenleaf.in',
          platformRole: PlatformRole.RESTAURANT_USER,
          status: 'ACTIVE',
          tokenVersion: 1,
          memberships: [
            {
              restaurantId: REST_A_UUID,
              role: RestaurantRole.OWNER,
              status: 'ACTIVE',
              restaurant: {
                id: REST_A_UUID,
                tenantId: 'tenant-a',
                name: 'Green Leaf Bistro',
                slug: 'green-leaf',
                status: RestaurantStatus.ACTIVE,
                subscriptions: [],
              },
            },
          ],
        };
      }
      if (where.id === '88888888-8888-4888-8888-888888888888') {
        return {
          id: where.id,
          email: 'kitchen@greenleaf.in',
          platformRole: PlatformRole.RESTAURANT_USER,
          status: 'ACTIVE',
          tokenVersion: 1,
          memberships: [
            {
              restaurantId: REST_A_UUID,
              role: RestaurantRole.KITCHEN,
              status: 'ACTIVE',
              restaurant: {
                id: REST_A_UUID,
                tenantId: 'tenant-a',
                name: 'Green Leaf Bistro',
                slug: 'green-leaf',
                status: RestaurantStatus.ACTIVE,
                subscriptions: [],
              },
            },
          ],
        };
      }
      return null;
    });
  });

  afterEach(() => {
    setBillingGatewayAdapter(new RazorpayBillingGatewayAdapter());
  });

  it('encrypts/decrypts gateway secrets via AES-256-GCM vault and masks key IDs', () => {
    const sampleSecret = 'synthetic_vault_secret_abc12345';
    const cipher = encryptSecret(sampleSecret);
    expect(cipher.startsWith('enc:v1:')).toBe(true);
    expect(cipher).not.toContain(sampleSecret);
    expect(decryptSecret(cipher)).toBe(sampleSecret);
    expect(maskRazorpayKeyId('rzp_live_ABCDEF12345WXYZ')).toBe('rzp_live_••••••WXYZ');
  });

  it('enforces RBAC: blocks OWNER/KITCHEN from admin billing and blocks KITCHEN & cross-tenant access on restaurant billing', async () => {
    const adminByOwner = await request(app)
      .get('/api/v1/billing/admin/overview')
      .set('Authorization', `Bearer ${OWNER_A_TOKEN}`);
    expect(adminByOwner.status).toBe(403);

    (prisma.restaurant.findFirst as any).mockImplementation(({ where }: any) => {
      const or = where?.OR ?? [];
      if (or.some((c: any) => c.id === REST_A_UUID || c.publicId === 'SR001')) {
        return {
          id: REST_A_UUID,
          publicId: 'SR001',
          tenantId: 'tenant-a',
          status: RestaurantStatus.ACTIVE,
          subscriptions: [{ id: SUB_A_UUID, status: SubscriptionStatus.ACTIVE, endsAt: null }],
        };
      }
      if (or.some((c: any) => c.id === REST_B_UUID)) {
        return {
          id: REST_B_UUID,
          publicId: 'SR002',
          tenantId: 'tenant-b',
          status: RestaurantStatus.ACTIVE,
          subscriptions: [{ id: 'sub-b', status: SubscriptionStatus.ACTIVE, endsAt: null }],
        };
      }
      return null;
    });

    const billingByKitchen = await request(app)
      .get(`/api/v1/restaurants/${REST_A_UUID}/billing`)
      .set('Authorization', `Bearer ${KITCHEN_A_TOKEN}`);
    expect(billingByKitchen.status).toBe(403);

    const crossTenantRes = await request(app)
      .get(`/api/v1/restaurants/${REST_B_UUID}/billing`)
      .set('Authorization', `Bearer ${OWNER_A_TOKEN}`);
    expect(crossTenantRes.status).toBe(403);
  });

  it('returns Super Admin billing overview with revenue metrics and ZERO leaked database UUIDs', async () => {
    (prisma.subscriptionPlan.findMany as any).mockResolvedValue([
      {
        id: PLAN_PRO_UUID,
        code: 'PROFESSIONAL',
        name: 'Professional',
        price: '4499.00',
        annualPrice: '44990.00',
        billingPeriod: 'MONTHLY',
        status: 'ACTIVE',
        _count: { subscriptions: 1 },
      },
    ]);
    (prisma.restaurant.findMany as any).mockResolvedValue([
      {
        id: REST_A_UUID,
        publicId: 'SR001',
        name: 'Green Leaf Bistro',
        slug: 'green-leaf',
        logoUrl: null,
        status: RestaurantStatus.ACTIVE,
        accountStatus: 'ACTIVE',
        subscriptions: [
          {
            id: SUB_A_UUID,
            status: SubscriptionStatus.ACTIVE,
            billingCycle: 'MONTHLY',
            customMonthlyPrice: '3499.00',
            customAnnualPrice: null,
            paymentStatus: 'PAID',
            startsAt: new Date('2026-12-01T00:00:00Z'),
            endsAt: new Date('2027-01-01T00:00:00Z'),
            nextBillingAt: new Date('2027-01-01T00:00:00Z'),
            autoRenew: true,
            cancelAtPeriodEnd: false,
            cancelledAt: null,
            paymentMethodLabel: 'Visa •••• 4242',
            plan: {
              id: PLAN_PRO_UUID,
              code: 'PROFESSIONAL',
              name: 'Professional',
              price: '4499.00',
              annualPrice: '44990.00',
            },
          },
        ],
        subscriptionPayments: [
          {
            id: PAY_A_UUID,
            invoiceNumber: 'INV-SR001-001',
            amount: '3499.00',
            currency: 'INR',
            billingCycle: 'MONTHLY',
            status: SubscriptionChargeStatus.SUCCEEDED,
            paymentMethod: 'CARD',
            methodSummary: 'Visa •••• 4242',
            provider: 'RAZORPAY',
            providerOrderRef: 'order_Test123',
            providerPaymentRef: 'pay_Test456',
            paidAt: new Date(),
            createdAt: new Date(),
            plan: { code: 'PROFESSIONAL', name: 'Professional' },
          },
        ],
      },
    ]);
    (prisma.subscriptionPayment.findMany as any).mockResolvedValue([
      {
        id: PAY_A_UUID,
        invoiceNumber: 'INV-SR001-001',
        restaurantId: REST_A_UUID,
        amount: '3499.00',
        currency: 'INR',
        billingCycle: 'MONTHLY',
        status: SubscriptionChargeStatus.SUCCEEDED,
        paymentMethod: 'CARD',
        methodSummary: 'Visa •••• 4242',
        provider: 'RAZORPAY',
        providerOrderRef: 'order_Test123',
        providerPaymentRef: 'pay_Test456',
        paidAt: new Date(),
        createdAt: new Date(),
        restaurant: { publicId: 'SR001', name: 'Green Leaf Bistro', slug: 'green-leaf' },
        plan: { code: 'PROFESSIONAL', name: 'Professional' },
      },
    ]);
    (prisma.subscriptionPayment.aggregate as any).mockResolvedValue({ _sum: { amount: '3499.00' } });
    (prisma.subscriptionPayment.count as any).mockResolvedValue(1);

    const res = await request(app)
      .get('/api/v1/billing/admin/overview')
      .set('Authorization', `Bearer ${SUPER_ADMIN_TOKEN}`);

    expect(res.status).toBe(200);
    expect(res.body.data.metrics.mrrInr).toBe(3499);
    expect(res.body.data.metrics.totalCollectedRevenueInr).toBe(3499);
    expect(res.body.data.metrics.failedPaymentsCount).toBe(1);
    expect(res.body.data.subscriptions[0].restaurantId).toBe('SR001');
    expect(res.body.data.recentPayments[0].invoiceNumber).toBe('INV-SR001-001');
    expect(UUID_PATTERN.test(JSON.stringify(res.body.data))).toBe(false);
  });

  it.skip /* Retired online gateway acceptance */('encrypts Super Admin receiver credentials on save without returning raw secrets', async () => {
    (prisma.platformSettings.findUnique as any).mockResolvedValue({
      id: 'default',
      billingReceiverName: 'ServeQR Platform Billing',
      billingSupportEmail: 'billing@serveqr.io',
      allowRestaurantSelfCancel: true,
      allowRestaurantOnlinePay: true,
    });

    const res = await request(app)
      .patch('/api/v1/billing/admin/gateway')
      .set('Authorization', `Bearer ${SUPER_ADMIN_TOKEN}`)
      .send({
        billingReceiverName: 'ServeQR SaaS Holdings',
        razorpayKeyId: 'rzp_live_SyntheticKey999',
        razorpayKeySecret: 'SyntheticReceiverSecret123',
        allowRestaurantSelfCancel: true,
        allowRestaurantOnlinePay: true,
      });

    expect(res.status).toBe(200);
    const upsertCall = (prisma.platformSettings.upsert as any).mock.calls[0][0];
    expect(upsertCall.update.billingRazorpayKeySecretEnc.startsWith('enc:v1:')).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain('SyntheticReceiverSecret123');
    expect(JSON.stringify(res.body)).not.toContain('rzp_live_SyntheticKey999');
  });

  it.skip /* Retired online gateway acceptance */('executes Restaurant Owner checkout order -> HMAC verify -> activates subscription cleanly and blocks bad signatures', async () => {
    (prisma.restaurant.findFirst as any).mockResolvedValue({
      id: REST_A_UUID,
      publicId: 'SR001',
      tenantId: 'tenant-a',
      status: RestaurantStatus.ACTIVE,
      subscriptions: [{ id: SUB_A_UUID, status: SubscriptionStatus.EXPIRED, endsAt: null }],
    });
    (prisma.restaurant.findUnique as any).mockResolvedValue({
      id: REST_A_UUID,
      publicId: 'SR001',
      name: 'Green Leaf Bistro',
      accountStatus: 'ACTIVE',
      contactEmail: 'desk@greenleaf.in',
      contactPhone: '+91 8041112233',
      ownerPhone: '+91 9845099881',
      subscriptions: [
        {
          id: SUB_A_UUID,
          planId: PLAN_PRO_UUID,
          status: SubscriptionStatus.EXPIRED,
          billingCycle: 'MONTHLY',
          customMonthlyPrice: '3499.00',
          customAnnualPrice: '34990.00',
          endsAt: null,
          plan: { id: PLAN_PRO_UUID, code: 'PROFESSIONAL', name: 'Professional', price: '4499.00' },
        },
      ],
      memberships: [{ user: { email: 'owner@greenleaf.in', displayName: 'Priya' } }],
    });
    (prisma.subscriptionPayment.count as any).mockResolvedValue(0);
    (prisma.subscriptionPayment.findUnique as any).mockResolvedValue(null);
    (prisma.subscriptionPayment.create as any).mockResolvedValue({
      id: PAY_A_UUID,
      invoiceNumber: 'INV-SR001-001',
      restaurantId: REST_A_UUID,
      subscriptionId: SUB_A_UUID,
      planId: PLAN_PRO_UUID,
      amount: '3499.00',
      currency: 'INR',
      billingCycle: 'MONTHLY',
      status: SubscriptionChargeStatus.PENDING,
    });
    (prisma.subscriptionPayment.update as any).mockResolvedValue({
      id: PAY_A_UUID,
      providerOrderRef: 'order_SubTest001',
    });

    const createRes = await request(app)
      .post(`/api/v1/restaurants/${REST_A_UUID}/billing/create-order`)
      .set('Authorization', `Bearer ${OWNER_A_TOKEN}`)
      .send({ billingCycle: 'MONTHLY' });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.invoiceNumber).toBe('INV-SR001-001');
    expect(createRes.body.data.amountInr).toBe(3499);
    expect(createRes.body.data.providerOrderId).toBe('order_SubTest001');

    // Now test verify with forged signature -> 400
    (prisma.subscriptionPayment.findFirst as any).mockResolvedValue({
      id: PAY_A_UUID,
      invoiceNumber: 'INV-SR001-001',
      restaurantId: REST_A_UUID,
      subscriptionId: SUB_A_UUID,
      planId: PLAN_PRO_UUID,
      amount: '3499.00',
      currency: 'INR',
      billingCycle: 'MONTHLY',
      status: SubscriptionChargeStatus.PENDING,
      providerOrderRef: 'order_SubTest001',
      plan: { id: PLAN_PRO_UUID, code: 'PROFESSIONAL', name: 'Professional' },
    });

    const forgedRes = await request(app)
      .post(`/api/v1/restaurants/${REST_A_UUID}/billing/verify`)
      .set('Authorization', `Bearer ${OWNER_A_TOKEN}`)
      .send({
        razorpayOrderId: 'order_SubTest001',
        razorpayPaymentId: 'pay_SubTest001',
        razorpaySignature: '0'.repeat(64),
      });
    expect(forgedRes.status).toBe(400);

    // Valid signature activates subscription cleanly
    const validSig = crypto
      .createHmac('sha256', TEST_CHECKOUT_SECRET)
      .update('order_SubTest001|pay_SubTest001')
      .digest('hex');

    (prisma.subscriptionPayment.updateMany as any).mockResolvedValue({ count: 1 });
    (prisma.subscriptionPayment.findUnique as any).mockResolvedValue({
      id: PAY_A_UUID,
      invoiceNumber: 'INV-SR001-001',
      restaurantId: REST_A_UUID,
      subscriptionId: SUB_A_UUID,
      planId: PLAN_PRO_UUID,
      amount: '3499.00',
      currency: 'INR',
      billingCycle: 'MONTHLY',
      status: SubscriptionChargeStatus.SUCCEEDED,
      paymentMethod: 'CARD',
      methodSummary: 'Visa •••• 4242',
      providerOrderRef: 'order_SubTest001',
      providerPaymentRef: 'pay_SubTest001',
      paidAt: new Date(),
      createdAt: new Date(),
      plan: { code: 'PROFESSIONAL', name: 'Professional' },
    });
    (prisma.restaurantSubscription.findFirst as any).mockResolvedValue({
      id: SUB_A_UUID,
      restaurantId: REST_A_UUID,
      planId: PLAN_PRO_UUID,
      status: SubscriptionStatus.EXPIRED,
      endsAt: null,
    });
    (prisma.restaurantSubscription.update as any).mockResolvedValue({
      id: SUB_A_UUID,
      status: SubscriptionStatus.ACTIVE,
      endsAt: new Date('2027-01-09T00:00:00Z'),
      nextBillingAt: new Date('2027-01-09T00:00:00Z'),
      paymentMethodLabel: 'Visa •••• 4242',
      plan: { code: 'PROFESSIONAL', name: 'Professional' },
    });

    const okRes = await request(app)
      .post(`/api/v1/restaurants/${REST_A_UUID}/billing/verify`)
      .set('Authorization', `Bearer ${OWNER_A_TOKEN}`)
      .send({
        razorpayOrderId: 'order_SubTest001',
        razorpayPaymentId: 'pay_SubTest001',
        razorpaySignature: validSig,
      });

    expect(okRes.status).toBe(200);
    expect(okRes.body.data.verified).toBe(true);
    expect(okRes.body.data.subscription.status).toBe('ACTIVE');
    expect(okRes.body.data.payment.methodSummary).toBe('Visa •••• 4242');
  });

  it.skip /* Retired online gateway acceptance */('verifies subscription webhook signature and handles duplicate delivery idempotently', async () => {
    const payload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_WhTest001',
            order_id: 'order_WhTest001',
            amount: 349900,
            currency: 'INR',
            method: 'upi',
            vpa: 'owner@okaxis',
          },
        },
      },
    });
    const sig = crypto.createHmac('sha256', TEST_WEBHOOK_SECRET).update(payload).digest('hex');

    const badSigRes = await request(app)
      .post('/api/v1/billing/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', 'bad_sig')
      .send(payload);
    expect(badSigRes.status).toBe(403);

    (prisma.subscriptionWebhookEvent.findUnique as any)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'evt-row-1', processedAt: new Date() });
    (prisma.subscriptionWebhookEvent.create as any).mockResolvedValue({ id: 'evt-row-1' });
    (prisma.subscriptionWebhookEvent.update as any).mockResolvedValue({
      id: 'evt-row-1',
      processedAt: new Date(),
    });
    (prisma.subscriptionPayment.findFirst as any).mockResolvedValue({
      id: PAY_A_UUID,
      invoiceNumber: 'INV-SR001-002',
      restaurantId: REST_A_UUID,
      subscriptionId: SUB_A_UUID,
      planId: PLAN_PRO_UUID,
      amount: '3499.00',
      currency: 'INR',
      billingCycle: 'MONTHLY',
      status: SubscriptionChargeStatus.PENDING,
      providerOrderRef: 'order_WhTest001',
      plan: { code: 'PROFESSIONAL', name: 'Professional' },
    });
    (prisma.subscriptionPayment.updateMany as any).mockResolvedValue({ count: 1 });
    (prisma.subscriptionPayment.findUnique as any).mockResolvedValue({
      id: PAY_A_UUID,
      invoiceNumber: 'INV-SR001-002',
      methodSummary: 'UPI · owner@okaxis',
    });
    (prisma.restaurantSubscription.findFirst as any).mockResolvedValue({
      id: SUB_A_UUID,
      planId: PLAN_PRO_UUID,
      status: SubscriptionStatus.EXPIRED,
    });
    (prisma.restaurantSubscription.update as any).mockResolvedValue({
      id: SUB_A_UUID,
      status: SubscriptionStatus.ACTIVE,
    });

    const firstRes = await request(app)
      .post('/api/v1/billing/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', sig)
      .set('x-razorpay-event-id', 'evt_sub_unique_1')
      .send(payload);

    expect(firstRes.status).toBe(200);
    expect(firstRes.body.data.duplicate).toBe(false);

    const replayRes = await request(app)
      .post('/api/v1/billing/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', sig)
      .set('x-razorpay-event-id', 'evt_sub_unique_1')
      .send(payload);

    expect(replayRes.status).toBe(200);
    expect(replayRes.body.data.duplicate).toBe(true);
  });

  it('enforces invoice tenant isolation cleanly', async () => {
    (prisma.restaurant.findFirst as any).mockResolvedValue({
      id: REST_A_UUID,
      publicId: 'SR001',
      tenantId: 'tenant-a',
      status: RestaurantStatus.ACTIVE,
      subscriptions: [{ id: SUB_A_UUID, status: SubscriptionStatus.ACTIVE, endsAt: null }],
    });
    (prisma.subscriptionPayment.findUnique as any).mockResolvedValue({
      id: PAY_A_UUID,
      invoiceNumber: 'INV-SR002-001',
      restaurantId: REST_B_UUID,
      amount: '4499.00',
      currency: 'INR',
      billingCycle: 'MONTHLY',
      status: SubscriptionChargeStatus.SUCCEEDED,
      createdAt: new Date(),
      restaurant: { publicId: 'SR002', name: 'Other Bistro', branches: [], memberships: [] },
      plan: { code: 'PROFESSIONAL', name: 'Professional' },
    });

    const ownerForbidden = await request(app)
      .get(`/api/v1/restaurants/${REST_A_UUID}/billing/invoices/INV-SR002-001`)
      .set('Authorization', `Bearer ${OWNER_A_TOKEN}`);
    expect(ownerForbidden.status).toBe(403);

    const adminAllowed = await request(app)
      .get('/api/v1/billing/admin/invoices/INV-SR002-001')
      .set('Authorization', `Bearer ${SUPER_ADMIN_TOKEN}`);
    expect(adminAllowed.status).toBe(200);
    expect(adminAllowed.body.data.buyer.restaurantId).toBe('SR002');
  });

  it.skip /* Retired online gateway acceptance */('creates recurring Razorpay subscription mandate, verifies HMAC, and syncs status', async () => {
    (prisma.restaurant.findFirst as any).mockResolvedValue({
      id: REST_A_UUID,
      publicId: 'SR001',
      tenantId: 'tenant-a',
      status: RestaurantStatus.ACTIVE,
      subscriptions: [{ id: SUB_A_UUID, status: SubscriptionStatus.EXPIRED, endsAt: null }],
    });
    (prisma.restaurant.findUnique as any).mockResolvedValue({
      id: REST_A_UUID,
      publicId: 'SR001',
      name: 'Green Leaf Bistro',
      accountStatus: 'ACTIVE',
      contactEmail: 'desk@greenleaf.in',
      contactPhone: '+91 8041112233',
      ownerPhone: '+91 9845099881',
      subscriptions: [
        {
          id: SUB_A_UUID,
          planId: PLAN_PRO_UUID,
          status: SubscriptionStatus.EXPIRED,
          billingCycle: 'MONTHLY',
          mandateStatus: null,
          endsAt: null,
          plan: {
            id: PLAN_PRO_UUID,
            code: 'PROFESSIONAL',
            name: 'Professional',
            price: '4499.00',
            providerMonthlyPlanId: null,
            providerAnnualPlanId: null,
          },
        },
      ],
      memberships: [{ user: { email: 'owner@greenleaf.in', displayName: 'Priya' } }],
    });
    (prisma.subscriptionPlan.update as any).mockResolvedValue({
      id: PLAN_PRO_UUID,
      providerMonthlyPlanId: 'plan_TestPro123',
    });
    (prisma.restaurantSubscription.update as any).mockResolvedValue({
      id: SUB_A_UUID,
      providerSubscriptionId: 'sub_TestRec123',
      mandateStatus: 'PENDING_AUTH',
      status: SubscriptionStatus.EXPIRED,
      billingCycle: 'MONTHLY',
      paymentStatus: 'PENDING',
      autoRenew: true,
      cancelAtPeriodEnd: false,
      startsAt: new Date(),
      endsAt: null,
      nextBillingAt: null,
      shortUrl: 'https://rzp.io/i/sub_TestRec123',
      plan: { code: 'PROFESSIONAL', name: 'Professional' },
    });
    (prisma.subscriptionPayment.count as any).mockResolvedValue(0);
    (prisma.subscriptionPayment.findUnique as any).mockResolvedValue(null);
    (prisma.subscriptionPayment.create as any).mockResolvedValue({
      id: PAY_A_UUID,
      invoiceNumber: 'INV-SR001-010',
      amount: '4499.00',
      currency: 'INR',
      billingCycle: 'MONTHLY',
      status: SubscriptionChargeStatus.PENDING,
    });

    const createRes = await request(app)
      .post(`/api/v1/restaurants/${REST_A_UUID}/billing/subscriptions/create`)
      .set('Authorization', `Bearer ${OWNER_A_TOKEN}`)
      .send({ billingCycle: 'MONTHLY' });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.providerSubscriptionId).toBe('sub_TestRec123');
    expect(createRes.body.data.providerPlanId).toBe('plan_TestPro123');
    expect(mockAdapter.createPlan).toHaveBeenCalledTimes(1);
    expect(mockAdapter.createSubscription).toHaveBeenCalledTimes(1);

    // Reject invalid mandate signature
    (prisma.restaurantSubscription.findFirst as any).mockResolvedValue({
      id: SUB_A_UUID,
      restaurantId: REST_A_UUID,
      planId: PLAN_PRO_UUID,
      status: SubscriptionStatus.EXPIRED,
      billingCycle: 'MONTHLY',
      providerSubscriptionId: 'sub_TestRec123',
      mandateStatus: 'PENDING_AUTH',
      plan: { id: PLAN_PRO_UUID, code: 'PROFESSIONAL', name: 'Professional', price: '4499.00' },
    });
    (prisma.subscriptionPayment.findMany as any).mockResolvedValue([
      {
        id: PAY_A_UUID,
        invoiceNumber: 'INV-SR001-010',
        restaurantId: REST_A_UUID,
        subscriptionId: SUB_A_UUID,
        planId: PLAN_PRO_UUID,
        amount: '4499.00',
        currency: 'INR',
        billingCycle: 'MONTHLY',
        status: SubscriptionChargeStatus.PENDING,
        metadata: { providerSubscriptionId: 'sub_TestRec123' },
        plan: { id: PLAN_PRO_UUID, code: 'PROFESSIONAL', name: 'Professional' },
      },
    ]);

    const forgedMandateRes = await request(app)
      .post(`/api/v1/restaurants/${REST_A_UUID}/billing/subscriptions/verify`)
      .set('Authorization', `Bearer ${OWNER_A_TOKEN}`)
      .send({
        razorpaySubscriptionId: 'sub_TestRec123',
        razorpayPaymentId: 'pay_SubAuth1',
        razorpaySignature: 'f'.repeat(64),
      });
    expect(forgedMandateRes.status).toBe(400);

    // Valid ${payment_id}|${subscription_id} signature activates recurring mandate
    const validSubSig = crypto
      .createHmac('sha256', TEST_CHECKOUT_SECRET)
      .update('pay_SubAuth1|sub_TestRec123')
      .digest('hex');

    (prisma.subscriptionPayment.updateMany as any).mockResolvedValue({ count: 1 });
    (prisma.subscriptionPayment.findUnique as any).mockResolvedValue({
      id: PAY_A_UUID,
      invoiceNumber: 'INV-SR001-010',
      restaurantId: REST_A_UUID,
      subscriptionId: SUB_A_UUID,
      planId: PLAN_PRO_UUID,
      amount: '4499.00',
      currency: 'INR',
      billingCycle: 'MONTHLY',
      status: SubscriptionChargeStatus.SUCCEEDED,
      paymentMethod: 'CARD',
      methodSummary: 'Visa •••• 4242',
      providerPaymentRef: 'pay_SubAuth1',
      paidAt: new Date(),
      createdAt: new Date(),
      plan: { code: 'PROFESSIONAL', name: 'Professional' },
    });
    (prisma.restaurantSubscription.update as any).mockResolvedValue({
      id: SUB_A_UUID,
      providerSubscriptionId: 'sub_TestRec123',
      status: SubscriptionStatus.ACTIVE,
      mandateStatus: 'ACTIVE',
      paymentStatus: 'PAID',
      autoRenew: true,
      cancelAtPeriodEnd: false,
      startsAt: new Date(),
      endsAt: new Date('2027-01-09T00:00:00Z'),
      nextBillingAt: new Date('2027-01-09T00:00:00Z'),
      paymentMethodLabel: 'Visa •••• 4242',
      plan: { code: 'PROFESSIONAL', name: 'Professional' },
    });

    const verifyMandateRes = await request(app)
      .post(`/api/v1/restaurants/${REST_A_UUID}/billing/subscriptions/verify`)
      .set('Authorization', `Bearer ${OWNER_A_TOKEN}`)
      .send({
        razorpaySubscriptionId: 'sub_TestRec123',
        razorpayPaymentId: 'pay_SubAuth1',
        razorpaySignature: validSubSig,
      });

    expect(verifyMandateRes.status).toBe(200);
    expect(verifyMandateRes.body.data.verified).toBe(true);
    expect(verifyMandateRes.body.data.subscription.mandateStatus).toBe('ACTIVE');

    // Sync status endpoint
    const statusRes = await request(app)
      .get(`/api/v1/restaurants/${REST_A_UUID}/billing/subscriptions/sub_TestRec123/status`)
      .set('Authorization', `Bearer ${OWNER_A_TOKEN}`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data.providerSubscriptionId).toBe('sub_TestRec123');
    expect(statusRes.body.data.mandateStatus).toBe('ACTIVE');
  });

  it.skip /* Retired online gateway acceptance */('processes subscription.charged renewal idempotently and handles subscription.halted & cancelled webhooks', async () => {
    const renewalPayload = JSON.stringify({
      event: 'subscription.charged',
      payload: {
        subscription: {
          entity: {
            id: 'sub_RecWh001',
            status: 'active',
            current_end: Math.floor(new Date('2027-02-09T00:00:00Z').getTime() / 1000),
          },
        },
        invoice: {
          entity: {
            id: 'inv_RecWh001',
            subscription_id: 'sub_RecWh001',
            payment_id: 'pay_RecWh001',
            amount_paid: 449900,
            currency: 'INR',
          },
        },
        payment: {
          entity: {
            id: 'pay_RecWh001',
            invoice_id: 'inv_RecWh001',
            amount: 449900,
            currency: 'INR',
            method: 'emandate',
          },
        },
      },
    });
    const sig1 = crypto.createHmac('sha256', TEST_WEBHOOK_SECRET).update(renewalPayload).digest('hex');

    (prisma.subscriptionWebhookEvent.findUnique as any)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'evt-rec-1', processedAt: new Date() });
    (prisma.subscriptionWebhookEvent.create as any).mockResolvedValue({ id: 'evt-rec-1' });
    (prisma.subscriptionWebhookEvent.update as any).mockResolvedValue({});
    (prisma.restaurantSubscription.findFirst as any).mockResolvedValue({
      id: SUB_A_UUID,
      restaurantId: REST_A_UUID,
      planId: PLAN_PRO_UUID,
      billingCycle: 'MONTHLY',
      providerSubscriptionId: 'sub_RecWh001',
      endsAt: new Date('2027-01-09T00:00:00Z'),
      plan: { id: PLAN_PRO_UUID, code: 'PROFESSIONAL', name: 'Professional', price: '4499.00' },
      restaurant: { id: REST_A_UUID, publicId: 'SR001' },
    });
    (prisma.subscriptionPayment.findFirst as any).mockResolvedValue(null);
    (prisma.subscriptionPayment.count as any).mockResolvedValue(1);
    (prisma.subscriptionPayment.findUnique as any).mockResolvedValue(null);
    (prisma.subscriptionPayment.create as any).mockResolvedValue({
      id: PAY_A_UUID,
      invoiceNumber: 'INV-SR001-002',
    });
    (prisma.restaurantSubscription.update as any).mockResolvedValue({
      id: SUB_A_UUID,
      status: SubscriptionStatus.ACTIVE,
    });

    const firstRenewal = await request(app)
      .post('/api/v1/billing/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', sig1)
      .set('x-razorpay-event-id', 'evt_rec_charge_1')
      .send(renewalPayload);

    expect(firstRenewal.status).toBe(200);
    expect(firstRenewal.body.data.duplicate).toBe(false);
    expect(prisma.subscriptionPayment.create).toHaveBeenCalledTimes(1);

    const dupRenewal = await request(app)
      .post('/api/v1/billing/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', sig1)
      .set('x-razorpay-event-id', 'evt_rec_charge_1')
      .send(renewalPayload);

    expect(dupRenewal.status).toBe(200);
    expect(dupRenewal.body.data.duplicate).toBe(true);
    expect(prisma.subscriptionPayment.create).toHaveBeenCalledTimes(1);

    // subscription.halted moves subscription to PAST_DUE
    const haltedPayload = JSON.stringify({
      event: 'subscription.halted',
      payload: {
        subscription: { entity: { id: 'sub_RecWh001', status: 'halted' } },
      },
    });
    const sigHalted = crypto
      .createHmac('sha256', TEST_WEBHOOK_SECRET)
      .update(haltedPayload)
      .digest('hex');

    (prisma.subscriptionWebhookEvent.findUnique as any).mockResolvedValueOnce(null);
    const haltedRes = await request(app)
      .post('/api/v1/billing/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', sigHalted)
      .set('x-razorpay-event-id', 'evt_rec_halted_1')
      .send(haltedPayload);

    expect(haltedRes.status).toBe(200);
    expect(prisma.restaurantSubscription.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: SubscriptionStatus.PAST_DUE,
          mandateStatus: 'HALTED',
          paymentStatus: 'OVERDUE',
        }),
      })
    );
  });
});
