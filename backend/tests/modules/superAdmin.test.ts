import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { PlatformRole, RestaurantRole, SubscriptionStatus } from '@prisma/client';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/config/prisma.js';
import { generateAccessToken } from '../../src/utils/jwt.js';

vi.mock('../../src/config/prisma.js', () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
      create: vi.fn(),
    },
    restaurant: {
      count: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    subscriptionPlan: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    restaurantSubscription: {
      groupBy: vi.fn(),
      updateMany: vi.fn(),
      create: vi.fn(),
    },
    customerOrder: { count: vi.fn() },
    payment: { aggregate: vi.fn() },
    auditLog: {
      findMany: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
    },
    tenant: { create: vi.fn() },
    branch: { create: vi.fn(), update: vi.fn() },
    restaurantMembership: { create: vi.fn() },
    taxRule: { createMany: vi.fn() },
    platformSettings: { findUnique: vi.fn(), create: vi.fn(), upsert: vi.fn() },
    $transaction: vi.fn(),
    $queryRaw: vi.fn(),
  },
}));

describe('Super Admin Module API', () => {
  const app = createApp();

  const superAdminToken = generateAccessToken({
    userId: 'sa-uuid',
    email: 'admin@serveqr.io',
    platformRole: PlatformRole.SUPER_ADMIN,
  });

  const ownerToken = generateAccessToken({
    userId: 'owner-uuid',
    email: 'rahul@abcrestaurant.in',
    platformRole: PlatformRole.RESTAURANT_USER,
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects non-SUPER_ADMIN users with 403 Forbidden', async () => {
    (prisma.user.findUnique as any).mockResolvedValue({
      id: 'owner-uuid',
      email: 'rahul@abcrestaurant.in',
      displayName: 'Rahul',
      platformRole: PlatformRole.RESTAURANT_USER,
      status: 'ACTIVE',
      memberships: [],
    });

    const res = await request(app)
      .get('/api/v1/super-admin/restaurants')
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
  });

  it('returns dashboard metrics for SUPER_ADMIN', async () => {
    (prisma.user.findUnique as any).mockResolvedValue({
      id: 'sa-uuid',
      email: 'admin@serveqr.io',
      displayName: 'Admin',
      platformRole: PlatformRole.SUPER_ADMIN,
      status: 'ACTIVE',
      memberships: [],
    });
    (prisma.restaurant.count as any).mockResolvedValueOnce(5).mockResolvedValueOnce(4);
    (prisma.customerOrder.count as any).mockResolvedValue(120);
    (prisma.payment.aggregate as any).mockResolvedValue({ _sum: { amount: '54200.00' } });
    (prisma.restaurantSubscription.groupBy as any).mockResolvedValue([
      { status: SubscriptionStatus.ACTIVE, _count: { id: 4 } },
    ]);
    (prisma.auditLog.findMany as any).mockResolvedValue([]);

    const res = await request(app)
      .get('/api/v1/super-admin/dashboard')
      .set('Authorization', `Bearer ${superAdminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.restaurants).toEqual({ total: 5, active: 4, inactive: 1 });
    expect(res.body.data.verifiedPaymentRevenue).toBe('54200.00');
    expect(prisma.payment.aggregate).toHaveBeenCalledWith({
      where: { status: 'SUCCEEDED', isReconciliationExcess: false },
      _sum: { amount: true, refundedAmount: true },
    });
  });

  it('computes net verifiedPaymentRevenue for partial refunds, multiple refunds, and zero-clamped excess', async () => {
    const mockSuperAdminAuth = () => {
      (prisma.user.findUnique as any).mockResolvedValue({
        id: 'sa-uuid',
        email: 'admin@serveqr.io',
        displayName: 'Admin',
        platformRole: PlatformRole.SUPER_ADMIN,
        status: 'ACTIVE',
        memberships: [],
      });
      (prisma.restaurant.count as any).mockResolvedValueOnce(2).mockResolvedValueOnce(2);
      (prisma.customerOrder.count as any).mockResolvedValue(10);
      (prisma.restaurantSubscription.groupBy as any).mockResolvedValue([]);
      (prisma.auditLog.findMany as any).mockResolvedValue([]);
    };

    // 1. Partial refund: 1000.00 - 250.00 = 750.00
    mockSuperAdminAuth();
    (prisma.payment.aggregate as any).mockResolvedValueOnce({
      _sum: { amount: '1000.00', refundedAmount: '250.00' },
    });
    const partialRes = await request(app)
      .get('/api/v1/super-admin/dashboard')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(partialRes.status).toBe(200);
    expect(partialRes.body.data.verifiedPaymentRevenue).toBe('750.00');

    // 2. Multiple payments with different refunds: (2000 + 1500) - (400 + 500) = 2600.00
    mockSuperAdminAuth();
    (prisma.payment.aggregate as any).mockResolvedValueOnce({
      _sum: { amount: '3500.00', refundedAmount: '900.00' },
    });
    const multiRes = await request(app)
      .get('/api/v1/super-admin/dashboard')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(multiRes.status).toBe(200);
    expect(multiRes.body.data.verifiedPaymentRevenue).toBe('2600.00');

    // 3. Clamped at 0.00 if refundedAmount exceeds amount (and reconciliation-excess excluded via filter)
    mockSuperAdminAuth();
    (prisma.payment.aggregate as any).mockResolvedValueOnce({
      _sum: { amount: '500.00', refundedAmount: '650.00' },
    });
    const clampedRes = await request(app)
      .get('/api/v1/super-admin/dashboard')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(clampedRes.status).toBe(200);
    expect(clampedRes.body.data.verifiedPaymentRevenue).toBe('0.00');
  });

  it('creates a restaurant with tenant, branch, owner, subscription, taxes, and audit log atomically', async () => {
    (prisma.user.findUnique as any)
      .mockResolvedValueOnce({
        id: 'sa-uuid',
        email: 'admin@serveqr.io',
        displayName: 'Admin',
        platformRole: PlatformRole.SUPER_ADMIN,
        status: 'ACTIVE',
        memberships: [],
      })
      .mockResolvedValueOnce(null); // ownerEmail uniqueness check
    (prisma.restaurant.findUnique as any).mockResolvedValueOnce(null); // slug check
    (prisma.subscriptionPlan.findUnique as any).mockResolvedValueOnce({
      id: 'plan-pro',
      code: 'PROFESSIONAL',
      billingPeriod: 'MONTHLY',
    });

    const txMock = {
      tenant: { create: vi.fn().mockResolvedValue({ id: '11111111-1111-4111-8111-111111111111', name: 'Spice House' }) },
      restaurant: {
        create: vi.fn().mockResolvedValue({
          id: '22222222-2222-4222-8222-222222222222',
          publicId: 'SR001',
          tenantId: '11111111-1111-4111-8111-111111111111',
          name: 'Spice House',
          slug: 'spice-house',
        }),
      },
      branch: { create: vi.fn().mockResolvedValue({ id: 'br-1', name: 'Main Branch' }) },
      user: {
        create: vi.fn().mockResolvedValue({
          id: 'owner-new',
          email: 'owner@spicehouse.in',
          displayName: 'Vikram',
        }),
      },
      restaurantMembership: { create: vi.fn().mockResolvedValue({ id: 'mem-1' }) },
      restaurantSubscription: {
        create: vi.fn().mockResolvedValue({ id: 'sub-1', status: SubscriptionStatus.ACTIVE }),
      },
      taxRule: { createMany: vi.fn().mockResolvedValue({ count: 2 }) },
      auditLog: { create: vi.fn().mockResolvedValue({ id: 'audit-1' }) },
    };
    (prisma.$transaction as any).mockImplementation(async (cb: any) => cb(txMock));

    const res = await request(app)
      .post('/api/v1/super-admin/restaurants')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        name: 'Spice House',
        ownerName: 'Vikram',
        ownerEmail: 'owner@spicehouse.in',
        ownerPassword: 'password123',
        planCode: 'PROFESSIONAL',
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.restaurant.id).toBe('SR001');
    expect(res.body.data.restaurant.publicId).toBe('SR001');
    expect(res.body.data.restaurant.slug).toBe('spice-house');
    expect(res.body.data.restaurant.tenantId).toBeUndefined();
    expect(res.body.data.owner.id).toBeUndefined();
    expect(JSON.stringify(res.body.data)).not.toMatch(/11111111-1111-4111-8111-111111111111|22222222-2222-4222-8222-222222222222/);
    expect(txMock.restaurantMembership.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ role: RestaurantRole.OWNER }),
      })
    );
    expect(txMock.taxRule.createMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        expect.objectContaining({ name: 'CGST', branchId: null }),
        expect.objectContaining({ name: 'SGST', branchId: null }),
      ]),
    });
    expect(txMock.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'RESTAURANT_CREATED' }),
      })
    );
  });

  it('persists and retrieves global platform settings', async () => {
    (prisma.user.findUnique as any).mockResolvedValue({
      id: 'sa-uuid',
      email: 'admin@serveqr.io',
      displayName: 'Admin',
      platformRole: PlatformRole.SUPER_ADMIN,
      status: 'ACTIVE',
      memberships: [],
    });
    (prisma.platformSettings.findUnique as any).mockResolvedValueOnce({
      id: 'default',
      defaultCurrencyCode: 'INR',
      defaultCurrencySymbol: '₹',
      defaultTaxRate: '5.00',
    });

    const getRes = await request(app)
      .get('/api/v1/super-admin/settings')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.defaultCurrencyCode).toBe('INR');
    expect(getRes.body.data.defaultTaxRate).toBe(5);

    const txMock = {
      platformSettings: {
        upsert: vi.fn().mockResolvedValue({
          id: 'default',
          defaultCurrencyCode: 'USD',
          defaultCurrencySymbol: '$',
          defaultTaxRate: '8.50',
        }),
      },
      auditLog: { create: vi.fn().mockResolvedValue({ id: 'audit-settings' }) },
    };
    (prisma.$transaction as any).mockImplementationOnce(async (cb: any) => cb(txMock));

    const patchRes = await request(app)
      .patch('/api/v1/super-admin/settings')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ defaultCurrencyCode: 'USD', defaultTaxRate: 8.5 });

    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data).toEqual({
      id: 'default',
      defaultCurrencyCode: 'USD',
      defaultCurrencySymbol: '$',
      defaultTaxRate: 8.5,
    });
  });

  it('requires confirmation before changing a restaurant URL', async () => {
    (prisma.user.findUnique as any).mockResolvedValueOnce({
      id: 'sa-uuid', platformRole: PlatformRole.SUPER_ADMIN, status: 'ACTIVE', memberships: [],
    });
    (prisma.restaurant.findUnique as any).mockResolvedValueOnce({
      id: '11111111-1111-4111-8111-111111111111', slug: 'xyz-hotel',
    });
    const res = await request(app)
      .patch('/api/v1/super-admin/restaurants/11111111-1111-4111-8111-111111111111')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ slug: 'xyzhotel' });
    expect(res.status).toBe(409);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects an occupied or reserved restaurant URL', async () => {
    (prisma.user.findUnique as any).mockResolvedValue({
      id: 'sa-uuid', platformRole: PlatformRole.SUPER_ADMIN, status: 'ACTIVE', memberships: [],
    });
    (prisma.restaurant.findUnique as any)
      .mockResolvedValueOnce({ id: '11111111-1111-4111-8111-111111111111', slug: 'xyz-hotel' })
      .mockResolvedValueOnce({ id: 'another-restaurant', slug: 'xyzhotel' });
    const endpoint = '/api/v1/super-admin/restaurants/11111111-1111-4111-8111-111111111111';
    const taken = await request(app).patch(endpoint).set('Authorization', `Bearer ${superAdminToken}`)
      .send({ slug: 'xyzhotel', confirmSlugChange: true });
    const reserved = await request(app).patch(endpoint).set('Authorization', `Bearer ${superAdminToken}`)
      .send({ slug: 'admin', confirmSlugChange: true });
    expect(taken.status).toBe(409);
    expect(reserved.status).toBe(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('updates and audits a confirmed restaurant URL change', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    (prisma.user.findUnique as any).mockResolvedValueOnce({
      id: 'sa-uuid', platformRole: PlatformRole.SUPER_ADMIN, status: 'ACTIVE', memberships: [],
    });
    (prisma.restaurant.findUnique as any)
      .mockResolvedValueOnce({ id, slug: 'xyz-hotel', status: 'ACTIVE', accountStatus: 'ACTIVE', branches: [], memberships: [], subscriptions: [] })
      .mockResolvedValueOnce(null);
    const tx = {
      restaurant: { update: vi.fn().mockResolvedValue({ id, publicId: 'SR003', slug: 'xyzhotel', status: 'ACTIVE', accountStatus: 'ACTIVE' }) },
      auditLog: { create: vi.fn().mockResolvedValue({ id: 'audit-slug' }) },
    };
    (prisma.$transaction as any).mockImplementationOnce(async (cb: any) => cb(tx));
    const res = await request(app)
      .patch(`/api/v1/super-admin/restaurants/${id}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ slug: 'xyzhotel', confirmSlugChange: true });
    expect(res.status).toBe(200);
    expect(res.body.data.slug).toBe('xyzhotel');
    expect(tx.restaurant.update).toHaveBeenCalledWith({ where: { id }, data: { slug: 'xyzhotel' } });
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ metadata: expect.objectContaining({ previousSlug: 'xyz-hotel', newSlug: 'xyzhotel' }) }),
    }));
  });

  it('updates restaurant profile, branch city, owner details, and accountStatus atomically', async () => {
    const rstUuid = '11111111-1111-4111-8111-111111111111';
    const branchUuid = '22222222-2222-4222-8222-222222222222';
    const ownerUuid = '33333333-3333-4333-8333-333333333333';

    (prisma.user.findUnique as any)
      .mockResolvedValueOnce({
        id: 'sa-uuid',
        email: 'admin@serveqr.io',
        displayName: 'Admin',
        platformRole: PlatformRole.SUPER_ADMIN,
        status: 'ACTIVE',
        memberships: [],
      })
      .mockResolvedValueOnce(null);

    (prisma.restaurant.findUnique as any).mockResolvedValueOnce({
      id: rstUuid,
      status: 'ACTIVE',
      accountStatus: 'ACTIVE',
      payAtRestaurantEnabled: false,
      branches: [{ id: branchUuid, city: 'Bengaluru' }],
      memberships: [{ user: { id: ownerUuid, email: 'old@rest.in', displayName: 'Old Owner' } }],
      subscriptions: [],
    });

    const txMock = {
      restaurant: {
        update: vi.fn().mockResolvedValue({
          id: rstUuid,
          name: 'Updated Rest',
          status: 'INACTIVE',
          accountStatus: 'SUSPENDED',
          payAtRestaurantEnabled: false,
        }),
      },
      branch: { update: vi.fn().mockResolvedValue({ id: branchUuid, city: 'Mumbai' }) },
      user: { update: vi.fn().mockResolvedValue({ id: ownerUuid, email: 'new@rest.in' }) },
      auditLog: { create: vi.fn().mockResolvedValue({ id: 'audit-upd' }) },
    };
    (prisma.$transaction as any).mockImplementationOnce(async (cb: any) => cb(txMock));

    const res = await request(app)
      .patch(`/api/v1/super-admin/restaurants/${rstUuid}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        name: 'Updated Rest',
        city: 'Mumbai',
        ownerName: 'New Owner',
        ownerEmail: 'new@rest.in',
        accountStatus: 'SUSPENDED',
      });

    expect(res.status).toBe(200);
    expect(txMock.restaurant.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: 'Updated Rest',
          status: 'INACTIVE',
          accountStatus: 'SUSPENDED',
        }),
      })
    );
    expect(txMock.branch.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: branchUuid },
        data: expect.objectContaining({ city: 'Mumbai' }),
      })
    );
    expect(txMock.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: ownerUuid },
        data: expect.objectContaining({ displayName: 'New Owner', email: 'new@rest.in' }),
      })
    );
  });

  it('assigns custom subscription pricing, billing cycle, and payment status', async () => {
    const rstUuid = '11111111-1111-4111-8111-111111111111';
    const planUuid = '44444444-4444-4444-8444-444444444444';

    (prisma.user.findUnique as any).mockResolvedValueOnce({
      id: 'sa-uuid',
      email: 'admin@serveqr.io',
      displayName: 'Admin',
      platformRole: PlatformRole.SUPER_ADMIN,
      status: 'ACTIVE',
      memberships: [],
    });
    (prisma.restaurant.findUnique as any).mockResolvedValueOnce({ id: rstUuid, name: 'Test Rest' });
    (prisma.subscriptionPlan.findUnique as any).mockResolvedValueOnce({
      id: planUuid,
      code: 'PROFESSIONAL',
      billingPeriod: 'MONTHLY',
    });

    const txMock = {
      restaurantSubscription: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        create: vi.fn().mockResolvedValue({
          id: 'sub-custom',
          status: SubscriptionStatus.ACTIVE,
          billingCycle: 'ANNUAL',
          customMonthlyPrice: '3999.00',
          customAnnualPrice: '39990.00',
          paymentStatus: 'PENDING',
          endsAt: null,
        }),
      },
      auditLog: { create: vi.fn().mockResolvedValue({ id: 'audit-sub' }) },
    };
    (prisma.$transaction as any).mockImplementationOnce(async (cb: any) => cb(txMock));

    const res = await request(app)
      .post(`/api/v1/super-admin/restaurants/${rstUuid}/subscriptions`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        planId: planUuid,
        status: 'ACTIVE',
        billingCycle: 'ANNUAL',
        customMonthlyPrice: 3999,
        customAnnualPrice: 39990,
        paymentStatus: 'PENDING',
          providerReference: 'Partner negotiated annual discount',
        });

    expect(res.status).toBe(201);
    expect(txMock.restaurantSubscription.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          billingCycle: 'ANNUAL',
          customMonthlyPrice: 3999,
          customAnnualPrice: 39990,
          paymentStatus: 'PENDING',
        }),
      })
    );
  });

  it('resolves custom public IDs (SR001) across Super Admin endpoints without exposing database UUIDs', async () => {
    const internalRstUuid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const internalBranchUuid = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const internalUserUuid = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

    (prisma.user.findUnique as any).mockResolvedValueOnce({
      id: 'sa-uuid',
      email: 'admin@serveqr.io',
      displayName: 'Admin',
      platformRole: PlatformRole.SUPER_ADMIN,
      status: 'ACTIVE',
      memberships: [],
    });

    (prisma.restaurant.findUnique as any)
      .mockResolvedValueOnce({ id: internalRstUuid, publicId: 'SR001' })
      .mockResolvedValueOnce({
        id: internalRstUuid,
        publicId: 'SR001',
        tenantId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        name: 'ABC Restaurant',
        slug: 'abc-restaurant',
        logoUrl: 'https://res.cloudinary.com/demo/image/upload/abc.png',
        status: 'ACTIVE',
        accountStatus: 'ACTIVE',
        branches: [
          {
            id: internalBranchUuid,
            name: 'Main Branch',
            city: 'Bengaluru',
            tables: [],
            _count: { tables: 5 },
          },
        ],
        subscriptions: [],
        memberships: [
          {
            id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
            role: RestaurantRole.OWNER,
            user: { id: internalUserUuid, email: 'rahul@abc.in', displayName: 'Rahul' },
          },
        ],
        taxRules: [],
        paymentConfig: null,
        auditLogs: [],
      });

    (prisma.customerOrder as any).aggregate = vi.fn().mockResolvedValue({
      _count: { id: 3 },
      _sum: { grandTotal: 1500 },
    });
    (prisma.customerOrder as any).findMany = vi.fn().mockResolvedValue([]);
    (prisma.payment.aggregate as any).mockResolvedValue({ _count: { id: 2 }, _sum: { amount: 1200 } });

    const res = await request(app)
      .get('/api/v1/super-admin/restaurants/SR001')
      .set('Authorization', `Bearer ${superAdminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe('SR001');
    expect(res.body.data.publicId).toBe('SR001');
    expect(res.body.data.branches[0].id).toBe('SR001-B1');
    const serialized = JSON.stringify(res.body.data);
    expect(serialized).not.toContain(internalRstUuid);
    expect(serialized).not.toContain(internalBranchUuid);
    expect(serialized).not.toContain(internalUserUuid);
    expect(serialized).not.toContain('dddddddd-dddd-4ddd-8ddd-dddddddddddd');
  });

  it('signs media upload for Super Admin draft and custom SR restaurant IDs without active tenant lock', async () => {
    (prisma.user.findUnique as any).mockResolvedValue({
      id: 'sa-uuid',
      email: 'admin@serveqr.io',
      displayName: 'Admin',
      platformRole: PlatformRole.SUPER_ADMIN,
      status: 'ACTIVE',
      memberships: [],
    });

    const draftRes = await request(app)
      .post('/api/v1/super-admin/media/sign-upload')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ purpose: 'restaurant-logo' });

    expect(draftRes.status).toBe(200);
    expect(draftRes.body.data.provider).toBe('cloudinary');

    (prisma.restaurant.findUnique as any).mockResolvedValueOnce({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      publicId: 'SR002',
    });

    const existingRes = await request(app)
      .post('/api/v1/super-admin/media/sign-upload')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ purpose: 'restaurant-logo', restaurantId: 'SR002' });

    expect(existingRes.status).toBe(200);
    expect(existingRes.body.data.provider).toBe('cloudinary');
  });
});
