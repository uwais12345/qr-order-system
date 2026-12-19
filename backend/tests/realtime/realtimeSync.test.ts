import http from 'http';
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import { io as createClient, Socket as ClientSocket } from 'socket.io-client';
import { GuestSessionStatus, OrderStatus, PlatformRole, RestaurantRole } from '@prisma/client';
import { prisma } from '../../src/config/prisma.js';
import { generateAccessToken } from '../../src/utils/jwt.js';
import { hashGuestToken } from '../../src/utils/token.js';
import { initRealtime, realtimeEmitter } from '../../src/realtime/realtimeEmitter.js';

vi.mock('../../src/config/prisma.js', () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    guestSession: { findUnique: vi.fn() },
    customerOrder: { findFirst: vi.fn(), findUnique: vi.fn() },
    branch: { findFirst: vi.fn() },
  },
}));

describe('Live Socket.IO Real-Time Sync & Tenant Isolation', () => {
  let httpServer: http.Server;
  let port: number;
  const clients: ClientSocket[] = [];

  const rstA = '11111111-1111-4111-8111-111111111111';
  const rstB = '22222222-2222-4222-8222-222222222222';
  const branchA = '33333333-3333-4333-8333-333333333333';
  const branchB = '44444444-4444-4444-8444-444444444444';
  const gsA = '55555555-5555-4555-8555-555555555555';
  const gsB = '66666666-6666-4666-8666-666666666666';

  const guestTokenA = 'guest-a-live-token';
  const guestTokenB = 'guest-b-live-token';

  beforeAll(async () => {
    httpServer = http.createServer();
    initRealtime(httpServer);
    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        const addr = httpServer.address();
        port = typeof addr === 'object' && addr ? addr.port : 0;
        resolve();
      });
    });
  });

  afterAll(async () => {
    for (const c of clients) {
      c.disconnect();
    }
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  function connectClient(auth: Record<string, string>): Promise<ClientSocket> {
    return new Promise((resolve, reject) => {
      const client = createClient(`http://127.0.0.1:${port}`, {
        auth,
        transports: ['websocket'],
        forceNew: true,
      });
      clients.push(client);
      client.on('connect', () => resolve(client));
      client.on('connect_error', (err) => reject(err));
    });
  }

  it('broadcasts menu:updated, restaurant:updated, and order:status_updated strictly within tenant rooms', async () => {
    const ownerAToken = generateAccessToken({
      userId: 'owner-a',
      email: 'ownera@serveqr.io',
      platformRole: PlatformRole.RESTAURANT_USER,
    });
    const superAdminToken = generateAccessToken({
      userId: 'sa-live',
      email: 'sa@serveqr.io',
      platformRole: PlatformRole.SUPER_ADMIN,
    });

    (prisma.user.findUnique as any).mockImplementation(async ({ where }: any) => {
      if (where.id === 'owner-a') {
        return {
          id: 'owner-a',
          platformRole: PlatformRole.RESTAURANT_USER,
          status: 'ACTIVE',
          memberships: [{ restaurantId: rstA, role: RestaurantRole.OWNER }],
        };
      }
      if (where.id === 'sa-live') {
        return {
          id: 'sa-live',
          platformRole: PlatformRole.SUPER_ADMIN,
          status: 'ACTIVE',
          memberships: [],
        };
      }
      return null;
    });

    (prisma.guestSession.findUnique as any).mockImplementation(async ({ where }: any) => {
      if (where.accessTokenHash === hashGuestToken(guestTokenA)) {
        return {
          id: gsA,
          status: GuestSessionStatus.ACTIVE,
          expiresAt: new Date(Date.now() + 60_000),
          qrToken: { status: 'ACTIVE', revokedAt: null, expiresAt: null },
          diningTable: { branch: { id: branchA, restaurantId: rstA, restaurant: { status: 'ACTIVE', accountStatus: 'ACTIVE', subscriptions: [{ status: 'ACTIVE', endsAt: null }] } } },
        };
      }
      if (where.accessTokenHash === hashGuestToken(guestTokenB)) {
        return {
          id: gsB,
          status: GuestSessionStatus.ACTIVE,
          expiresAt: new Date(Date.now() + 60_000),
          qrToken: { status: 'ACTIVE', revokedAt: null, expiresAt: null },
          diningTable: { branch: { id: branchB, restaurantId: rstB, restaurant: { status: 'ACTIVE', accountStatus: 'ACTIVE', subscriptions: [{ status: 'ACTIVE', endsAt: null }] } } },
        };
      }
      return null;
    });

    const [guestAClient, guestBClient, ownerAClient, saClient] = await Promise.all([
      connectClient({ guestToken: guestTokenA }),
      connectClient({ guestToken: guestTokenB }),
      connectClient({ token: ownerAToken }),
      connectClient({ token: superAdminToken }),
    ]);

    const receivedGuestA: any[] = [];
    const receivedGuestB: any[] = [];
    const receivedOwnerA: any[] = [];
    const receivedSA: any[] = [];

    guestAClient.on('menu:updated', (e) => receivedGuestA.push({ type: 'menu:updated', e }));
    guestAClient.on('restaurant:updated', (e) => receivedGuestA.push({ type: 'restaurant:updated', e }));
    guestAClient.on('order:status_updated', (e) => receivedGuestA.push({ type: 'order:status_updated', e }));

    guestBClient.on('menu:updated', (e) => receivedGuestB.push({ type: 'menu:updated', e }));
    guestBClient.on('restaurant:updated', (e) => receivedGuestB.push({ type: 'restaurant:updated', e }));
    guestBClient.on('order:status_updated', (e) => receivedGuestB.push({ type: 'order:status_updated', e }));

    ownerAClient.on('menu:updated', (e) => receivedOwnerA.push({ type: 'menu:updated', e }));
    ownerAClient.on('order:status_updated', (e) => receivedOwnerA.push({ type: 'order:status_updated', e }));

    saClient.on('restaurant:updated', (e) => receivedSA.push({ type: 'restaurant:updated', e }));
    saClient.on('order:status_updated', (e) => receivedSA.push({ type: 'order:status_updated', e }));

    // Emit Restaurant A events
    realtimeEmitter.emitMenuUpdated(rstA, {
      action: 'MENU_ITEM_AVAILABILITY_CHANGED',
      entityType: 'MenuItem',
      entityId: 'item-1',
    });
    realtimeEmitter.emitRestaurantUpdated(rstA, {
      action: 'RESTAURANT_PROFILE_UPDATED',
      payAtRestaurantEnabled: true,
    });
    realtimeEmitter.emitOrderStatusUpdated(
      {
        id: 'ord-1',
        orderNumber: 'ORD-101',
        restaurantId: rstA,
        branchId: branchA,
        diningTableId: 'tbl-1',
        guestSessionId: gsA,
        status: OrderStatus.PREPARING,
        estimatedPrepMinutes: 12,
      },
      { fromStatus: OrderStatus.ACCEPTED, toStatus: OrderStatus.PREPARING }
    );

    await new Promise((r) => setTimeout(r, 120));

    expect(receivedGuestA.map((x) => x.type)).toEqual([
      'menu:updated',
      'restaurant:updated',
      'order:status_updated',
    ]);
    expect(receivedOwnerA.map((x) => x.type)).toEqual(['menu:updated', 'order:status_updated']);
    expect(receivedSA.map((x) => x.type)).toEqual(['restaurant:updated', 'order:status_updated']);
    // Strict tenant isolation: Restaurant B guest receives ZERO events from Restaurant A
    expect(receivedGuestB).toHaveLength(0);
  });
});
