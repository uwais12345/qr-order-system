import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { performance } from 'node:perf_hooks';
import { io } from 'socket.io-client';

const url = new URL(process.env.DATABASE_URL || 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || url.hostname !== '127.0.0.1' || url.pathname !== '/buffetqr_phase3_test') {
  throw new Error('Dedicated local Phase 3 test database required');
}
const { prisma } = await import('../src/config/prisma.js');
const { createApp } = await import('../src/app.js');
const { initRealtime } = await import('../src/realtime/realtimeEmitter.js');
const { hashGuestToken } = await import('../src/utils/token.js');
const { generateAccessToken } = await import('../src/utils/jwt.js');
const restaurant = await prisma.restaurant.findUniqueOrThrow({ where: { slug: 'phase3-recovery' } });
const table = await prisma.diningTable.findFirstOrThrow({ where: { branch: { restaurantId: restaurant.id } }, include: { qrTokens: true } });
const item = await prisma.menuItem.findFirstOrThrow({ where: { category: { restaurantId: restaurant.id, name: 'Baseline menu' } } });
const run = randomUUID();
const staff = await prisma.user.create({ data: {
  email: 'baseline-' + run + '@example.test', displayName: 'Baseline staff', passwordHash: 'test-only',
  memberships: { create: { restaurantId: restaurant.id, role: 'OWNER' } },
} });
const token = generateAccessToken({ userId: staff.id, email: staff.email, platformRole: 'RESTAURANT_USER', tokenVersion: 1 });
const guests = [];
for (let i = 0; i < 20; i++) {
  const raw = randomUUID();
  const session = await prisma.guestSession.create({ data: {
    qrTokenId: table.qrTokens[0].id, diningTableId: table.id, accessTokenHash: hashGuestToken(raw),
    expiresAt: new Date(Date.now() + 3600000),
    carts: { create: { items: { create: { menuItemId: item.id, quantity: 1, unitPriceAtAdd: item.price } } } },
  } });
  guests.push({ raw, session });
}
const server = createServer(createApp());
const realtime = initRealtime(server);
await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
const address = server.address();
if (!address || typeof address === 'string') throw new Error('No local server address');
const origin = 'http://127.0.0.1:' + address.port;
const socket = io(origin, { transports: ['websocket'], auth: { token }, forceNew: true, reconnection: false });
const events = new Map<string, number>();
socket.on('order:created', (event: { resource: { id: string } }) => events.set(event.resource.id, performance.now()));
try {
  await new Promise<void>((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject); });
  const starts: number[] = [];
  const durations: number[] = [];
  const result = await Promise.all(guests.map(async ({ raw }, i) => {
    const start = performance.now(); starts[i] = start;
    const response = await fetch(origin + '/api/v1/guest/orders', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-guest-token': raw },
      body: JSON.stringify({ customerName: 'Test guest', customerPhone: '9000000000',
        paymentMethod: 'PAY_AT_RESTAURANT', idempotencyKey: run + '-' + i }),
    });
    const body = await response.json() as { data?: { order?: { id: string } } };
    durations.push(performance.now() - start);
    return { status: response.status, id: body.data?.order?.id, start };
  }));
  await new Promise(resolve => setTimeout(resolve, 100));
  const successful = result.filter(r => r.status === 201 && r.id);
  const eventTimes = successful.flatMap(r => r.id && events.has(r.id) ? [events.get(r.id)! - r.start] : []);
  durations.sort((a,b) => a-b); eventTimes.sort((a,b) => a-b);
  const percentile = (values: number[], p: number) => values.length ? Math.round(values[Math.ceil(p * values.length)-1] * 10)/10 : null;
  console.log(JSON.stringify({ concurrentOrders: guests.length, successful: successful.length, failures: result.length-successful.length,
    statuses: result.reduce<Record<number,number>>((a,r) => { a[r.status]=(a[r.status]||0)+1; return a; }, {}),
    orderMs: { p50: percentile(durations,.5), p95: percentile(durations,.95), p99: percentile(durations,.99) },
    receivedEvents: eventTimes.length, requestToEventP95Ms: percentile(eventTimes,.95) }));
  if (successful.length !== guests.length || eventTimes.length !== successful.length) process.exitCode = 1;
} finally {
  socket.disconnect(); realtime.close(); server.close(); await prisma.$disconnect();
}
