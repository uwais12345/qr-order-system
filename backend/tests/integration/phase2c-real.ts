import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { createServer } from 'node:http';
import { io as connectSocket } from 'socket.io-client';
const io = (url: string, options: Parameters<typeof connectSocket>[1]) => connectSocket(url, { ...options, reconnection: false });
import { PlatformRole, RestaurantRole, OrderStatus } from '@prisma/client';

// Run explicitly with the isolated database URL. Never load a production database.
const url = new URL(process.env.DATABASE_URL || 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || !['localhost', '127.0.0.1'].includes(url.hostname) || !['/buffetqr_phase2c_test', '/buffetqr_phase3_test'].includes(url.pathname)) {
  throw new Error('Dedicated local Phase 2C test database required');
}
const db = new PrismaClient();
const tenantIds: string[] = [];
const userIds: string[] = [];
let planId: string | undefined;
try {
  const { createApp } = await import('../../src/app.js');
  const app = createApp();
  const request = (await import('supertest')).default;
  const plan = await db.subscriptionPlan.create({ data: { code: 'PHASE2C', name: 'Test plan', price: 100 } });
  planId = plan.id;
  const fixtures = [];
  for (const suffix of ['a', 'b']) {
    const tenant = await db.tenant.create({ data: { name: `Phase2C ${suffix}` } });
    tenantIds.push(tenant.id);
    const slug = `phase2c-${suffix}`;
    const restaurant = await db.restaurant.create({ data: { tenantId: tenant.id, name: `Restaurant ${suffix}`, slug,
      subscriptions: { create: { planId: plan.id, startsAt: new Date() } },
      branches: { create: { name: `Branch ${suffix}` } },
      menuCategories: { create: { name: `Category ${suffix}`, items: { create: { name: `Dish ${suffix}`, price: suffix === 'a' ? 100 : 200 } } } },
    }, include: { branches: true } });
    await db.diningTable.create({ data: { branchId: restaurant.branches[0].id, tableCode: 'T01', displayName: 'T01' } });
    fixtures.push(restaurant);
  }
  for (const restaurant of fixtures) {
    const origin = `https://${restaurant.slug}.buffetqr.in`;
    const response = await request(app).get(`/api/v1/guest/public-menu/${restaurant.slug}`).set('Origin', origin);
    assert.equal(response.status, 200);
    assert.equal(response.body.data.name, restaurant.name);
    const other = fixtures.find((r) => r.id !== restaurant.id)!;
    assert.equal((await request(app).get(`/api/v1/guest/public-menu/${other.slug}`).set('Origin', origin)).status, 404);
    assert.equal((await request(app).get(`/api/v1/guest/public-menu/${restaurant.slug}?branch=${other.branches[0].id}`).set('Origin', origin)).status, 404);
    assert.equal((await request(app).options('/api/v1/guest/public-menu/' + restaurant.slug).set('Origin', origin).set('Access-Control-Request-Method', 'GET')).headers['access-control-allow-origin'], origin);
  }
  const extraBranch = await db.branch.create({ data: { restaurantId: fixtures[0].id, name: 'Second branch' } });
  await db.menuCategory.create({ data: { restaurantId: fixtures[0].id, branchId: extraBranch.id, name: 'Second branch menu', items: { create: { name: 'Branch dish', price: 321 } } } });
  const branchMenu = await request(app).get(`/api/v1/guest/public-menu/${fixtures[0].slug}?branch=${extraBranch.id}`).set('Origin', `https://${fixtures[0].slug}.buffetqr.in`);
  assert.equal(branchMenu.status, 200);
  assert.equal(branchMenu.body.data.categories.find((c: { name: string }) => c.name === 'Second branch menu').items[0].price, '321');
  const selection = await request(app).get(`/api/v1/guest/public-menu/${fixtures[0].slug}`).set('Origin', `https://${fixtures[0].slug}.buffetqr.in`);
  assert.equal(selection.body.data.branches.length, 2);
  assert.equal(selection.body.data.categories.length, 0);
  await db.restaurant.update({ where: { id: fixtures[1].id }, data: { accountStatus: 'SUSPENDED' } });
  assert.equal((await request(app).get(`/api/v1/guest/public-menu/${fixtures[1].slug}`).set('Origin', `https://${fixtures[1].slug}.buffetqr.in`)).status, 404);
  await db.restaurant.update({ where: { id: fixtures[1].id }, data: { accountStatus: 'ACTIVE' } });
  const { initRealtime, realtimeEmitter } = await import('../../src/realtime/realtimeEmitter.js');
  const { hashGuestToken, hashQrToken } = await import('../../src/utils/token.js');
  const { generateAccessToken } = await import('../../src/utils/jwt.js');
  const staff = [];
  for (const restaurant of fixtures) {
    const user = await db.user.create({ data: { email: `${restaurant.slug}@example.test`, displayName: restaurant.name, passwordHash: 'unused-test-fixture', memberships: { create: { restaurantId: restaurant.id, role: RestaurantRole.OWNER } } } });
    userIds.push(user.id);
    staff.push({ user, token: generateAccessToken({ userId: user.id, email: user.email, platformRole: PlatformRole.RESTAURANT_USER, tokenVersion: 1 }) });
  }
  const guestSessionIds: string[] = [];
  const guestTokens = ['phase2c-guest-a', 'phase2c-guest-b'];
  for (let i = 0; i < fixtures.length; i++) {
    const table = await db.diningTable.findFirstOrThrow({ where: { branchId: fixtures[i].branches[0].id } });
    const qr = await db.qRToken.create({ data: { diningTableId: table.id, tokenHash: hashQrToken(guestTokens[i]) } });
    const session = await db.guestSession.create({ data: { qrTokenId: qr.id, diningTableId: table.id, accessTokenHash: hashGuestToken(guestTokens[i]), expiresAt: new Date(Date.now() + 60000) } });
    guestSessionIds.push(session.id);
  }
  const server = createServer(app);
  const realtime = initRealtime(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Local server unavailable');
  try {
    const refresh = await db.refreshSession.create({ data: { userId: staff[0].user.id, tokenHash: 'phase2c-refresh', tokenFamilyId: 'phase2c-family', expiresAt: new Date(Date.now() + 60000) } });
    const boundToken = generateAccessToken({ userId: staff[0].user.id, email: staff[0].user.email, platformRole: PlatformRole.RESTAURANT_USER, tokenVersion: 1, sessionId: refresh.id });
    await db.refreshSession.update({ where: { id: refresh.id }, data: { revokedAt: new Date() } });
    await new Promise<void>((resolve, reject) => {
      const socket = io(`http://127.0.0.1:${address.port}`, { forceNew: true, transports: ['websocket'], auth: { token: boundToken }, timeout: 5000 });
      socket.once('connect', () => { socket.disconnect(); reject(new Error('Revoked session accepted')); });
      socket.once('connect_error', (error) => { socket.disconnect(); if (/unauthorized/i.test(error.message)) resolve(); else reject(error); });
    });
    console.log('Revoked session rejected');
    for (let i = 0; i < staff.length; i++) {
      await new Promise<void>((resolve, reject) => {
        const socket = io(`http://127.0.0.1:${address.port}`, { forceNew: true, transports: ['websocket'], auth: { token: staff[i].token }, extraHeaders: { Origin: `https://${fixtures[i].slug}.buffetqr.in` }, timeout: 5000 });
        socket.once('connect', async () => {
          try {
            const rooms = realtime.sockets.sockets.get(socket.id!)?.rooms;
            assert(rooms?.has(`restaurant:${fixtures[i].id}:admin`));
            assert(!rooms?.has(`restaurant:${fixtures[1-i].id}:admin`));
            const own = await socket.timeout(5000).emitWithAck('subscribe:branch', { restaurantId: fixtures[i].id, branchId: fixtures[i].branches[0].id });
            assert.equal(own.ok, true);
            const foreign = await socket.timeout(5000).emitWithAck('subscribe:branch', { restaurantId: fixtures[1-i].id, branchId: fixtures[1-i].branches[0].id });
            assert.equal(foreign.ok, false);
            const forged = await socket.timeout(5000).emitWithAck('subscribe:branch', { restaurantId: fixtures[i].id, branchId: fixtures[1-i].branches[0].id });
            assert.equal(forged.ok, false);
            const received: string[] = [];
            let deliveryMs = 0;
            const emittedAt = performance.now();
            socket.on('order:status_updated', (event: { resource: { restaurantId: string } }) => {
              received.push(event.resource.restaurantId);
              deliveryMs = performance.now() - emittedAt;
            });
            await new Promise<void>((done) => {
              socket.once('phase2c:barrier', done);
              for (const r of [fixtures[1-i], fixtures[i]]) {
                realtimeEmitter.emitOrderStatusUpdated({ id: `order-${r.id}`, orderNumber: 'TEST', restaurantId: r.id, branchId: r.branches[0].id, diningTableId: 'test-table', guestSessionId: 'test-guest', status: OrderStatus.PREPARING, estimatedPrepMinutes: null }, { fromStatus: OrderStatus.ACCEPTED, toStatus: OrderStatus.PREPARING });
              }
              realtime.to(`restaurant:${fixtures[i].id}:kitchen`).emit('phase2c:barrier');
            });
            assert.deepEqual(received, [fixtures[i].id]);
            console.log('Local authorized event delivery ms', Math.round(deliveryMs * 10) / 10);
            socket.disconnect(); resolve();
          } catch (error) { socket.disconnect(); reject(error); }
        });
        socket.once('connect_error', reject);
      });
    }
    console.log('Staff room and event isolation passed');
    for (let i = 0; i < fixtures.length; i++) {
      await new Promise<void>((resolve, reject) => {
        const socket = io(`http://127.0.0.1:${address.port}`, { forceNew: true, transports: ['websocket'], auth: { guestToken: guestTokens[i] }, extraHeaders: { Origin: `https://${fixtures[i].slug}.buffetqr.in` }, timeout: 5000 });
        socket.once('connect', () => {
          const rooms = realtime.sockets.sockets.get(socket.id!)?.rooms;
          if (!rooms?.has(`restaurant:${fixtures[i].id}:guests`) || rooms.has(`restaurant:${fixtures[1-i].id}:guests`)) {
            socket.disconnect(); reject(new Error('Cross-tenant room isolation failed')); return;
          }
          socket.emit('subscribe:branch', { restaurantId: fixtures[1-i].id, branchId: fixtures[1-i].branches[0].id }, (ack: { ok: boolean }) => {
            socket.disconnect(); if (ack.ok) reject(new Error('Guest joined staff branch')); else resolve();
          });
        });
        socket.once('connect_error', reject);
      });
    }
    console.log('Guest room isolation passed');
    await new Promise<void>((resolve, reject) => {
      const socket = io(`http://127.0.0.1:${address.port}`, { forceNew: true, transports: ['polling'], auth: { guestToken: guestTokens[0] }, timeout: 5000 });
      socket.once('connect', async () => {
        try {
          await db.restaurant.update({ where: { id: fixtures[0].id }, data: { status: 'INACTIVE', accountStatus: 'SUSPENDED' } });
          socket.once('disconnect', resolve);
          await realtimeEmitter.evictRestaurantStaffSockets(fixtures[0].id);
        } catch (error) { socket.disconnect(); reject(error); }
      });
      socket.once('connect_error', reject);
    });
    console.log('Suspended connection evicted');
    await new Promise<void>((resolve, reject) => {
      const socket = io(`http://127.0.0.1:${address.port}`, { forceNew: true, transports: ['polling'], auth: { guestToken: guestTokens[0] }, timeout: 5000 });
      socket.once('connect', () => { socket.disconnect(); reject(new Error('Suspended restaurant reconnected')); });
      socket.once('connect_error', (error) => { socket.disconnect(); if (/unauthorized/i.test(error.message)) resolve(); else reject(error); });
    });
    await new Promise<void>((resolve, reject) => {
      const socket = io(`http://127.0.0.1:${address.port}`, { forceNew: true, transports: ['websocket'], extraHeaders: { Origin: `https://${fixtures[1].slug}.buffetqr.in` }, timeout: 5000 });
      socket.once('connect', () => { socket.disconnect(); reject(new Error('Unauthenticated socket accepted')); });
      socket.once('connect_error', (error) => { socket.disconnect(); if (/unauthorized/i.test(error.message)) resolve(); else reject(error); });
    });
  } finally { realtime.close(); server.close(); await db.guestSession.deleteMany({ where: { id: { in: guestSessionIds } } }); }
  console.log('Real database HTTP tenant checks passed');
} finally {
  if (userIds.length) await db.user.deleteMany({ where: { id: { in: userIds } } });
  if (tenantIds.length) await db.tenant.deleteMany({ where: { id: { in: tenantIds } } });
  if (planId) await db.subscriptionPlan.delete({ where: { id: planId } });
  await db.$disconnect();
}
