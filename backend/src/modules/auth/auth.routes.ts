import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { requireAuth } from '../../middlewares/auth.js';
import {
  acceptInviteSchema,
  changePasswordSchema,
  confirmPasswordResetSchema,
  inviteParamsSchema,
  loginSchema,
  logoutSchema,
  refreshSchema,
  requestPasswordResetSchema,
} from './auth.schema.js';
import {
  acceptInviteHandler,
  changePasswordHandler,
  confirmPasswordResetHandler,
  getInviteDetailsHandler,
  loginHandler,
  logoutHandler,
  meHandler,
  refreshHandler,
  requestPasswordResetHandler,
} from './auth.controller.js';

const router = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20, // strict brute-force protection for login & password-reset endpoints
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      message: 'Too many login attempts from this IP, please try again after 15 minutes',
      statusCode: 429,
    },
  },
});

router.post('/login', loginLimiter, validateRequest({ body: loginSchema }), loginHandler);
router.post('/refresh', validateRequest({ body: refreshSchema }), refreshHandler);
router.get('/me', requireAuth, meHandler);
router.post('/logout', requireAuth, validateRequest({ body: logoutSchema }), logoutHandler);
router.post(
  '/password-reset/request',
  loginLimiter,
  validateRequest({ body: requestPasswordResetSchema }),
  requestPasswordResetHandler
);
router.post(
  '/password-reset/confirm',
  loginLimiter,
  validateRequest({ body: confirmPasswordResetSchema }),
  confirmPasswordResetHandler
);
router.post(
  '/change-password',
  requireAuth,
  validateRequest({ body: changePasswordSchema }),
  changePasswordHandler
);
router.get(
  '/invite/:inviteToken',
  loginLimiter,
  validateRequest({ params: inviteParamsSchema }),
  getInviteDetailsHandler
);
router.post(
  '/accept-invite',
  loginLimiter,
  validateRequest({ body: acceptInviteSchema }),
  acceptInviteHandler
);

export default router;
