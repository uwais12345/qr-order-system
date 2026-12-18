import { Router } from 'express';
import { RestaurantRole } from '@prisma/client';
import { z } from 'zod';
import { requireAuth } from '../../middlewares/auth.js';
import { requireTenant } from '../../middlewares/tenantGuard.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import {
  createBranchSchema,
  createStaffMemberSchema,
  updateBranchSchema,
  updateRestaurantProfileSchema,
  updateStaffMemberSchema,
} from './restaurant.schema.js';
import {
  createBranchHandler,
  createStaffHandler,
  getProfileHandler,
  listBranchesHandler,
  listStaffHandler,
  updateBranchHandler,
  updateProfileHandler,
  updateStaffHandler,
} from './restaurant.controller.js';
import { getSubscriptionAccessHandler } from '../subscription-lifecycle/lifecycle.controller.js';

const router = Router({ mergeParams: true });
const branchParams = z.object({ restaurantId: z.string().min(1), branchId: z.string().uuid() });
const staffParams = z.object({ restaurantId: z.string().min(1), membershipId: z.string().uuid() });

router.use(requireAuth);

router.get(
  '/',
  requireTenant({
    allowedRoles: [RestaurantRole.OWNER, RestaurantRole.KITCHEN],
    allowLapsedSubscription: true,
  }),
  getProfileHandler
);
router.get(
  '/subscription-access',
  requireTenant({
    allowedRoles: [RestaurantRole.OWNER, RestaurantRole.KITCHEN],
    allowLapsedSubscription: true,
  }),
  getSubscriptionAccessHandler
);
router.patch(
  '/',
  requireTenant({ allowedRoles: [RestaurantRole.OWNER], requireActiveRestaurant: true }),
  validateRequest({ body: updateRestaurantProfileSchema }),
  updateProfileHandler
);

router.get(
  '/branches',
  requireTenant({ allowedRoles: [RestaurantRole.OWNER, RestaurantRole.KITCHEN] }),
  listBranchesHandler
);
router.post(
  '/branches',
  requireTenant({ allowedRoles: [RestaurantRole.OWNER], requireActiveRestaurant: true }),
  validateRequest({ body: createBranchSchema }),
  createBranchHandler
);
router.patch(
  '/branches/:branchId',
  requireTenant({ allowedRoles: [RestaurantRole.OWNER], requireActiveRestaurant: true }),
  validateRequest({ params: branchParams, body: updateBranchSchema }),
  updateBranchHandler
);

router.get(
  '/staff',
  requireTenant({ allowedRoles: [RestaurantRole.OWNER] }),
  listStaffHandler
);
router.post(
  '/staff',
  requireTenant({ allowedRoles: [RestaurantRole.OWNER], requireActiveRestaurant: true }),
  validateRequest({ body: createStaffMemberSchema }),
  createStaffHandler
);
router.patch(
  '/staff/:membershipId',
  requireTenant({ allowedRoles: [RestaurantRole.OWNER], requireActiveRestaurant: true }),
  validateRequest({ params: staffParams, body: updateStaffMemberSchema }),
  updateStaffHandler
);

export default router;
