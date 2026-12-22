import { Router } from 'express';
import { PlatformRole } from '@prisma/client';
import { z } from 'zod';
import { requireAuth } from '../../middlewares/auth.js';
import { requirePlatformRole } from '../../middlewares/roleGuard.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import {
  assignSubscriptionSchema,
  auditLogsQuerySchema,
  createPlanSchema,
  createRestaurantSchema,
  listRestaurantsQuerySchema,
  planIdentifierSchema,
  restaurantIdentifierSchema,
  sendOnboardingEmailOtpSchema,
  signSuperAdminMediaUploadSchema,
  updatePlanSchema,
  updatePlatformSettingsSchema,
  updateRestaurantSchema,
  verifyOnboardingEmailOtpSchema,
} from './superAdmin.schema.js';
import {
  assignSubscriptionHandler,
  createPlanHandler,
  createRestaurantHandler,
  deletePlanHandler,
  getDashboardHandler,
  getPlatformSettingsHandler,
  getRestaurantHandler,
  getSuperAdminRestaurantPaymentStatusHandler,
  listAuditLogsHandler,
  listPlansHandler,
  listRestaurantsHandler,
  listSuperAdminPaymentStatusHandler,
  sendOnboardingEmailOtpHandler,
  signSuperAdminMediaUploadHandler,
  updatePlanHandler,
  updatePlatformSettingsHandler,
  updateRestaurantHandler,
  updateSuperAdminPaymentAccessHandler,
  verifyOnboardingEmailOtpHandler,
} from './superAdmin.controller.js';
import {
  superAdminPaymentAccessSchema,
  superAdminPaymentStatusQuerySchema,
} from '../payment/payment.schema.js';

const router = Router();
const restaurantParams = z.object({ restaurantId: restaurantIdentifierSchema });
const planParams = z.object({ planId: planIdentifierSchema });

router.use(requireAuth, requirePlatformRole(PlatformRole.SUPER_ADMIN));

router.get('/dashboard', getDashboardHandler);

router.get(
  '/restaurants/payment-status',
  validateRequest({ query: superAdminPaymentStatusQuerySchema }),
  listSuperAdminPaymentStatusHandler
);
router.get(
  '/restaurants',
  validateRequest({ query: listRestaurantsQuerySchema }),
  listRestaurantsHandler
);
router.post(
  '/restaurants',
  validateRequest({ body: createRestaurantSchema }),
  createRestaurantHandler
);
router.get(
  '/restaurants/:restaurantId/payment-status',
  validateRequest({ params: restaurantParams }),
  getSuperAdminRestaurantPaymentStatusHandler
);
router.patch(
  '/restaurants/:restaurantId/payment-access',
  validateRequest({ params: restaurantParams, body: superAdminPaymentAccessSchema }),
  updateSuperAdminPaymentAccessHandler
);
router.get(
  '/restaurants/:restaurantId',
  validateRequest({ params: restaurantParams }),
  getRestaurantHandler
);
router.patch(
  '/restaurants/:restaurantId',
  validateRequest({ params: restaurantParams, body: updateRestaurantSchema }),
  updateRestaurantHandler
);
router.post(
  '/restaurants/:restaurantId/subscriptions',
  validateRequest({ params: restaurantParams, body: assignSubscriptionSchema }),
  assignSubscriptionHandler
);

router.get('/plans', listPlansHandler);
router.post('/plans', validateRequest({ body: createPlanSchema }), createPlanHandler);
router.patch(
  '/plans/:planId',
  validateRequest({ params: planParams, body: updatePlanSchema }),
  updatePlanHandler
);
router.delete(
  '/plans/:planId',
  validateRequest({ params: planParams }),
  deletePlanHandler
);

router.post(
  '/otp/email/send',
  validateRequest({ body: sendOnboardingEmailOtpSchema }),
  sendOnboardingEmailOtpHandler
);
router.post(
  '/otp/email/verify',
  validateRequest({ body: verifyOnboardingEmailOtpSchema }),
  verifyOnboardingEmailOtpHandler
);

router.get(
  '/audit-logs',
  validateRequest({ query: auditLogsQuerySchema }),
  listAuditLogsHandler
);

router.post(
  '/media/sign-upload',
  validateRequest({ body: signSuperAdminMediaUploadSchema }),
  signSuperAdminMediaUploadHandler
);

router.get('/settings', getPlatformSettingsHandler);
router.patch(
  '/settings',
  validateRequest({ body: updatePlatformSettingsSchema }),
  updatePlatformSettingsHandler
);

export default router;
