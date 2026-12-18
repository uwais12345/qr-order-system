import express, { Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { env } from './config/env.js';
import { prisma } from './config/prisma.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { requestLogger } from './middlewares/requestLogger.js';
import { openApiSpec } from './docs/openapi.js';
import { NotFoundError } from './utils/errors.js';
import { isAllowedCorsOrigin } from './utils/networkOrigin.js';
import authRoutes from './modules/auth/auth.routes.js';
import superAdminRoutes from './modules/super-admin/superAdmin.routes.js';
import restaurantRoutes from './modules/restaurant/restaurant.routes.js';
import tableRoutes from './modules/table/table.routes.js';
import menuRoutes from './modules/menu/menu.routes.js';
import orderRoutes from './modules/order/order.routes.js';
import guestRoutes from './modules/guest/guest.routes.js';
import mediaRoutes from './modules/media/media.routes.js';
import {
  guestPaymentRouter,
  restaurantPaymentRouter,
  webhookPaymentRouter,
} from './modules/payment/payment.routes.js';
import {
  adminBillingRouter,
  billingWebhookRouter,
  restaurantBillingRouter,
} from './modules/billing/billing.routes.js';
import { adminDemoRequestRouter, publicRouter } from './modules/demo/demo.routes.js';
import { enquiryRouter } from './modules/enquiries/enquiry.routes.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  // 1. Security, HTTPS Enforcement & Strict CORS Allowlist
  app.use(
    helmet({
      hsts:
        env.NODE_ENV === 'production'
          ? { maxAge: 31536000, includeSubDomains: true }
          : false,
    })
  );

  if (env.IS_HTTPS_ENFORCED) {
    const healthPaths = new Set(['/health', `${env.API_PREFIX}/health`, `${env.API_PREFIX}/ready`]);
    app.use((req, res, next) => {
      if (healthPaths.has(req.path)) {
        next();
        return;
      }
      const forwardedProto = req.headers['x-forwarded-proto'];
      const proto = Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto;
      if (req.secure || proto === 'https') {
        next();
        return;
      }
      res.status(403).json({
        success: false,
        error: {
          message: 'HTTPS is required in production',
          statusCode: 403,
        },
      });
    });
  }

  app.use(
    cors({
      origin(requestOrigin, callback) {
        if (isAllowedCorsOrigin(requestOrigin, env.ALLOWED_ORIGINS, env.NODE_ENV)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'x-guest-token'],
    })
  );

  // 2. Payment Webhooks (must receive exact raw Buffer body BEFORE express.json)
  app.use(`${env.API_PREFIX}/webhooks`, webhookPaymentRouter);
  app.use(`${env.API_PREFIX}/billing/webhooks`, billingWebhookRouter);

  // 3. Body Parser & Request Correlation Logger
  app.use(`${env.API_PREFIX}/public/enquiries`, express.json({ limit: '8kb' }));
  app.use(express.json({ limit: '1mb' }));
  app.use(requestLogger);

  // 4. Rate limiting for general authentication endpoints (login & password-reset use stricter limiter in auth.routes.ts)
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100, // limit each IP to 100 general auth requests per windowMs
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.path === '/login' || req.path.startsWith('/password-reset'),
    message: {
      success: false,
      error: {
        message: 'Too many authentication requests from this IP, please try again after 15 minutes',
        statusCode: 429,
      },
    },
  });

  // 5. Base Probes, Health Check & OpenAPI Contract
  const healthProbeHandler = async (_req: Request, res: Response) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({
        status: 'UP',
        database: 'CONNECTED',
        environment: env.NODE_ENV,
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
      });
    } catch {
      res.status(503).json({
        status: 'DOWN',
        database: 'DISCONNECTED',
        error: 'Database service unavailable',
      });
    }
  };

  app.get('/health', healthProbeHandler);
  app.get(`${env.API_PREFIX}/health`, healthProbeHandler);
  app.get(`${env.API_PREFIX}/ready`, healthProbeHandler);
  app.get(`${env.API_PREFIX}/openapi.json`, (_req, res) => {
    res.json(openApiSpec);
  });

  // 6. Mount API Routes
  app.use(`${env.API_PREFIX}/auth`, authLimiter, authRoutes);
  app.use(`${env.API_PREFIX}/public/enquiries`, enquiryRouter);
  app.use(`${env.API_PREFIX}/public`, publicRouter);
  app.use(`${env.API_PREFIX}/super-admin/demo-requests`, adminDemoRequestRouter);
  app.use(`${env.API_PREFIX}/super-admin`, superAdminRoutes);
  app.use(`${env.API_PREFIX}/billing/admin`, adminBillingRouter);
  app.use(`${env.API_PREFIX}/restaurants/:restaurantId/billing`, restaurantBillingRouter);
  app.use(`${env.API_PREFIX}/restaurants/:restaurantId/tables`, tableRoutes);
  app.use(`${env.API_PREFIX}/restaurants/:restaurantId/menu`, menuRoutes);
  app.use(`${env.API_PREFIX}/restaurants/:restaurantId/orders`, orderRoutes);
  app.use(`${env.API_PREFIX}/restaurants/:restaurantId/payments`, restaurantPaymentRouter);
  app.use(`${env.API_PREFIX}/restaurants/:restaurantId/media`, mediaRoutes);
  app.use(`${env.API_PREFIX}/restaurants/:restaurantId`, restaurantRoutes);
  app.use(`${env.API_PREFIX}/guest/payments`, guestPaymentRouter);
  app.use(`${env.API_PREFIX}/guest`, guestRoutes);

  // 6. Catch-all for unmatched routes
  app.use((req, _res, next) => {
    next(new NotFoundError(`Route not found: ${req.method} ${req.originalUrl}`));
  });

  // 7. Centralized Error Handler
  app.use(errorHandler);

  return app;
}

export default createApp;
