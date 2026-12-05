import { Router } from 'express';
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

router.post('/login', validateRequest({ body: loginSchema }), loginHandler);
router.post('/refresh', validateRequest({ body: refreshSchema }), refreshHandler);
router.get('/me', requireAuth, meHandler);
router.post('/logout', requireAuth, validateRequest({ body: logoutSchema }), logoutHandler);
router.post(
  '/password-reset/request',
  validateRequest({ body: requestPasswordResetSchema }),
  requestPasswordResetHandler
);
router.post(
  '/password-reset/confirm',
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
  validateRequest({ params: inviteParamsSchema }),
  getInviteDetailsHandler
);
router.post(
  '/accept-invite',
  validateRequest({ body: acceptInviteSchema }),
  acceptInviteHandler
);

export default router;
