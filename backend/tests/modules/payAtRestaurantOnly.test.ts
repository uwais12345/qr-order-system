import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import {
  CartStatus,
  GuestSessionStatus,
  ItemAvailability,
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
import { evaluateGuestPaymentMethods } from '../../src/modules/payment/paymentValidation.service.js';
import { generateAccessToken } from '../../src/utils/jwt.js';
import { hashGuestToken } from '../../src/utils/token.js';

vi.mock('../../src/config/prisma.js', () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    restaurant: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    guestSession: { findUnique: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
    diningTable: { updateMany: vi.fn() },
    cart: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    taxRule: { findMany: vi.fn() },
    customerOrder: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      aggregate: vi.fn(),
    },
    orderStatusHistory: { create: vi.fn() },
    payment: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    paymentAuditLog: { create: vi.fn() },
    paymentIdempotencyRecord: {
      findUnique: vi.fn(),
      create: vi.fn(),
    },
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
  },
}));

describe('Pay at Restaurant Only Mode (ENABLE_CUSTOMER_ONLINE_PAYMENTS=false default)', () => {
  const app = createApp();
  const rstId = '11111111-1111-4111-8111-111111111111';
  const branchId = '22222222-2222-4222-8222-222222222222';
  const tableId = '33333333-3333-4333-8333-333333333333';
  const sessionId = '44444444-4444-4444-8444-444444444444';
  const orderId = '55555555-5555-4555-8555-555555555555';
  const cartId = '66666666-6666-4666-8666-666666666666';
  const rawGuestToken = 'gst_pay_at_restaurant_only_token';

  const ownerJwt = generateAccessToken({
    userId: 'owner-1',
    email: 'owner@rst.local',
    platformRole: PlatformRole.RESTAURANT_USER,
  });
  const kitchenJwt = generateAccessToken({
    userId: 'kitchen-1',
    email: 'kitchen@rst.local',
    platformRole: PlatformRole.RESTAURANT_USER,
  });

  const legacyRestaurantNoRazorpay = {
    id: rstId,
    name: 'Legacy No-KYC Bistro',
    slug: 'legacy-bistro',
    logoUrl: null,
    status: RestaurantStatus.ACTIVE,
    payAtRestaurantEnabled: false, // existing record with false in DB
    otpVerificationEnabled: false,
    paymentConfig: null, // no Razorpay onboarding
    subscriptions: [
      {
        status: SubscriptionStatus.ACTIVE,
        endsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    ],
  };

  const activeGuestSession = {
    id: sessionId,
    qrTokenId: 'qr-1',
    diningTableId: tableId,
    accessTokenHash: hashGuestToken(rawGuestToken),
    customerName: null,
    customerPhone: null,
    status: GuestSessionStatus.ACTIVE,
    startedAt: new Date(),
    expiresAt: new Date(Date.now() + 3600_000),
    diningTable: {
      id: tableId,
      tableCode: 'T01',
      displayName: 'Table T01',
      status: TableStatus.ACTIVE,
      branch: {
        id: branchId,
        name: 'Main Branch',
        status: 'ACTIVE',
        restaurant: legacyRestaurantNoRazorpay,
      },
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    (env as any).IS_CUSTOMER_ONLINE_PAYMENTS_ENABLED = false;
    (prisma.restaurant.findFirst as any).mockResolvedValue({
      id: rstId,
      publicId: 'SQ-1001',
      status: RestaurantStatus.ACTIVE,
      name: legacyRestaurantNoRazorpay.name,
      subscriptions: legacyRestaurantNoRazorpay.subscriptions,
    });
  });

  it('defaults IS_CUSTOMER_ONLINE_PAYMENTS_ENABLED to false and exposes only PAY_AT_RESTAURANT', () => {
    expect(env.IS_CUSTOMER_ONLINE_PAYMENTS_ENABLED).toBe(false);

    const availability = evaluateGuestPaymentMethods({
      payAtRestaurantEnabled: false,
      paymentConfig: null,
    });
    expect(availability.onlinePaymentAvailable).toBe(false);
    expect(availability.payAtRestaurantAvailable).toBe(true);
    expect(availability.availablePaymentMethods).toEqual([PaymentMethod.PAY_AT_RESTAURANT]);
    expect(availability.unavailableReason).toBeNull();
  });

  it('allows guest payment methods & ordering without Razorpay KYC even if DB payAtRestaurantEnabled=false', async () => {
    (prisma.guestSession.findUnique as any).mockResolvedValue(activeGuestSession);
    const methodsRes = await request(app)
      .get('/api/v1/guest/payment-methods')
      .set('x-guest-token', rawGuestToken);

    expect(methodsRes.status).toBe(200);
    expect(methodsRes.body.data.onlinePaymentAvailable).toBe(false);
    expect(methodsRes.body.data.payAtRestaurantAvailable).toBe(true);
    expect(methodsRes.body.data.availablePaymentMethods).toEqual([PaymentMethod.PAY_AT_RESTAURANT]);

    (prisma.$transaction as any).mockImplementation(async (cb: any) =>
      cb({
        restaurant: { findUnique: vi.fn().mockResolvedValue(legacyRestaurantNoRazorpay) },
        cart: {
          findFirst: vi.fn().mockResolvedValue({
            id: cartId,
            status: CartStatus.ACTIVE,
            items: [
              {
                id: 'ci-1',
                quantity: 1,
                unitPriceAtAdd: '200.00',
                notes: '',
                menuItem: {
                  id: 'mi-1',
                  name: 'Masala Dosa',
                  price: '200.00',
                  availabilityStatus: ItemAvailability.AVAILABLE,
                  category: { name: 'South Indian', isActive: true, restaurantId: rstId },
                  modifierGroups: [],
                },
                selectedModifiers: [],
              },
            ],
          }),
          update: vi.fn().mockResolvedValue({}),
          create: vi.fn().mockResolvedValue({ id: 'cart-new' }),
        },
        taxRule: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'tax-1',
              name: 'GST',
              rate: '5.00',
              calculationType: TaxCalculationType.PERCENTAGE,
              inclusive: false,
              isActive: true,
              effectiveFrom: new Date(0),
              effectiveTo: null,
            },
          ]),
        },
        customerOrder: {
          findFirst: vi.fn().mockResolvedValue(null),
          aggregate: vi.fn().mockResolvedValue({ _max: { orderSeq: 0 } }),
          create: vi.fn().mockResolvedValue({
            id: orderId,
            orderNumber: 'SQ-1001',
            status: OrderStatus.PENDING,
            customerName: 'Aarav',
            customerPhone: '9845022190',
            subtotal: '200.00',
            discountTotal: '0.00',
            taxTotal: '10.00',
            grandTotal: '210.00',
            estimatedPrepMinutes: 15,
            notes: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            restaurant: legacyRestaurantNoRazorpay,
            branch: { id: branchId, name: 'Main Branch' },
            diningTable: { id: tableId, tableCode: 'T01', displayName: 'Table T01' },
            items: [],
            taxLines: [],
            payments: [
              {
                id: 'pay-1',
                method: PaymentMethod.PAY_AT_RESTAURANT,
                status: PaymentStatus.PENDING,
                amount: '210.00',
                createdAt: new Date(),
              },
            ],
            statusHistory: [],
          }),
        },
        guestSession: { update: vi.fn().mockResolvedValue({}) },
        orderStatusHistory: { create: vi.fn().mockResolvedValue({}) },
        payment: { create: vi.fn().mockResolvedValue({}) },
      })
    );

    // Omitting paymentMethod defaults to PAY_AT_RESTAURANT
    const orderRes = await request(app)
      .post('/api/v1/guest/orders')
      .set('x-guest-token', rawGuestToken)
      .send({
        customerName: 'Aarav',
        customerPhone: '9845022190',
      });

    expect(orderRes.status).toBe(201);
    expect(orderRes.body.data.order.status).toBe(OrderStatus.PENDING);
  });

  it('rejects suspended restaurant guest checkout even in Pay at Restaurant only mode', async () => {
    const suspendedSession = {
      ...activeGuestSession,
      diningTable: {
        ...activeGuestSession.diningTable,
        branch: {
          ...activeGuestSession.diningTable.branch,
          restaurant: {
            ...legacyRestaurantNoRazorpay,
            status: RestaurantStatus.INACTIVE,
          },
        },
      },
    };
    (prisma.guestSession.findUnique as any).mockResolvedValue(suspendedSession);

    const res = await request(app)
      .post('/api/v1/guest/orders')
      .set('x-guest-token', rawGuestToken)
      .send({
        customerName: 'Aarav',
        customerPhone: '9845022190',
        paymentMethod: PaymentMethod.PAY_AT_RESTAURANT,
      });

    expect(res.status).toBe(402);
  });

  it('rejects direct API attempts to place ONLINE order, initiate Razorpay gateway order, or onboard Route', async () => {
    (prisma.guestSession.findUnique as any).mockResolvedValue(activeGuestSession);

    const onlineCheckoutRes = await request(app)
      .post('/api/v1/guest/orders')
      .set('x-guest-token', rawGuestToken)
      .send({
        customerName: 'Aarav',
        customerPhone: '9845022190',
        paymentMethod: PaymentMethod.ONLINE,
      });
    expect(onlineCheckoutRes.status).toBe(400);
    expect(onlineCheckoutRes.body.error.message).toMatch(/disabled/i);

    const createGatewayRes = await request(app)
      .post('/api/v1/guest/payments/create-order')
      .set('x-guest-token', rawGuestToken)
      .send({ orderId });
    expect(createGatewayRes.status).toBe(400);
    expect(createGatewayRes.body.error.message).toMatch(/disabled/i);

    (prisma.user.findUnique as any).mockResolvedValue({
      id: 'owner-1',
      email: 'owner@rst.local',
      displayName: 'Owner',
      platformRole: PlatformRole.RESTAURANT_USER,
      status: 'ACTIVE',
      memberships: [
        {
          id: 'mem-1',
          restaurantId: rstId,
          role: RestaurantRole.OWNER,
          status: 'ACTIVE',
          restaurant: { id: rstId, status: RestaurantStatus.ACTIVE },
        },
      ],
    });
    (prisma.restaurant.findUnique as any).mockResolvedValue(legacyRestaurantNoRazorpay);

    const connectRouteRes = await request(app)
      .post(`/api/v1/restaurants/${rstId}/payments/connect`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({
        legalBusinessName: 'Legacy Bistro Pvt Ltd',
        businessType: 'proprietorship',
        contactName: 'Aarav Owner',
        contactEmail: 'owner@rst.local',
        contactPhone: '9845022190',
        pan: 'ABCDE1234F',
        address: {
          street1: '12 MG Road',
          city: 'Bengaluru',
          state: 'Karnataka',
          postalCode: '560001',
        },
        bankAccount: {
          beneficiaryName: 'Legacy Bistro',
          accountNumber: '123456789012',
          ifsc: 'HDFC0001234',
        },
        tncAccepted: true,
      });
    expect(connectRouteRes.status).toBe(400);

    const disablePayAtRestRes = await request(app)
      .patch(`/api/v1/restaurants/${rstId}/payments/settings`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({ payAtRestaurantEnabled: false });
    expect(disablePayAtRestRes.status).toBe(400);

    const enableOnlineRes = await request(app)
      .patch(`/api/v1/restaurants/${rstId}/payments/settings`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({ onlinePaymentEnabled: true });
    expect(enableOnlineRes.status).toBe(400);
  });

  it('prevents unauthorized KITCHEN role from settling cashier payments', async () => {
    (prisma.user.findUnique as any).mockResolvedValue({
      id: 'kitchen-1',
      email: 'kitchen@rst.local',
      displayName: 'Chef',
      platformRole: PlatformRole.RESTAURANT_USER,
      status: 'ACTIVE',
      memberships: [
        {
          id: 'mem-k',
          restaurantId: rstId,
          role: RestaurantRole.KITCHEN,
          status: 'ACTIVE',
          restaurant: { id: rstId, status: RestaurantStatus.ACTIVE },
        },
      ],
    });

    const res = await request(app)
      .post(`/api/v1/restaurants/${rstId}/payments/orders/${orderId}/settle-offline`)
      .set('Authorization', `Bearer ${kitchenJwt}`)
      .send({ channel: 'CASH' });

    expect(res.status).toBe(403);
  });

  it('prevents offline settlement when an unexpired ONLINE Razorpay reservation is pending', async () => {
    (prisma.user.findUnique as any).mockResolvedValue({
      id: 'owner-1',
      email: 'owner@rst.local',
      displayName: 'Owner',
      platformRole: PlatformRole.RESTAURANT_USER,
      status: 'ACTIVE',
      memberships: [
        {
          id: 'mem-1',
          restaurantId: rstId,
          role: RestaurantRole.OWNER,
          status: 'ACTIVE',
          restaurant: { id: rstId, status: RestaurantStatus.ACTIVE },
        },
      ],
    });

    (prisma.$transaction as any).mockImplementation(async (cb: any) =>
      cb({
        $queryRaw: vi.fn().mockResolvedValue([]),
        customerOrder: {
          findFirst: vi.fn().mockResolvedValue({
            id: orderId,
            restaurantId: rstId,
            orderNumber: 'SQ-1002',
            status: OrderStatus.PENDING,
            grandTotal: '500.00',
            guestSessionId: sessionId,
            diningTableId: tableId,
            payments: [
              {
                id: 'pay-online-pending',
                method: PaymentMethod.ONLINE,
                status: PaymentStatus.INITIATED,
                amount: '500.00',
                reservedUntil: new Date(Date.now() + 10 * 60 * 1000),
              },
            ],
          }),
        },
        payment: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
      })
    );

    const res = await request(app)
      .post(`/api/v1/restaurants/${rstId}/payments/orders/${orderId}/settle-offline`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({ channel: 'UPI_COUNTER' });

    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/pending confirmation/i);
  });

  it('settles via CASH/UPI_COUNTER/CARD_POS and closes only the settled guest session and table', async () => {
    (prisma.user.findUnique as any).mockResolvedValue({
      id: 'owner-1',
      email: 'owner@rst.local',
      displayName: 'Owner',
      platformRole: PlatformRole.RESTAURANT_USER,
      status: 'ACTIVE',
      memberships: [
        {
          id: 'mem-1',
          restaurantId: rstId,
          role: RestaurantRole.OWNER,
          status: 'ACTIVE',
          restaurant: { id: rstId, status: RestaurantStatus.ACTIVE },
        },
      ],
    });

    const guestSessionUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const diningTableUpdateMany = vi.fn().mockResolvedValue({ count: 1 });

    (prisma.$transaction as any).mockImplementation(async (cb: any) =>
      cb({
        $queryRaw: vi.fn().mockResolvedValue([]),
        customerOrder: {
          findFirst: vi.fn().mockResolvedValue({
            id: orderId,
            restaurantId: rstId,
            branchId,
            diningTableId: tableId,
            guestSessionId: sessionId,
            orderNumber: 'SQ-1003',
            status: OrderStatus.SERVED,
            grandTotal: '350.00',
            payments: [
              {
                id: 'pay-offline-1',
                method: PaymentMethod.PAY_AT_RESTAURANT,
                status: PaymentStatus.PENDING,
                amount: '350.00',
              },
            ],
          }),
          findMany: vi.fn().mockResolvedValue([
            {
              id: orderId,
              grandTotal: '350.00',
              payments: [],
            },
          ]),
        },
        payment: {
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: vi.fn().mockResolvedValue({
            id: 'pay-offline-1',
            orderId,
            method: PaymentMethod.PAY_AT_RESTAURANT,
            provider: 'CARD_POS',
            status: PaymentStatus.SUCCEEDED,
            amount: '350.00',
            verifiedAt: new Date(),
          }),
        },
        guestSession: {
          updateMany: guestSessionUpdateMany,
          count: vi.fn().mockResolvedValue(0),
        },
        diningTable: {
          updateMany: diningTableUpdateMany,
        },
        auditLog: { create: vi.fn().mockResolvedValue({}) },
      })
    );

    const res = await request(app)
      .post(`/api/v1/restaurants/${rstId}/payments/orders/${orderId}/settle-offline`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({ channel: 'CARD_POS', reference: 'POS-REF-01' });

    expect(res.status).toBe(200);
    expect(res.body.data.paymentStatus).toBe('PAID');
    expect(guestSessionUpdateMany).toHaveBeenCalledWith({
      where: { id: sessionId, status: GuestSessionStatus.ACTIVE },
      data: { status: GuestSessionStatus.CLOSED },
    });
    expect(diningTableUpdateMany).toHaveBeenCalledWith({
      where: { id: tableId, occupancyStatus: { not: TableOccupancyStatus.AVAILABLE } },
      data: { occupancyStatus: TableOccupancyStatus.AVAILABLE },
    });
  });
});
