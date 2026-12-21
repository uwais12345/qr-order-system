import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PlatformRole } from '@prisma/client';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/config/prisma.js';
import { generateAccessToken } from '../../src/utils/jwt.js';

describe('Published plan catalogue', () => {
  const suffix = randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase();
  const code = `SYNC_${suffix}`;
  const app = createApp();
  let adminId: string;
  let userId: string;
  let token: string;
  let userToken: string;
  let planId: string;

  beforeAll(async () => {
    const admin = await prisma.user.create({ data: {
      email: `sync-admin-${suffix}@example.com`, displayName: 'Catalogue test admin',
      passwordHash: 'unused-test-hash', platformRole: PlatformRole.SUPER_ADMIN,
    } });
    adminId = admin.id;
    const user = await prisma.user.create({ data: {
      email: `sync-user-${suffix}@example.com`, displayName: 'Catalogue test user',
      passwordHash: 'unused-test-hash', platformRole: PlatformRole.RESTAURANT_USER,
    } });
    userId = user.id;
    token = generateAccessToken({ userId: admin.id, email: admin.email, platformRole: admin.platformRole });
    userToken = generateAccessToken({ userId: user.id, email: user.email, platformRole: user.platformRole });
    const plan = await prisma.subscriptionPlan.create({ data: {
      code, name: 'Test plan', price: 100, annualPrice: 1000, billingPeriod: 'MONTHLY', status: 'ACTIVE',
      featureConfig: {
        maxTables: 10, kdsAccess: true, privateSetting: 'never-public',
        publicListing: { visible: true, description: 'Original description', features: ['Training'] },
      },
    } });
    planId = plan.id;
  });

  afterAll(async () => {
    if (adminId) await prisma.auditLog.deleteMany({ where: { actorUserId: adminId } });
    if (planId) await prisma.subscriptionPlan.delete({ where: { id: planId } });
    if (adminId || userId) await prisma.user.deleteMany({ where: { id: { in: [adminId, userId].filter(Boolean) } } });
    await prisma.$disconnect();
  });

  const update = (body: object, access = token) => request(app)
    .patch(`/api/v1/super-admin/plans/${code}`).set('Authorization', `Bearer ${access}`).send(body);
  const catalogue = () => request(app).get('/api/v1/public/plans');

  it('requires a Super Admin and rejects invalid feature updates', async () => {
    expect((await request(app).patch(`/api/v1/super-admin/plans/${code}`).send({ price: 200 })).status).toBe(401);
    expect((await update({ price: 200 }, userToken)).status).toBe(403);
    expect((await update({ featureConfigPatch: { privateSetting: 'changed' } })).status).toBe(400);
  });

  it('publishes the exact admin preview with updated rates, copy and limits', async () => {
    const saved = await update({
      name: 'Updated plan', price: 249.5, annualPrice: 2495,
      publicListing: { visible: true, description: 'Updated description', features: ['Priority support'] },
      featureConfigPatch: { maxTables: 25, kdsAccess: false, analytics: 'advanced' },
    });
    expect(saved.status).toBe(200);
    const response = await catalogue();
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toContain('no-store');
    const published = response.body.data.plans.find((p: { code: string }) => p.code === code);
    expect(published).toEqual(saved.body.data.publicPreview);
    expect(published).toMatchObject({
      name: 'Updated plan', monthlyPriceInr: 249.5, annualPriceInr: 2495,
      description: 'Updated description',
      displayFeatures: ['Up to 25 tables with QR codes', 'Advanced reports & analytics', 'Priority support'],
    });
    expect(JSON.stringify(published)).not.toContain('never-public');
    const stored = await prisma.subscriptionPlan.findUniqueOrThrow({ where: { id: planId } });
    expect(stored.featureConfig).toMatchObject({ privateSetting: 'never-public', maxTables: 25 });
    expect(await prisma.auditLog.count({ where: { actorUserId: adminId, entityId: planId } })).toBeGreaterThan(0);
  });

  it('preserves publication and other settings during concurrent feature edits', async () => {
    const responses = await Promise.all([
      update({ featureConfigPatch: { maxTables: 30 } }),
      update({ featureConfigPatch: { maxBranches: 3 } }),
    ]);
    expect(responses.map(r => r.status)).toEqual([200, 200]);
    const stored = await prisma.subscriptionPlan.findUniqueOrThrow({ where: { id: planId } });
    expect(stored.featureConfig).toMatchObject({
      maxTables: 30, maxBranches: 3, privateSetting: 'never-public',
      publicListing: { visible: true, description: 'Updated description', features: ['Priority support'] },
    });
  });

  it('removes hidden and inactive plans from the public catalogue', async () => {
    expect((await update({ publicListing: { visible: false, description: 'Private', features: [] } })).status).toBe(200);
    expect((await catalogue()).body.data.plans.some((p: { code: string }) => p.code === code)).toBe(false);
    expect((await update({ status: 'INACTIVE', publicListing: { visible: true, description: '', features: [] } })).status).toBe(200);
    expect((await catalogue()).body.data.plans.some((p: { code: string }) => p.code === code)).toBe(false);
  });
});
