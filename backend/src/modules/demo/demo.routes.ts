import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { PlatformRole } from '@prisma/client';
import { requireAuth } from '../../middlewares/auth.js';
import { requirePlatformRole } from '../../middlewares/roleGuard.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import {
  approveDemoRequestSchema,
  createDemoRequestSchema,
  demoRequestIdParamsSchema,
  listDemoRequestsQuerySchema,
  rejectDemoRequestSchema,
  updateDemoRequestNotesSchema,
} from './demo.schema.js';
import {
  approveDemoRequestHandler,
  createDemoRequestHandler,
  getDemoRequestHandler,
  listDemoRequestsHandler,
  listPublicPlansHandler,
  rejectDemoRequestHandler,
  resendActivationHandler,
  updateDemoRequestNotesHandler,
} from './demo.controller.js';

/**
 * Public marketing API (/api/v1/public/*) — no authentication.
 */
export const publicRouter = Router();

const demoSubmitLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5, // per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      message: 'Too many demo requests from this network. Please try again later or contact us directly.',
      statusCode: 429,
    },
  },
});

const publicReadLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      message: 'Too many requests right now. Please wait a moment and try again.',
      statusCode: 429,
    },
  },
});

publicRouter.get('/plans', publicReadLimiter, listPublicPlansHandler);
publicRouter.post(
  '/demo-requests',
  demoSubmitLimiter,
  validateRequest({ body: createDemoRequestSchema }),
  createDemoRequestHandler
);

/**
 * Super Admin demo management (/api/v1/super-admin/demo-requests/*).
 */
export const adminDemoRequestRouter = Router();
adminDemoRequestRouter.use(requireAuth, requirePlatformRole(PlatformRole.SUPER_ADMIN));

adminDemoRequestRouter.get('/', validateRequest({ query: listDemoRequestsQuerySchema }), listDemoRequestsHandler);
adminDemoRequestRouter.get(
  '/:demoRequestId',
  validateRequest({ params: demoRequestIdParamsSchema }),
  getDemoRequestHandler
);
adminDemoRequestRouter.patch(
  '/:demoRequestId/notes',
  validateRequest({ params: demoRequestIdParamsSchema, body: updateDemoRequestNotesSchema }),
  updateDemoRequestNotesHandler
);
adminDemoRequestRouter.post(
  '/:demoRequestId/approve',
  validateRequest({ params: demoRequestIdParamsSchema, body: approveDemoRequestSchema }),
  approveDemoRequestHandler
);
adminDemoRequestRouter.post(
  '/:demoRequestId/reject',
  validateRequest({ params: demoRequestIdParamsSchema, body: rejectDemoRequestSchema }),
  rejectDemoRequestHandler
);
adminDemoRequestRouter.post(
  '/:demoRequestId/resend-activation',
  validateRequest({ params: demoRequestIdParamsSchema }),
  resendActivationHandler
);
