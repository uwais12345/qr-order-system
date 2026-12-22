import express, { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { RestaurantRole } from '@prisma/client';
import { z } from 'zod';
import { requireAuth } from '../../middlewares/auth.js';
import { requireGuestSession } from '../../middlewares/guestAuth.js';
import { requireTenant } from '../../middlewares/tenantGuard.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import {
  connectRouteAccountSchema,
  createGatewayOrderSchema,
  guestPaymentParamsSchema,
  paymentSummaryQuerySchema,
  paymentTransactionsQuerySchema,
  recordGuestPaymentFailureSchema,
  settleCombinedOfflinePaymentSchema,
  settleOfflinePaymentSchema,
  updateRestaurantPaymentSettingsSchema,
  verifyGatewayPaymentSchema,
} from './payment.schema.js';
import {
  connectRouteAccountHandler,
  createGatewayOrderHandler,
  disconnectRouteAccountHandler,
  getGuestPaymentStatusHandler,
  getPaymentSummaryHandler,
  getRestaurantPaymentSettingsHandler,
  listRestaurantTransactionsHandler,
  razorpayWebhookHandler,
  recordGuestPaymentFailureHandler,
  settleCombinedOfflinePaymentHandler,
  settleOfflinePaymentHandler,
  syncOnboardingStatusHandler,
  updateRestaurantPaymentSettingsHandler,
  verifyGatewayPaymentHandler,
} from './payment.controller.js';

const paymentLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      message: 'Too many payment attempts, please try again shortly.',
      statusCode: 429,
    },
  },
});

const onboardingLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      message: 'Too many onboarding requests, please wait before retrying.',
      statusCode: 429,
    },
  },
});

export const guestPaymentRouter = Router();
guestPaymentRouter.post(
  '/create-order',
  paymentLimiter,
  requireGuestSession({ enforceOperational: true }),
  validateRequest({ body: createGatewayOrderSchema }),
  createGatewayOrderHandler
);
guestPaymentRouter.post(
  '/verify',
  paymentLimiter,
  requireGuestSession({ enforceOperational: false }),
  validateRequest({ body: verifyGatewayPaymentSchema }),
  verifyGatewayPaymentHandler
);
guestPaymentRouter.get(
  '/:paymentId/status',
  paymentLimiter,
  requireGuestSession({ enforceOperational: false }),
  validateRequest({ params: guestPaymentParamsSchema }),
  getGuestPaymentStatusHandler
);
guestPaymentRouter.post(
  '/:paymentId/failure',
  paymentLimiter,
  requireGuestSession({ enforceOperational: false }),
  validateRequest({
    params: guestPaymentParamsSchema,
    body: recordGuestPaymentFailureSchema,
  }),
  recordGuestPaymentFailureHandler
);

export const webhookPaymentRouter = Router();
webhookPaymentRouter.post(
  '/razorpay',
  express.raw({ type: 'application/json' }),
  razorpayWebhookHandler
);

const orderPaymentParams = z.object({
  restaurantId: z.string().min(1),
  orderId: z.string().uuid(),
});

export const restaurantPaymentRouter = Router({ mergeParams: true });
restaurantPaymentRouter.use(requireAuth);
restaurantPaymentRouter.use(['/connect', '/sync', '/disconnect'],
  requireTenant({ allowedRoles: [RestaurantRole.OWNER], requireActiveRestaurant: true }),
  (_req, res) => {
    res.status(410).json({ success: false, error: { message: 'Online payment gateways are not supported.', statusCode: 410 } });
  }
);

// Restaurant Payment Settings & Linked Account Onboarding (OWNER only; KITCHEN blocked)
restaurantPaymentRouter.get(
  '/settings',
  requireTenant({ allowedRoles: [RestaurantRole.OWNER] }),
  getRestaurantPaymentSettingsHandler
);
restaurantPaymentRouter.patch(
  '/settings',
  requireTenant({ allowedRoles: [RestaurantRole.OWNER], requireActiveRestaurant: true }),
  validateRequest({ body: updateRestaurantPaymentSettingsSchema }),
  updateRestaurantPaymentSettingsHandler
);
restaurantPaymentRouter.post(
  '/connect',
  onboardingLimiter,
  requireTenant({ allowedRoles: [RestaurantRole.OWNER], requireActiveRestaurant: true }),
  validateRequest({ body: connectRouteAccountSchema }),
  connectRouteAccountHandler
);
restaurantPaymentRouter.post(
  '/sync',
  onboardingLimiter,
  requireTenant({ allowedRoles: [RestaurantRole.OWNER], requireActiveRestaurant: true }),
  syncOnboardingStatusHandler
);
restaurantPaymentRouter.post(
  '/disconnect',
  onboardingLimiter,
  requireTenant({ allowedRoles: [RestaurantRole.OWNER], requireActiveRestaurant: true }),
  disconnectRouteAccountHandler
);
restaurantPaymentRouter.get(
  '/transactions',
  requireTenant({ allowedRoles: [RestaurantRole.OWNER] }),
  validateRequest({ query: paymentTransactionsQuerySchema }),
  listRestaurantTransactionsHandler
);

restaurantPaymentRouter.get(
  '/summary',
  requireTenant({ allowedRoles: [RestaurantRole.OWNER] }),
  validateRequest({ query: paymentSummaryQuerySchema }),
  getPaymentSummaryHandler
);
restaurantPaymentRouter.post(
  '/orders/:orderId/settle-offline',
  requireTenant({ allowedRoles: [RestaurantRole.OWNER], requireActiveRestaurant: true }),
  validateRequest({ params: orderPaymentParams, body: settleOfflinePaymentSchema }),
  settleOfflinePaymentHandler
);
restaurantPaymentRouter.post(
  '/settle-combined-offline',
  requireTenant({ allowedRoles: [RestaurantRole.OWNER], requireActiveRestaurant: true }),
  validateRequest({ body: settleCombinedOfflinePaymentSchema }),
  settleCombinedOfflinePaymentHandler
);
