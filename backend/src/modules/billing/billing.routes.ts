import express, { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { PlatformRole, RestaurantRole } from '@prisma/client';
import { z } from 'zod';
import { requireAuth } from '../../middlewares/auth.js';
import { requirePlatformRole } from '../../middlewares/roleGuard.js';
import { requireTenant } from '../../middlewares/tenantGuard.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import {
  assignSubscriptionSchema,
  createPlanSchema,
  planIdentifierSchema,
  updatePlanSchema,
} from '../super-admin/superAdmin.schema.js';
import {
  assignSubscriptionHandler,
  createPlanHandler,
  deletePlanHandler,
  updatePlanHandler,
} from '../super-admin/superAdmin.controller.js';
import {
  billingOverviewQuerySchema,
  cancelRestaurantSubscriptionSchema,
  createSubscriptionCheckoutSchema,
  invoiceNumberSchema,
  recordManualPaymentSchema,
  recordSubscriptionFailureSchema,
  restaurantIdentifierSchema,
  subscriptionIdentifierParamsSchema,
  suspendReactivateSubscriptionSchema,
  updateGatewayConfigSchema,
  verifySubscriptionCheckoutSchema,
  verifySubscriptionMandateSchema,
} from './billing.schema.js';
import {
  billingRazorpayWebhookHandler,
  cancelOrResumeTenantSubscriptionHandler,
  createTenantRecurringSubscriptionHandler,
  createTenantSubscriptionOrderHandler,
  getAdminBillingOverviewHandler,
  getAdminGatewayConfigHandler,
  getAdminInvoiceHandler,
  getTenantBillingSummaryHandler,
  getTenantInvoiceHandler,
  getTenantSubscriptionStatusHandler,
  recordManualPaymentHandler,
  recordTenantSubscriptionFailureHandler,
  suspendOrReactivateSubscriptionHandler,
  updateAdminGatewayConfigHandler,
  verifyAdminGatewayHandler,
  verifyTenantSubscriptionMandateHandler,
  verifyTenantSubscriptionPaymentHandler,
} from './billing.controller.js';

const billingCheckoutLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      message: 'Too many subscription payment requests. Please wait a moment and retry.',
      statusCode: 429,
    },
  },
});

const restaurantParams = z.object({ restaurantId: restaurantIdentifierSchema });
const planParams = z.object({ planId: planIdentifierSchema });
const invoiceParams = z.object({ invoiceNumber: invoiceNumberSchema });
const tenantInvoiceParams = z.object({
  restaurantId: z.string().min(1),
  invoiceNumber: invoiceNumberSchema,
});

/**
 * Super Admin Role Routes (/api/v1/billing/admin/*)
 * Payment Receiver + Gateway Owner + Full Subscription Management.
 */
export const adminBillingRouter = Router();
adminBillingRouter.use(requireAuth, requirePlatformRole(PlatformRole.SUPER_ADMIN));

adminBillingRouter.get(
  '/overview',
  validateRequest({ query: billingOverviewQuerySchema }),
  getAdminBillingOverviewHandler
);
// Online gateway configuration is outside the supported offline billing scope.
adminBillingRouter.use('/gateway', (_req, res) => {
  res.status(410).json({ success: false, error: { message: 'Online payment gateways are not supported.', statusCode: 410 } });
});
adminBillingRouter.post(
  '/payments/record',
  validateRequest({ body: recordManualPaymentSchema }),
  recordManualPaymentHandler
);
adminBillingRouter.post(
  '/plans',
  validateRequest({ body: createPlanSchema }),
  createPlanHandler
);
adminBillingRouter.patch(
  '/plans/:planId',
  validateRequest({ params: planParams, body: updatePlanSchema }),
  updatePlanHandler
);
adminBillingRouter.delete(
  '/plans/:planId',
  validateRequest({ params: planParams }),
  deletePlanHandler
);
adminBillingRouter.post(
  '/restaurants/:restaurantId/subscription',
  validateRequest({ params: restaurantParams, body: assignSubscriptionSchema }),
  assignSubscriptionHandler
);
adminBillingRouter.post(
  '/restaurants/:restaurantId/subscription/lifecycle',
  validateRequest({ params: restaurantParams, body: suspendReactivateSubscriptionSchema }),
  suspendOrReactivateSubscriptionHandler
);
adminBillingRouter.get(
  '/invoices/:invoiceNumber',
  validateRequest({ params: invoiceParams }),
  getAdminInvoiceHandler
);

/**
 * Restaurant Admin Role Routes (/api/v1/restaurants/:restaurantId/billing/*)
 * Payment Sender + Own Subscription & Billing Details Only (OWNER only; KITCHEN blocked).
 */
export const restaurantBillingRouter = Router({ mergeParams: true });
restaurantBillingRouter.use(requireAuth);
restaurantBillingRouter.use(['/create-order', '/verify', '/payment-failed', '/subscriptions/create', '/subscriptions/verify'],
  requireTenant({ allowedRoles: [RestaurantRole.OWNER], allowLapsedSubscription: true }),
  (_req, res) => {
    res.status(410).json({ success: false, error: { message: 'Online payments are not supported. Contact support for manual billing.', statusCode: 410 } });
  }
);

restaurantBillingRouter.get(
  '/',
  requireTenant({ allowedRoles: [RestaurantRole.OWNER], allowLapsedSubscription: true }),
  getTenantBillingSummaryHandler
);
restaurantBillingRouter.post(
  '/create-order',
  billingCheckoutLimiter,
  requireTenant({ allowedRoles: [RestaurantRole.OWNER], allowLapsedSubscription: true }),
  validateRequest({ body: createSubscriptionCheckoutSchema }),
  createTenantSubscriptionOrderHandler
);
restaurantBillingRouter.post(
  '/verify',
  billingCheckoutLimiter,
  requireTenant({ allowedRoles: [RestaurantRole.OWNER], allowLapsedSubscription: true }),
  validateRequest({ body: verifySubscriptionCheckoutSchema }),
  verifyTenantSubscriptionPaymentHandler
);
restaurantBillingRouter.post(
  '/payment-failed',
  requireTenant({ allowedRoles: [RestaurantRole.OWNER], allowLapsedSubscription: true }),
  validateRequest({ body: recordSubscriptionFailureSchema }),
  recordTenantSubscriptionFailureHandler
);
restaurantBillingRouter.post(
  '/cancel',
  requireTenant({ allowedRoles: [RestaurantRole.OWNER], allowLapsedSubscription: true }),
  validateRequest({ body: cancelRestaurantSubscriptionSchema }),
  cancelOrResumeTenantSubscriptionHandler
);
restaurantBillingRouter.get(
  '/invoices/:invoiceNumber',
  requireTenant({ allowedRoles: [RestaurantRole.OWNER], allowLapsedSubscription: true }),
  validateRequest({ params: tenantInvoiceParams }),
  getTenantInvoiceHandler
);
restaurantBillingRouter.post(
  '/subscriptions/create',
  billingCheckoutLimiter,
  requireTenant({ allowedRoles: [RestaurantRole.OWNER], allowLapsedSubscription: true }),
  validateRequest({ body: createSubscriptionCheckoutSchema }),
  createTenantRecurringSubscriptionHandler
);
restaurantBillingRouter.post(
  '/subscriptions/verify',
  billingCheckoutLimiter,
  requireTenant({ allowedRoles: [RestaurantRole.OWNER], allowLapsedSubscription: true }),
  validateRequest({ body: verifySubscriptionMandateSchema }),
  verifyTenantSubscriptionMandateHandler
);
restaurantBillingRouter.get(
  '/subscriptions/:subscriptionId/status',
  requireTenant({ allowedRoles: [RestaurantRole.OWNER], allowLapsedSubscription: true }),
  validateRequest({ params: subscriptionIdentifierParamsSchema }),
  getTenantSubscriptionStatusHandler
);

/**
 * Razorpay Subscription Webhook Route (/api/v1/billing/webhooks/razorpay)
 * Uses raw JSON Buffer before express.json() so HMAC signature verifies byte-for-byte.
 */
export const billingWebhookRouter = Router();
billingWebhookRouter.post(
  '/razorpay',
  express.raw({ type: 'application/json' }),
  billingRazorpayWebhookHandler
);
