import { Router } from 'express';
import { guestSessionService } from './guestSession.service.js';
import { tenantFromOrigin } from '../../utils/tenantHostname.js';
import { NotFoundError } from '../../utils/errors.js';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { requireGuestSession } from '../../middlewares/guestAuth.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import {
  addCartItemSchema,
  createGuestSessionSchema,
  placeOrderSchema,
  sendGuestOtpSchema,
  updateCartItemSchema,
  verifyGuestOtpSchema,
} from './guest.schema.js';
import {
  addCartItemHandler,
  clearCartHandler,
  createGuestSessionHandler,
  getCartHandler,
  getGuestMenuHandler,
  getGuestOrderHandler,
  getGuestPaymentMethodsHandler,
  getPublicDemoQrsHandler,
  listGuestOrdersHandler,
  placeOrderHandler,
  removeCartItemHandler,
  sendGuestOtpHandler,
  updateCartItemHandler,
  verifyGuestOtpHandler,
} from './guest.controller.js';

const router = Router();
const cartItemParams = z.object({ cartItemId: z.string().uuid() });
const orderParams = z.object({ orderId: z.string().uuid() });

const guestActionLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      message: 'Too many requests from this device, please wait a moment.',
      statusCode: 429,
    },
  },
});

const guestSessionLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 240,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.guestSession?.id || req.ip || 'anonymous',
  message: {
    success: false,
    error: {
      message: 'Too many requests in this dining session, please wait a moment.',
      statusCode: 429,
    },
  },
});

const guestOtpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      message: 'Too many OTP verification attempts from this device, please wait.',
      statusCode: 429,
    },
  },
});

router.get('/public-menu/:slug', guestActionLimiter, async (req, res, next) => {
  try {
    if (tenantFromOrigin(req.get('origin') || '') !== req.params.slug) throw new NotFoundError('Restaurant unavailable');
    const branch = typeof req.query.branch === 'string' ? req.query.branch : undefined;
    res.set('Cache-Control', 'no-store').json({ success: true, data: await guestSessionService.getPublicMenu(req.params.slug, branch) });
  } catch (error) { next(error); }
});

// Public demo & live table QR metadata (signed QR URLs + LAN host for phone scanning)
router.get('/demo-qr', guestActionLimiter, getPublicDemoQrsHandler);

// QR validation & guest session creation (public, rate-limited)
router.post(
  '/sessions',
  guestActionLimiter,
  validateRequest({ body: createGuestSessionSchema }),
  createGuestSessionHandler
);

// Guest mobile OTP send/verify before checkout
router.post(
  '/otp/send',
  guestOtpLimiter,
  requireGuestSession({ enforceOperational: true }),
  validateRequest({ body: sendGuestOtpSchema }),
  sendGuestOtpHandler
);
router.post(
  '/otp/verify',
  guestOtpLimiter,
  requireGuestSession({ enforceOperational: true }),
  validateRequest({ body: verifyGuestOtpSchema }),
  verifyGuestOtpHandler
);

// Menu browsing & payment methods (requires active guest session + operational restaurant/subscription)
router.get(
  '/menu',
  requireGuestSession({ enforceOperational: true }),
  guestSessionLimiter,
  getGuestMenuHandler
);
router.get(
  '/payment-methods',
  requireGuestSession({ enforceOperational: true }),
  guestSessionLimiter,
  getGuestPaymentMethodsHandler
);

// Server-side cart management
router.get(
  '/cart',
  requireGuestSession({ enforceOperational: true }),
  guestSessionLimiter,
  getCartHandler
);
router.post(
  '/cart/items',
  requireGuestSession({ enforceOperational: true }),
  guestSessionLimiter,
  validateRequest({ body: addCartItemSchema }),
  addCartItemHandler
);
router.patch(
  '/cart/items/:cartItemId',
  requireGuestSession({ enforceOperational: true }),
  guestSessionLimiter,
  validateRequest({ params: cartItemParams, body: updateCartItemSchema }),
  updateCartItemHandler
);
router.delete(
  '/cart/items/:cartItemId',
  requireGuestSession({ enforceOperational: true }),
  guestSessionLimiter,
  validateRequest({ params: cartItemParams }),
  removeCartItemHandler
);
router.delete(
  '/cart',
  requireGuestSession({ enforceOperational: true }),
  guestSessionLimiter,
  clearCartHandler
);

// Checkout & Order tracking
router.post(
  '/orders',
  guestActionLimiter,
  requireGuestSession({ enforceOperational: true }),
  guestSessionLimiter,
  validateRequest({ body: placeOrderSchema }),
  placeOrderHandler
);
router.get(
  '/orders',
  requireGuestSession({ enforceOperational: false }),
  guestSessionLimiter,
  listGuestOrdersHandler
);
router.get(
  '/orders/:orderId',
  requireGuestSession({ enforceOperational: false }),
  guestSessionLimiter,
  validateRequest({ params: orderParams }),
  getGuestOrderHandler
);

export default router;
