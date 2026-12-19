import pino from 'pino';
import { env } from '../config/env.js';

export const logger = pino({
  level: env.NODE_ENV === 'test' ? 'silent' : env.NODE_ENV === 'development' ? 'debug' : 'info',
  redact: {
    paths: [
      'password',
      'passwordHash',
      'token',
      'guestToken',
      'accessToken',
      'refreshToken',
      'secret',
      'authorization',
      'x-guest-token',
      'x-razorpay-signature',
      'cookie',
      'razorpaySignature',
      'razorpayKeySecret',
      'razorpayWebhookSecret',
      'databaseUrl',
      'DATABASE_URL',
      'JWT_ACCESS_SECRET',
      'JWT_REFRESH_SECRET',
      'QR_TOKEN_PEPPER',
      'GUEST_TOKEN_SECRET',
      'RAZORPAY_KEY_SECRET',
      'RAZORPAY_WEBHOOK_SECRET',
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["x-guest-token"]',
      'req.headers["x-razorpay-signature"]',
      '*.password',
      '*.passwordHash',
      '*.secret',
      '*.token',
      '*.accessToken',
      '*.refreshToken',
      '*.guestToken',
      '*.razorpaySignature',
    ],
    censor: '[REDACTED]',
  },
  transport:
    env.NODE_ENV === 'development'
      ? {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'SYS:yyyy-mm-dd HH:MM:ss',
            ignore: 'pid,hostname',
          },
        }
      : undefined,
});

export default logger;
