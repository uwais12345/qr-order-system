import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Request, Response, NextFunction } from 'express';
import { PlatformRole, RestaurantRole, RestaurantStatus, SubscriptionStatus } from '@prisma/client';
import { requireTenant } from '../../src/middlewares/tenantGuard.js';
import { prisma } from '../../src/config/prisma.js';
import { ForbiddenError, NotFoundError, SubscriptionInactiveError, UnauthorizedError } from '../../src/utils/errors.js';

vi.mock('../../src/config/prisma.js', () => ({
  prisma: {
    restaurant: {
      findFirst: vi.fn(),
    },
    branch: {
      findFirst: vi.fn(),
    },
  },
}));

describe('Tenant Isolation Middleware (requireTenant)', () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;
  let nextFn: NextFunction;

  beforeEach(() => {
    vi.clearAllMocks();
    mockRes = {};
    nextFn = vi.fn();
  });

  it('should throw UnauthorizedError if user is not attached to request', async () => {
    mockReq = {
      params: { restaurantId: 'rst-1' },
    };

    const middleware = requireTenant();
    await middleware(mockReq as Request, mockRes as Response, nextFn);

    expect(nextFn).toHaveBeenCalledWith(expect.any(UnauthorizedError));
  });

  it('should allow SUPER_ADMIN to access any restaurant context', async () => {
    mockReq = {
      user: {
        id: 'sa-1',
        email: 'admin@serveqr.io',
        displayName: 'Platform Admin',
        platformRole: PlatformRole.SUPER_ADMIN,
        memberships: [],
      },
      params: { restaurantId: 'rst-any-restaurant' },
    };

    (prisma.restaurant.findFirst as any).mockResolvedValue({
      id: 'rst-any-restaurant',
      tenantId: 'tenant-100',
      name: 'Any Restaurant',
      slug: 'any-restaurant',
      subscriptions: [{ id: 'sub-1', status: SubscriptionStatus.ACTIVE, endsAt: null }],
    });

    const middleware = requireTenant();
    await middleware(mockReq as Request, mockRes as Response, nextFn);

    expect(nextFn).toHaveBeenCalledWith();
    expect(mockReq.tenantContext?.userRole).toBe('SUPER_ADMIN');
    expect(mockReq.tenantContext?.restaurantId).toBe('rst-any-restaurant');
  });

  it('should block a user from accessing another restaurant they do not belong to (NFR-02)', async () => {
    mockReq = {
      user: {
        id: 'owner-1',
        email: 'owner1@other.in',
        displayName: 'Other Owner',
        platformRole: PlatformRole.RESTAURANT_USER,
        memberships: [
          {
            id: 'mem-1',
            restaurantId: 'rst-restaurant-A',
            role: RestaurantRole.OWNER,
            status: 'ACTIVE',
            restaurant: {
              id: 'rst-restaurant-A',
              tenantId: 'tenant-A',
              name: 'Restaurant A',
              slug: 'restaurant-a',
              status: 'ACTIVE',
              subscriptions: [{ id: 's1', status: SubscriptionStatus.ACTIVE, endsAt: null }],
            },
          },
        ],
      },
      params: { restaurantId: 'rst-restaurant-B' }, // attempting to access Restaurant B
    };

    (prisma.restaurant.findFirst as any).mockResolvedValue({
      id: 'rst-restaurant-B',
      tenantId: 'tenant-B',
      name: 'Restaurant B',
      slug: 'restaurant-b',
      subscriptions: [{ id: 's2', status: SubscriptionStatus.ACTIVE, endsAt: null }],
    });

    const middleware = requireTenant();
    await middleware(mockReq as Request, mockRes as Response, nextFn);

    expect(nextFn).toHaveBeenCalledWith(expect.any(ForbiddenError));
    expect(mockReq.tenantContext).toBeUndefined();
  });

  it('should block Kitchen staff from accessing Owner-only endpoints', async () => {
    mockReq = {
      user: {
        id: 'kitchen-user-1',
        email: 'cook@abcrestaurant.in',
        displayName: 'Cook',
        platformRole: PlatformRole.RESTAURANT_USER,
        memberships: [
          {
            id: 'mem-k1',
            restaurantId: 'rst-abc',
            role: RestaurantRole.KITCHEN,
            status: 'ACTIVE',
            restaurant: {
              id: 'rst-abc',
              tenantId: 'tenant-abc',
              name: 'ABC Restaurant',
              slug: 'abc-restaurant',
              status: 'ACTIVE',
              subscriptions: [{ id: 's-abc', status: SubscriptionStatus.ACTIVE, endsAt: null }],
            },
          },
        ],
      },
      params: { restaurantId: 'rst-abc' },
    };

    (prisma.restaurant.findFirst as any).mockResolvedValue({
      id: 'rst-abc',
      tenantId: 'tenant-abc',
      name: 'ABC Restaurant',
      slug: 'abc-restaurant',
      subscriptions: [{ id: 's-abc', status: SubscriptionStatus.ACTIVE, endsAt: null }],
    });

    // Guard requiring OWNER role
    const middleware = requireTenant({ allowedRoles: [RestaurantRole.OWNER] });
    await middleware(mockReq as Request, mockRes as Response, nextFn);

    expect(nextFn).toHaveBeenCalledWith(expect.any(ForbiddenError));
  });

  it('should block operational actions when restaurant subscription is expired (BR-04)', async () => {
    mockReq = {
      user: {
        id: 'owner-expired',
        email: 'owner@expired.in',
        displayName: 'Expired Restaurant Owner',
        platformRole: PlatformRole.RESTAURANT_USER,
        memberships: [
          {
            id: 'mem-exp',
            restaurantId: 'rst-expired',
            role: RestaurantRole.OWNER,
            status: 'ACTIVE',
            restaurant: {
              id: 'rst-expired',
              tenantId: 'tenant-exp',
              name: 'Expired Diner',
              slug: 'expired-diner',
              status: 'ACTIVE',
              subscriptions: [{ id: 's-exp', status: SubscriptionStatus.EXPIRED, endsAt: new Date() }],
            },
          },
        ],
      },
      params: { restaurantId: 'rst-expired' },
    };

    (prisma.restaurant.findFirst as any).mockResolvedValue({
      id: 'rst-expired',
      tenantId: 'tenant-exp',
      name: 'Expired Diner',
      slug: 'expired-diner',
      subscriptions: [{ id: 's-exp', status: SubscriptionStatus.EXPIRED, endsAt: new Date() }],
    });

    const middleware = requireTenant({ enforceActiveSubscription: true });
    await middleware(mockReq as Request, mockRes as Response, nextFn);

    expect(nextFn).toHaveBeenCalledWith(expect.any(SubscriptionInactiveError));
  });

  it('blocks operational mutations on INACTIVE (suspended) restaurants while preserving SUPER_ADMIN and subscription separation (F-02)', async () => {
    (prisma.restaurant.findFirst as any).mockResolvedValue({
      id: 'rst-susp',
      tenantId: 'tenant-s',
      name: 'Suspended Diner',
      slug: 'suspended-diner',
      status: RestaurantStatus.INACTIVE,
      subscriptions: [{ id: 's-ok', status: SubscriptionStatus.ACTIVE, endsAt: null }],
    });

    mockReq = {
      user: {
        id: 'owner-s',
        email: 'owner@susp.in',
        displayName: 'Suspended Owner',
        platformRole: PlatformRole.RESTAURANT_USER,
        memberships: [
          {
            id: 'mem-s',
            restaurantId: 'rst-susp',
            role: RestaurantRole.OWNER,
            status: 'ACTIVE',
            restaurant: {
              id: 'rst-susp',
              tenantId: 'tenant-s',
              name: 'Suspended Diner',
              slug: 'suspended-diner',
              status: 'INACTIVE',
              subscriptions: [{ id: 's-ok', status: SubscriptionStatus.ACTIVE, endsAt: null }],
            },
          },
        ],
      },
      params: { restaurantId: 'rst-susp' },
    };

    const strictMiddleware = requireTenant({
      allowedRoles: [RestaurantRole.OWNER],
      requireActiveRestaurant: true,
    });
    await strictMiddleware(mockReq as Request, mockRes as Response, nextFn);
    expect(nextFn).toHaveBeenCalledWith(expect.any(ForbiddenError));

    // Read-only route without requireActiveRestaurant still allows inspection
    const readNext = vi.fn();
    const readMiddleware = requireTenant({ allowedRoles: [RestaurantRole.OWNER] });
    await readMiddleware(mockReq as Request, mockRes as Response, readNext);
    expect(readNext).toHaveBeenCalledWith();

    // SUPER_ADMIN bypasses suspension on strict operational routes too
    const saNext = vi.fn();
    await strictMiddleware(
      {
        user: {
          id: 'sa-1',
          email: 'sa@serveqr.io',
          displayName: 'Super Admin',
          platformRole: PlatformRole.SUPER_ADMIN,
          memberships: [],
        },
        params: { restaurantId: 'rst-susp' },
      } as unknown as Request,
      mockRes as Response,
      saNext
    );
    expect(saNext).toHaveBeenCalledWith();
  });

  it('validates branchId belongs to the authenticated restaurant and rejects foreign branchId', async () => {
    (prisma.restaurant.findFirst as any).mockResolvedValue({
      id: 'rst-A',
      tenantId: 'tenant-A',
      name: 'Restaurant A',
      slug: 'rest-a',
      status: RestaurantStatus.ACTIVE,
      subscriptions: [{ id: 'sub-a', status: SubscriptionStatus.ACTIVE, endsAt: null }],
    });

    const baseUser = {
      id: 'owner-a',
      email: 'owner@a.in',
      displayName: 'Owner A',
      platformRole: PlatformRole.RESTAURANT_USER,
      memberships: [
        {
          id: 'mem-a',
          restaurantId: 'rst-A',
          role: RestaurantRole.OWNER,
          status: 'ACTIVE',
          restaurant: {
            id: 'rst-A',
            tenantId: 'tenant-A',
            name: 'Restaurant A',
            slug: 'rest-a',
            status: 'ACTIVE',
            subscriptions: [{ id: 'sub-a', status: SubscriptionStatus.ACTIVE, endsAt: null }],
          },
        },
      ],
    };

    const middleware = requireTenant({ allowedRoles: [RestaurantRole.OWNER] });

    // Foreign branchId -> rejected with NotFoundError
    (prisma.branch.findFirst as any).mockResolvedValueOnce(null);
    const foreignReq = {
      user: baseUser,
      params: { restaurantId: 'rst-A' },
      query: { branchId: 'branch-from-B' },
    } as unknown as Request;
    const foreignNext = vi.fn();
    await middleware(foreignReq, mockRes as Response, foreignNext);
    expect(prisma.branch.findFirst).toHaveBeenCalledWith({
      where: { id: 'branch-from-B', restaurantId: 'rst-A' },
      select: { id: true },
    });
    expect(foreignNext).toHaveBeenCalledWith(expect.any(NotFoundError));

    // Owned branchId -> passes and populates tenantContext.branchId
    (prisma.branch.findFirst as any).mockResolvedValueOnce({ id: 'branch-A1' });
    const validReq = {
      user: baseUser,
      params: { restaurantId: 'rst-A' },
      query: { branchId: 'branch-A1' },
    } as unknown as Request;
    const validNext = vi.fn();
    await middleware(validReq, mockRes as Response, validNext);
    expect(validNext).toHaveBeenCalledWith();
    expect(validReq.tenantContext?.branchId).toBe('branch-A1');
  });
});
