import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { RestaurantRole } from '@prisma/client';
import { requireAuth } from '../../middlewares/auth.js';
import { requireTenant } from '../../middlewares/tenantGuard.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { signMediaUploadHandler } from './media.controller.js';
import { signMediaUploadSchema } from './media.schema.js';

const router = Router({ mergeParams: true });

const mediaUploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      message: 'Too many media upload signature requests. Please try again shortly.',
      statusCode: 429,
    },
  },
});

router.use(requireAuth);

router.post(
  '/sign-upload',
  mediaUploadLimiter,
  requireTenant({ allowedRoles: [RestaurantRole.OWNER], requireActiveRestaurant: true }),
  validateRequest({ body: signMediaUploadSchema }),
  signMediaUploadHandler
);

export default router;
