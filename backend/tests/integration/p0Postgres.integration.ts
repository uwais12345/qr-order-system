import crypto from 'crypto';
import http from 'http';
import { AddressInfo } from 'net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
} from '@prisma/client';
import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { prisma } from '../../src/config/prisma.js';
import { initRealtime } from '../../src/realtime/realtimeEmitter.js';
import { generateAccessToken } from '../../src/utils/jwt.js';
import { hashPassword } from '../../src/utils/password.js';
import { hashQrToken, signTableQrToken } from '../../src/utils/token.js';
import { generateNextOrderNumber } from '../../src/utils/orderHelpers.js';
import { authService } from '../../src/modules/auth/auth.service.js';
import { hashRefreshToken } from '../../src/modules/auth/sessionRevocation.js';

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

describe('Phase 1 P0 Real PostgreSQL & Socket.IO Integration Verification', () => {
  const runSuffix = crypto.randomUUID().slice(0, 8);
  const app = createApp();
  let httpServer: http.Server;
  let serverUrl = '';

  const tenantId = crypto.randomUUID();
  const planId = crypto.randomUUID();
  const restaurantAId = crypto.randomUUID();
  const restaurantBId = crypto.randomUUID();
  const branchAId = crypto.randomUUID();
  const branchBId = crypto.randomUUID();
  const tableAId = crypto.randomUUID();
  const tableBId = crypto.randomUUID();
  const qrTokenAId = crypto.randomUUID();
  const qrTokenBId = crypto.randomUUID();
  const categoryAId = crypto.randomUUID();
  const itemAId = crypto.randomUUID();
  const ownerAId = crypto.randomUUID();
  const staffAId = crypto.randomUUID();
  const paymentConfigAId = crypto.randomUUID();

  const restaurantASlug = `p0-demo-${runSuffix}`;
  const restaurantBSlug = `p0-prod-${runSuffix}`;
  const ownerAEmail = `owner-${runSuffix}@p0test.local`;
  const staffAEmail = `staff-${runSuffix}@p0test.local`;
  const initialPassword = 'P0InitialPassword#2026';

  let initialOrderSeqBeforeTest = 1001;

  beforeAll(async () => {
    await prisma.$queryRaw`SELECT 1`;

    // Record current sequence baseline so rollover test restores it cleanly
    const seqRows = await prisma.$queryRaw<Array<{ last_value: bigint; is_called: boolean }>>`
      SELECT last_value, is_called FROM customer_order_seq
    `;
    if (seqRows[0]) {
      initialOrderSeqBeforeTest = Number(seqRows[0].last_value);
    }

    httpServer = http.createServer(app);
    initRealtime(httpServer);
    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        const addr = httpServer.address() as AddressInfo;
        serverUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    const passwordHash = await hashPassword(initialPassword);

    await prisma.tenant.create({
      data: { id: tenantId, name: `P0 Tenant ${runSuffix}` },
    });

    await prisma.subscriptionPlan.create({
      data: {
        id: planId,
        name: `P0 Plan ${runSuffix}`,
        code: `P0_PLAN_${runSuffix.toUpperCase()}`,
        price: '1999.00',
        billingPeriod: 'MONTHLY',
      },
    });

    await prisma.restaurant.createMany({
      data: [
        {
          id: restaurantAId,
          tenantId,
          name: `P0 Diner A ${runSuffix}`,
          slug: restaurantASlug,
          status: RestaurantStatus.ACTIVE,
          payAtRestaurantEnabled: true,
        },
        {
          id: restaurantBId,
          tenantId,
          name: `P0 Prod B ${runSuffix}`,
          slug: restaurantBSlug,
          status: RestaurantStatus.ACTIVE,
          payAtRestaurantEnabled: false,
        },
      ],
    });

    await prisma.restaurantSubscription.createMany({
      data: [
        {
          restaurantId: restaurantAId,
          planId,
          status: SubscriptionStatus.ACTIVE,
          startsAt: new Date(Date.now() - 86400_000),
        },
        {
          restaurantId: restaurantBId,
          planId,
          status: SubscriptionStatus.ACTIVE,
          startsAt: new Date(Date.now() - 86400_000),
        },
      ],
    });

    await prisma.restaurantPaymentConfig.create({
      data: {
        id: paymentConfigAId,
        restaurantId: restaurantAId,
        linkedAccountId: `acc_p0_${runSuffix}`,
        onboardingStatus: MerchantOnboardingStatus.ACTIVE,
        onlinePaymentEnabled: true,
        platformSuspended: false,
        tncAccepted: true,
      },
    });

    await prisma.branch.createMany({
      data: [
        { id: branchAId, restaurantId: restaurantAId, name: 'Main Branch' },
        { id: branchBId, restaurantId: restaurantBId, name: 'Prod Branch' },
      ],
    });

    await prisma.diningTable.createMany({
      data: [
        {
          id: tableAId,
          branchId: branchAId,
          tableCode: 'T01',
          displayName: 'Table T01',
          status: TableStatus.ACTIVE,
          occupancyStatus: TableOccupancyStatus.AVAILABLE,
        },
        {
          id: tableBId,
          branchId: branchBId,
          tableCode: 'T01',
          displayName: 'Table T01',
          status: TableStatus.ACTIVE,
          occupancyStatus: TableOccupancyStatus.AVAILABLE,
        },
      ],
    });

    await prisma.qRToken.createMany({
      data: [
        {
          id: qrTokenAId,
          diningTableId: tableAId,
          tokenHash: hashQrToken(qrTokenAId),
          status: 'ACTIVE',
        },
        {
          id: qrTokenBId,
          diningTableId: tableBId,
          tokenHash: hashQrToken(qrTokenBId),
          status: 'ACTIVE',
        },
      ],
    });

    await prisma.menuCategory.create({
      data: {
        id: categoryAId,
        restaurantId: restaurantAId,
        name: 'Starters',
        isActive: true,
      },
    });

    await prisma.menuItem.create({
      data: {
        id: itemAId,
        categoryId: categoryAId,
        name: 'Paneer Tikka',
        price: '250.00',
        isVeg: true,
      },
    });

    await prisma.user.createMany({
      data: [
        {
          id: ownerAId,
          email: ownerAEmail,
          passwordHash,
          displayName: 'P0 Owner',
          platformRole: PlatformRole.RESTAURANT_USER,
          status: 'ACTIVE',
        },
        {
          id: staffAId,
          email: staffAEmail,
          passwordHash,
          displayName: 'P0 Staff',
          platformRole: PlatformRole.RESTAURANT_USER,
          status: 'ACTIVE',
        },
      ],
    });

    await prisma.restaurantMembership.createMany({
      data: [
        {
          restaurantId: restaurantAId,
          userId: ownerAId,
          role: RestaurantRole.OWNER,
          status: 'ACTIVE',
        },
        {
          restaurantId: restaurantAId,
          userId: staffAId,
          role: RestaurantRole.OWNER,
          status: 'ACTIVE',
        },
      ],
    });
  });

  afterAll(async () => {
    try {
      // Restore sequence safely so shared local DB isn't permanently bumped to 10000+
      await prisma.$executeRawUnsafe(
        `SELECT setval('customer_order_seq', GREATEST(1001, ${Number(initialOrderSeqBeforeTest)}), true)`
      );

      const restIds = [restaurantAId, restaurantBId];
      await prisma.paymentWebhookEvent.deleteMany({
        where: { payment: { restaurantId: { in: restIds } } },
      });
      await prisma.auditLog.deleteMany({
        where: { OR: [{ restaurantId: { in: restIds } }, { actorUserId: { in: [ownerAId, staffAId] } }] },
      });
      await prisma.orderStatusHistory.deleteMany({
        where: { order: { restaurantId: { in: restIds } } },
      });
      await prisma.orderTaxLine.deleteMany({
        where: { order: { restaurantId: { in: restIds } } },
      });
      await prisma.orderItemModifier.deleteMany({
        where: { orderItem: { order: { restaurantId: { in: restIds } } } },
      });
      await prisma.orderItem.deleteMany({
        where: { order: { restaurantId: { in: restIds } } },
      });
      await prisma.payment.deleteMany({ where: { restaurantId: { in: restIds } } });
      await prisma.customerOrder.deleteMany({ where: { restaurantId: { in: restIds } } });
      await prisma.cartItem.deleteMany({
        where: { cart: { guestSession: { diningTableId: { in: [tableAId, tableBId] } } } },
      });
      await prisma.cart.deleteMany({
        where: { guestSession: { diningTableId: { in: [tableAId, tableBId] } } },
      });
      await prisma.guestSession.deleteMany({
        where: { diningTableId: { in: [tableAId, tableBId] } },
      });
      await prisma.qRToken.deleteMany({ where: { diningTableId: { in: [tableAId, tableBId] } } });
      await prisma.diningTable.deleteMany({ where: { id: { in: [tableAId, tableBId] } } });
      await prisma.menuItem.deleteMany({ where: { id: itemAId } });
      await prisma.menuCategory.deleteMany({ where: { id: categoryAId } });
      await prisma.restaurantPaymentConfig.deleteMany({ where: { id: paymentConfigAId } });
      await prisma.restaurantSubscription.deleteMany({
        where: { restaurantId: { in: restIds } },
      });
      await prisma.branch.deleteMany({ where: { restaurantId: { in: restIds } } });
      await prisma.restaurant.deleteMany({ where: { id: { in: restIds } } });
      await prisma.tenant.deleteMany({ where: { id: tenantId } });
      await prisma.subscriptionPlan.deleteMany({ where: { id: planId } });
      await prisma.refreshSession.deleteMany({
        where: { userId: { in: [ownerAId, staffAId] } },
      });
      await prisma.user.deleteMany({ where: { id: { in: [ownerAId, staffAId] } } });
    } finally {
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
      await prisma.$disconnect();
    }
  });

  it('F-01: enforces disabled-by-default demo-qr and allowlist isolation in PostgreSQL', async () => {
    const prevEnabled = env.IS_PUBLIC_DEMO_QRS_ENABLED;
    const prevSlugs = [...env.ALLOWED_DEMO_QR_SLUGS];

    try {
      (env as any).IS_PUBLIC_DEMO_QRS_ENABLED = false;
      const disabledRes = await request(app).get('/api/v1/guest/demo-qr');
      expect(disabledRes.status).toBe(404);

      (env as any).IS_PUBLIC_DEMO_QRS_ENABLED = true;
      (env as any).ALLOWED_DEMO_QR_SLUGS = [restaurantASlug];
      const enabledRes = await request(app).get('/api/v1/guest/demo-qr');
      expect(enabledRes.status).toBe(200);
      const slugs = enabledRes.body.data.restaurants.map((r: any) => r.slug);
      expect(slugs).toEqual([restaurantASlug]);
      expect(slugs).not.toContain(restaurantBSlug);
    } finally {
      (env as any).IS_PUBLIC_DEMO_QRS_ENABLED = prevEnabled;
      (env as any).ALLOWED_DEMO_QR_SLUGS = prevSlugs;
    }
  });

  it('F-04: serializes 5 concurrent offline settlements cleanly (1x 200, 4x 409) and enforces partial unique index', async () => {
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: ownerAEmail, password: initialPassword });
    expect(loginRes.status).toBe(200);
    const ownerAccessToken = loginRes.body.data.tokens.accessToken as string;

    const signedQr = signTableQrToken(qrTokenAId);
    const guestRes = await request(app)
      .post('/api/v1/guest/sessions')
      .send({ token: signedQr });
    expect(guestRes.status).toBe(201);
    const guestSessionId = guestRes.body.data.session.id as string;

    const orderNum = await prisma.$transaction((tx) => generateNextOrderNumber(tx));
    const concurrentOrder = await prisma.customerOrder.create({
      data: {
        restaurantId: restaurantAId,
        branchId: branchAId,
        diningTableId: tableAId,
        guestSessionId,
        orderNumber: orderNum,
        customerName: 'Race Tester',
        customerPhone: '9845022190',
        status: OrderStatus.SERVED,
        subtotal: '250.00',
        taxTotal: '0.00',
        discountTotal: '0.00',
        grandTotal: '250.00',
      },
    });

    const results = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        request(app)
          .post(`/api/v1/restaurants/${restaurantAId}/payments/orders/${concurrentOrder.id}/settle-offline`)
          .set('Authorization', `Bearer ${ownerAccessToken}`)
          .send({ channel: 'CASH', reference: `CASH-${idx}` })
      )
    );

    const successes = results.filter((r) => r.status === 200);
    const conflicts = results.filter((r) => r.status === 409);
    expect(successes).toHaveLength(1);
    expect(conflicts).toHaveLength(4);

    const succeededRows = await prisma.payment.count({
      where: { orderId: concurrentOrder.id, status: PaymentStatus.SUCCEEDED },
    });
    expect(succeededRows).toBe(1);

    // Database payment-sum invariant trigger blocks over-payment while allowing split payments
    await expect(
      prisma.payment.create({
        data: {
          orderId: concurrentOrder.id,
          restaurantId: restaurantAId,
          provider: 'CASH',
          method: PaymentMethod.PAY_AT_RESTAURANT,
          status: PaymentStatus.SUCCEEDED,
          amount: '250.00',
          currency: 'INR',
          idempotencyKey: `dup_idx_${crypto.randomUUID()}`,
        },
      })
    ).rejects.toThrow(/Order payment total exceeds grand_total/);
  });

  it('F-06: prevents late webhook/verify from entering KDS on CANCELLED orders and blocks REFUNDED overwrite in Postgres', async () => {
    const signedQr = signTableQrToken(qrTokenAId);
    const sessionRes = await request(app)
      .post('/api/v1/guest/sessions')
      .send({ token: signedQr });
    expect(sessionRes.status).toBe(201);
    const guestToken = sessionRes.body.data.accessToken as string;
    const guestSessionId = sessionRes.body.data.session.id as string;

    const cancelledOrderNum = await prisma.$transaction((tx) => generateNextOrderNumber(tx));
    const rzpOrderCancelled = `order_late_${runSuffix}`;
    const rzpPayCancelled = `pay_late_${runSuffix}`;

    const cancelledOrder = await prisma.customerOrder.create({
      data: {
        restaurantId: restaurantAId,
        branchId: branchAId,
        diningTableId: tableAId,
        guestSessionId,
        orderNumber: cancelledOrderNum,
        customerName: 'Late Capture Guest',
        customerPhone: '9845022191',
        status: OrderStatus.CANCELLED,
        subtotal: '250.00',
        taxTotal: '0.00',
        discountTotal: '0.00',
        grandTotal: '250.00',
      },
    });
    const latePayment = await prisma.payment.create({
      data: {
        orderId: cancelledOrder.id,
        restaurantId: restaurantAId,
        paymentConfigId: paymentConfigAId,
        provider: 'RAZORPAY',
        method: PaymentMethod.ONLINE,
        status: PaymentStatus.INITIATED,
        amount: '250.00',
        currency: 'INR',
        providerOrderRef: rzpOrderCancelled,
        idempotencyKey: `late_${crypto.randomUUID()}`,
      },
    });

    // Race verify + webhook payment.captured simultaneously on CANCELLED order
    const webhookBody = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: rzpPayCancelled,
            order_id: rzpOrderCancelled,
            amount: 25000,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    });

    const [verifyRes, hookRes] = await Promise.all([
      request(app)
        .post('/api/v1/guest/payments/verify')
        .set('x-guest-token', guestToken)
        .send({
          orderId: cancelledOrder.id,
          razorpayOrderId: rzpOrderCancelled,
          razorpayPaymentId: rzpPayCancelled,
          razorpaySignature: signRazorpayCheckout(rzpOrderCancelled, rzpPayCancelled),
        }),
      request(app)
        .post('/api/v1/webhooks/razorpay')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-signature', signRazorpayWebhook(webhookBody))
        .set('x-razorpay-event-id', `evt_late_${runSuffix}`)
        .send(webhookBody),
    ]);

    expect(verifyRes.status).toBe(200);
    expect(hookRes.status).toBe(200);

    const dbOrderAfter = await prisma.customerOrder.findUniqueOrThrow({
      where: { id: cancelledOrder.id },
    });
    expect(dbOrderAfter.status).toBe(OrderStatus.CANCELLED);

    const dbPaymentAfter = await prisma.payment.findUniqueOrThrow({
      where: { id: latePayment.id },
    });
    expect(dbPaymentAfter.status).toBe(PaymentStatus.SUCCEEDED);

    const reconLogs = await prisma.auditLog.findMany({
      where: {
        entityId: latePayment.id,
        action: 'PAYMENT_LATE_CAPTURE_REQUIRES_RECONCILIATION',
      },
    });
    expect(reconLogs.length).toBeGreaterThanOrEqual(1);

    // Refund webhook via refund.entity.payment_id transitions SUCCEEDED -> REFUNDED
    const refundBody = JSON.stringify({
      event: 'refund.processed',
      payload: {
        refund: {
          entity: {
            id: `rfnd_${runSuffix}`,
            payment_id: rzpPayCancelled,
            amount: 25000,
            status: 'processed',
          },
        },
      },
    });
    const refundRes = await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signRazorpayWebhook(refundBody))
      .set('x-razorpay-event-id', `evt_rfnd_${runSuffix}`)
      .send(refundBody);
    expect(refundRes.status).toBe(200);
    expect(refundRes.body.data.paymentStatus).toBe(PaymentStatus.REFUNDED);

    // Replay verify CANNOT overwrite REFUNDED back to SUCCEEDED
    const postRefundVerify = await request(app)
      .post('/api/v1/guest/payments/verify')
      .set('x-guest-token', guestToken)
      .send({
        orderId: cancelledOrder.id,
        razorpayOrderId: rzpOrderCancelled,
        razorpayPaymentId: rzpPayCancelled,
        razorpaySignature: signRazorpayCheckout(rzpOrderCancelled, rzpPayCancelled),
      });
    expect(postRefundVerify.status).toBe(409);
  });

  it('F-07: generates 20 collision-free concurrent order numbers and rolls past 9999 -> 10000', async () => {
    const parallelNumbers = await Promise.all(
      Array.from({ length: 20 }, () =>
        prisma.$transaction((tx) => generateNextOrderNumber(tx))
      )
    );
    expect(new Set(parallelNumbers).size).toBe(20);

    await prisma.$executeRawUnsafe(`SELECT setval('customer_order_seq', 9999, true)`);
    const nextTenK = await prisma.$transaction((tx) => generateNextOrderNumber(tx));
    const nextTenKPlusOne = await prisma.$transaction((tx) => generateNextOrderNumber(tx));
    expect(nextTenK).toBe('Order 10000');
    expect(nextTenKPlusOne).toBe('Order 10001');
  });

  it('F-08: blocks new QR scans on RESERVED tables with 403 while existing guest sessions keep tracking orders', async () => {
    const signedQr = signTableQrToken(qrTokenAId);
    const existingRes = await request(app)
      .post('/api/v1/guest/sessions')
      .send({ token: signedQr });
    expect(existingRes.status).toBe(201);
    const existingGuestToken = existingRes.body.data.accessToken as string;
    const existingGuestSessionId = existingRes.body.data.session.id as string;

    const existingOrderNum = await prisma.$transaction((tx) => generateNextOrderNumber(tx));
    await prisma.customerOrder.create({
      data: {
        restaurantId: restaurantAId,
        branchId: branchAId,
        diningTableId: tableAId,
        guestSessionId: existingGuestSessionId,
        orderNumber: existingOrderNum,
        customerName: 'Seated Guest',
        customerPhone: '9845022192',
        status: OrderStatus.PREPARING,
        subtotal: '250.00',
        taxTotal: '0.00',
        discountTotal: '0.00',
        grandTotal: '250.00',
      },
    });

    // Manager marks table RESERVED (occupancyStatus=RESERVED, status stays ACTIVE)
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: ownerAEmail, password: initialPassword });
    const ownerToken = loginRes.body.data.tokens.accessToken as string;

    const patchRes = await request(app)
      .patch(`/api/v1/restaurants/${restaurantAId}/tables/${tableAId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ occupancyStatus: 'RESERVED' });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.status).toBe(TableStatus.ACTIVE);
    expect(patchRes.body.data.occupancyStatus).toBe(TableOccupancyStatus.RESERVED);

    // New QR scan is blocked with 403 and exact approved message
    const blockedScan = await request(app)
      .post('/api/v1/guest/sessions')
      .send({ token: signedQr });
    expect(blockedScan.status).toBe(403);
    expect(blockedScan.body.error.message).toBe(
      'This table is currently reserved. Please check with restaurant staff.'
    );

    // Existing guest session continues tracking orders cleanly
    const existingOrdersRes = await request(app)
      .get('/api/v1/guest/orders')
      .set('x-guest-token', existingGuestToken);
    expect(existingOrdersRes.status).toBe(200);
    expect(existingOrdersRes.body.data).toHaveLength(1);
    expect(existingOrdersRes.body.data[0].orderNumber).toBe(existingOrderNum);
  });

  it('F-02: persists RefreshSessions, enforces single-device logout, family reuse detection, password reset revocation & Socket.IO eviction', async () => {
    // Login on two devices (Laptop + Phone) for staffA
    const deviceARes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: staffAEmail, password: initialPassword });
    const deviceBRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: staffAEmail, password: initialPassword });

    expect(deviceARes.status).toBe(200);
    expect(deviceBRes.status).toBe(200);

    const accessA = deviceARes.body.data.tokens.accessToken as string;
    const refreshA = deviceARes.body.data.tokens.refreshToken as string;
    const accessB = deviceBRes.body.data.tokens.accessToken as string;
    const refreshB = deviceBRes.body.data.tokens.refreshToken as string;

    // Raw token is never stored in DB (SHA-256 hash stored instead)
    const dbSessA = await prisma.refreshSession.findUnique({
      where: { tokenHash: hashRefreshToken(refreshA) },
    });
    expect(dbSessA).not.toBeNull();
    expect(dbSessA!.tokenHash).not.toBe(refreshA);

    // Connect live Socket.IO client for Device B
    const socketB = createSocketClient(serverUrl, {
      auth: { token: accessB },
      transports: ['websocket'],
      reconnection: false,
    });
    await new Promise<void>((resolve, reject) => {
      socketB.once('connect', () => resolve());
      socketB.once('connect_error', (err) => reject(err));
    });

    // Normal logout on Device A revokes ONLY Device A's session + Device A access token
    const logoutARes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${accessA}`)
      .send({ refreshToken: refreshA });
    expect(logoutARes.status).toBe(200);

    // Device A's session-bound access token is immediately invalid (401)
    const accessAAfterLogout = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessA}`);
    expect(accessAAfterLogout.status).toBe(401);

    // Device B STILL refreshes cleanly & gets rotated token (and socketB stays connected!)
    expect(socketB.connected).toBe(true);
    const refreshBRes = await authService.refreshToken(refreshB);
    expect(refreshBRes.refreshToken).not.toBe(refreshB);

    // Reuse detection: replaying original refreshB (OR logged-out refreshA) compromises family,
    // bumps tokenVersion, invalidates Device B access JWTs, and evicts socketB!
    const socketBDisconnected = new Promise<void>((resolve) => {
      socketB.once('disconnect', () => resolve());
    });
    await expect(authService.refreshToken(refreshB)).rejects.toThrow(/revoked/i);
    await expect(authService.refreshToken(refreshBRes.refreshToken)).rejects.toThrow(/revoked/i);
    await expect(authService.refreshToken(refreshA)).rejects.toThrow(/revoked/i);
    await socketBDisconnected;

    const accessBAfterReuse = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessB}`);
    expect(accessBAfterReuse.status).toBe(401);

    // Log in fresh session C for staffA, connect Socket C, then change password -> bumps tokenVersion + evicts sockets!
    const deviceCRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: staffAEmail, password: initialPassword });
    const accessC = deviceCRes.body.data.tokens.accessToken as string;
    const refreshC = deviceCRes.body.data.tokens.refreshToken as string;

    const socketC = createSocketClient(serverUrl, {
      auth: { token: accessC },
      transports: ['websocket'],
      reconnection: false,
    });
    await new Promise<void>((resolve, reject) => {
      socketC.once('connect', () => resolve());
      socketC.once('connect_error', (err) => reject(err));
    });

    const disconnectedPromise = new Promise<void>((resolve) => {
      socketC.once('disconnect', () => resolve());
    });

    const newPw = 'P0RotatedPassword#2027';
    const changePwRes = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${accessC}`)
      .send({ currentPassword: initialPassword, newPassword: newPw });
    expect(changePwRes.status).toBe(200);

    // Live Socket.IO connection was forcibly disconnected
    await disconnectedPromise;

    // DB tokenVersion incremented & all refresh sessions revoked
    const updatedUser = await prisma.user.findUniqueOrThrow({ where: { id: staffAId } });
    expect(updatedUser.tokenVersion).toBeGreaterThanOrEqual(2);
    const activeRefreshCount = await prisma.refreshSession.count({
      where: { userId: staffAId, revokedAt: null },
    });
    expect(activeRefreshCount).toBe(0);

    // Old HTTP access token rejected immediately with 401
    const staleHttp = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessC}`);
    expect(staleHttp.status).toBe(401);

    // Old refresh token rejected with 401
    const staleRefresh = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: refreshC });
    expect(staleRefresh.status).toBe(401);

    // Reconnecting Socket.IO with stale access token is rejected at handshake
    const reconnectFailed = await new Promise<boolean>((resolve) => {
      const s = createSocketClient(serverUrl, {
        auth: { token: accessC },
        transports: ['websocket'],
        reconnection: false,
      });
      s.once('connect', () => {
        s.disconnect();
        resolve(false);
      });
      s.once('connect_error', () => {
        s.disconnect();
        resolve(true);
      });
    });
    expect(reconnectFailed).toBe(true);

    socketB.disconnect();
    socketC.disconnect();

    // Also verify role downgrade (OWNER -> KITCHEN) via updateStaffMember bumps tokenVersion & revokes all sessions
    const ownerLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: ownerAEmail, password: initialPassword });
    const ownerAccess = ownerLogin.body.data.tokens.accessToken as string;

    const staffLoginBeforeDowngrade = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: staffAEmail, password: newPw });
    expect(staffLoginBeforeDowngrade.status).toBe(200);
    const staffAccessBeforeDowngrade = staffLoginBeforeDowngrade.body.data.tokens.accessToken as string;
    const staffMembership = await prisma.restaurantMembership.findUniqueOrThrow({
      where: { restaurantId_userId: { restaurantId: restaurantAId, userId: staffAId } },
    });

    const downgradeRes = await request(app)
      .patch(`/api/v1/restaurants/${restaurantAId}/staff/${staffMembership.id}`)
      .set('Authorization', `Bearer ${ownerAccess}`)
      .send({ role: RestaurantRole.KITCHEN });
    expect(downgradeRes.status).toBe(200);

    const staleAfterDowngrade = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${staffAccessBeforeDowngrade}`);
    expect(staleAfterDowngrade.status).toBe(401);
  });

  it('F-02b: logout without refreshToken revokes sessionId-bound session + socket, or returns 400 if unbound (Real PostgreSQL)', async () => {
    const dev1 = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: ownerAEmail, password: initialPassword });
    const dev2 = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: ownerAEmail, password: initialPassword });

    const acc1 = dev1.body.data.tokens.accessToken as string;
    const ref1 = dev1.body.data.tokens.refreshToken as string;
    const acc2 = dev2.body.data.tokens.accessToken as string;
    const ref2 = dev2.body.data.tokens.refreshToken as string;

    const sock1 = createSocketClient(serverUrl, {
      auth: { token: acc1 },
      transports: ['websocket'],
      reconnection: false,
    });
    const sock2 = createSocketClient(serverUrl, {
      auth: { token: acc2 },
      transports: ['websocket'],
      reconnection: false,
    });
    await Promise.all([
      new Promise<void>((res, rej) => {
        sock1.once('connect', () => res());
        sock1.once('connect_error', rej);
      }),
      new Promise<void>((res, rej) => {
        sock2.once('connect', () => res());
        sock2.once('connect_error', rej);
      }),
    ]);

    try {
      // Unbound token (no sessionId claim) + no refreshToken -> 400 (never silent 200)
      const unboundToken = generateAccessToken({
        userId: ownerAId,
        email: ownerAEmail,
        platformRole: PlatformRole.RESTAURANT_USER,
        tokenVersion: 1,
      });
      const unboundLogout = await request(app)
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${unboundToken}`)
        .send({});
      expect(unboundLogout.status).toBe(400);
      expect(sock1.connected).toBe(true);

      // Logout WITHOUT refreshToken in body using session-bound accessToken revokes ONLY dev1 + disconnects sock1
      const sock1Disc = new Promise<void>((res) => sock1.once('disconnect', () => res()));
      const boundLogout = await request(app)
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${acc1}`)
        .send({});
      expect(boundLogout.status).toBe(200);
      await sock1Disc;

      // dev1 session is revoked in DB and its access token is immediately rejected
      const sess1Row = await prisma.refreshSession.findUnique({
        where: { tokenHash: hashRefreshToken(ref1) },
      });
      expect(sess1Row?.revokedAt).not.toBeNull();
      const me1Retry = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${acc1}`);
      expect(me1Retry.status).toBe(401);

      // dev2 socket, access token, and refresh session stay completely untouched by dev1's logout
      expect(sock2.connected).toBe(true);
      const sess2Row = await prisma.refreshSession.findUnique({
        where: { tokenHash: hashRefreshToken(ref2) },
      });
      expect(sess2Row?.revokedAt).toBeNull();
      const me2Ok = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${acc2}`);
      expect(me2Ok.status).toBe(200);
      const ref2Ok = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: ref2 });
      expect(ref2Ok.status).toBe(200);

      // Replaying logged-out ref1 triggers revoked-token reuse detection -> rejects 401 and revokes user sessions
      const ref1Retry = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: ref1 });
      expect(ref1Retry.status).toBe(401);
    } finally {
      sock1.disconnect();
      sock2.disconnect();
    }
  });

  it('F-02c: restaurant suspension disconnects staff sockets, blocks operational HTTP & new handshakes, preserves Super Admin, multi-restaurant users & expired-sub login (Real PostgreSQL)', async () => {
    const saUserId = crypto.randomUUID();
    const multiUserId = crypto.randomUUID();
    const soleStaffId = crypto.randomUUID();
    const saEmail = `sa-f02-${runSuffix}@p0test.local`;
    const multiEmail = `multi-f02-${runSuffix}@p0test.local`;
    const soleEmail = `sole-f02-${runSuffix}@p0test.local`;
    const pwHash = await hashPassword(initialPassword);

    await prisma.user.createMany({
      data: [
        {
          id: saUserId,
          email: saEmail,
          passwordHash: pwHash,
          displayName: 'F02 SuperAdmin',
          platformRole: PlatformRole.SUPER_ADMIN,
          status: 'ACTIVE',
        },
        {
          id: multiUserId,
          email: multiEmail,
          passwordHash: pwHash,
          displayName: 'F02 MultiStaff',
          platformRole: PlatformRole.RESTAURANT_USER,
          status: 'ACTIVE',
        },
        {
          id: soleStaffId,
          email: soleEmail,
          passwordHash: pwHash,
          displayName: 'F02 SoleStaff',
          platformRole: PlatformRole.RESTAURANT_USER,
          status: 'ACTIVE',
        },
      ],
    });
    await prisma.restaurantMembership.createMany({
      data: [
        {
          restaurantId: restaurantAId,
          userId: multiUserId,
          role: RestaurantRole.OWNER,
          status: 'ACTIVE',
        },
        {
          restaurantId: restaurantBId,
          userId: multiUserId,
          role: RestaurantRole.OWNER,
          status: 'ACTIVE',
        },
        {
          restaurantId: restaurantAId,
          userId: soleStaffId,
          role: RestaurantRole.KITCHEN,
          status: 'ACTIVE',
        },
      ],
    });

    const [saLogin, multiLogin, soleLogin] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ email: saEmail, password: initialPassword }),
      request(app).post('/api/v1/auth/login').send({ email: multiEmail, password: initialPassword }),
      request(app).post('/api/v1/auth/login').send({ email: soleEmail, password: initialPassword }),
    ]);

    const saToken = saLogin.body.data.tokens.accessToken as string;
    const multiToken = multiLogin.body.data.tokens.accessToken as string;
    const multiRefresh = multiLogin.body.data.tokens.refreshToken as string;
    const soleToken = soleLogin.body.data.tokens.accessToken as string;

    const saSocket = createSocketClient(serverUrl, {
      auth: { token: saToken },
      transports: ['websocket'],
      reconnection: false,
    });
    const soleSocket = createSocketClient(serverUrl, {
      auth: { token: soleToken },
      transports: ['websocket'],
      reconnection: false,
    });
    const multiSocket = createSocketClient(serverUrl, {
      auth: { token: multiToken },
      transports: ['websocket'],
      reconnection: false,
    });

    await Promise.all([
      new Promise<void>((res, rej) => {
        saSocket.once('connect', () => res());
        saSocket.once('connect_error', rej);
      }),
      new Promise<void>((res, rej) => {
        soleSocket.once('connect', () => res());
        soleSocket.once('connect_error', rej);
      }),
      new Promise<void>((res, rej) => {
        multiSocket.once('connect', () => res());
        multiSocket.once('connect_error', rej);
      }),
    ]);

    try {
      const soleDisc = new Promise<void>((res) => soleSocket.once('disconnect', () => res()));
      const multiDisc = new Promise<void>((res) => multiSocket.once('disconnect', () => res()));

      // Super Admin suspends Restaurant A (INACTIVE)
      const suspendRes = await request(app)
        .patch(`/api/v1/super-admin/restaurants/${restaurantAId}`)
        .set('Authorization', `Bearer ${saToken}`)
        .send({ status: RestaurantStatus.INACTIVE });
      expect(suspendRes.status).toBe(200);
      expect(suspendRes.body.data.status).toBe(RestaurantStatus.INACTIVE);

      await Promise.all([soleDisc, multiDisc]);

      // Super Admin socket stayed connected and authorized
      expect(saSocket.connected).toBe(true);

      // Single-restaurant staff handshake rejected for suspended Restaurant A
      const soleReconnectRejected = await new Promise<boolean>((resolve) => {
        const s = createSocketClient(serverUrl, {
          auth: { token: soleToken },
          transports: ['websocket'],
          reconnection: false,
        });
        s.once('connect', () => {
          s.disconnect();
          resolve(false);
        });
        s.once('connect_error', () => {
          s.disconnect();
          resolve(true);
        });
      });
      expect(soleReconnectRejected).toBe(true);

      // Multi-restaurant user's session & tokenVersion were NOT revoked -> refresh + reconnect to Active Restaurant B succeed
      const multiUserDb = await prisma.user.findUniqueOrThrow({ where: { id: multiUserId } });
      expect(multiUserDb.tokenVersion).toBe(1);
      const multiRefreshRes = await request(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: multiRefresh });
      expect(multiRefreshRes.status).toBe(200);
      const nextMultiToken = multiRefreshRes.body.data.accessToken as string;

      const multiReconnect = createSocketClient(serverUrl, {
        auth: { token: nextMultiToken },
        transports: ['websocket'],
        reconnection: false,
      });
      await new Promise<void>((res, rej) => {
        multiReconnect.once('connect', () => res());
        multiReconnect.once('connect_error', rej);
      });
      // Multi-restaurant user cannot subscribe to suspended Restaurant A branch/orders, but can read Restaurant B
      const subSuspBranch = await new Promise<any>((res) =>
        multiReconnect.emit('subscribe:branch', { restaurantId: restaurantAId, branchId: branchAId }, res)
      );
      expect(subSuspBranch.ok).toBe(false);
      multiReconnect.disconnect();

      // Operational HTTP endpoints on suspended Restaurant A are blocked with 403 for staff
      const opBlockedRes = await request(app)
        .post(`/api/v1/restaurants/${restaurantAId}/menu/categories`)
        .set('Authorization', `Bearer ${nextMultiToken}`)
        .send({ name: 'Should Be Blocked' });
      expect(opBlockedRes.status).toBe(403);

      // Restaurant B stays ACTIVE and operational, even if subscription expires (login + read preserved)
      const restBOk = await request(app)
        .get(`/api/v1/restaurants/${restaurantBId}/orders`)
        .set('Authorization', `Bearer ${nextMultiToken}`);
      expect(restBOk.status).toBe(200);

      await prisma.restaurantSubscription.updateMany({
        where: { restaurantId: restaurantBId },
        data: { status: SubscriptionStatus.EXPIRED, endsAt: new Date(Date.now() - 60_000) },
      });
      const expiredSubLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: multiEmail, password: initialPassword });
      expect(expiredSubLogin.status).toBe(200);
    } finally {
      // Restore Restaurant A & B cleanly and delete ephemeral users
      await prisma.restaurant.update({
        where: { id: restaurantAId },
        data: { status: RestaurantStatus.ACTIVE },
      });
      await prisma.restaurantSubscription.updateMany({
        where: { restaurantId: restaurantBId },
        data: { status: SubscriptionStatus.ACTIVE, endsAt: null },
      });
      saSocket.disconnect();
      soleSocket.disconnect();
      multiSocket.disconnect();
      await prisma.auditLog.deleteMany({
        where: { actorUserId: { in: [saUserId, multiUserId, soleStaffId] } },
      });
      await prisma.refreshSession.deleteMany({
        where: { userId: { in: [saUserId, multiUserId, soleStaffId] } },
      });
      await prisma.restaurantMembership.deleteMany({
        where: { userId: { in: [multiUserId, soleStaffId] } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: [saUserId, multiUserId, soleStaffId] } },
      });
    }
  });

  it('F-02d: KITCHEN -> OWNER promotion refreshes socket authorization on reconnect while preserving sibling memberships (Real PostgreSQL)', async () => {
    const kitchenUserId = crypto.randomUUID();
    const kitchenEmail = `promo-f02-${runSuffix}@p0test.local`;
    const pwHash = await hashPassword(initialPassword);

    await prisma.user.create({
      data: {
        id: kitchenUserId,
        email: kitchenEmail,
        passwordHash: pwHash,
        displayName: 'Promo Kitchen Staff',
        platformRole: PlatformRole.RESTAURANT_USER,
        status: 'ACTIVE',
      },
    });
    const memA = await prisma.restaurantMembership.create({
      data: {
        restaurantId: restaurantAId,
        userId: kitchenUserId,
        role: RestaurantRole.KITCHEN,
        status: 'ACTIVE',
      },
    });
    await prisma.restaurantMembership.create({
      data: {
        restaurantId: restaurantBId,
        userId: kitchenUserId,
        role: RestaurantRole.OWNER,
        status: 'ACTIVE',
      },
    });

    const ownerLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: ownerAEmail, password: initialPassword });
    const ownerToken = ownerLogin.body.data.tokens.accessToken as string;

    const kitchenLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: kitchenEmail, password: initialPassword });
    const kitchenToken = kitchenLogin.body.data.tokens.accessToken as string;

    const kSock = createSocketClient(serverUrl, {
      auth: { token: kitchenToken },
      transports: ['websocket'],
      reconnection: false,
    });
    await new Promise<void>((res, rej) => {
      kSock.once('connect', () => res());
      kSock.once('connect_error', rej);
    });

    try {
      const roleUpdatedEvents: any[] = [];
      const revokedEvents: any[] = [];
      kSock.on('auth:role_updated', (e) => roleUpdatedEvents.push(e));
      kSock.on('auth:revoked', (e) => revokedEvents.push(e));

      const roleUpdatedPromise = new Promise<void>((res, rej) => {
        const t = setTimeout(() => rej(new Error('Timed out waiting for auth:role_updated')), 5000);
        kSock.once('auth:role_updated', () => {
          clearTimeout(t);
          res();
        });
      });

      // Promote KITCHEN -> OWNER on Restaurant A (multi-restaurant user keeps Restaurant B active)
      const promoRes = await request(app)
        .patch(`/api/v1/restaurants/${restaurantAId}/staff/${memA.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ role: RestaurantRole.OWNER });
      expect(promoRes.status).toBe(200);

      await roleUpdatedPromise;
      expect(
        roleUpdatedEvents.some(
          (e) => e.restaurantId === restaurantAId && e.role === RestaurantRole.OWNER && e.reason === 'ROLE_UPDATED'
        )
      ).toBe(true);
      expect(revokedEvents).toHaveLength(0);
      expect(kSock.connected).toBe(true);

      // Sibling membership in Restaurant B remains ACTIVE and User.tokenVersion is preserved
      const sibMem = await prisma.restaurantMembership.findUniqueOrThrow({
        where: { restaurantId_userId: { restaurantId: restaurantBId, userId: kitchenUserId } },
      });
      expect(sibMem.status).toBe('ACTIVE');
      const userAfter = await prisma.user.findUniqueOrThrow({ where: { id: kitchenUserId } });
      expect(userAfter.tokenVersion).toBe(1);

      // Verify HTTP now allows OWNER-only Restaurant A endpoint immediately
      const ownerAllowedRes = await request(app)
        .get(`/api/v1/restaurants/${restaurantAId}/staff`)
        .set('Authorization', `Bearer ${kitchenToken}`);
      expect(ownerAllowedRes.status).toBe(200);
    } finally {
      kSock.disconnect();
      await prisma.auditLog.deleteMany({ where: { actorUserId: kitchenUserId } });
      await prisma.refreshSession.deleteMany({ where: { userId: kitchenUserId } });
      await prisma.restaurantMembership.deleteMany({ where: { userId: kitchenUserId } });
      await prisma.user.delete({ where: { id: kitchenUserId } });
    }
  });

  it('C-01: deactivating or downgrading multi-restaurant staff isolates ONLY Restaurant A while preserving Restaurant B sessions & sockets, while sole-restaurant deactivation revokes globally (Real PostgreSQL)', async () => {
    const multiId = crypto.randomUUID();
    const soleId = crypto.randomUUID();
    const multiEmail = `c01-multi-${runSuffix}@p0test.local`;
    const soleEmail = `c01-sole-${runSuffix}@p0test.local`;
    const pwHash = await hashPassword(initialPassword);

    await prisma.user.createMany({
      data: [
        {
          id: multiId,
          email: multiEmail,
          passwordHash: pwHash,
          displayName: 'C01 Multi User',
          platformRole: PlatformRole.RESTAURANT_USER,
          status: 'ACTIVE',
        },
        {
          id: soleId,
          email: soleEmail,
          passwordHash: pwHash,
          displayName: 'C01 Sole User',
          platformRole: PlatformRole.RESTAURANT_USER,
          status: 'ACTIVE',
        },
      ],
    });
    const memMultiA = await prisma.restaurantMembership.create({
      data: {
        restaurantId: restaurantAId,
        userId: multiId,
        role: RestaurantRole.OWNER,
        status: 'ACTIVE',
      },
    });
    await prisma.restaurantMembership.create({
      data: {
        restaurantId: restaurantBId,
        userId: multiId,
        role: RestaurantRole.OWNER,
        status: 'ACTIVE',
      },
    });
    const memSoleA = await prisma.restaurantMembership.create({
      data: {
        restaurantId: restaurantAId,
        userId: soleId,
        role: RestaurantRole.KITCHEN,
        status: 'ACTIVE',
      },
    });

    const [ownerLogin, multiLogin, soleLogin] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ email: ownerAEmail, password: initialPassword }),
      request(app).post('/api/v1/auth/login').send({ email: multiEmail, password: initialPassword }),
      request(app).post('/api/v1/auth/login').send({ email: soleEmail, password: initialPassword }),
    ]);

    const ownerToken = ownerLogin.body.data.tokens.accessToken as string;
    const multiToken = multiLogin.body.data.tokens.accessToken as string;
    const multiRefresh = multiLogin.body.data.tokens.refreshToken as string;
    const soleToken = soleLogin.body.data.tokens.accessToken as string;

    const multiSock = createSocketClient(serverUrl, {
      auth: { token: multiToken },
      transports: ['websocket'],
      reconnection: false,
    });
    const soleSock = createSocketClient(serverUrl, {
      auth: { token: soleToken },
      transports: ['websocket'],
      reconnection: false,
    });
    await Promise.all([
      new Promise<void>((res, rej) => {
        multiSock.once('connect', () => res());
        multiSock.once('connect_error', rej);
      }),
      new Promise<void>((res, rej) => {
        soleSock.once('connect', () => res());
        soleSock.once('connect_error', rej);
      }),
    ]);

    try {
      const restRevokedEvents: any[] = [];
      const roleDownEvents: any[] = [];
      multiSock.on('auth:restaurant_revoked', (e) => restRevokedEvents.push(e));
      multiSock.on('auth:role_updated', (e) => roleDownEvents.push(e));

      // 1a. Downgrade multi-restaurant user OWNER -> KITCHEN in Restaurant A while keeping Restaurant B OWNER active
      const roleDownPromise = new Promise<void>((res, rej) => {
        const t = setTimeout(() => rej(new Error('Timed out waiting for auth:role_updated')), 5000);
        multiSock.once('auth:role_updated', () => {
          clearTimeout(t);
          res();
        });
      });
      const downgradeMulti = await request(app)
        .patch(`/api/v1/restaurants/${restaurantAId}/staff/${memMultiA.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ role: RestaurantRole.KITCHEN });
      expect(downgradeMulti.status).toBe(200);
      await roleDownPromise;
      expect(roleDownEvents.some((e) => e.restaurantId === restaurantAId && e.role === RestaurantRole.KITCHEN)).toBe(true);
      expect(multiSock.connected).toBe(true);
      expect((await prisma.user.findUniqueOrThrow({ where: { id: multiId } })).tokenVersion).toBe(1);
      // Downgraded in A -> OWNER-only /staff on A is 403, while OWNER /staff on B stays 200
      const staffResAAfterDown = await request(app)
        .get(`/api/v1/restaurants/${restaurantAId}/staff`)
        .set('Authorization', `Bearer ${multiToken}`);
      expect(staffResAAfterDown.status).toBe(403);
      const staffResBAfterDown = await request(app)
        .get(`/api/v1/restaurants/${restaurantBId}/staff`)
        .set('Authorization', `Bearer ${multiToken}`);
      expect(staffResBAfterDown.status).toBe(200);

      const restRevokedPromise = new Promise<void>((res, rej) => {
        const t = setTimeout(() => rej(new Error('Timed out waiting for auth:restaurant_revoked')), 5000);
        multiSock.once('auth:restaurant_revoked', () => {
          clearTimeout(t);
          res();
        });
      });

      // 1b. Deactivate Restaurant A membership for multi-restaurant user
      const deactMulti = await request(app)
        .patch(`/api/v1/restaurants/${restaurantAId}/staff/${memMultiA.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ status: 'INACTIVE' });
      expect(deactMulti.status).toBe(200);

      await restRevokedPromise;
      expect(restRevokedEvents.some((e) => e.restaurantId === restaurantAId)).toBe(true);
      // Multi-restaurant socket & tokenVersion & RefreshSession MUST stay alive for Restaurant B!
      expect(multiSock.connected).toBe(true);
      const multiUserDb = await prisma.user.findUniqueOrThrow({ where: { id: multiId } });
      expect(multiUserDb.tokenVersion).toBe(1);

      // Restaurant A HTTP & socket subscribe MUST be rejected
      const httpResA = await request(app)
        .get(`/api/v1/restaurants/${restaurantAId}/orders`)
        .set('Authorization', `Bearer ${multiToken}`);
      expect(httpResA.status).toBe(403);

      const subAckA = await new Promise<any>((res) => {
        multiSock.emit('subscribe:branch', { restaurantId: restaurantAId, branchId: branchAId }, res);
      });
      expect(subAckA.ok).toBe(false);

      // Restaurant B HTTP & RefreshSession MUST keep working normally
      const httpResB = await request(app)
        .get(`/api/v1/restaurants/${restaurantBId}/staff`)
        .set('Authorization', `Bearer ${multiToken}`);
      expect(httpResB.status).toBe(200);

      const refreshB = await request(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: multiRefresh });
      expect(refreshB.status).toBe(200);

      // 2. Deactivating a sole-restaurant user (0 other active memberships) MUST globally revoke & disconnect
      const soleDiscPromise = new Promise<void>((res) => soleSock.once('disconnect', () => res()));
      const deactSole = await request(app)
        .patch(`/api/v1/restaurants/${restaurantAId}/staff/${memSoleA.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ status: 'INACTIVE' });
      expect(deactSole.status).toBe(200);
      await soleDiscPromise;

      const soleDb = await prisma.user.findUniqueOrThrow({ where: { id: soleId } });
      expect(soleDb.tokenVersion).toBe(2);
    } finally {
      multiSock.disconnect();
      soleSock.disconnect();
      await prisma.auditLog.deleteMany({ where: { actorUserId: { in: [multiId, soleId, ownerAId] } } });
      await prisma.refreshSession.deleteMany({ where: { userId: { in: [multiId, soleId] } } });
      await prisma.restaurantMembership.deleteMany({ where: { userId: { in: [multiId, soleId] } } });
      await prisma.user.deleteMany({ where: { id: { in: [multiId, soleId] } } });
    }
  });

  it('H-01: rejects random or foreign refreshToken on /auth/logout with 401 and preserves caller session & socket (Real PostgreSQL)', async () => {
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: ownerAEmail, password: initialPassword });
    const callerAccess = loginRes.body.data.tokens.accessToken as string;
    const callerRefresh = loginRes.body.data.tokens.refreshToken as string;

    const sock = createSocketClient(serverUrl, {
      auth: { token: callerAccess },
      transports: ['websocket'],
      reconnection: false,
    });
    await new Promise<void>((res, rej) => {
      sock.once('connect', () => res());
      sock.once('connect_error', rej);
    });

    try {
      const randomLogout = await request(app)
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${callerAccess}`)
        .send({ refreshToken: 'tampered.invalid.token' });
      expect(randomLogout.status).toBe(401);
      expect(sock.connected).toBe(true);

      // Caller's session still refreshes cleanly
      const refreshAfter = await request(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: callerRefresh });
      expect(refreshAfter.status).toBe(200);
    } finally {
      sock.disconnect();
      await prisma.refreshSession.deleteMany({ where: { userId: ownerAId } });
    }
  });

  it('H-02: blocks mutating payment routes on INACTIVE restaurant while preserving reads and Super Admin (Real PostgreSQL)', async () => {
    const saUserId = crypto.randomUUID();
    const h02GuestId = crypto.randomUUID();
    const saEmail = `h02-sa-${runSuffix}@p0test.local`;
    const pwHash = await hashPassword(initialPassword);

    await prisma.user.create({
      data: {
        id: saUserId,
        email: saEmail,
        passwordHash: pwHash,
        displayName: 'H02 SuperAdmin',
        platformRole: PlatformRole.SUPER_ADMIN,
        status: 'ACTIVE',
      },
    });
    await prisma.guestSession.create({
      data: {
        id: h02GuestId,
        diningTableId: tableAId,
        qrTokenId: qrTokenAId,
        accessTokenHash: hashQrToken(`h02-guest-${runSuffix}`),
        customerName: 'H02 Guest',
        customerPhone: '9845099111',
        expiresAt: new Date(Date.now() + 86400_000),
      },
    });

    const guestOrder = await prisma.customerOrder.create({
      data: {
        restaurantId: restaurantAId,
        branchId: branchAId,
        diningTableId: tableAId,
        guestSessionId: h02GuestId,
        orderNumber: `SQ-H02-${runSuffix}`,
        customerName: 'H02 Guest',
        customerPhone: '9845099111',
        status: OrderStatus.SERVED,
        subtotal: '200.00',
        taxTotal: '0.00',
        discountTotal: '0.00',
        grandTotal: '200.00',
      },
    });

    const [ownerLogin, saUser] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ email: ownerAEmail, password: initialPassword }),
      prisma.user.findUniqueOrThrow({ where: { email: saEmail }, select: { id: true } }),
    ]);
    const ownerToken = ownerLogin.body.data.tokens.accessToken as string;
    const saToken = generateAccessToken({
      userId: saUser.id,
      email: saEmail,
      platformRole: PlatformRole.SUPER_ADMIN,
    });

    try {
      await prisma.restaurant.update({
        where: { id: restaurantAId },
        data: { status: RestaurantStatus.INACTIVE },
      });

      const [
        patchSettings,
        postConnect,
        postSync,
        postDisconnect,
        postSettleSingle,
        postSettleCombined,
        readSummary,
        readSettings,
        saPatchSettings,
      ] = await Promise.all([
        request(app)
          .patch(`/api/v1/restaurants/${restaurantAId}/payments/settings`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ payAtRestaurantEnabled: true }),
        request(app)
          .post(`/api/v1/restaurants/${restaurantAId}/payments/connect`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({}),
        request(app)
          .post(`/api/v1/restaurants/${restaurantAId}/payments/sync`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({}),
        request(app)
          .post(`/api/v1/restaurants/${restaurantAId}/payments/disconnect`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({}),
        request(app)
          .post(`/api/v1/restaurants/${restaurantAId}/payments/orders/${guestOrder.id}/settle-offline`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ channel: 'CASH', amount: 200 }),
        request(app)
          .post(`/api/v1/restaurants/${restaurantAId}/payments/settle-combined-offline`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ orderIds: [guestOrder.id], channel: 'CASH', amount: 200 }),
        request(app)
          .get(`/api/v1/restaurants/${restaurantAId}/payments/summary`)
          .set('Authorization', `Bearer ${ownerToken}`),
        request(app)
          .get(`/api/v1/restaurants/${restaurantAId}/payments/settings`)
          .set('Authorization', `Bearer ${ownerToken}`),
        request(app)
          .patch(`/api/v1/restaurants/${restaurantAId}/payments/settings`)
          .set('Authorization', `Bearer ${saToken}`)
          .send({ payAtRestaurantEnabled: true }),
      ]);

      expect(patchSettings.status).toBe(403);
      expect(postConnect.status).toBe(403);
      expect(postSync.status).toBe(403);
      expect(postDisconnect.status).toBe(403);
      expect(postSettleSingle.status).toBe(403);
      expect(postSettleCombined.status).toBe(403);
      expect(readSummary.status).toBe(200);
      expect(readSettings.status).toBe(200);
      expect(saPatchSettings.status).toBe(200);
    } finally {
      await prisma.restaurant.update({
        where: { id: restaurantAId },
        data: { status: RestaurantStatus.ACTIVE },
      });
      await prisma.customerOrder.delete({ where: { id: guestOrder.id } });
      await prisma.guestSession.delete({ where: { id: h02GuestId } });
      await prisma.refreshSession.deleteMany({ where: { userId: { in: [saUserId, ownerAId] } } });
      await prisma.user.delete({ where: { id: saUserId } });
    }
  });
});
