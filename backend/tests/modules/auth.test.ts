import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/config/prisma.js';
import { generateAccessToken, generateRefreshToken } from '../../src/utils/jwt.js';

vi.mock('../../src/config/prisma.js', () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
    },
    $queryRaw: vi.fn(),
  },
}));

describe('Auth API Integration & Validation', () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should reject login request with missing body or invalid email format', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'not-an-email', password: '' });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.message).toBe('Validation failed');
    expect(res.body.error.issues).toBeDefined();
  });

  it('should reject login with non-existent credentials with 401', async () => {
    (prisma.user.findUnique as any).mockResolvedValue(null);

    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'unknown@user.com', password: 'randompassword123' });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.message).toBe('Invalid email or password');
  });

  it('should return 401 on /api/v1/auth/me without authorization header', async () => {
    const res = await request(app).get('/api/v1/auth/me');

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('should return 404 for an unknown endpoint', async () => {
    const res = await request(app).get('/api/v1/unknown-endpoint');

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });

  it('should revoke refresh token on logout and reject reuse (BUG-002)', async () => {
    const payload = {
      userId: '11111111-1111-1111-1111-111111111111',
      email: 'owner@serveqr.io',
      platformRole: 'RESTAURANT_USER' as const,
    };
    const accessToken = generateAccessToken(payload);
    const refreshToken = generateRefreshToken(payload);

    (prisma.user.findUnique as any).mockResolvedValue({
      id: payload.userId,
      email: payload.email,
      platformRole: payload.platformRole,
      status: 'ACTIVE',
    });

    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ refreshToken });

    expect(logoutRes.status).toBe(200);

    const reuseRes = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken });

    expect(reuseRes.status).toBe(401);
    expect(reuseRes.body.success).toBe(false);
  });

  it('should return 400 on malformed JSON instead of 500 (BUG-006)', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{bad-json');

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.message).toBe('Invalid JSON payload');
  });

  it('should return 413 on oversized >1MB JSON payload instead of 500 (BUG-007)', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@serveqr.io', password: 'x'.repeat(1_100_000) });

    expect(res.status).toBe(413);
    expect(res.body.success).toBe(false);
    expect(res.body.error.message).toBe('Request payload too large');
  });
});
