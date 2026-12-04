import { Router } from 'express';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { requireAuth } from '../../middlewares/auth.js';
import {
  changePasswordSchema,
  confirmPasswordResetSchema,
  loginSchema,
  logoutSchema,
  refreshSchema,
  requestPasswordResetSchema,
} from './auth.schema.js';
import {
  changePasswordHandler,
  confirmPasswordResetHandler,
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

export default router;
