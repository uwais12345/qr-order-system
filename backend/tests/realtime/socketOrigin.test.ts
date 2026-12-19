import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { io } from 'socket.io-client';
import { initRealtime } from '../../src/realtime/realtimeEmitter.js';

vi.mock('../../src/config/prisma.js', () => ({
  prisma: {
    restaurant: {
      findFirst: vi.fn(async ({ where }: { where: { slug: string } }) =>
        where.slug === 'active-cafe' ? { id: 'active' } : null
      ),
    },
  },
}));

describe('Socket.IO origin enforcement', () => {
  const server = http.createServer();
  const realtime = initRealtime(server);
  let base: string;

  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing test port');
    base = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => realtime.close(() => resolve()));
  });

  it('rejects an unrecognized polling origin', async () => {
    const response = await fetch(`${base}/socket.io/?EIO=4&transport=polling`, {
      headers: { origin: 'https://evil.example' },
    });
    expect(response.status).toBe(400);
  });

  it.each([
    ['https://active-cafe.buffetqr.in', true],
    ['https://inactive-cafe.buffetqr.in', false],
    ['https://evil.example', false],
  ])('checks WebSocket handshake origin %s', async (origin, allowed) => {
    const result = await new Promise<boolean>((resolve) => {
      const client = io(base, {
        transports: ['websocket'], forceNew: true, reconnection: false,
        timeout: 3000, extraHeaders: { Origin: origin },
      });
      const finish = (opened: boolean) => { client.disconnect(); resolve(opened); };
      client.io.on('open', () => finish(true));
      client.on('connect_error', () => finish(false));
    });
    expect(result).toBe(allowed);
  });
});
