import crypto from 'crypto';
import http from 'http';
import { AddressInfo } from 'net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { io as createSocketClient } from 'socket.io-client';
import {
  MerchantOnboardingStatus,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  PlatformRole,
  RestaurantRole,
  RestaurantStatus,
  SubscriptionStatus,
  TableOccupancyStatus,
  TableStatus,
  TaxCalculationType,
} from '@prisma/client';
import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { prisma } from '../../src/config/prisma.js';
import { initRealtime } from '../../src/realtime/realtimeEmitter.js';
import { generateAccessToken } from '../../src/utils/jwt.js';
import { PaymentService } from '../../src/modules/payment/payment.service.js';
import {
  PaymentGatewayAdapter,
  RazorpayGatewayAdapter,
} from '../../src/modules/payment/paymentProvider.js';
import { hashPassword } from '../../src/utils/password.js';
import { generateNextOrderNumber, serializeOrder } from '../../src/utils/orderHelpers.js';
import { hashQrToken } from '../../src/utils/token.js';
import { GuestSessionContext } from '../../src/types/express.js';

function signRazorpayCheckout(orderId: string, paymentId: string): string {
  return crypto
    .createHmac('sha256', env.RAZORPAY_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
}

function signRazorpayWebhook(rawBody: string): string {
  return crypto
    .createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET)
    .update(Buffer.from(rawBody, 'utf8'))
    .digest('hex');
}

function createTestGatewayAdapter(): PaymentGatewayAdapter {
  const cryptoAdapter = new RazorpayGatewayAdapter();
  let seq = 0;
  return {
    providerName: 'RAZORPAY',
    async createOrder(input) {
      seq += 1;
      return {
        providerOrderId: `order_pgtest_${Date.now()}_${seq}`,
        amountPaise: input.amountPaise,
        currency: input.currency,
      };
    },
    verifyCheckoutSignature: (params) => cryptoAdapter.verifyCheckoutSignature(params),
    verifyWebhookSignature: (rawBody, signature) =>
      cryptoAdapter.verifyWebhookSignature(rawBody, signature),
    createLinkedAccount: (input) => cryptoAdapter.createLinkedAccount(input),
    fetchLinkedAccount: (id) => cryptoAdapter.fetchLinkedAccount(id),
    createStakeholder: (id, input) => cryptoAdapter.createStakeholder(id, input),
    requestRouteProduct: (id) => cryptoAdapter.requestRouteProduct(id),
    configureRouteSettlement: (id, prodId, input) =>
      cryptoAdapter.configureRouteSettlement(id, prodId, input),
    fetchRouteProduct: (id, prodId) => cryptoAdapter.fetchRouteProduct(id, prodId),
  };
}

describe('F-04 Split Billing, Partial Payments & Concurrency (Real PostgreSQL)', () => {
  const runSuffix = crypto.randomUUID().slice(0, 8);
  const paymentSvc = new PaymentService(createTestGatewayAdapter());

  const tenantId = crypto.randomUUID();
  const planId = crypto.randomUUID();
  const restaurantId = crypto.randomUUID();
  const branchId = crypto.randomUUID();
  const tableId = crypto.randomUUID();
  const qrTokenId = crypto.randomUUID();
  const guestSessionId = crypto.randomUUID();
  const ownerId = crypto.randomUUID();
  const paymentConfigId = crypto.randomUUID();

  let guestCtx: GuestSessionContext;

  async function createOrderForTest(
    amountStr: string,
    status: OrderStatus = OrderStatus.SERVED
  ) {
    const orderNumber = await prisma.$transaction((tx) => generateNextOrderNumber(tx));
    return prisma.customerOrder.create({
      data: {
        restaurantId,
        branchId,
        diningTableId: tableId,
        guestSessionId,
        orderNumber,
        customerName: 'Split Test Guest',
        customerPhone: '9845022199',
        status,
        subtotal: amountStr,
        taxTotal: '0.00',
        discountTotal: '0.00',
        grandTotal: amountStr,
      },
    });
  }

  let prevOnlineFlag: boolean;

  beforeAll(async () => {
    prevOnlineFlag = env.IS_CUSTOMER_ONLINE_PAYMENTS_ENABLED;
    (env as any).IS_CUSTOMER_ONLINE_PAYMENTS_ENABLED = true;
    await prisma.$queryRaw`SELECT 1`;
    const passwordHash = await hashPassword('SplitTest#2026');

    await prisma.tenant.create({ data: { id: tenantId, name: `F04 Tenant ${runSuffix}` } });
    await prisma.subscriptionPlan.create({
      data: {
        id: planId,
        name: `F04 Plan ${runSuffix}`,
        code: `F04_PLAN_${runSuffix.toUpperCase()}`,
        price: '1999.00',
        billingPeriod: 'MONTHLY',
      },
    });
    await prisma.restaurant.create({
      data: {
        id: restaurantId,
        tenantId,
        name: `F04 Bistro ${runSuffix}`,
        slug: `f04-bistro-${runSuffix}`,
        status: RestaurantStatus.ACTIVE,
        payAtRestaurantEnabled: true,
      },
    });
    await prisma.restaurantSubscription.create({
      data: {
        restaurantId,
        planId,
        status: SubscriptionStatus.ACTIVE,
        startsAt: new Date(Date.now() - 86400_000),
      },
    });
    const paymentConfig = await prisma.restaurantPaymentConfig.create({
      data: {
        id: paymentConfigId,
        restaurantId,
        linkedAccountId: `acc_f04_${runSuffix}`,
        onboardingStatus: MerchantOnboardingStatus.ACTIVE,
        onlinePaymentEnabled: true,
        platformSuspended: false,
        tncAccepted: true,
      },
    });
    await prisma.branch.create({
      data: { id: branchId, restaurantId, name: 'Main Branch' },
    });
    await prisma.diningTable.create({
      data: {
        id: tableId,
        branchId,
        tableCode: 'T01',
        displayName: 'Table T01',
        status: TableStatus.ACTIVE,
        occupancyStatus: TableOccupancyStatus.AVAILABLE,
      },
    });
    await prisma.qRToken.create({
      data: {
        id: qrTokenId,
        diningTableId: tableId,
        tokenHash: hashQrToken(qrTokenId),
        status: 'ACTIVE',
      },
    });
    await prisma.guestSession.create({
      data: {
        id: guestSessionId,
        qrTokenId,
        diningTableId: tableId,
        accessTokenHash: hashQrToken(`gst_${runSuffix}`),
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + 86400_000),
      },
    });
    await prisma.user.create({
      data: {
        id: ownerId,
        email: `f04-owner-${runSuffix}@p0test.local`,
        passwordHash,
        displayName: 'F04 Owner',
        platformRole: PlatformRole.RESTAURANT_USER,
        status: 'ACTIVE',
      },
    });
    await prisma.restaurantMembership.create({
      data: {
        restaurantId,
        userId: ownerId,
        role: RestaurantRole.OWNER,
        status: 'ACTIVE',
      },
    });

    guestCtx = {
      id: guestSessionId,
      qrTokenId,
      diningTableId: tableId,
      tableCode: 'T01',
      tableDisplayName: 'Table T01',
      branchId,
      branchName: 'Main Branch',
      restaurantId,
      restaurantName: `F04 Bistro ${runSuffix}`,
      restaurantSlug: `f04-bistro-${runSuffix}`,
      restaurantLogoUrl: null,
      payAtRestaurantEnabled: true,
      otpVerificationEnabled: false,
      paymentConfig: {
        id: paymentConfig.id,
        provider: paymentConfig.provider,
        linkedAccountId: paymentConfig.linkedAccountId,
        onboardingStatus: paymentConfig.onboardingStatus,
        onlinePaymentEnabled: paymentConfig.onlinePaymentEnabled,
        platformSuspended: paymentConfig.platformSuspended,
        suspensionReason: paymentConfig.suspensionReason,
        platformFeeBps: paymentConfig.platformFeeBps,
        settlementHoldHours: paymentConfig.settlementHoldHours,
      },
      customerName: 'Split Test Guest',
      customerPhone: '9845022199',
      isOperational: true,
      expiresAt: new Date(Date.now() + 86400_000),
    };
  });

  afterAll(async () => {
    (env as any).IS_CUSTOMER_ONLINE_PAYMENTS_ENABLED = prevOnlineFlag;
    try {
      await prisma.paymentRefund.deleteMany({
        where: { payment: { restaurantId } },
      });
      await prisma.paymentWebhookEvent.deleteMany({
        where: { payment: { restaurantId } },
      });
      await prisma.paymentIdempotencyRecord.deleteMany({
        where: { restaurantId },
      });
      await prisma.orderTaxLine.deleteMany({
        where: { order: { restaurantId } },
      });
      await prisma.taxRule.deleteMany({
        where: { restaurantId },
      });
      await prisma.auditLog.deleteMany({
        where: { OR: [{ restaurantId }, { actorUserId: ownerId }] },
      });
      await prisma.orderStatusHistory.deleteMany({
        where: { order: { restaurantId } },
      });
      await prisma.payment.deleteMany({ where: { restaurantId } });
      await prisma.customerOrder.deleteMany({ where: { restaurantId } });
      await prisma.guestSession.deleteMany({ where: { id: guestSessionId } });
      await prisma.qRToken.deleteMany({ where: { id: qrTokenId } });
      await prisma.diningTable.deleteMany({ where: { id: tableId } });
      await prisma.restaurantPaymentConfig.deleteMany({ where: { id: paymentConfigId } });
      await prisma.restaurantSubscription.deleteMany({ where: { restaurantId } });
      await prisma.branch.deleteMany({ where: { restaurantId } });
      await prisma.restaurant.deleteMany({ where: { id: restaurantId } });
      await prisma.tenant.deleteMany({ where: { id: tenantId } });
      await prisma.subscriptionPlan.deleteMany({ where: { id: planId } });
      await prisma.user.deleteMany({ where: { id: ownerId } });
    } finally {
      await prisma.$disconnect();
    }
  });

  it('1. allows three successful split payments (₹400 online + ₹300 UPI + ₹300 Cash) on a ₹1,000 order', async () => {
    const order = await createOrderForTest('1000.00', OrderStatus.SERVED);

    // Split 1: ₹400 Online
    const gw1 = await paymentSvc.createGatewayOrder(guestCtx, { orderId: order.id, amount: 400 });
    expect(gw1.amount).toBe('400.00');
    const payId1 = `pay_split_${crypto.randomUUID()}`;
    const v1 = await paymentSvc.verifyGatewayPayment(guestCtx, {
      orderId: order.id,
      razorpayOrderId: gw1.providerOrderId,
      razorpayPaymentId: payId1,
      razorpaySignature: signRazorpayCheckout(gw1.providerOrderId, payId1),
    });
    expect(v1.payment.status).toBe(PaymentStatus.SUCCEEDED);

    // Split 2: ₹300 UPI Counter
    const s2 = await paymentSvc.settleOfflinePayment(
      restaurantId,
      order.id,
      { channel: 'UPI_COUNTER', amount: 300, reference: 'SPLIT-2' },
      ownerId
    );
    expect(s2.status).toBe(PaymentStatus.SUCCEEDED);
    expect(s2.paidAmount).toBe('700.00');
    expect(s2.remainingBalance).toBe('300.00');
    expect(s2.paymentStatus).toBe('PARTIALLY_PAID');

    // Split 3: ₹300 Cash
    const s3 = await paymentSvc.settleOfflinePayment(
      restaurantId,
      order.id,
      { channel: 'CASH', amount: 300, reference: 'SPLIT-3' },
      ownerId
    );
    expect(s3.status).toBe(PaymentStatus.SUCCEEDED);
    expect(s3.paidAmount).toBe('1000.00');
    expect(s3.remainingBalance).toBe('0.00');
    expect(s3.paymentStatus).toBe('PAID');

    const dbPayments = await prisma.payment.findMany({
      where: { orderId: order.id, status: PaymentStatus.SUCCEEDED },
    });
    expect(dbPayments).toHaveLength(3);
  });

  it('2. rejects payments exceeding remaining balance at service AND PostgreSQL trigger levels', async () => {
    const order = await createOrderForTest('1000.00', OrderStatus.SERVED);

    await paymentSvc.settleOfflinePayment(
      restaurantId,
      order.id,
      { channel: 'CASH', amount: 400, reference: 'PART-1' },
      ownerId
    );

    // Offline attempt for ₹700 (> ₹600 remaining) -> rejected 409
    await expect(
      paymentSvc.settleOfflinePayment(
        restaurantId,
        order.id,
        { channel: 'CASH', amount: 700, reference: 'OVER-1' },
        ownerId
      )
    ).rejects.toMatchObject({ statusCode: 409 });

    // Online attempt for ₹700 (> ₹600 remaining) -> rejected 409
    await expect(
      paymentSvc.createGatewayOrder(guestCtx, { orderId: order.id, amount: 700 })
    ).rejects.toMatchObject({ statusCode: 409 });

    // Direct PostgreSQL trigger enforcement even bypassing service checks
    await expect(
      prisma.payment.create({
        data: {
          orderId: order.id,
          restaurantId,
          provider: 'CASH',
          method: PaymentMethod.PAY_AT_RESTAURANT,
          status: PaymentStatus.SUCCEEDED,
          amount: '700.00',
          currency: 'INR',
          idempotencyKey: `trg_over_${crypto.randomUUID()}`,
        },
      })
    ).rejects.toThrow(/Order payment total exceeds grand_total/);
  });

  it('3. serializes two concurrent offline settlements cleanly (1 succeeds, 1 conflicts)', async () => {
    const order = await createOrderForTest('1000.00', OrderStatus.SERVED);

    const results = await Promise.allSettled([
      paymentSvc.settleOfflinePayment(
        restaurantId,
        order.id,
        { channel: 'CASH', amount: 600, reference: 'RACE-1' },
        ownerId
      ),
      paymentSvc.settleOfflinePayment(
        restaurantId,
        order.id,
        { channel: 'CARD_POS', amount: 600, reference: 'RACE-2' },
        ownerId
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason.statusCode).toBe(409);

    const dbOrder = await prisma.customerOrder.findUniqueOrThrow({
      where: { id: order.id },
      include: { payments: true },
    });
    const summary = serializeOrder(dbOrder);
    expect(summary.paidAmount).toBe('600.00');
    expect(summary.remainingBalance).toBe('400.00');
    expect(summary.paymentStatus).toBe('PARTIALLY_PAID');
  });

  it('4. handles concurrent online capture and offline settlement without losing or falsifying captures', async () => {
    const order = await createOrderForTest('1000.00', OrderStatus.PENDING);
    const gw = await paymentSvc.createGatewayOrder(guestCtx, { orderId: order.id, amount: 1000 });
    const rzpPayId = `pay_conc_mix_${crypto.randomUUID()}`;

    const results = await Promise.allSettled([
      paymentSvc.verifyGatewayPayment(guestCtx, {
        orderId: order.id,
        razorpayOrderId: gw.providerOrderId,
        razorpayPaymentId: rzpPayId,
        razorpaySignature: signRazorpayCheckout(gw.providerOrderId, rzpPayId),
      }),
      paymentSvc.settleOfflinePayment(
        restaurantId,
        order.id,
        { channel: 'CASH', amount: 1000, reference: 'MIX-RACE' },
        ownerId
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    expect(fulfilled.length).toBeGreaterThanOrEqual(1);

    const dbOrder = await prisma.customerOrder.findUniqueOrThrow({
      where: { id: order.id },
      include: { payments: true },
    });
    const summary = serializeOrder(dbOrder);
    expect(summary.paidAmount).toBe('1000.00');
    expect(summary.remainingBalance).toBe('0.00');
    expect(summary.paymentStatus).toBe('PAID');

    // No captured payment was falsely marked FAILED
    const gwRow = dbOrder.payments.find((p) => p.id === gw.paymentId)!;
    expect(gwRow.status).toBe(PaymentStatus.SUCCEEDED);

    // If offline settled first, gateway capture is marked isReconciliationExcess with audit record
    if (fulfilled.length === 2) {
      expect(gwRow.isReconciliationExcess).toBe(true);
      const reconAudit = await prisma.auditLog.findFirst({
        where: {
          entityId: gw.paymentId,
          action: 'PAYMENT_EXCESS_CAPTURE_REQUIRES_RECONCILIATION',
        },
      });
      expect(reconAudit).not.toBeNull();
    }
  });

  it('5. blocks concurrent createGatewayOrder balance over-reservation AND reconciles concurrent dual captures', async () => {
    // Part A1: Concurrent distinct split createGatewayOrder attempts summing > ₹1,000 (₹600 + ₹700)
    const orderA = await createOrderForTest('1000.00', OrderStatus.AWAITING_PAYMENT);
    const reserveRace = await Promise.allSettled([
      paymentSvc.createGatewayOrder(guestCtx, { orderId: orderA.id, amount: 600 }),
      paymentSvc.createGatewayOrder(guestCtx, { orderId: orderA.id, amount: 700 }),
    ]);
    const okReserves = reserveRace.filter((r) => r.status === 'fulfilled');
    const blockedReserves = reserveRace.filter((r) => r.status === 'rejected');
    expect(okReserves).toHaveLength(1);
    expect(blockedReserves).toHaveLength(1);
    expect((blockedReserves[0] as PromiseRejectedResult).reason.statusCode).toBe(409);

    // Part A2: Concurrent identical createGatewayOrder attempts never create two gateway rows
    const orderSame = await createOrderForTest('1000.00', OrderStatus.AWAITING_PAYMENT);
    await Promise.allSettled([
      paymentSvc.createGatewayOrder(guestCtx, { orderId: orderSame.id, amount: 1000 }),
      paymentSvc.createGatewayOrder(guestCtx, { orderId: orderSame.id, amount: 1000 }),
    ]);
    const sameRows = await prisma.payment.findMany({ where: { orderId: orderSame.id } });
    expect(sameRows).toHaveLength(1);

    // Part B: Two already-issued gateway orders capturing simultaneously against ₹1,000
    const orderB = await createOrderForTest('1000.00', OrderStatus.PENDING);
    const rzpOrd1 = `order_dual_1_${crypto.randomUUID()}`;
    const rzpOrd2 = `order_dual_2_${crypto.randomUUID()}`;
    const rzpPay1 = `pay_dual_1_${crypto.randomUUID()}`;
    const rzpPay2 = `pay_dual_2_${crypto.randomUUID()}`;

    await prisma.payment.createMany({
      data: [
        {
          orderId: orderB.id,
          restaurantId,
          paymentConfigId,
          linkedAccountId: `acc_f04_${runSuffix}`,
          provider: 'RAZORPAY',
          method: PaymentMethod.ONLINE,
          status: PaymentStatus.PENDING,
          amount: '700.00',
          currency: 'INR',
          providerOrderRef: rzpOrd1,
          idempotencyKey: `dual1_${crypto.randomUUID()}`,
        },
        {
          orderId: orderB.id,
          restaurantId,
          paymentConfigId,
          linkedAccountId: `acc_f04_${runSuffix}`,
          provider: 'RAZORPAY',
          method: PaymentMethod.ONLINE,
          status: PaymentStatus.PENDING,
          amount: '700.00',
          currency: 'INR',
          providerOrderRef: rzpOrd2,
          idempotencyKey: `dual2_${crypto.randomUUID()}`,
        },
      ],
    });

    const [cap1, cap2] = await Promise.all([
      paymentSvc.verifyGatewayPayment(guestCtx, {
        orderId: orderB.id,
        razorpayOrderId: rzpOrd1,
        razorpayPaymentId: rzpPay1,
        razorpaySignature: signRazorpayCheckout(rzpOrd1, rzpPay1),
      }),
      paymentSvc.verifyGatewayPayment(guestCtx, {
        orderId: orderB.id,
        razorpayOrderId: rzpOrd2,
        razorpayPaymentId: rzpPay2,
        razorpaySignature: signRazorpayCheckout(rzpOrd2, rzpPay2),
      }),
    ]);

    expect(cap1.payment.status).toBe(PaymentStatus.SUCCEEDED);
    expect(cap2.payment.status).toBe(PaymentStatus.SUCCEEDED);

    const dbOrderB = await prisma.customerOrder.findUniqueOrThrow({
      where: { id: orderB.id },
      include: { payments: true },
    });
    const authoritative = dbOrderB.payments.filter(
      (p) => p.status === PaymentStatus.SUCCEEDED && !p.isReconciliationExcess
    );
    const excess = dbOrderB.payments.filter(
      (p) => p.status === PaymentStatus.SUCCEEDED && p.isReconciliationExcess
    );
    expect(authoritative).toHaveLength(1);
    expect(excess).toHaveLength(1);
    expect(serializeOrder(dbOrderB).paidAmount).toBe('700.00');
  });

  it('6. processes duplicate gateway capture webhooks idempotently', async () => {
    const order = await createOrderForTest('1000.00', OrderStatus.AWAITING_PAYMENT);
    const gw = await paymentSvc.createGatewayOrder(guestCtx, { orderId: order.id });
    const eventId = `evt_dup_${crypto.randomUUID()}`;
    const rawBody = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: `pay_dup_${crypto.randomUUID()}`,
            order_id: gw.providerOrderId,
            amount: 100000,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    });
    const sig = signRazorpayWebhook(rawBody);

    const first = await paymentSvc.processWebhook(Buffer.from(rawBody, 'utf8'), sig, eventId);
    const second = await paymentSvc.processWebhook(Buffer.from(rawBody, 'utf8'), sig, eventId);

    expect(first.duplicate).toBe(false);
    expect(first.paymentStatus).toBe(PaymentStatus.SUCCEEDED);
    expect(first.promotedToKds).toBe(true);

    expect(second.duplicate).toBe(true);
    expect(second.paymentStatus).toBeNull();
    expect(second.promotedToKds).toBe(false);
  });

  it('7. keeps order PARTIALLY_PAID after ₹400 partial payment and PAID only after ₹600 balance settlement', async () => {
    const order = await createOrderForTest('1000.00', OrderStatus.SERVED);

    const partial = await paymentSvc.settleOfflinePayment(
      restaurantId,
      order.id,
      { channel: 'CASH', amount: 400, reference: 'PARTIAL-400' },
      ownerId
    );
    expect(partial.paymentStatus).toBe('PARTIALLY_PAID');

    const midOrder = await prisma.customerOrder.findUniqueOrThrow({
      where: { id: order.id },
      include: { payments: true },
    });
    const midSerialized = serializeOrder(midOrder);
    expect(midSerialized.paymentStatus).toBe('PARTIALLY_PAID');
    expect(midSerialized.paidAmount).toBe('400.00');
    expect(midSerialized.remainingBalance).toBe('600.00');

    // Remaining balance via online gateway (auto-computes remaining ₹600)
    const gw = await paymentSvc.createGatewayOrder(guestCtx, { orderId: order.id });
    expect(gw.amount).toBe('600.00');
    const rzpPay = `pay_bal_${crypto.randomUUID()}`;
    await paymentSvc.verifyGatewayPayment(guestCtx, {
      orderId: order.id,
      razorpayOrderId: gw.providerOrderId,
      razorpayPaymentId: rzpPay,
      razorpaySignature: signRazorpayCheckout(gw.providerOrderId, rzpPay),
    });

    const finalOrder = await prisma.customerOrder.findUniqueOrThrow({
      where: { id: order.id },
      include: { payments: true },
    });
    const finalSerialized = serializeOrder(finalOrder);
    expect(finalSerialized.paymentStatus).toBe('PAID');
    expect(finalSerialized.paidAmount).toBe('1000.00');
    expect(finalSerialized.remainingBalance).toBe('0.00');
  });

  it('8. preserves late captured gateway payment arriving after balance was settled offline and flags reconciliation', async () => {
    const order = await createOrderForTest('1000.00', OrderStatus.SERVED);
    const gw = await paymentSvc.createGatewayOrder(guestCtx, { orderId: order.id, amount: 1000 });

    // Expire online reservation (e.g. guest took >15m), then cashier settles full ₹1,000 offline
    await prisma.payment.update({
      where: { id: gw.paymentId },
      data: { reservedUntil: new Date(Date.now() - 5000) },
    });
    await paymentSvc.settleOfflinePayment(
      restaurantId,
      order.id,
      { channel: 'CASH', amount: 1000, reference: 'CASHIER-SETTLED-FIRST' },
      ownerId
    );

    // Delayed gateway capture webhook arrives afterwards
    const rawBody = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: `pay_late_gw_${crypto.randomUUID()}`,
            order_id: gw.providerOrderId,
            amount: 100000,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    });
    const hookRes = await paymentSvc.processWebhook(
      Buffer.from(rawBody, 'utf8'),
      signRazorpayWebhook(rawBody),
      `evt_late_settled_${crypto.randomUUID()}`
    );

    // Must preserve actual SUCCEEDED capture state (never mark FAILED) and record reconciliation audit
    expect(hookRes.paymentStatus).toBe(PaymentStatus.SUCCEEDED);
    const dbGwPayment = await prisma.payment.findUniqueOrThrow({ where: { id: gw.paymentId } });
    expect(dbGwPayment.status).toBe(PaymentStatus.SUCCEEDED);
    expect(dbGwPayment.isReconciliationExcess).toBe(true);

    const reconAudit = await prisma.auditLog.findFirst({
      where: {
        entityId: gw.paymentId,
        action: 'PAYMENT_EXCESS_CAPTURE_REQUIRES_RECONCILIATION',
      },
    });
    expect(reconAudit).not.toBeNull();
  });

  it('9. ensures REFUNDED payment cannot transition back to SUCCEEDED on delayed capture webhook', async () => {
    const order = await createOrderForTest('1000.00', OrderStatus.CANCELLED);
    const rzpOrd = `order_ref_${crypto.randomUUID()}`;
    const rzpPay = `pay_ref_${crypto.randomUUID()}`;
    const p = await prisma.payment.create({
      data: {
        orderId: order.id,
        restaurantId,
        paymentConfigId,
        provider: 'RAZORPAY',
        method: PaymentMethod.ONLINE,
        status: PaymentStatus.SUCCEEDED,
        amount: '1000.00',
        currency: 'INR',
        providerOrderRef: rzpOrd,
        providerPaymentRef: rzpPay,
        idempotencyKey: `ref_${crypto.randomUUID()}`,
      },
    });

    const refundBody = JSON.stringify({
      event: 'refund.processed',
      payload: {
        refund: {
          entity: { id: `rfnd_${crypto.randomUUID()}`, payment_id: rzpPay, amount: 100000 },
        },
      },
    });
    const refundRes = await paymentSvc.processWebhook(
      Buffer.from(refundBody, 'utf8'),
      signRazorpayWebhook(refundBody),
      `evt_rfnd_${crypto.randomUUID()}`
    );
    expect(refundRes.paymentStatus).toBe(PaymentStatus.REFUNDED);

    // Delayed payment.captured webhook arrives after refund
    const delayedCapBody = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: rzpPay,
            order_id: rzpOrd,
            amount: 100000,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    });
    const capRes = await paymentSvc.processWebhook(
      Buffer.from(delayedCapBody, 'utf8'),
      signRazorpayWebhook(delayedCapBody),
      `evt_delayed_cap_${crypto.randomUUID()}`
    );
    expect(capRes.paymentStatus).toBeNull();

    const dbPayment = await prisma.payment.findUniqueOrThrow({ where: { id: p.id } });
    expect(dbPayment.status).toBe(PaymentStatus.REFUNDED);
  });

  it('10. releases abandoned/expired pending gateway reservation so retries succeed cleanly', async () => {
    const order = await createOrderForTest('1000.00', OrderStatus.AWAITING_PAYMENT);
    const firstAttempt = await paymentSvc.createGatewayOrder(guestCtx, {
      orderId: order.id,
      amount: 1000,
    });

    // While reservation 1 is still active, another full attempt cannot reserve the same balance
    await expect(
      paymentSvc.createGatewayOrder(guestCtx, { orderId: order.id, amount: 500 })
    ).rejects.toMatchObject({ statusCode: 409 });

    // Simulate abandonment / reservation expiry
    await prisma.payment.update({
      where: { id: firstAttempt.paymentId },
      data: { reservedUntil: new Date(Date.now() - 10_000) },
    });

    // Retry cleanly expires stale reservation and acquires fresh balance reservation
    const retryAttempt = await paymentSvc.createGatewayOrder(guestCtx, {
      orderId: order.id,
      amount: 1000,
    });
    expect(retryAttempt.paymentId).not.toBe(firstAttempt.paymentId);
    expect(retryAttempt.amount).toBe('1000.00');

    const abandonedRow = await prisma.payment.findUniqueOrThrow({
      where: { id: firstAttempt.paymentId },
    });
    expect(abandonedRow.status).toBe(PaymentStatus.FAILED);
    expect(abandonedRow.reservedUntil).toBeNull();

    const retryPayId = `pay_retry_${crypto.randomUUID()}`;
    const verified = await paymentSvc.verifyGatewayPayment(guestCtx, {
      orderId: order.id,
      razorpayOrderId: retryAttempt.providerOrderId,
      razorpayPaymentId: retryPayId,
      razorpaySignature: signRazorpayCheckout(retryAttempt.providerOrderId, retryPayId),
    });
    expect(verified.payment.status).toBe(PaymentStatus.SUCCEEDED);
  });

  it('11. blocks moving an existing SUCCEEDED payment to an already-paid order via DB trigger', async () => {
    const orderA = await createOrderForTest('500.00', OrderStatus.SERVED);
    const orderB = await createOrderForTest('1000.00', OrderStatus.SERVED);

    await paymentSvc.settleOfflinePayment(
      restaurantId,
      orderB.id,
      { channel: 'CASH', amount: 1000 },
      ownerId
    );
    const payA = await paymentSvc.settleOfflinePayment(
      restaurantId,
      orderA.id,
      { channel: 'UPI_COUNTER', amount: 500 },
      ownerId
    );

    await expect(
      prisma.payment.update({
        where: { id: payA.id },
        data: { orderId: orderB.id },
      })
    ).rejects.toThrow(/Order payment total exceeds grand_total/);
  });

  it('12. blocks reducing customer_orders.grand_total below collected SUCCEEDED payments via DB trigger', async () => {
    const order = await createOrderForTest('1000.00', OrderStatus.SERVED);
    await paymentSvc.settleOfflinePayment(
      restaurantId,
      order.id,
      { channel: 'CASH', amount: 700 },
      ownerId
    );

    await expect(
      prisma.customerOrder.update({
        where: { id: order.id },
        data: { grandTotal: '600.00' },
      })
    ).rejects.toThrow(/Cannot reduce order grand_total below collected payments/);

    // Reducing grand_total to still >= collected (₹700.00) is permitted
    const okUpdate = await prisma.customerOrder.update({
      where: { id: order.id },
      data: { grandTotal: '700.00' },
    });
    expect(Number(okUpdate.grandTotal)).toBe(700);
  });

  it('13. uses post-lock authoritative state when order cancellation races with verifyGatewayPayment', async () => {
    const order = await createOrderForTest('1000.00', OrderStatus.AWAITING_PAYMENT);
    const gw = await paymentSvc.createGatewayOrder(guestCtx, { orderId: order.id });
    const payId = `pay_race_cancel_${crypto.randomUUID()}`;

    // Simulate cancellation committing AFTER verifyGatewayPayment initial read but BEFORE lockOrderRow(tx)
    const origFindFirst = prisma.customerOrder.findFirst.bind(prisma.customerOrder);
    let intercepted = false;
    (prisma.customerOrder as any).findFirst = async (args: any) => {
      const preLockOrder = await origFindFirst(args);
      if (!intercepted) {
        intercepted = true;
        await prisma.customerOrder.update({
          where: { id: order.id },
          data: { status: OrderStatus.CANCELLED },
        });
      }
      return preLockOrder;
    };

    let verified: Awaited<ReturnType<typeof paymentSvc.verifyGatewayPayment>>;
    try {
      verified = await paymentSvc.verifyGatewayPayment(guestCtx, {
        orderId: order.id,
        razorpayOrderId: gw.providerOrderId,
        razorpayPaymentId: payId,
        razorpaySignature: signRazorpayCheckout(gw.providerOrderId, payId),
      });
    } finally {
      (prisma.customerOrder as any).findFirst = origFindFirst;
    }

    expect(verified.payment.status).toBe(PaymentStatus.SUCCEEDED);
    expect(verified.payment.isReconciliationExcess).toBe(true);
    expect(verified.orderPaymentSummary.paidAmount).toBe('0.00');
    expect(verified.orderPaymentSummary.paymentStatus).toBe('UNPAID');

    const dbOrder = await prisma.customerOrder.findUniqueOrThrow({ where: { id: order.id } });
    expect(dbOrder.status).toBe(OrderStatus.CANCELLED);

    const lateAudit = await prisma.auditLog.findFirst({
      where: {
        entityId: gw.paymentId,
        action: 'PAYMENT_LATE_CAPTURE_REQUIRES_RECONCILIATION',
      },
    });
    expect(lateAudit).not.toBeNull();
  });

  it('14. treats late gateway/webhook capture on CANCELLED orders as reconciliation and excludes from paidAmount', async () => {
    const order = await createOrderForTest('1000.00', OrderStatus.AWAITING_PAYMENT);
    const gw = await paymentSvc.createGatewayOrder(guestCtx, { orderId: order.id });

    await prisma.customerOrder.update({
      where: { id: order.id },
      data: { status: OrderStatus.CANCELLED },
    });

    const rawBody = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: `pay_late_canc_${crypto.randomUUID()}`,
            order_id: gw.providerOrderId,
            amount: 100000,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    });
    const res = await paymentSvc.processWebhook(
      Buffer.from(rawBody, 'utf8'),
      signRazorpayWebhook(rawBody),
      `evt_late_canc_${crypto.randomUUID()}`
    );
    expect(res.paymentStatus).toBe(PaymentStatus.SUCCEEDED);
    expect(res.promotedToKds).toBe(false);

    const dbOrder = await prisma.customerOrder.findUniqueOrThrow({
      where: { id: order.id },
      include: { payments: true },
    });
    expect(dbOrder.status).toBe(OrderStatus.CANCELLED);
    expect(dbOrder.payments[0].isReconciliationExcess).toBe(true);
    const summary = serializeOrder(dbOrder);
    expect(summary.paidAmount).toBe('0.00');
    expect(summary.paymentStatus).toBe('UNPAID');
    expect(summary.hasReconciliationExcess).toBe(true);
  });

  it('15. preserves partial gateway capture evidence, writes audit record, and blocks KDS settlement', async () => {
    const order = await createOrderForTest('1000.00', OrderStatus.AWAITING_PAYMENT);
    const gw = await paymentSvc.createGatewayOrder(guestCtx, { orderId: order.id });
    const underPayId = `pay_under_${crypto.randomUUID()}`;

    const rawBody = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: underPayId,
            order_id: gw.providerOrderId,
            amount: 60000, // Only ₹600.00 captured instead of ₹1,000.00
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    });
    const res = await paymentSvc.processWebhook(
      Buffer.from(rawBody, 'utf8'),
      signRazorpayWebhook(rawBody),
      `evt_under_${crypto.randomUUID()}`
    );
    expect(res.promotedToKds).toBe(false);

    const dbOrder = await prisma.customerOrder.findUniqueOrThrow({
      where: { id: order.id },
      include: { payments: true },
    });
    expect(dbOrder.status).toBe(OrderStatus.AWAITING_PAYMENT);
    const dbPay = dbOrder.payments[0];
    expect(dbPay.status).toBe(PaymentStatus.SUCCEEDED);
    expect(Number(dbPay.amount)).toBe(600);
    expect(dbPay.providerPaymentRef).toBe(underPayId);
    expect(dbPay.isReconciliationExcess).toBe(true);

    const summary = serializeOrder(dbOrder);
    expect(summary.paidAmount).toBe('0.00');
    expect(summary.paymentStatus).toBe('UNPAID');
    expect(summary.hasReconciliationExcess).toBe(true);

    const audit = await prisma.auditLog.findFirst({
      where: {
        entityId: dbPay.id,
        action: 'PAYMENT_UNDERPAYMENT_REQUIRES_RECONCILIATION',
      },
    });
    expect(audit).not.toBeNull();
  });

  it('16. returns 409 Conflict on retry after failed/expired reservation with same key and succeeds with fresh key', async () => {
    const order = await createOrderForTest('1000.00', OrderStatus.AWAITING_PAYMENT);
    const staleKey = `idem_fail_${crypto.randomUUID()}`;
    const first = await paymentSvc.createGatewayOrder(guestCtx, {
      orderId: order.id,
      amount: 500,
      idempotencyKey: staleKey,
    });

    await prisma.payment.update({
      where: { id: first.paymentId },
      data: { reservedUntil: new Date(Date.now() - 10_000) },
    });

    // Trigger expiry & same-key retry -> deliberate 409 (never unhandled 500)
    await expect(
      paymentSvc.createGatewayOrder(guestCtx, {
        orderId: order.id,
        amount: 500,
        idempotencyKey: staleKey,
      })
    ).rejects.toMatchObject({ statusCode: 409 });

    // Fresh idempotency key succeeds cleanly
    const fresh = await paymentSvc.createGatewayOrder(guestCtx, {
      orderId: order.id,
      amount: 500,
      idempotencyKey: `idem_fresh_${crypto.randomUUID()}`,
    });
    expect(fresh.paymentId).not.toBe(first.paymentId);
    expect(fresh.amount).toBe('500.00');
  });

  it('17. handles concurrent createGatewayOrder requests with identical idempotencyKey cleanly without 500', async () => {
    const order = await createOrderForTest('1000.00', OrderStatus.AWAITING_PAYMENT);
    const sharedKey = `idem_race_${crypto.randomUUID()}`;

    const results = await Promise.allSettled([
      paymentSvc.createGatewayOrder(guestCtx, {
        orderId: order.id,
        amount: 1000,
        idempotencyKey: sharedKey,
      }),
      paymentSvc.createGatewayOrder(guestCtx, {
        orderId: order.id,
        amount: 1000,
        idempotencyKey: sharedKey,
      }),
      paymentSvc.createGatewayOrder(guestCtx, {
        orderId: order.id,
        amount: 1000,
        idempotencyKey: sharedKey,
      }),
    ]);

    const fulfilled = results.filter(
      (r): r is PromiseFulfilledResult<any> => r.status === 'fulfilled'
    );
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(fulfilled.length).toBeGreaterThanOrEqual(1);
    for (const r of rejected) {
      expect(r.reason.statusCode).toBe(409);
    }
    const distinctIds = new Set(fulfilled.map((r) => r.value.paymentId));
    expect(distinctIds.size).toBe(1);

    const rows = await prisma.payment.findMany({ where: { orderId: order.id } });
    expect(rows).toHaveLength(1);
  });

  it('18. tracks cumulative partial refunds via PaymentRefund ledger before marking full REFUNDED', async () => {
    const order = await createOrderForTest('1000.00', OrderStatus.SERVED);
    const rzpOrd = `order_pref_${crypto.randomUUID()}`;
    const rzpPay = `pay_pref_${crypto.randomUUID()}`;
    const payment = await prisma.payment.create({
      data: {
        orderId: order.id,
        restaurantId,
        paymentConfigId,
        provider: 'RAZORPAY',
        method: PaymentMethod.ONLINE,
        status: PaymentStatus.SUCCEEDED,
        amount: '1000.00',
        currency: 'INR',
        providerOrderRef: rzpOrd,
        providerPaymentRef: rzpPay,
        idempotencyKey: `pref_${crypto.randomUUID()}`,
      },
    });

    // Partial refund #1: ₹300
    const rfnd1Body = JSON.stringify({
      event: 'refund.processed',
      payload: {
        refund: {
          entity: { id: `rfnd_1_${crypto.randomUUID()}`, payment_id: rzpPay, amount: 30000, currency: 'INR' },
        },
      },
    });
    await paymentSvc.processWebhook(
      Buffer.from(rfnd1Body, 'utf8'),
      signRazorpayWebhook(rfnd1Body),
      `evt_rf1_${crypto.randomUUID()}`
    );

    let dbPay = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(dbPay.status).toBe(PaymentStatus.SUCCEEDED);
    expect(Number(dbPay.refundedAmount)).toBe(300);

    let summary = serializeOrder(
      await prisma.customerOrder.findUniqueOrThrow({
        where: { id: order.id },
        include: { payments: true },
      })
    );
    expect(summary.paidAmount).toBe('700.00');
    expect(summary.remainingBalance).toBe('300.00');
    expect(summary.refundedAmount).toBe('300.00');
    expect(summary.paymentStatus).toBe('PARTIALLY_PAID');

    // Partial refund #2: ₹400 (total refunded = ₹700)
    const rfnd2Body = JSON.stringify({
      event: 'refund.processed',
      payload: {
        refund: {
          entity: { id: `rfnd_2_${crypto.randomUUID()}`, payment_id: rzpPay, amount: 40000, currency: 'INR' },
        },
      },
    });
    await paymentSvc.processWebhook(
      Buffer.from(rfnd2Body, 'utf8'),
      signRazorpayWebhook(rfnd2Body),
      `evt_rf2_${crypto.randomUUID()}`
    );

    dbPay = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(dbPay.status).toBe(PaymentStatus.SUCCEEDED);
    expect(Number(dbPay.refundedAmount)).toBe(700);

    // Partial refund #3: final ₹300 -> now REFUNDED (total ₹1,000)
    const rfnd3Body = JSON.stringify({
      event: 'refund.processed',
      payload: {
        refund: {
          entity: { id: `rfnd_3_${crypto.randomUUID()}`, payment_id: rzpPay, amount: 30000, currency: 'INR' },
        },
      },
    });
    await paymentSvc.processWebhook(
      Buffer.from(rfnd3Body, 'utf8'),
      signRazorpayWebhook(rfnd3Body),
      `evt_rf3_${crypto.randomUUID()}`
    );

    dbPay = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(dbPay.status).toBe(PaymentStatus.REFUNDED);
    expect(Number(dbPay.refundedAmount)).toBe(1000);

    const refundRows = await prisma.paymentRefund.findMany({ where: { paymentId: payment.id } });
    expect(refundRows).toHaveLength(3);

    summary = serializeOrder(
      await prisma.customerOrder.findUniqueOrThrow({
        where: { id: order.id },
        include: { payments: true },
      })
    );
    expect(summary.paidAmount).toBe('0.00');
    expect(summary.remainingBalance).toBe('1000.00');
    expect(summary.refundedAmount).toBe('1000.00');
    expect(summary.paymentStatus).toBe('REFUNDED');
  });

  it('19. deduplicates duplicate refund webhooks without double-counting refundedAmount', async () => {
    const order = await createOrderForTest('1000.00', OrderStatus.SERVED);
    const rzpPay = `pay_duprf_${crypto.randomUUID()}`;
    const payment = await prisma.payment.create({
      data: {
        orderId: order.id,
        restaurantId,
        paymentConfigId,
        provider: 'RAZORPAY',
        method: PaymentMethod.ONLINE,
        status: PaymentStatus.SUCCEEDED,
        amount: '1000.00',
        currency: 'INR',
        providerOrderRef: `order_duprf_${crypto.randomUUID()}`,
        providerPaymentRef: rzpPay,
        idempotencyKey: `duprf_${crypto.randomUUID()}`,
      },
    });

    const refundRefId = `rfnd_same_${crypto.randomUUID()}`;
    const rawBody = JSON.stringify({
      event: 'refund.processed',
      payload: {
        refund: {
          entity: { id: refundRefId, payment_id: rzpPay, amount: 25000, currency: 'INR' },
        },
      },
    });

    // Deliver twice WITHOUT eventIdHeader and a third time WITH a different eventIdHeader
    await paymentSvc.processWebhook(Buffer.from(rawBody, 'utf8'), signRazorpayWebhook(rawBody));
    await paymentSvc.processWebhook(Buffer.from(rawBody, 'utf8'), signRazorpayWebhook(rawBody));
    await paymentSvc.processWebhook(
      Buffer.from(rawBody, 'utf8'),
      signRazorpayWebhook(rawBody),
      `evt_diff_delivery_${crypto.randomUUID()}`
    );

    const dbPay = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(dbPay.status).toBe(PaymentStatus.SUCCEEDED);
    expect(Number(dbPay.refundedAmount)).toBe(250);

    const refundRows = await prisma.paymentRefund.findMany({ where: { paymentId: payment.id } });
    expect(refundRows).toHaveLength(1);
  });

  it('20. excludes isReconciliationExcess captures and deducts partial refunds in getVerifiedRevenueSummary', async () => {
    const revRestId = crypto.randomUUID();
    const revBranchId = crypto.randomUUID();
    const revTableId = crypto.randomUUID();
    const revQrId = crypto.randomUUID();
    const revGuestId = crypto.randomUUID();

    await prisma.restaurant.create({
      data: {
        id: revRestId,
        tenantId,
        name: `Rev Rest ${runSuffix}`,
        slug: `rev-rest-${runSuffix}`,
        status: RestaurantStatus.ACTIVE,
        payAtRestaurantEnabled: true,
      },
    });
    await prisma.branch.create({
      data: { id: revBranchId, restaurantId: revRestId, name: 'Rev Branch' },
    });
    await prisma.diningTable.create({
      data: {
        id: revTableId,
        branchId: revBranchId,
        tableCode: 'TR1',
        displayName: 'Table R1',
        status: TableStatus.ACTIVE,
        occupancyStatus: TableOccupancyStatus.AVAILABLE,
      },
    });
    await prisma.qRToken.create({
      data: {
        id: revQrId,
        diningTableId: revTableId,
        tokenHash: hashQrToken(`rev-qr-${runSuffix}`),
        status: 'ACTIVE',
      },
    });
    await prisma.guestSession.create({
      data: {
        id: revGuestId,
        diningTableId: revTableId,
        qrTokenId: revQrId,
        accessTokenHash: hashQrToken(`rev-guest-${runSuffix}`),
        customerName: 'Rev Guest',
        customerPhone: '9845099881',
        expiresAt: new Date(Date.now() + 86400_000),
      },
    });

    const revOrdNum = await prisma.$transaction((tx) => generateNextOrderNumber(tx));
    const revOrder = await prisma.customerOrder.create({
      data: {
        restaurantId: revRestId,
        branchId: revBranchId,
        diningTableId: revTableId,
        guestSessionId: revGuestId,
        orderNumber: revOrdNum,
        customerName: 'Rev Guest',
        customerPhone: '9845099881',
        status: OrderStatus.SERVED,
        subtotal: '1000.00',
        taxTotal: '0.00',
        discountTotal: '0.00',
        grandTotal: '1000.00',
      },
    });

    await prisma.payment.createMany({
      data: [
        {
          orderId: revOrder.id,
          restaurantId: revRestId,
          provider: 'RAZORPAY',
          method: PaymentMethod.ONLINE,
          status: PaymentStatus.SUCCEEDED,
          amount: '1000.00',
          refundedAmount: '200.00', // Net ₹800
          currency: 'INR',
          isReconciliationExcess: false,
          idempotencyKey: `rev_ok_${crypto.randomUUID()}`,
        },
        {
          orderId: revOrder.id,
          restaurantId: revRestId,
          provider: 'RAZORPAY',
          method: PaymentMethod.ONLINE,
          status: PaymentStatus.SUCCEEDED,
          amount: '500.00', // Excess reconciliation capture -> must NOT count in verifiedRevenueTotal
          currency: 'INR',
          isReconciliationExcess: true,
          idempotencyKey: `rev_exc_${crypto.randomUUID()}`,
        },
      ],
    });

    const revSummary = await paymentSvc.getVerifiedRevenueSummary(revRestId);
    expect(revSummary.verifiedRevenueTotal).toBe('800.00');
    expect(revSummary.reconciliationExcess).toEqual({ count: 1, amount: '500.00' });

    // Clean up dedicated revenue fixture
    await prisma.payment.deleteMany({ where: { orderId: revOrder.id } });
    await prisma.customerOrder.delete({ where: { id: revOrder.id } });
    await prisma.guestSession.delete({ where: { id: revGuestId } });
    await prisma.qRToken.delete({ where: { id: revQrId } });
    await prisma.diningTable.delete({ where: { id: revTableId } });
    await prisma.branch.delete({ where: { id: revBranchId } });
    await prisma.restaurant.delete({ where: { id: revRestId } });
  });

  it('21. cashier partial offline payment followed by final settlement reaches PAID cleanly', async () => {
    const order = await createOrderForTest('1000.00', OrderStatus.SERVED);
    const part1 = await paymentSvc.settleOfflinePayment(
      restaurantId,
      order.id,
      { channel: 'UPI_COUNTER', amount: 400, reference: 'RCPT-P1' },
      ownerId
    );
    expect(part1.paymentStatus).toBe('PARTIALLY_PAID');
    expect(part1.paidAmount).toBe('400.00');
    expect(part1.remainingBalance).toBe('600.00');

    const part2 = await paymentSvc.settleOfflinePayment(
      restaurantId,
      order.id,
      { channel: 'CASH', amount: 600, reference: 'RCPT-P2' },
      ownerId
    );
    expect(part2.paymentStatus).toBe('PAID');
    expect(part2.paidAmount).toBe('1000.00');
    expect(part2.remainingBalance).toBe('0.00');
  });

  it('22. emits payment:updated over Socket.IO with PAID summary after final split settlement', async () => {
    const app = createApp();
    const httpServer = http.createServer(app);
    const ioServer = initRealtime(httpServer);

    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', () => resolve()));
    const port = (httpServer.address() as AddressInfo).port;

    const ownerToken = generateAccessToken({
      userId: ownerId,
      email: `f04-owner-${runSuffix}@p0test.local`,
      platformRole: PlatformRole.RESTAURANT_USER,
      tokenVersion: 1,
    });
    const socket = createSocketClient(`http://127.0.0.1:${port}`, {
      auth: { token: ownerToken },
      transports: ['websocket'],
    });
    await new Promise<void>((resolve, reject) => {
      socket.on('connect', () => resolve());
      socket.on('connect_error', reject);
    });

    const receivedEvents: any[] = [];
    socket.on('payment:updated', (evt: any) => receivedEvents.push(evt));

    try {
      const order = await createOrderForTest('1000.00', OrderStatus.SERVED);
      await paymentSvc.settleOfflinePayment(
        restaurantId,
        order.id,
        { channel: 'CARD_POS', amount: 400 },
        ownerId
      );
      await paymentSvc.settleOfflinePayment(
        restaurantId,
        order.id,
        { channel: 'CASH', amount: 600 },
        ownerId
      );

      await new Promise((r) => setTimeout(r, 150));

      const orderEvents = receivedEvents.filter((e) => e.resource?.id === order.id);
      expect(orderEvents.length).toBeGreaterThanOrEqual(2);
      const firstEvt = orderEvents[0];
      const finalEvt = orderEvents[orderEvents.length - 1];
      expect(firstEvt.payload.paymentSummary).toMatchObject({
        paymentStatus: 'PARTIALLY_PAID',
        paidAmount: '400.00',
        remainingBalance: '600.00',
      });
      expect(finalEvt.payload.paymentSummary).toMatchObject({
        paymentStatus: 'PAID',
        paidAmount: '1000.00',
        remainingBalance: '0.00',
      });
    } finally {
      socket.disconnect();
      await new Promise<void>((resolve) => ioServer.close(() => resolve()));
      if (httpServer.listening) {
        await new Promise<void>((resolve) => httpServer.close(() => resolve()));
      }
    }
  });

  it('lists unpaid orders using the ledger, including partial payments', async () => {
    const ownerToken = generateAccessToken({
      userId: ownerId, email: `f04-owner-${runSuffix}@p0test.local`,
      platformRole: PlatformRole.RESTAURANT_USER, tokenVersion: 1,
    });
    const app = createApp();
    const paid = await createOrderForTest('100.00');
    const partial = await createOrderForTest('100.00');
    const unpaid = await createOrderForTest('100.00');
    const cancelled = await createOrderForTest('100.00', OrderStatus.CANCELLED);
    for (const [order, amount] of [[paid, 100], [partial, 40]] as const) {
      const response = await request(app)
        .post(`/api/v1/restaurants/${restaurantId}/payments/settle-combined-offline`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ orderIds: [order.id], channel: 'CASH', amount, idempotencyKey: `unpaid-${order.id}` });
      expect(response.status).toBe(200);
    }
    const response = await request(app)
      .get(`/api/v1/restaurants/${restaurantId}/orders?unpaidOnly=true&limit=100`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(response.status).toBe(200);
    expect(response.body.data.filter).toBe('unpaid');
    const ids = response.body.data.items.map((order: { id: string }) => order.id);
    expect(ids).toContain(partial.id);
    expect(ids).toContain(unpaid.id);
    expect(ids).not.toContain(paid.id);
    expect(ids).not.toContain(cancelled.id);
    const readPage = (offset: number) => request(app)
      .get(`/api/v1/restaurants/${restaurantId}/orders?unpaidOnly=true&limit=1&offset=${offset}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    const secondPage = await readPage(1);
    expect(secondPage.status).toBe(200);
    expect(secondPage.body.data.items.map((order: { id: string }) => order.id)).toEqual([ids[1]]);
    expect(secondPage.body.data.total).toBe(response.body.data.total);
    const pastEnd = await readPage(response.body.data.total);
    expect(pastEnd.status).toBe(200);
    expect(pastEnd.body.data.items).toEqual([]);
    expect(pastEnd.body.data.total).toBe(response.body.data.total);
  });

  it('rejects combined settlement across branches without recording payments', async () => {
    const otherBranch = await prisma.branch.create({ data: { restaurantId, name: 'Other branch' } });
    const otherTable = await prisma.diningTable.create({
      data: { branchId: otherBranch.id, tableCode: 'T01', displayName: 'Other T01' },
    });
    const first = await createOrderForTest('100.00');
    const second = await createOrderForTest('100.00');
    await prisma.customerOrder.update({
      where: { id: second.id },
      data: { branchId: otherBranch.id, diningTableId: otherTable.id },
    });
    const ownerToken = generateAccessToken({
      userId: ownerId, email: `f04-owner-${runSuffix}@p0test.local`,
      platformRole: PlatformRole.RESTAURANT_USER, tokenVersion: 1,
    });
    const response = await request(createApp())
      .post(`/api/v1/restaurants/${restaurantId}/payments/settle-combined-offline`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderIds: [first.id, second.id], channel: 'CASH', amount: 200, idempotencyKey: `branches-${runSuffix}` });
    expect(response.status).toBe(400);
    expect(await prisma.payment.count({ where: { orderId: { in: [first.id, second.id] } } })).toBe(0);
    await prisma.customerOrder.deleteMany({ where: { id: { in: [first.id, second.id] } } });
    await prisma.diningTable.delete({ where: { id: otherTable.id } });
    await prisma.branch.delete({ where: { id: otherBranch.id } });
  });

  it('H-03: settles single, combined multi-order, FIFO partial, discounted, idempotent & refunded bills atomically via HTTP endpoint (Real PostgreSQL)', async () => {
    const app = createApp();
    const ownerToken = generateAccessToken({
      userId: ownerId,
      email: `f04-owner-${runSuffix}@p0test.local`,
      platformRole: PlatformRole.RESTAURANT_USER,
      tokenVersion: 1,
    });

    // 1. Single full settlement via settle-combined-offline
    const singleOrder = await createOrderForTest('500.00', OrderStatus.SERVED);
    const singleRes = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/payments/settle-combined-offline`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        orderIds: [singleOrder.id],
        channel: 'CASH',
        amount: 500,
        idempotencyKey: `h03-single-${runSuffix}`,
      });
    expect(singleRes.status).toBe(200);
    expect(singleRes.body.data.paymentStatus).toBe('PAID');
    expect(singleRes.body.data.totalCollected).toBe('500.00');
    expect(singleRes.body.data.totalRemainingBalance).toBe('0.00');

    // 2. Single partial settlement + accurate serialized remaining balance
    const singlePartialOrder = await createOrderForTest('1000.00', OrderStatus.SERVED);
    const partialRes = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/payments/settle-combined-offline`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        orderIds: [singlePartialOrder.id],
        channel: 'UPI_COUNTER',
        amount: 350,
        idempotencyKey: `h03-part1-${runSuffix}`,
      });
    expect(partialRes.status).toBe(200);
    expect(partialRes.body.data.paymentStatus).toBe('PARTIALLY_PAID');
    expect(partialRes.body.data.orders[0]).toMatchObject({
      paidAmount: '350.00',
      remainingBalance: '650.00',
      paymentStatus: 'PARTIALLY_PAID',
    });

    // 3. Combined partial (2 orders: ₹400 + ₹600, collect ₹550 FIFO -> Order 1 PAID ₹400, Order 2 PARTIALLY_PAID ₹150/₹450 left)
    const ordA = await createOrderForTest('400.00', OrderStatus.SERVED);
    const ordB = await createOrderForTest('600.00', OrderStatus.SERVED);
    const combPartialKey = `h03-comb-part-${runSuffix}`;
    const combPartialRes = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/payments/settle-combined-offline`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        orderIds: [ordA.id, ordB.id],
        channel: 'CARD_POS',
        amount: 550,
        idempotencyKey: combPartialKey,
      });
    expect(combPartialRes.status).toBe(200);
    expect(combPartialRes.body.data.idempotentReplay).toBe(false);
    expect(combPartialRes.body.data.totalCollected).toBe('550.00');
    expect(combPartialRes.body.data.totalRemainingBalance).toBe('450.00');
    expect(combPartialRes.body.data.paymentStatus).toBe('PARTIALLY_PAID');
    expect(combPartialRes.body.data.orders[0]).toMatchObject({
      orderId: ordA.id,
      allocatedAmount: '400.00',
      paidAmount: '400.00',
      remainingBalance: '0.00',
      paymentStatus: 'PAID',
    });
    expect(combPartialRes.body.data.orders[1]).toMatchObject({
      orderId: ordB.id,
      allocatedAmount: '150.00',
      paidAmount: '150.00',
      remainingBalance: '450.00',
      paymentStatus: 'PARTIALLY_PAID',
    });

    // 4. Duplicate idempotencyKey replay creates zero duplicate payment rows
    const replayRes = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/payments/settle-combined-offline`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        orderIds: [ordA.id, ordB.id],
        channel: 'CARD_POS',
        amount: 550,
        idempotencyKey: combPartialKey,
      });
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.data.idempotentReplay).toBe(true);
    const ordAPaymentsAfterReplay = await prisma.payment.count({ where: { orderId: ordA.id } });
    expect(ordAPaymentsAfterReplay).toBe(1);

    // 5. Combined full settlement of remaining ₹450 across ordA (already settled) + ordB
    const combFullRes = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/payments/settle-combined-offline`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        orderIds: [ordA.id, ordB.id],
        channel: 'CASH',
        amount: 450,
        idempotencyKey: `h03-comb-full-${runSuffix}`,
      });
    expect(combFullRes.status).toBe(200);
    expect(combFullRes.body.data.paymentStatus).toBe('PAID');
    expect(combFullRes.body.data.totalRemainingBalance).toBe('0.00');

    // 6. Discounted combined full settlement (10% discount on two ₹500 orders -> ₹450 each = ₹900 total)
    const discA = await createOrderForTest('500.00', OrderStatus.SERVED);
    const discB = await createOrderForTest('500.00', OrderStatus.SERVED);
    const discFullRes = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/payments/settle-combined-offline`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        orderIds: [discA.id, discB.id],
        channel: 'CASH',
        discountPercent: 10,
        amount: 900,
        idempotencyKey: `h03-disc-full-${runSuffix}`,
      });
    expect(discFullRes.status).toBe(200);
    expect(discFullRes.body.data.paymentStatus).toBe('PAID');
    expect(discFullRes.body.data.orders[0]).toMatchObject({
      discountTotal: '50.00',
      grandTotal: '450.00',
      paidAmount: '450.00',
    });

    // 7. Discounted combined partial settlement (20% discount on ₹500 -> ₹400 grandTotal, pay ₹200 partial)
    const discPartOrder = await createOrderForTest('500.00', OrderStatus.SERVED);
    const discPartRes = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/payments/settle-combined-offline`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        orderIds: [discPartOrder.id],
        channel: 'CASH',
        discountPercent: 20,
        amount: 200,
        idempotencyKey: `h03-disc-part-${runSuffix}`,
      });
    expect(discPartRes.status).toBe(200);
    expect(discPartRes.body.data.orders[0]).toMatchObject({
      discountTotal: '100.00',
      grandTotal: '400.00',
      paidAmount: '200.00',
      remainingBalance: '200.00',
      paymentStatus: 'PARTIALLY_PAID',
    });

    // 8. Reject discount that reduces grandTotal below already-collected payment (₹900 paid on ₹1000 order, attempt 20% discount -> ₹800 < ₹900)
    const overDiscOrder = await createOrderForTest('1000.00', OrderStatus.SERVED);
    await paymentSvc.settleOfflinePayment(
      restaurantId,
      overDiscOrder.id,
      { channel: 'CASH', amount: 900 },
      ownerId
    );
    const badDiscRes = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/payments/settle-combined-offline`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        orderIds: [overDiscOrder.id],
        channel: 'CASH',
        discountPercent: 20,
        amount: 50,
        idempotencyKey: `h03-bad-disc-${runSuffix}`,
      });
    expect(badDiscRes.status).toBe(409);

    // 9. Mixed online + offline combined settlement + partial refund webhook updates paidAmount & remainingBalance accurately
    const mixOrdOnline = await createOrderForTest('500.00', OrderStatus.SERVED);
    const mixGw = await paymentSvc.createGatewayOrder(guestCtx, { orderId: mixOrdOnline.id, amount: 250 });
    const mixRzpPay = `pay_h03_${crypto.randomUUID()}`;
    await paymentSvc.verifyGatewayPayment(guestCtx, {
      orderId: mixOrdOnline.id,
      razorpayOrderId: mixGw.providerOrderId,
      razorpayPaymentId: mixRzpPay,
      razorpaySignature: signRazorpayCheckout(mixGw.providerOrderId, mixRzpPay),
    });
    const mixCashRes = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/payments/settle-combined-offline`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        orderIds: [mixOrdOnline.id],
        channel: 'CASH',
        amount: 250,
        idempotencyKey: `h03-mix-cash-${runSuffix}`,
      });
    expect(mixCashRes.status).toBe(200);
    expect(mixCashRes.body.data.paymentStatus).toBe('PAID');

    const rfBody = JSON.stringify({
      event: 'refund.processed',
      payload: {
        refund: {
          entity: { id: `rfnd_h03_${crypto.randomUUID()}`, payment_id: mixRzpPay, amount: 10000, currency: 'INR' },
        },
      },
    });
    await paymentSvc.processWebhook(
      Buffer.from(rfBody, 'utf8'),
      signRazorpayWebhook(rfBody),
      `evt_h03_rf_${crypto.randomUUID()}`
    );

    const dbMixAfterRefund = await prisma.customerOrder.findUniqueOrThrow({
      where: { id: mixOrdOnline.id },
      include: { payments: true },
    });
    const serMix = serializeOrder(dbMixAfterRefund);
    expect(serMix.paidAmount).toBe('400.00');
    expect(serMix.remainingBalance).toBe('100.00');
    expect(serMix.refundedAmount).toBe('100.00');
    expect(serMix.paymentStatus).toBe('PARTIALLY_PAID');

    // 10. Serialized order endpoint agrees with H-03 balance after partial collection
    const getOrdRes = await request(app)
      .get(`/api/v1/restaurants/${restaurantId}/orders/${singlePartialOrder.id}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(getOrdRes.status).toBe(200);
    expect(getOrdRes.body.data.paidAmount).toBe('350.00');
    expect(getOrdRes.body.data.remainingBalance).toBe('650.00');
    expect(getOrdRes.body.data.paymentStatus).toBe('PARTIALLY_PAID');
  });

  it('H-03b (P1): updates persisted OrderTaxLine rows on discount, enforces payload-bound idempotency (409 on mismatch), and survives concurrent combined settlements cleanly (Real PostgreSQL)', async () => {
    const app = createApp();
    const ownerToken = generateAccessToken({
      userId: ownerId,
      email: `f04-owner-${runSuffix}@p0test.local`,
      platformRole: PlatformRole.RESTAURANT_USER,
      tokenVersion: 1,
    });

    // 1. Tax-line persistence + ₹1000 / 5% GST -> 10% discount -> ₹945 -> pay ₹500 -> pay remaining ₹445
    const cgstRule = await prisma.taxRule.create({
      data: {
        restaurantId,
        name: 'CGST',
        rate: '2.50',
        calculationType: TaxCalculationType.PERCENTAGE,
        isActive: true,
      },
    });
    const sgstRule = await prisma.taxRule.create({
      data: {
        restaurantId,
        name: 'SGST',
        rate: '2.50',
        calculationType: TaxCalculationType.PERCENTAGE,
        isActive: true,
      },
    });
    const gstOrdNum = await prisma.$transaction((tx) => generateNextOrderNumber(tx));
    const gstOrder = await prisma.customerOrder.create({
      data: {
        restaurantId,
        branchId,
        diningTableId: tableId,
        guestSessionId,
        orderNumber: gstOrdNum,
        customerName: 'GST Discount Guest',
        customerPhone: '9845022199',
        status: OrderStatus.SERVED,
        subtotal: '1000.00',
        discountTotal: '0.00',
        taxTotal: '50.00',
        grandTotal: '1050.00',
        taxLines: {
          create: [
            {
              taxRuleId: cgstRule.id,
              taxNameSnapshot: 'CGST',
              rateSnapshot: '2.50',
              taxableAmount: '1000.00',
              taxAmount: '25.00',
            },
            {
              taxRuleId: sgstRule.id,
              taxNameSnapshot: 'SGST',
              rateSnapshot: '2.50',
              taxableAmount: '1000.00',
              taxAmount: '25.00',
            },
          ],
        },
      },
    });

    const discPartialKey = `h03b-gst-part-${runSuffix}`;
    const gstPartRes = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/payments/settle-combined-offline`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        orderIds: [gstOrder.id],
        channel: 'CASH',
        discountPercent: 10,
        amount: 500,
        idempotencyKey: discPartialKey,
      });
    expect(gstPartRes.status).toBe(200);
    expect(gstPartRes.body.data.orders[0]).toMatchObject({
      subtotal: '1000.00',
      discountTotal: '100.00',
      taxTotal: '45.00',
      grandTotal: '945.00',
      paidAmount: '500.00',
      remainingBalance: '445.00',
      paymentStatus: 'PARTIALLY_PAID',
    });

    const persistedTaxLines = await prisma.orderTaxLine.findMany({
      where: { orderId: gstOrder.id },
      orderBy: { taxNameSnapshot: 'asc' },
    });
    expect(persistedTaxLines).toHaveLength(2);
    expect(Number(persistedTaxLines[0].taxableAmount)).toBe(900);
    expect(Number(persistedTaxLines[0].taxAmount)).toBe(22.5);
    expect(Number(persistedTaxLines[1].taxableAmount)).toBe(900);
    expect(Number(persistedTaxLines[1].taxAmount)).toBe(22.5);

    const gstOrderGet = await request(app)
      .get(`/api/v1/restaurants/${restaurantId}/orders/${gstOrder.id}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(gstOrderGet.status).toBe(200);
    expect(gstOrderGet.body.data).toMatchObject({
      discountTotal: '100.00',
      taxTotal: '45.00',
      grandTotal: '945.00',
      paidAmount: '500.00',
      remainingBalance: '445.00',
    });

    // Exact replay returns persisted discountPercent: 10 & remainingBalance: 445 even without resending
    const exactReplay = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/payments/settle-combined-offline`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        orderIds: [gstOrder.id],
        channel: 'CASH',
        discountPercent: 10,
        amount: 500,
        idempotencyKey: discPartialKey,
      });
    expect(exactReplay.status).toBe(200);
    expect(exactReplay.body.data.idempotentReplay).toBe(true);
    expect(exactReplay.body.data.discountPercent).toBe(10);

    // Payload mismatch with same idempotencyKey returns 409 Conflict
    const mismatchAmount = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/payments/settle-combined-offline`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        orderIds: [gstOrder.id],
        channel: 'CASH',
        discountPercent: 10,
        amount: 400,
        idempotencyKey: discPartialKey,
      });
    expect(mismatchAmount.status).toBe(409);

    const mismatchDiscount = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/payments/settle-combined-offline`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        orderIds: [gstOrder.id],
        channel: 'CASH',
        discountPercent: 0,
        amount: 500,
        idempotencyKey: discPartialKey,
      });
    expect(mismatchDiscount.status).toBe(409);

    const mismatchChannel = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/payments/settle-combined-offline`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        orderIds: [gstOrder.id],
        channel: 'UPI_COUNTER',
        discountPercent: 10,
        amount: 500,
        idempotencyKey: discPartialKey,
      });
    expect(mismatchChannel.status).toBe(409);

    // Final ₹445 settlement completes PAID cleanly
    const gstFinalRes = await request(app)
      .post(`/api/v1/restaurants/${restaurantId}/payments/settle-combined-offline`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        orderIds: [gstOrder.id],
        channel: 'UPI_COUNTER',
        discountPercent: 0,
        amount: 445,
        idempotencyKey: `h03b-gst-final-${runSuffix}`,
      });
    expect(gstFinalRes.status).toBe(200);
    expect(gstFinalRes.body.data.paymentStatus).toBe('PAID');
    expect(gstFinalRes.body.data.totalRemainingBalance).toBe('0.00');

    // 2. Concurrent reversed-order combined settlements ([A, B] vs [B, A]) with distinct keys: zero deadlocks, no overpayment
    const cOrd1 = await createOrderForTest('400.00', OrderStatus.SERVED);
    const cOrd2 = await createOrderForTest('600.00', OrderStatus.SERVED);
    const revResults = await Promise.all([
      request(app)
        .post(`/api/v1/restaurants/${restaurantId}/payments/settle-combined-offline`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          orderIds: [cOrd1.id, cOrd2.id],
          channel: 'CASH',
          amount: 1000,
          idempotencyKey: `h03b-rev1-${runSuffix}`,
        }),
      request(app)
        .post(`/api/v1/restaurants/${restaurantId}/payments/settle-combined-offline`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          orderIds: [cOrd2.id, cOrd1.id],
          channel: 'CARD_POS',
          amount: 1000,
          idempotencyKey: `h03b-rev2-${runSuffix}`,
        }),
    ]);
    expect(revResults.filter((r) => r.status === 200)).toHaveLength(1);
    expect(revResults.filter((r) => r.status === 409)).toHaveLength(1);
    const cOrd1Db = await prisma.customerOrder.findUniqueOrThrow({
      where: { id: cOrd1.id },
      include: { payments: true },
    });
    const cOrd2Db = await prisma.customerOrder.findUniqueOrThrow({
      where: { id: cOrd2.id },
      include: { payments: true },
    });
    expect(serializeOrder(cOrd1Db).paidAmount).toBe('400.00');
    expect(serializeOrder(cOrd2Db).paidAmount).toBe('600.00');

    // 3. Concurrent identical idempotencyKey + identical payload -> zero P2002 failures, 1 payment row per order
    const iOrd1 = await createOrderForTest('300.00', OrderStatus.SERVED);
    const iOrd2 = await createOrderForTest('500.00', OrderStatus.SERVED);
    const sharedIdenticalKey = `h03b-conc-same-${runSuffix}`;
    const sameResults = await Promise.all([
      request(app)
        .post(`/api/v1/restaurants/${restaurantId}/payments/settle-combined-offline`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          orderIds: [iOrd1.id, iOrd2.id],
          channel: 'CASH',
          amount: 800,
          idempotencyKey: sharedIdenticalKey,
        }),
      request(app)
        .post(`/api/v1/restaurants/${restaurantId}/payments/settle-combined-offline`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          orderIds: [iOrd1.id, iOrd2.id],
          channel: 'CASH',
          amount: 800,
          idempotencyKey: sharedIdenticalKey,
        }),
    ]);
    expect(sameResults.every((r) => r.status === 200)).toBe(true);
    expect(sameResults.filter((r) => r.body.data.idempotentReplay === true)).toHaveLength(1);
    expect(await prisma.payment.count({ where: { orderId: iOrd1.id, status: PaymentStatus.SUCCEEDED } })).toBe(1);
    expect(await prisma.payment.count({ where: { orderId: iOrd2.id, status: PaymentStatus.SUCCEEDED } })).toBe(1);

    // 4. Concurrent same idempotencyKey with conflicting payloads -> 1x 200, 1x 409
    const mOrd1 = await createOrderForTest('500.00', OrderStatus.SERVED);
    const mOrd2 = await createOrderForTest('500.00', OrderStatus.SERVED);
    const sharedConflictKey = `h03b-conc-diff-${runSuffix}`;
    const diffResults = await Promise.all([
      request(app)
        .post(`/api/v1/restaurants/${restaurantId}/payments/settle-combined-offline`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          orderIds: [mOrd1.id, mOrd2.id],
          channel: 'CASH',
          amount: 400,
          idempotencyKey: sharedConflictKey,
        }),
      request(app)
        .post(`/api/v1/restaurants/${restaurantId}/payments/settle-combined-offline`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          orderIds: [mOrd1.id, mOrd2.id],
          channel: 'CASH',
          amount: 600,
          idempotencyKey: sharedConflictKey,
        }),
    ]);
    expect(diffResults.filter((r) => r.status === 200)).toHaveLength(1);
    expect(diffResults.filter((r) => r.status === 409)).toHaveLength(1);

    // 5. Concurrent partial settlements attempting to exceed combined balance (2x ₹700 on ₹1000 balance) -> 1x 200, 1x 409
    const pOrd1 = await createOrderForTest('500.00', OrderStatus.SERVED);
    const pOrd2 = await createOrderForTest('500.00', OrderStatus.SERVED);
    const partialRace = await Promise.all([
      request(app)
        .post(`/api/v1/restaurants/${restaurantId}/payments/settle-combined-offline`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          orderIds: [pOrd1.id, pOrd2.id],
          channel: 'CASH',
          amount: 700,
          idempotencyKey: `h03b-part-r1-${runSuffix}`,
        }),
      request(app)
        .post(`/api/v1/restaurants/${restaurantId}/payments/settle-combined-offline`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          orderIds: [pOrd1.id, pOrd2.id],
          channel: 'UPI_COUNTER',
          amount: 700,
          idempotencyKey: `h03b-part-r2-${runSuffix}`,
        }),
    ]);
    expect(partialRace.filter((r) => r.status === 200)).toHaveLength(1);
    expect(partialRace.filter((r) => r.status === 409)).toHaveLength(1);
    const pOrd1Db = await prisma.customerOrder.findUniqueOrThrow({
      where: { id: pOrd1.id },
      include: { payments: true },
    });
    const pOrd2Db = await prisma.customerOrder.findUniqueOrThrow({
      where: { id: pOrd2.id },
      include: { payments: true },
    });
    const totalSettledOnPartialRace =
      Number(serializeOrder(pOrd1Db).paidAmount) + Number(serializeOrder(pOrd2Db).paidAmount);
    expect(totalSettledOnPartialRace).toBe(700);
  });
});
