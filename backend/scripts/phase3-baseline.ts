import { performance } from 'node:perf_hooks';
import { createServer } from 'node:http';

const url = new URL(process.env.DATABASE_URL || 'postgresql://invalid');
if (process.env.NODE_ENV !== 'test' || url.hostname !== '127.0.0.1' || url.pathname !== '/buffetqr_phase3_test') {
  throw new Error('Dedicated local Phase 3 test database required');
}
const { createApp } = await import('../src/app.js');
const { prisma } = await import('../src/config/prisma.js');
const restaurant = await prisma.restaurant.findUnique({ where: { slug: 'phase3-recovery' } });
if (!restaurant) throw new Error('Synthetic recovery fixture required');
const plan = await prisma.subscriptionPlan.upsert({
  where: { code: 'PHASE3BASE' }, create: { code: 'PHASE3BASE', name: 'Test plan', price: 100 }, update: {},
});
if (!await prisma.restaurantSubscription.findFirst({ where: { restaurantId: restaurant.id } })) {
  await prisma.restaurantSubscription.create({ data: { restaurantId: restaurant.id, planId: plan.id, startsAt: new Date() } });
}
if (!await prisma.menuCategory.findFirst({ where: { restaurantId: restaurant.id, name: 'Baseline menu' } })) {
  await prisma.menuCategory.create({
    data: { restaurantId: restaurant.id, name: 'Baseline menu', items: { create: { name: 'Test dish', price: 100 } } },
  });
}
const server = createServer(createApp());
await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
const address = server.address();
if (!address || typeof address === 'string') throw new Error('No server address');
const endpoint = 'http://127.0.0.1:' + address.port + '/api/v1/guest/public-menu/' + restaurant.slug;
try {
  for (const concurrency of [20, 50]) {
    const timings: number[] = [];
    let failures = 0;
    const cpuStart = process.cpuUsage();
    const started = performance.now();
    await Promise.all(Array.from({ length: concurrency }, async () => {
      for (let i = 0; i < (concurrency === 20 ? 3 : 1); i++) {
        const start = performance.now();
        try {
          const response = await fetch(endpoint, { headers: { Origin: 'https://phase3-recovery.buffetqr.in' } });
          await response.arrayBuffer();
          if (!response.ok) failures++;
        } catch { failures++; }
        timings.push(performance.now() - start);
      }
    }));
    timings.sort((a,b) => a-b);
    const percentile = (p: number) => Math.round(timings[Math.ceil(p * timings.length)-1] * 10) / 10;
    const elapsed = performance.now() - started;
    const cpu = process.cpuUsage(cpuStart);
    console.log(JSON.stringify({ concurrency, requests: timings.length, failures, elapsedMs: Math.round(elapsed),
      requestsPerSecond: Math.round(timings.length * 1000 / elapsed), p50: percentile(.5), p95: percentile(.95),
      p99: percentile(.99), cpuMs: Math.round((cpu.user+cpu.system)/1000), rssMiB: Math.round(process.memoryUsage().rss/1048576) }));
    if (failures) process.exitCode = 1;
  }
} finally {
  await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  await prisma.$disconnect();
}
