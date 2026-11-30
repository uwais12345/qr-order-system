import crypto from 'crypto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { PlatformRole, RestaurantRole, SubscriptionStatus } from '@prisma/client';
import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { prisma } from '../../src/config/prisma.js';
import { generateAccessToken } from '../../src/utils/jwt.js';
import { buildCloudinarySignature } from '../../src/modules/media/media.service.js';

vi.mock('../../src/config/prisma.js', () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    restaurant: { findFirst: vi.fn() },
    $queryRaw: vi.fn(),
  },
}));

describe('Media Signed Upload API (Cloudinary)', () => {
  const rstAId = '11111111-1111-4111-8111-111111111111';
  const rstBId = '22222222-2222-4222-8222-222222222222';

  const ownerToken = generateAccessToken({
    userId: 'owner-media',
    email: 'owner@a.in',
    platformRole: PlatformRole.RESTAURANT_USER,
  });

  const kitchenToken = generateAccessToken({
    userId: 'kitchen-media',
    email: 'kitchen@a.in',
    platformRole: PlatformRole.RESTAURANT_USER,
  });

  const restaurantRecord = {
    id: rstAId,
    tenantId: 'tenant-a',
    name: 'Restaurant A',
    slug: 'restaurant-a',
    status: 'ACTIVE',
    subscriptions: [{ id: 'sub-a', status: SubscriptionStatus.ACTIVE, endsAt: null }],
  };

  function mockUser(role: RestaurantRole) {
    (prisma.user.findUnique as any).mockResolvedValue({
      id: role === RestaurantRole.OWNER ? 'owner-media' : 'kitchen-media',
      email: role === RestaurantRole.OWNER ? 'owner@a.in' : 'kitchen@a.in',
      displayName: 'Staff User',
      platformRole: PlatformRole.RESTAURANT_USER,
      status: 'ACTIVE',
      memberships: [
        {
          id: 'mem-a',
          restaurantId: rstAId,
          role,
          status: 'ACTIVE',
          restaurant: restaurantRecord,
        },
      ],
    });
  }

  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('computes deterministic SHA-1 Cloudinary signature over sorted parameters', () => {
    const secret = 'test_secret_xyz';
    const expected = crypto
      .createHash('sha1')
      .update(`folder=serveqr/restaurants/abc/menu&timestamp=1700000000${secret}`)
      .digest('hex');

    const actual = buildCloudinarySignature(
      { timestamp: 1700000000, folder: 'serveqr/restaurants/abc/menu' },
      secret
    );
    expect(actual).toBe(expected);
  });

  it('blocks KITCHEN role and cross-tenant owners from signing uploads (403)', async () => {
    mockUser(RestaurantRole.KITCHEN);
    (prisma.restaurant.findFirst as any).mockResolvedValue(restaurantRecord);

    const kitchenRes = await request(app)
      .post(`/api/v1/restaurants/${rstAId}/media/sign-upload`)
      .set('Authorization', `Bearer ${kitchenToken}`)
      .send({ purpose: 'menu-item' });

    expect(kitchenRes.status).toBe(403);

    mockUser(RestaurantRole.OWNER);
    (prisma.restaurant.findFirst as any).mockResolvedValue({
      ...restaurantRecord,
      id: rstBId,
      tenantId: 'tenant-b',
    });

    const crossTenantRes = await request(app)
      .post(`/api/v1/restaurants/${rstBId}/media/sign-upload`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ purpose: 'restaurant-logo' });

    expect(crossTenantRes.status).toBe(403);
  });

  it('returns configured:false fallback signal when Cloudinary credentials are unset', async () => {
    const prevConfigured = env.IS_CLOUDINARY_CONFIGURED;
    const prevCloud = env.CLOUDINARY_CLOUD_NAME;
    const prevKey = env.CLOUDINARY_API_KEY;
    const prevSecret = env.CLOUDINARY_API_SECRET;
    try {
      (env as any).IS_CLOUDINARY_CONFIGURED = false;
      (env as any).CLOUDINARY_CLOUD_NAME = '';
      (env as any).CLOUDINARY_API_KEY = '';
      (env as any).CLOUDINARY_API_SECRET = '';

      mockUser(RestaurantRole.OWNER);
      (prisma.restaurant.findFirst as any).mockResolvedValue(restaurantRecord);

      const res = await request(app)
        .post(`/api/v1/restaurants/${rstAId}/media/sign-upload`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ purpose: 'menu-item' });

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ configured: false, provider: 'cloudinary' });
    } finally {
      (env as any).IS_CLOUDINARY_CONFIGURED = prevConfigured;
      (env as any).CLOUDINARY_CLOUD_NAME = prevCloud;
      (env as any).CLOUDINARY_API_KEY = prevKey;
      (env as any).CLOUDINARY_API_SECRET = prevSecret;
    }
  });

  it('returns valid Cloudinary upload URL, tenant folder, and verifiable signature when configured', async () => {
    const prevConfigured = env.IS_CLOUDINARY_CONFIGURED;
    const prevCloud = env.CLOUDINARY_CLOUD_NAME;
    const prevKey = env.CLOUDINARY_API_KEY;
    const prevSecret = env.CLOUDINARY_API_SECRET;
    try {
      (env as any).IS_CLOUDINARY_CONFIGURED = true;
      (env as any).CLOUDINARY_CLOUD_NAME = 'serveqr-demo';
      (env as any).CLOUDINARY_API_KEY = '998877665544';
      (env as any).CLOUDINARY_API_SECRET = 'cloudinary_super_secret_123';

      mockUser(RestaurantRole.OWNER);
      (prisma.restaurant.findFirst as any).mockResolvedValue(restaurantRecord);

      const res = await request(app)
        .post(`/api/v1/restaurants/${rstAId}/media/sign-upload`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ purpose: 'restaurant-logo' });

      expect(res.status).toBe(200);
      expect(res.body.data.configured).toBe(true);
      expect(res.body.data.uploadUrl).toBe('https://api.cloudinary.com/v1_1/serveqr-demo/image/upload');
      expect(res.body.data.folder).toBe(`serveqr/restaurants/${rstAId}/branding`);

      const expectedSig = crypto
        .createHash('sha1')
        .update(
          `folder=${res.body.data.folder}&timestamp=${res.body.data.timestamp}cloudinary_super_secret_123`
        )
        .digest('hex');
      expect(res.body.data.signature).toBe(expectedSig);
    } finally {
      (env as any).IS_CLOUDINARY_CONFIGURED = prevConfigured;
      (env as any).CLOUDINARY_CLOUD_NAME = prevCloud;
      (env as any).CLOUDINARY_API_KEY = prevKey;
      (env as any).CLOUDINARY_API_SECRET = prevSecret;
    }
  });
});
