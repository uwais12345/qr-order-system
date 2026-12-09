import { describe, it, expect, vi, afterEach } from 'vitest';
import request from 'supertest';
import {
  assertSingleNodeRuntime,
  parseAndValidateEnv,
  parseAllowedOrigins,
} from '../../src/config/env.js';

vi.mock('../../src/config/prisma.js', () => ({
  prisma: {
    $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
    user: { findUnique: vi.fn() },
  },
}));

const buildFixture = (...parts: string[]) => parts.join('');

const VALID_PROD_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: 'production',
  PORT: '5000',
  API_PREFIX: '/api/v1',
  CLIENT_ORIGIN: 'https://app.serveqr.in,https://admin.serveqr.in',
  DATABASE_URL: buildFixture(
    'postgresql://',
    'serveqr_app',
    ':',
    'Str0ng',
    '!Prod_Db9876',
    '@db.internal.serveqr.in:5432/serveqr?sslmode=require'
  ),
  JWT_ACCESS_SECRET: buildFixture('A9x!mK2p', 'Q8zL4wR7', 'vB1nC6yT', '3uH5jD0sF'),
  JWT_REFRESH_SECRET: buildFixture('Z4q#rT8w', 'N2vK9mP5', 'xL1cB7yG', '3hJ6dS0fA'),
  QR_TOKEN_PEPPER: buildFixture('QrPep9!x', 'M2kL8vB4', 'nC7zR1wT', '6yH3'),
  GUEST_TOKEN_SECRET: buildFixture('GstSec4#', 'pQ9mW2vN', '7xK5cB8z', 'L1rT6'),
  RAZORPAY_KEY_ID: buildFixture('rzp_', 'live_', '9X4kM2pQ8zL7wR'),
  RAZORPAY_KEY_SECRET: buildFixture('RzpSec!', '9X4kM2pQ', '8zL7wR1nB6y'),
  RAZORPAY_WEBHOOK_SECRET: buildFixture('WhSec_', '3M8vK2pQ', '9zL4wR7xB1nC6y'),
};

describe('Production Secret Readiness & Single-Node Guard (Tasks 2 & 3)', () => {
  afterEach(() => {
    vi.resetModules();
    vi.doUnmock('../../src/config/env.js');
  });

  it('accepts strong non-placeholder production environment and parses comma-separated origins', () => {
    const parsed = parseAndValidateEnv(VALID_PROD_ENV);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.ALLOWED_ORIGINS).toEqual([
        'https://app.serveqr.in',
        'https://admin.serveqr.in',
      ]);
      expect(parsed.data.IS_HTTPS_ENFORCED).toBe(true);
    }
  });

  it('rejects placeholder Razorpay credentials, weak/identical JWT secrets, weak DB creds, and wildcard CORS without leaking secret values', () => {
    const leakySentinel = 'placeholder_secret_DO_NOT_LEAK_999';
    const badEnv: NodeJS.ProcessEnv = {
      ...VALID_PROD_ENV,
      CLIENT_ORIGIN: '*',
      DATABASE_URL: 'postgresql://postgres:postgres@db.example.com:5432/serveqr',
      JWT_ACCESS_SECRET: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      JWT_REFRESH_SECRET: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      RAZORPAY_KEY_ID: 'rzp_test_placeholder',
      RAZORPAY_KEY_SECRET: leakySentinel,
      RAZORPAY_WEBHOOK_SECRET: 'placeholder_webhook_secret',
    };

    const parsed = parseAndValidateEnv(badEnv);
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const serialized = JSON.stringify(parsed.error.issues);
      expect(serialized).not.toContain(leakySentinel);
      expect(serialized).not.toContain('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
      const paths = new Set(parsed.error.issues.map((i) => i.path.join('.')));
      expect(paths.has('CLIENT_ORIGIN')).toBe(true);
      expect(paths.has('DATABASE_URL')).toBe(true);
      expect(paths.has('JWT_ACCESS_SECRET')).toBe(true);
      expect(paths.has('JWT_REFRESH_SECRET')).toBe(true);
      expect(paths.has('RAZORPAY_KEY_ID')).toBe(true);
      expect(paths.has('RAZORPAY_KEY_SECRET')).toBe(true);
      expect(paths.has('RAZORPAY_WEBHOOK_SECRET')).toBe(true);
    }
  });

  it('rejects masked asterisk placeholder secrets', () => {
    const parsed = parseAndValidateEnv({
      ...VALID_PROD_ENV,
      RAZORPAY_KEY_SECRET: '***********************',
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const paths = new Set(parsed.error.issues.map((i) => i.path.join('.')));
      expect(paths.has('RAZORPAY_KEY_SECRET')).toBe(true);
    }
  });

  it('rejects non-HTTPS production CORS origins while parsing explicit origins cleanly', () => {
    expect(parseAllowedOrigins(' https://a.com , https://b.com ')).toEqual([
      'https://a.com',
      'https://b.com',
    ]);
    const parsed = parseAndValidateEnv({
      ...VALID_PROD_ENV,
      CLIENT_ORIGIN: 'http://app.serveqr.in',
    });
    expect(parsed.success).toBe(false);
  });

  it('blocks accidental multi-instance runtime flags while allowing single-node execution', () => {
    expect(() => assertSingleNodeRuntime({})).not.toThrow();
    expect(() =>
      assertSingleNodeRuntime({ WEB_CONCURRENCY: '1', NODE_APP_INSTANCE: '0' })
    ).not.toThrow();
    expect(() => assertSingleNodeRuntime({ WEB_CONCURRENCY: '2' })).toThrow(/single-node guard/i);
    expect(() => assertSingleNodeRuntime({ NODE_APP_INSTANCE: '1' })).toThrow(/single-node guard/i);
    expect(() => assertSingleNodeRuntime({ REPLICAS: '3' })).toThrow(/single-node guard/i);
  });

  it('enforces HTTPS on non-health routes and restricts CORS to approved origins in production app', async () => {
    vi.doMock('../../src/config/env.js', () => ({
      env: {
        PORT: 5000,
        NODE_ENV: 'production',
        API_PREFIX: '/api/v1',
        CLIENT_ORIGIN: 'https://app.serveqr.in',
        ALLOWED_ORIGINS: ['https://app.serveqr.in'],
        IS_HTTPS_ENFORCED: true,
        DATABASE_URL: VALID_PROD_ENV.DATABASE_URL,
        JWT_ACCESS_SECRET: VALID_PROD_ENV.JWT_ACCESS_SECRET,
        JWT_ACCESS_EXPIRES_IN: '15m',
        JWT_REFRESH_SECRET: VALID_PROD_ENV.JWT_REFRESH_SECRET,
        JWT_REFRESH_EXPIRES_IN: '7d',
        QR_TOKEN_PEPPER: VALID_PROD_ENV.QR_TOKEN_PEPPER,
        GUEST_TOKEN_SECRET: VALID_PROD_ENV.GUEST_TOKEN_SECRET,
        RAZORPAY_KEY_ID: VALID_PROD_ENV.RAZORPAY_KEY_ID,
        RAZORPAY_KEY_SECRET: VALID_PROD_ENV.RAZORPAY_KEY_SECRET,
        RAZORPAY_WEBHOOK_SECRET: VALID_PROD_ENV.RAZORPAY_WEBHOOK_SECRET,
      },
    }));

    const { createApp } = await import('../../src/app.js');
    const prodApp = createApp();

    // Plain HTTP blocked on API endpoints
    const insecureRes = await request(prodApp).get('/api/v1/auth/me');
    expect(insecureRes.status).toBe(403);
    expect(insecureRes.body.error.message).toMatch(/HTTPS is required/i);

    // Approved HTTPS origin passes through CORS and HSTS is set
    const approvedOriginRes = await request(prodApp)
      .get('/api/v1/auth/me')
      .set('X-Forwarded-Proto', 'https')
      .set('Origin', 'https://app.serveqr.in');
    expect(approvedOriginRes.status).toBe(401);
    expect(approvedOriginRes.headers['access-control-allow-origin']).toBe('https://app.serveqr.in');
    expect(approvedOriginRes.headers['strict-transport-security']).toContain('max-age=');

    // Unapproved origin does not receive Allow-Origin
    const evilOriginRes = await request(prodApp)
      .get('/api/v1/auth/me')
      .set('X-Forwarded-Proto', 'https')
      .set('Origin', 'https://evil.example.com');
    expect(evilOriginRes.headers['access-control-allow-origin']).toBeUndefined();

    // Production /health probe remains accessible even without X-Forwarded-Proto
    const healthRes = await request(prodApp).get('/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.database).toBe('CONNECTED');
  }, 15000);

  it('disables debug stack traces and internal error details in production error responses', async () => {
    vi.doMock('../../src/config/env.js', () => ({
      env: {
        NODE_ENV: 'production',
        API_PREFIX: '/api/v1',
        ALLOWED_ORIGINS: ['https://app.serveqr.in'],
        IS_HTTPS_ENFORCED: true,
      },
    }));
    const { errorHandler } = await import('../../src/middlewares/errorHandler.js');
    const jsonMock = vi.fn();
    const resMock = { status: vi.fn(() => ({ json: jsonMock })) } as any;
    errorHandler(new Error('sensitive internal db detail'), {} as any, resMock, vi.fn());
    expect(resMock.status).toHaveBeenCalledWith(500);
    expect(jsonMock).toHaveBeenCalledWith({
      success: false,
      error: {
        message: 'Internal server error',
        statusCode: 500,
      },
    });

    const { Prisma } = await import('@prisma/client');
    const initJsonMock = vi.fn();
    const initResMock = { status: vi.fn(() => ({ json: initJsonMock })) } as any;
    const initErr = new Prisma.PrismaClientInitializationError(
      'Can`t reach database server at `internal-db.prod:5432`',
      '5.22.0'
    );
    errorHandler(initErr, {} as any, initResMock, vi.fn());
    expect(initResMock.status).toHaveBeenCalledWith(503);
    expect(initJsonMock).toHaveBeenCalledWith({
      success: false,
      error: {
        message: 'Database service is temporarily unavailable. Please try again shortly.',
        statusCode: 503,
      },
    });
  });

  it('rejects partial or placeholder Cloudinary credentials while keeping optional full omit valid', () => {
    const partial = parseAndValidateEnv({
      ...VALID_PROD_ENV,
      CLOUDINARY_CLOUD_NAME: 'serveqr-prod',
    });
    expect(partial.success).toBe(false);

    const placeholderSecret = parseAndValidateEnv({
      ...VALID_PROD_ENV,
      CLOUDINARY_CLOUD_NAME: 'serveqr-prod',
      CLOUDINARY_API_KEY: '1234567890',
      CLOUDINARY_API_SECRET: 'placeholder_secret_value',
    });
    expect(placeholderSecret.success).toBe(false);

    const validFull = parseAndValidateEnv({
      ...VALID_PROD_ENV,
      CLOUDINARY_CLOUD_NAME: 'serveqr-prod',
      CLOUDINARY_API_KEY: '1234567890',
      CLOUDINARY_API_SECRET: 'AbCdEfGhIjKlMnOpQrStUvWx',
    });
    expect(validFull.success).toBe(true);
    if (validFull.success) {
      expect(validFull.data.IS_CLOUDINARY_CONFIGURED).toBe(true);
    }
  });

  it('disables public demo QRs by default and requires explicit allowlisted slugs when enabled (F-01)', () => {
    const defaultEnv = parseAndValidateEnv(VALID_PROD_ENV);
    expect(defaultEnv.success).toBe(true);
    if (defaultEnv.success) {
      expect(defaultEnv.data.IS_PUBLIC_DEMO_QRS_ENABLED).toBe(false);
      expect(defaultEnv.data.ALLOWED_DEMO_QR_SLUGS).toEqual(['abc-restaurant']);
    }

    const emptyAllowlist = parseAndValidateEnv({
      ...VALID_PROD_ENV,
      ENABLE_PUBLIC_DEMO_QRS: 'true',
      DEMO_QR_SLUGS: '   ',
    });
    expect(emptyAllowlist.success).toBe(false);

    const explicitAllowlist = parseAndValidateEnv({
      ...VALID_PROD_ENV,
      ENABLE_PUBLIC_DEMO_QRS: 'true',
      DEMO_QR_SLUGS: 'abc-restaurant, Demo-Bistro ',
    });
    expect(explicitAllowlist.success).toBe(true);
    if (explicitAllowlist.success) {
      expect(explicitAllowlist.data.IS_PUBLIC_DEMO_QRS_ENABLED).toBe(true);
      expect(explicitAllowlist.data.ALLOWED_DEMO_QR_SLUGS).toEqual([
        'abc-restaurant',
        'demo-bistro',
      ]);
    }
  });

  it('sanitizes database errors on public /health probe without leaking host or port details', async () => {
    vi.doMock('../../src/config/env.js', () => ({
      env: {
        PORT: 5000,
        NODE_ENV: 'production',
        API_PREFIX: '/api/v1',
        CLIENT_ORIGIN: 'https://app.serveqr.in',
        ALLOWED_ORIGINS: ['https://app.serveqr.in'],
        IS_HTTPS_ENFORCED: false,
      },
    }));
    const { prisma } = await import('../../src/config/prisma.js');
    vi.mocked(prisma.$queryRaw).mockRejectedValueOnce(
      new Error("Can't reach database server at localhost:5432")
    );
    const { createApp } = await import('../../src/app.js');
    const app = createApp();

    const res = await request(app).get('/health');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      status: 'DOWN',
      database: 'DISCONNECTED',
      error: 'Database service unavailable',
    });
    expect(JSON.stringify(res.body)).not.toContain('5432');
    expect(JSON.stringify(res.body)).not.toContain('localhost');
  });

  it('applies stricter rate limit to /auth/login without throttling /auth/me', async () => {
    vi.doMock('../../src/config/env.js', () => ({
      env: {
        PORT: 5000,
        NODE_ENV: 'production',
        API_PREFIX: '/api/v1',
        CLIENT_ORIGIN: 'https://app.serveqr.in',
        ALLOWED_ORIGINS: ['https://app.serveqr.in'],
        IS_HTTPS_ENFORCED: false,
      },
    }));
    const { createApp } = await import('../../src/app.js');
    const app = createApp();

    for (let i = 0; i < 20; i += 1) {
      const attempt = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'bad', password: 'short' });
      expect(attempt.status).toBe(400);
    }

    const throttledLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'bad', password: 'short' });
    expect(throttledLogin.status).toBe(429);
    expect(throttledLogin.body.error.message).toMatch(/Too many login attempts/i);

    const meRes = await request(app).get('/api/v1/auth/me');
    expect(meRes.status).toBe(401);
  });
});
