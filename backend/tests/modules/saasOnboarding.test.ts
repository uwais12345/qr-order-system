import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import {
  DemoRequestStatus,
  PlatformRole,
  RestaurantRole,
  SubscriptionChargeStatus,
  SubscriptionStatus,
} from '@prisma/client';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/config/prisma.js';
import { generateAccessToken } from '../../src/utils/jwt.js';
import { hashActivationToken } from '../../src/utils/activationToken.js';
import { setEmailTransport, type EmailTransportMessage } from '../../src/modules/notifications/email.service.js';
import {
  computeDaysRemaining,
  pickReminderThreshold,
  subscriptionLifecycleService,
  toLifecycleStatus,
} from '../../src/modules/subscription-lifecycle/lifecycle.service.js';

vi.mock('../../src/config/prisma.js', () => {
  const p: any = {
    demoRequest: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      count: vi.fn(),
      groupBy: vi.fn(),
    },
    emailNotification: {
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      findUnique: vi.fn(),
    },
    user: { findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
    restaurant: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    subscriptionPlan: { upsert: vi.fn(), findMany: vi.fn(), findUnique: vi.fn() },
    restaurantSubscription: { create: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
    subscriptionPayment: { findMany: vi.fn() },
    tenant: { create: vi.fn() },
    branch: { create: vi.fn() },
    restaurantMembership: { create: vi.fn() },
    taxRule: { createMany: vi.fn() },
    auditLog: { create: vi.fn() },
    platformSettings: { findUnique: vi.fn(), create: vi.fn() },
    $queryRaw: vi.fn(),
  };
  p.$transaction = vi.fn(async (fn: any) => fn(p));
  return { prisma: p };
});

const db = prisma as any;

const superAdminToken = generateAccessToken({
  userId: 'sa-uuid',
  email: 'admin@buffetqr.test',
  platformRole: PlatformRole.SUPER_ADMIN,
});
const ownerToken = generateAccessToken({
  userId: 'owner-uuid',
  email: 'owner@tenant-a.test',
  platformRole: PlatformRole.RESTAURANT_USER,
});

function mockSuperAdmin() {
  db.user.findUnique.mockResolvedValue({
    id: 'sa-uuid',
    email: 'admin@buffetqr.test',
    displayName: 'Platform Admin',
    platformRole: PlatformRole.SUPER_ADMIN,
    status: 'ACTIVE',
    tokenVersion: 1,
    memberships: [],
  });
}

function mockOwner(subscription: { status: SubscriptionStatus; endsAt: Date | null }) {
  db.user.findUnique.mockResolvedValue({
    id: 'owner-uuid',
    email: 'owner@tenant-a.test',
    displayName: 'Owner A',
    platformRole: PlatformRole.RESTAURANT_USER,
    status: 'ACTIVE',
    tokenVersion: 1,
    memberships: [
      {
        id: 'mem-a',
        restaurantId: 'rst-a',
        role: RestaurantRole.OWNER,
        status: 'ACTIVE',
        restaurant: { id: 'rst-a', tenantId: 't-a', name: 'Tenant A', slug: 'tenant-a', status: 'ACTIVE', subscriptions: [] },
      },
    ],
  });
  db.restaurant.findFirst.mockResolvedValue({
    id: 'rst-a',
    tenantId: 't-a',
    name: 'Tenant A',
    slug: 'tenant-a',
    status: 'ACTIVE',
    subscriptions: [{ id: 'sub-a', ...subscription }],
  });
}

const validDemo = {
  businessName: 'Spice Garden Buffet',
  ownerName: 'Priya Raman',
  email: 'Priya@SpiceGarden.test',
  phone: '+91 98765 43210',
  branchCount: 2,
  restaurantType: 'Buffet Restaurant',
  requirements: 'Need QR ordering for 40 tables.',
};

describe('SaaS onboarding: demo requests → approval → activation → trial lifecycle', () => {
  const app = createApp();
  let sentEmails: EmailTransportMessage[];

  beforeEach(() => {
    vi.clearAllMocks();
    sentEmails = [];
    setEmailTransport(async (msg) => {
      sentEmails.push(msg);
      return { provider: 'test', providerMessageId: `msg-${sentEmails.length}` };
    });
    db.$transaction.mockImplementation(async (fn: any) => fn(db));
    db.emailNotification.create.mockImplementation(async ({ data }: any) => ({ id: `en-${data.type}-${Math.random()}` }));
    db.emailNotification.update.mockResolvedValue({});
    db.auditLog.create.mockResolvedValue({});
  });

  afterEach(() => {
    setEmailTransport(null);
  });

  // -------------------------------------------------------------------------
  // Public demo request (rate limiter is shared: this block issues exactly 6 POSTs)
  // -------------------------------------------------------------------------
  describe('POST /api/v1/public/demo-requests', () => {
    it('validates fields server-side and rejects invalid payloads with 400', async () => {
      const res = await request(app)
        .post('/api/v1/public/demo-requests')
        .send({ ...validDemo, email: 'not-an-email', branchCount: 0, restaurantType: 'Spaceship' });

      expect(res.status).toBe(400);
      const paths = res.body.error.issues.map((i: any) => i.path);
      expect(paths).toEqual(expect.arrayContaining(['email', 'branchCount', 'restaurantType']));
      expect(db.demoRequest.create).not.toHaveBeenCalled();
    });

    it('stores a PENDING request with a reference ID, notifies Super Admin and acknowledges the customer, without credentials', async () => {
      db.demoRequest.findFirst.mockResolvedValue(null);
      db.demoRequest.create.mockImplementation(async ({ data }: any) => ({
        id: 'dr-uuid-1',
        referenceCode: 'DR00042',
        createdAt: new Date('2026-12-18T10:00:00Z'),
        updatedAt: new Date('2026-12-18T10:00:00Z'),
        ...data,
      }));
      db.user.findMany.mockResolvedValue([{ email: 'admin@buffetqr.test' }]);

      const res = await request(app).post('/api/v1/public/demo-requests').send(validDemo);

      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ referenceCode: 'DR00042', status: 'PENDING' });
      const created = db.demoRequest.create.mock.calls[0][0].data;
      expect(created).toMatchObject({
        status: DemoRequestStatus.PENDING,
        email: 'priya@spicegarden.test',
        phone: '9876543210',
        branchCount: 2,
      });

      const recipients = sentEmails.map((m) => m.to).sort();
      expect(recipients).toEqual(['admin@buffetqr.test', 'priya@spicegarden.test']);
      const ack = sentEmails.find((m) => m.to === 'priya@spicegarden.test')!;
      expect(ack.subject).toContain('DR00042');
      expect(ack.html.toLowerCase()).not.toMatch(/password\s*:|activate-account\?token=/);
      expect(res.body.data).not.toHaveProperty('password');
    });

    it('silently discards honeypot submissions', async () => {
      const res = await request(app)
        .post('/api/v1/public/demo-requests')
        .send({ ...validDemo, website: 'http://spam.example' });
      expect(res.status).toBe(201);
      expect(db.demoRequest.create).not.toHaveBeenCalled();
      expect(sentEmails).toHaveLength(0);
    });

    it('returns the existing pending request for duplicate submissions within 24h', async () => {
      db.demoRequest.findFirst.mockResolvedValue({
        id: 'dr-uuid-1',
        referenceCode: 'DR00042',
        status: DemoRequestStatus.PENDING,
        createdAt: new Date(),
      });
      const res = await request(app).post('/api/v1/public/demo-requests').send(validDemo);
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ referenceCode: 'DR00042', duplicate: true });
      expect(db.demoRequest.create).not.toHaveBeenCalled();
    });

    it('rate limits public demo submissions per IP', async () => {
      db.demoRequest.findFirst.mockResolvedValue({
        id: 'dr-uuid-1',
        referenceCode: 'DR00042',
        status: DemoRequestStatus.PENDING,
        createdAt: new Date(),
      });
      const fifth = await request(app).post('/api/v1/public/demo-requests').send(validDemo);
      expect(fifth.status).toBe(201);
      const sixth = await request(app).post('/api/v1/public/demo-requests').send(validDemo);
      expect(sixth.status).toBe(429);
    });
  });

  it('public plan catalogue only lists ACTIVE (self-service) plans', async () => {
    db.subscriptionPlan.findMany.mockResolvedValue([
      { code: 'BASIC', name: 'Basic', price: '1999.00', annualPrice: '19990.00', billingPeriod: 'MONTHLY', featureConfig: {} },
    ]);
    const res = await request(app).get('/api/v1/public/plans');
    expect(res.status).toBe(200);
    expect(db.subscriptionPlan.findMany.mock.calls[0][0].where).toEqual({ status: 'ACTIVE' });
    expect(res.body.data.trialDays).toBe(30);
    expect(res.body.data.plans[0]).toMatchObject({ code: 'BASIC', monthlyPriceInr: 1999, annualPriceInr: 19990 });
  });

  // -------------------------------------------------------------------------
  // Super Admin demo management
  // -------------------------------------------------------------------------
  it('restricts demo request management to SUPER_ADMIN', async () => {
    mockOwner({ status: SubscriptionStatus.ACTIVE, endsAt: null });
    const res = await request(app)
      .get('/api/v1/super-admin/demo-requests')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(res.status).toBe(403);

    const anon = await request(app).get('/api/v1/super-admin/demo-requests');
    expect(anon.status).toBe(401);
  });

  it('lists demo requests with search, status filter and counts', async () => {
    mockSuperAdmin();
    db.demoRequest.findMany.mockResolvedValue([]);
    db.demoRequest.count.mockResolvedValue(0);
    db.demoRequest.groupBy.mockResolvedValue([
      { status: 'PENDING', _count: { _all: 3 } },
      { status: 'APPROVED', _count: { _all: 2 } },
    ]);
    const res = await request(app)
      .get('/api/v1/super-admin/demo-requests?status=PENDING&search=spice')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.counts).toEqual({ PENDING: 3, APPROVED: 2, REJECTED: 0, ALL: 5 });
    const where = db.demoRequest.findMany.mock.calls[0][0].where;
    expect(where.status).toBe('PENDING');
    expect(where.OR).toHaveLength(5);
  });

  describe('approve', () => {
    const pendingDemo = {
      id: 'dr-uuid-1',
      referenceCode: 'DR00042',
      businessName: 'Spice Garden Buffet',
      ownerName: 'Priya Raman',
      email: 'priya@spicegarden.test',
      phone: '9876543210',
      branchCount: 2,
      restaurantType: 'Buffet Restaurant',
      requirements: null,
      status: DemoRequestStatus.PENDING,
      internalNotes: null,
      decisionReason: null,
      reviewedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    function mockProvisioning() {
      db.demoRequest.findUnique.mockResolvedValue(pendingDemo);
      db.restaurant.findMany.mockResolvedValue([{ slug: 'spice-garden-buffet' }]);
      db.platformSettings.findUnique.mockResolvedValue({
        id: 'default',
        defaultCurrencyCode: 'INR',
        defaultCurrencySymbol: '₹',
        defaultTaxRate: 5,
      });
      db.demoRequest.updateMany.mockResolvedValue({ count: 1 });
      db.subscriptionPlan.upsert.mockResolvedValue({ id: 'plan-trial', code: 'FREE_TRIAL' });
      db.tenant.create.mockResolvedValue({ id: 'tenant-new' });
      db.restaurant.create.mockImplementation(async ({ data }: any) => ({ id: 'rst-new', publicId: 'SR042', ...data }));
      db.branch.create.mockResolvedValue({ id: 'br-new' });
      db.user.create.mockImplementation(async ({ data }: any) => ({ id: 'user-new', ...data }));
      db.restaurantMembership.create.mockResolvedValue({});
      db.restaurantSubscription.create.mockImplementation(async ({ data }: any) => ({ id: 'sub-new', ...data }));
      db.taxRule.createMany.mockResolvedValue({ count: 2 });
      db.demoRequest.update.mockResolvedValue({});
      db.demoRequest.findFirst.mockResolvedValue({ ...pendingDemo, status: DemoRequestStatus.APPROVED, emailNotifications: [] });
    }

    it('provisions tenant, owner, FREE_TRIAL (30 days) atomically and emails a hashed, expiring activation link', async () => {
      mockSuperAdmin();
      // requireAuth resolves the admin; the approval service then checks the owner email is free.
      db.user.findUnique
        .mockResolvedValueOnce({
          id: 'sa-uuid',
          email: 'admin@buffetqr.test',
          displayName: 'Platform Admin',
          platformRole: PlatformRole.SUPER_ADMIN,
          status: 'ACTIVE',
          tokenVersion: 1,
          memberships: [],
        })
        .mockResolvedValueOnce(null);
      mockProvisioning();

      const before = Date.now();
      const res = await request(app)
        .post('/api/v1/super-admin/demo-requests/dr-uuid-1/approve')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({});

      expect(res.status).toBe(201);
      expect(db.$transaction).toHaveBeenCalled();

      // Unique slug resolution
      const restaurantData = db.restaurant.create.mock.calls[0][0].data;
      expect(restaurantData.slug).toBe('spice-garden-buffet-2');
      expect(restaurantData.accountStatus).toBe('SETUP_PENDING');
      expect(restaurantData.inviteToken).toMatch(/^ACTH-[0-9a-f]{64}$/);
      const ttlHours = (restaurantData.inviteTokenExpiresAt.getTime() - before) / 3_600_000;
      expect(ttlHours).toBeGreaterThan(71.9);
      expect(ttlHours).toBeLessThan(72.1);

      // Owner + membership
      expect(db.user.create.mock.calls[0][0].data).toMatchObject({
        email: 'priya@spicegarden.test',
        platformRole: PlatformRole.RESTAURANT_USER,
      });
      expect(db.restaurantMembership.create.mock.calls[0][0].data.role).toBe(RestaurantRole.OWNER);

      // FREE_TRIAL subscription: TRIAL, ends 30 days after activation
      const sub = db.restaurantSubscription.create.mock.calls[0][0].data;
      expect(sub.status).toBe(SubscriptionStatus.TRIAL);
      expect(sub.planId).toBe('plan-trial');
      const trialDays = (sub.endsAt.getTime() - sub.startsAt.getTime()) / 86_400_000;
      expect(trialDays).toBe(30);
      expect(res.body.data.trial).toMatchObject({ planCode: 'FREE_TRIAL', days: 30 });

      // Welcome email carries the raw token whose digest is what was stored — and no password.
      const welcome = sentEmails.find((m) => m.to === 'priya@spicegarden.test')!;
      expect(welcome).toBeDefined();
      const tokenMatch = welcome.text.match(/activate-account\?token=([A-Za-z0-9_%-]+)/);
      expect(tokenMatch).not.toBeNull();
      const rawToken = decodeURIComponent(tokenMatch![1]);
      expect(hashActivationToken(rawToken)).toBe(restaurantData.inviteToken);
      expect(welcome.html).toContain('SR042');
      expect(welcome.html).toContain('30 days');
      // Credentials are never emailed: no temporary/initial password, only the set-password link.
      expect(welcome.text.toLowerCase()).not.toMatch(/(temporary|initial|your) password (is|:)/);
      expect(welcome.html.toLowerCase()).not.toMatch(/(temporary|initial|your) password (is|:)/);

      // Link is not echoed back when the email was delivered.
      expect(res.body.data.activation).toMatchObject({ emailStatus: 'SENT', activationUrl: null });
    });

    it('returns the activation link to the Super Admin only when email delivery fails', async () => {
      mockSuperAdmin();
      db.user.findUnique
        .mockResolvedValueOnce({
          id: 'sa-uuid',
          email: 'admin@buffetqr.test',
          displayName: 'Platform Admin',
          platformRole: PlatformRole.SUPER_ADMIN,
          status: 'ACTIVE',
          tokenVersion: 1,
          memberships: [],
        })
        .mockResolvedValueOnce(null);
      mockProvisioning();
      setEmailTransport(async () => {
        throw new Error('provider down');
      });

      const res = await request(app)
        .post('/api/v1/super-admin/demo-requests/dr-uuid-1/approve')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({});
      expect(res.status).toBe(201);
      expect(res.body.data.activation.emailStatus).toBe('FAILED');
      expect(res.body.data.activation.activationUrl).toMatch(/\/activate-account\?token=act_/);
    });

    it('refuses to approve an already-processed request (409)', async () => {
      mockSuperAdmin();
      db.demoRequest.findUnique.mockResolvedValue({ ...pendingDemo, status: DemoRequestStatus.APPROVED });
      const res = await request(app)
        .post('/api/v1/super-admin/demo-requests/dr-uuid-1/approve')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({});
      expect(res.status).toBe(409);
      expect(db.tenant.create).not.toHaveBeenCalled();
    });

    it('refuses to approve when the owner email already has an account (409)', async () => {
      db.user.findUnique
        .mockResolvedValueOnce({
          id: 'sa-uuid',
          email: 'admin@buffetqr.test',
          displayName: 'Platform Admin',
          platformRole: PlatformRole.SUPER_ADMIN,
          status: 'ACTIVE',
          tokenVersion: 1,
          memberships: [],
        })
        .mockResolvedValueOnce({ id: 'someone' });
      db.demoRequest.findUnique.mockResolvedValue(pendingDemo);
      const res = await request(app)
        .post('/api/v1/super-admin/demo-requests/dr-uuid-1/approve')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({});
      expect(res.status).toBe(409);
      expect(db.tenant.create).not.toHaveBeenCalled();
    });
  });

  it('rejects a pending request and notifies the customer', async () => {
    mockSuperAdmin();
    db.demoRequest.updateMany.mockResolvedValue({ count: 1 });
    db.demoRequest.findUniqueOrThrow.mockResolvedValue({
      id: 'dr-uuid-2',
      referenceCode: 'DR00043',
      email: 'x@y.test',
      ownerName: 'X',
      businessName: 'Y Cafe',
    });
    db.demoRequest.findFirst.mockResolvedValue({
      id: 'dr-uuid-2',
      referenceCode: 'DR00043',
      businessName: 'Y Cafe',
      ownerName: 'X',
      email: 'x@y.test',
      phone: '9876543210',
      branchCount: 1,
      restaurantType: 'Cafe / Bakery',
      status: DemoRequestStatus.REJECTED,
      createdAt: new Date(),
      updatedAt: new Date(),
      emailNotifications: [],
    });

    const res = await request(app)
      .post('/api/v1/super-admin/demo-requests/dr-uuid-2/reject')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ reason: 'Outside service area', notifyCustomer: true });

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('REJECTED');
    expect(db.demoRequest.updateMany.mock.calls[0][0].where).toEqual({ id: 'dr-uuid-2', status: 'PENDING' });
    expect(sentEmails.map((m) => m.to)).toEqual(['x@y.test']);
  });

  // -------------------------------------------------------------------------
  // Owner activation
  // -------------------------------------------------------------------------
  describe('owner activation link', () => {
    const rawToken = 'act_' + 'A'.repeat(43);
    const stored = hashActivationToken(rawToken);
    const baseRestaurant = {
      id: 'rst-new',
      publicId: 'SR042',
      name: 'Spice Garden Buffet',
      slug: 'spice-garden-buffet',
      accountStatus: 'SETUP_PENDING',
      inviteToken: stored,
      inviteSetupCompleted: false,
      memberships: [
        {
          id: 'mem-new',
          role: RestaurantRole.OWNER,
          user: {
            id: 'user-new',
            email: 'priya@spicegarden.test',
            displayName: 'Priya Raman',
            status: 'ACTIVE',
            platformRole: PlatformRole.RESTAURANT_USER,
            tokenVersion: 1,
          },
        },
      ],
      subscriptions: [{ id: 'sub-new', status: SubscriptionStatus.TRIAL, endsAt: new Date(Date.now() + 30 * 86_400_000) }],
    };

    it('looks up the link by its digest and rejects expired links with 410', async () => {
      db.restaurant.findUnique.mockResolvedValue({
        ...baseRestaurant,
        inviteTokenExpiresAt: new Date(Date.now() - 1000),
      });
      const res = await request(app).get(`/api/v1/auth/invite/${rawToken}`);
      expect(res.status).toBe(410);
      expect(res.body.error.details.code).toBe('ACTIVATION_LINK_EXPIRED');
      expect(db.restaurant.findUnique.mock.calls[0][0].where).toEqual({ inviteToken: stored });
    });

    it('sets the owner password, activates the restaurant and consumes the single-use link', async () => {
      db.restaurant.findUnique.mockResolvedValue({
        ...baseRestaurant,
        inviteTokenExpiresAt: new Date(Date.now() + 3_600_000),
      });
      db.restaurant.updateMany.mockResolvedValue({ count: 1 });
      db.user.update.mockResolvedValue({});
      db.restaurant.update.mockResolvedValue({});

      const res = await request(app)
        .post('/api/v1/auth/accept-invite')
        .send({ inviteToken: rawToken, newPassword: 'Str0ng!Passw0rd' });

      expect(res.status).toBe(200);
      expect(res.body.data.tokens.accessToken).toBeDefined();
      expect(db.restaurant.updateMany.mock.calls[0][0].where).toEqual({
        id: 'rst-new',
        inviteToken: stored,
        inviteSetupCompleted: false,
      });
      const update = db.restaurant.update.mock.calls[0][0].data;
      expect(update).toMatchObject({
        inviteToken: null,
        inviteTokenExpiresAt: null,
        inviteSetupCompleted: true,
        accountStatus: 'ACTIVE',
        status: 'ACTIVE',
      });
      const passwordHash = db.user.update.mock.calls[0][0].data.passwordHash;
      expect(passwordHash).toMatch(/^\$argon2/);
      expect(passwordHash).not.toContain('Str0ng!Passw0rd');
    });

    it('rejects a replayed link that was already consumed', async () => {
      db.restaurant.findUnique.mockResolvedValue(null);
      const res = await request(app)
        .post('/api/v1/auth/accept-invite')
        .send({ inviteToken: rawToken, newPassword: 'Str0ng!Passw0rd' });
      expect(res.status).toBe(404);
    });
  });

  // -------------------------------------------------------------------------
  // Trial enforcement (backend, not just frontend guards)
  // -------------------------------------------------------------------------
  describe('subscription enforcement', () => {
    it('blocks dashboard operations with 402 SUBSCRIPTION_REQUIRED once the trial has lapsed', async () => {
      mockOwner({ status: SubscriptionStatus.TRIAL, endsAt: new Date(Date.now() - 60_000) });
      const res = await request(app)
        .get('/api/v1/restaurants/rst-a/tables')
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(402);
      expect(res.body.error.details.code).toBe('SUBSCRIPTION_REQUIRED');
    });

    it('still serves subscription access state to an expired owner (to reach the payment page)', async () => {
      const endedAt = new Date(Date.now() - 60_000);
      mockOwner({ status: SubscriptionStatus.TRIAL, endsAt: endedAt });
      db.restaurant.findUnique.mockResolvedValue({
        id: 'rst-a',
        publicId: 'SR001',
        name: 'Tenant A',
        accountStatus: 'ACTIVE',
        subscriptions: [
          {
            id: 'sub-a',
            status: SubscriptionStatus.TRIAL,
            startsAt: new Date(Date.now() - 30 * 86_400_000),
            endsAt: endedAt,
            billingCycle: 'MONTHLY',
            autoRenew: false,
            cancelAtPeriodEnd: false,
            plan: { code: 'FREE_TRIAL', name: 'Free Trial' },
          },
        ],
      });
      const res = await request(app)
        .get('/api/v1/restaurants/rst-a/subscription-access')
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        status: 'EXPIRED',
        accessAllowed: false,
        isTrial: true,
        canManageBilling: true,
        daysRemaining: 0,
      });
    });

    it('allows dashboard operations during an active trial', async () => {
      mockOwner({ status: SubscriptionStatus.TRIAL, endsAt: new Date(Date.now() + 5 * 86_400_000) });
      db.restaurant.findUnique.mockResolvedValue({
        id: 'rst-a',
        publicId: 'SR001',
        name: 'Tenant A',
        accountStatus: 'ACTIVE',
        subscriptions: [
          {
            id: 'sub-a',
            status: SubscriptionStatus.TRIAL,
            startsAt: new Date(Date.now() - 25 * 86_400_000),
            endsAt: new Date(Date.now() + 5 * 86_400_000),
            billingCycle: 'MONTHLY',
            autoRenew: false,
            cancelAtPeriodEnd: false,
            plan: { code: 'FREE_TRIAL', name: 'Free Trial' },
          },
        ],
      });
      const res = await request(app)
        .get('/api/v1/restaurants/rst-a/subscription-access')
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.body.data).toMatchObject({ status: 'FREE_TRIAL', accessAllowed: true, daysRemaining: 5, showReminder: true });
    });

    it('prevents one tenant from reading another tenant even with a valid subscription', async () => {
      mockOwner({ status: SubscriptionStatus.ACTIVE, endsAt: null });
      db.restaurant.findFirst.mockResolvedValue({
        id: 'rst-b',
        tenantId: 't-b',
        name: 'Tenant B',
        slug: 'tenant-b',
        status: 'ACTIVE',
        subscriptions: [{ id: 'sub-b', status: SubscriptionStatus.ACTIVE, endsAt: null }],
      });
      const res = await request(app)
        .get('/api/v1/restaurants/rst-b/subscription-access')
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(403);
    });
  });

  // -------------------------------------------------------------------------
  // Lifecycle job
  // -------------------------------------------------------------------------
  describe('lifecycle sweep', () => {
    const now = new Date('2027-01-20T06:00:00Z');

    it('expires lapsed trials (data preserved) and emails the owner once', async () => {
      db.restaurantSubscription.findMany
        .mockResolvedValueOnce([
          { id: 'sub-x', restaurantId: 'rst-x', status: SubscriptionStatus.TRIAL, endsAt: new Date('2027-01-19T00:00:00Z') },
        ])
        .mockResolvedValue([]);
      db.restaurantSubscription.updateMany.mockResolvedValue({ count: 1 });
      db.restaurant.findUnique.mockResolvedValue({
        id: 'rst-x',
        name: 'X Diner',
        contactEmail: 'contact@x.test',
        memberships: [{ user: { email: 'owner@x.test', displayName: 'Owner X', status: 'ACTIVE' } }],
      });
      db.subscriptionPayment.findMany.mockResolvedValue([]);

      const result = await subscriptionLifecycleService.runSweep(now);

      expect(result.trialsExpired).toBe(1);
      const flip = db.restaurantSubscription.updateMany.mock.calls[0][0];
      expect(flip.where).toMatchObject({ id: 'sub-x', status: SubscriptionStatus.TRIAL });
      expect(flip.data.status).toBe(SubscriptionStatus.EXPIRED);
      // Only a status flip: no deletes anywhere in the sweep.
      expect(Object.keys(db.restaurant)).not.toContain('delete');
      expect(sentEmails).toHaveLength(1);
      expect(sentEmails[0].to).toBe('owner@x.test');
      expect(sentEmails[0].subject).toMatch(/trial has ended/i);
      expect(db.emailNotification.create.mock.calls[0][0].data.dedupeKey).toBe('TRIAL_EXPIRED:sub-x');
    });

    it('sends trial reminders keyed by threshold so each is delivered once', async () => {
      db.restaurantSubscription.findMany.mockImplementation(async ({ where }: any) =>
        where.status === SubscriptionStatus.TRIAL && where.endsAt?.gt
          ? [{ id: 'sub-y', restaurantId: 'rst-y', endsAt: new Date(now.getTime() + 2.5 * 86_400_000) }]
          : []
      );
      db.restaurant.findUnique.mockResolvedValue({
        id: 'rst-y',
        name: 'Y Diner',
        contactEmail: null,
        memberships: [{ user: { email: 'owner@y.test', displayName: 'Owner Y', status: 'ACTIVE' } }],
      });
      db.subscriptionPayment.findMany.mockResolvedValue([]);

      const result = await subscriptionLifecycleService.runSweep(now);
      expect(result.trialReminders).toBe(1);
      expect(sentEmails[0].subject).toContain('3 days');
      expect(db.emailNotification.create.mock.calls[0][0].data.dedupeKey).toBe('TRIAL_REMINDER:sub-y:3');
    });

    it('sends payment confirmations for recorded successful payments idempotently', async () => {
      db.restaurantSubscription.findMany.mockResolvedValue([]);
      db.subscriptionPayment.findMany.mockResolvedValue([
        {
          id: 'pay-1',
          restaurantId: 'rst-z',
          invoiceNumber: 'BQR-SUB-0001',
          amount: '1999.00',
          billingCycle: 'MONTHLY',
          paidAt: now,
          periodEnd: new Date('2027-02-20T06:00:00Z'),
          plan: { name: 'Basic' },
        },
      ]);
      db.restaurant.findUnique.mockResolvedValue({
        id: 'rst-z',
        name: 'Z Diner',
        contactEmail: null,
        memberships: [{ user: { email: 'owner@z.test', displayName: 'Owner Z', status: 'ACTIVE' } }],
      });

      await subscriptionLifecycleService.runSweep(now);
      const where = db.subscriptionPayment.findMany.mock.calls[0][0].where;
      expect(where).toMatchObject({ status: SubscriptionChargeStatus.SUCCEEDED, OR: [{ provider: 'MANUAL' }, { provider: 'RAZORPAY', providerPaymentRef: { not: null } }] });
      expect(sentEmails[0].subject).toContain('BQR-SUB-0001');

      // Second sweep: dedupe key already exists → no second email.
      const { Prisma } = await import('@prisma/client');
      db.emailNotification.create.mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'test' })
      );
      db.emailNotification.findUnique.mockResolvedValue({ id: 'en-1', status: 'SENT', createdAt: now });
      await subscriptionLifecycleService.runSweep(now);
      expect(sentEmails).toHaveLength(1);
    });
  });

  describe('lifecycle helpers', () => {
    it('maps DB TRIAL to FREE_TRIAL and lapsed periods to EXPIRED', () => {
      const now = new Date();
      expect(toLifecycleStatus(SubscriptionStatus.TRIAL, 'ACTIVE', new Date(now.getTime() + 1000), now)).toBe('FREE_TRIAL');
      expect(toLifecycleStatus(SubscriptionStatus.TRIAL, 'ACTIVE', new Date(now.getTime() - 1000), now)).toBe('EXPIRED');
      expect(toLifecycleStatus(SubscriptionStatus.ACTIVE, 'SUSPENDED', null, now)).toBe('SUSPENDED');
      expect(toLifecycleStatus(SubscriptionStatus.CANCELLED, 'ACTIVE', null, now)).toBe('CANCELLED');
    });

    it('computes remaining days and reminder thresholds', () => {
      const now = new Date('2027-01-01T00:00:00Z');
      expect(computeDaysRemaining(new Date('2027-01-08T00:00:00Z'), now)).toBe(7);
      expect(computeDaysRemaining(new Date('2026-12-31T00:00:00Z'), now)).toBe(0);
      expect(pickReminderThreshold(7, [7, 3, 1])).toBe(7);
      expect(pickReminderThreshold(2, [7, 3, 1])).toBe(3);
      expect(pickReminderThreshold(1, [7, 3, 1])).toBe(1);
      expect(pickReminderThreshold(9, [7, 3, 1])).toBeNull();
    });
  });
});
