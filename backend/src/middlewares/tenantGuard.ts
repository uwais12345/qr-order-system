import { Request, Response, NextFunction } from 'express';
import { RestaurantRole, RestaurantStatus, SubscriptionStatus } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { ForbiddenError, NotFoundError, SubscriptionInactiveError, UnauthorizedError } from '../utils/errors.js';
import { canRestaurantReceiveOrders, isSubscriptionCurrentlyActive } from '../utils/subscription.js';

interface RequireTenantOptions {
  allowedRoles?: RestaurantRole[];
  enforceActiveSubscription?: boolean;
  requireActiveRestaurant?: boolean;
  /**
   * SaaS lifecycle: by default every restaurant-scoped staff request requires a current
   * subscription (FREE_TRIAL or ACTIVE within its validity window). Set this only on routes
   * that must keep working after expiry — billing/subscription, restaurant profile (for the
   * expired screen) and subscription access state. Super Admin always bypasses.
   */
  allowLapsedSubscription?: boolean;
}

export function requireTenant(options: RequireTenantOptions = {}) {
  const {
    allowedRoles,
    enforceActiveSubscription = false,
    requireActiveRestaurant = false,
    allowLapsedSubscription = false,
  } = options;

  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required before tenant scoping');
      }

      // 1. Resolve restaurant identifier from URL params, query, or body
      const restaurantParam =
        req.params?.restaurantId ||
        req.params?.restaurantSlug ||
        req.query?.restaurantId ||
        req.query?.restaurantSlug ||
        req.body?.restaurantId ||
        req.body?.restaurantSlug;

      if (!restaurantParam || typeof restaurantParam !== 'string') {
        throw new ForbiddenError('Restaurant scope parameter is required');
      }

      // 2. Resolve restaurant record (accept UUID, publicId SR001, or slug)
      const restaurant = await prisma.restaurant.findFirst({
        where: {
          OR: [{ id: restaurantParam }, { publicId: restaurantParam }, { slug: restaurantParam }],
        },
        include: {
          subscriptions: {
            take: 1,
            orderBy: { createdAt: 'desc' },
            select: { id: true, status: true, endsAt: true },
          },
        },
      });

      if (!restaurant) {
        throw new NotFoundError(`Restaurant not found for identifier: ${restaurantParam}`);
      }

      const activeSub = restaurant.subscriptions[0];
      const isSubscriptionActive = isSubscriptionCurrentlyActive(activeSub);
      const isOperational = canRestaurantReceiveOrders(
        restaurant.status as RestaurantStatus,
        activeSub
      );

      const rawBranchId =
        req.params?.branchId ||
        (typeof req.query?.branchId === 'string' ? req.query.branchId : undefined) ||
        req.body?.branchId;
      const branchId =
        typeof rawBranchId === 'string' && rawBranchId.trim().length > 0
          ? rawBranchId.trim()
          : undefined;

      if (branchId && typeof (prisma as any).branch?.findFirst === 'function') {
        const ownedBranch = await prisma.branch.findFirst({
          where: { id: branchId, restaurantId: restaurant.id },
          select: { id: true },
        });
        if (!ownedBranch) {
          throw new NotFoundError(`Branch not found for this restaurant: ${branchId}`);
        }
      }

      // 3. Super Admin bypass: platform operator can access all tenant contexts
      if (req.user.platformRole === 'SUPER_ADMIN') {
        req.tenantContext = {
          tenantId: restaurant.tenantId,
          restaurantId: restaurant.id,
          branchId,
          userRole: 'SUPER_ADMIN',
          subscriptionStatus: activeSub?.status || SubscriptionStatus.EXPIRED,
          isSubscriptionActive,
        };
        next();
        return;
      }

      // 4. Match restaurant membership
      const membership = req.user.memberships.find(
        (m) => m.restaurantId === restaurant.id && m.status === 'ACTIVE'
      );

      if (!membership) {
        throw new ForbiddenError('You do not have access to this restaurant');
      }

      // 5. Role check (OWNER vs KITCHEN)
      if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(membership.role)) {
        throw new ForbiddenError(
          `Insufficient permissions. Required roles: ${allowedRoles.join(', ')}`
        );
      }

      // 6. Restaurant status enforcement (separate from subscription validity)
      if (
        requireActiveRestaurant &&
        restaurant.status !== undefined &&
        restaurant.status !== RestaurantStatus.ACTIVE
      ) {
        throw new ForbiddenError(
          `Restaurant is ${String(restaurant.status).toLowerCase()}; operational actions are disabled.`
        );
      }

      // 7a. Subscription lifecycle gate: expired/cancelled tenants keep their data but lose
      // dashboard operations until a verified payment reactivates the subscription.
      if (!allowLapsedSubscription && !isSubscriptionActive) {
        throw new SubscriptionInactiveError(
          'Your Buffet QR subscription is not active. Please renew your subscription to continue.',
          {
            code: 'SUBSCRIPTION_REQUIRED',
            subscriptionStatus: activeSub?.status ?? null,
            subscriptionEndsAt: activeSub?.endsAt ? new Date(activeSub.endsAt).toISOString() : null,
          }
        );
      }

      // 7. Subscription & Restaurant status enforcement (BR-04: Block operational actions if inactive)
      if (enforceActiveSubscription && !isOperational) {
        throw new SubscriptionInactiveError(
          `Restaurant is ${restaurant.status} with subscription ${activeSub?.status || 'INACTIVE'}. This action cannot be performed.`
        );
      }

      req.tenantContext = {
        tenantId: restaurant.tenantId,
        restaurantId: restaurant.id,
        branchId,
        userRole: membership.role,
        subscriptionStatus: activeSub?.status || SubscriptionStatus.EXPIRED,
        isSubscriptionActive,
      };

      next();
    } catch (error) {
      next(error);
    }
  };
}
