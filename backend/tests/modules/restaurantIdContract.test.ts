import { describe, it, expect, vi, beforeEach } from 'vitest';
import { prisma } from '../../src/config/prisma.js';
import { AuthService } from '../../src/modules/auth/auth.service.js';
import { serializeOrder } from '../../src/utils/orderHelpers.js';

vi.mock('../../src/config/prisma.js', () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
    },
    restaurant: {
      findUnique: vi.fn(),
    },
  },
}));

describe('Restaurant ID contract (UUID canonical + separate publicId)', () => {
  const authService = new AuthService();
  const restAUuid = '11111111-1111-4111-8111-111111111111';

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('AuthService.getCurrentUser returns canonical UUID restaurantId alongside nested publicId', async () => {
    (prisma.user.findUnique as any).mockResolvedValueOnce({
      id: 'user-owner-a',
      email: 'owner@abc.in',
      displayName: 'ABC Owner',
      platformRole: 'RESTAURANT_USER',
      status: 'ACTIVE',
      memberships: [
        {
          id: 'mem-1',
          restaurantId: restAUuid,
          role: 'OWNER',
          restaurant: {
            id: restAUuid,
            publicId: 'SR001',
            name: 'ABC Restaurant',
            slug: 'abc-restaurant',
            status: 'ACTIVE',
            logoUrl: null,
            payAtRestaurantEnabled: true,
            subscriptions: [],
          },
        },
      ],
    });

    const user = await authService.getCurrentUser('user-owner-a');
    expect(user.memberships[0].restaurantId).toBe(restAUuid);
    expect(user.memberships[0].restaurant.id).toBe(restAUuid);
    expect(user.memberships[0].restaurant.publicId).toBe('SR001');
  });

  it('AuthService.getInviteDetails preserves canonical UUID restaurantId and exposes restaurantPublicId separately', async () => {
    (prisma.restaurant.findUnique as any).mockResolvedValueOnce({
      id: restAUuid,
      publicId: 'SR001',
      name: 'ABC Restaurant',
      inviteSetupCompleted: false,
      memberships: [
        {
          user: {
            id: 'user-owner-a',
            email: 'owner@abc.in',
            displayName: 'ABC Owner',
            status: 'ACTIVE',
          },
        },
      ],
    });

    const details = await authService.getInviteDetails('valid-invite-token');
    expect(details.restaurantId).toBe(restAUuid);
    expect(details.restaurantPublicId).toBe('SR001');
    expect(details.restaurantName).toBe('ABC Restaurant');
  });

  it('serializeOrder preserves canonical restaurantId UUID while exposing restaurant.publicId separately', () => {
    const serialized = serializeOrder({
      id: 'ord-uuid-1',
      orderNumber: 'ORD-0001',
      restaurantId: restAUuid,
      branchId: 'br-uuid-1',
      diningTableId: 'tbl-uuid-1',
      guestSessionId: 'gs-1',
      status: 'PLACED',
      paymentMethod: 'PAY_AT_RESTAURANT',
      paymentStatus: 'PENDING',
      subtotal: '100.00',
      discountTotal: '0.00',
      taxTotal: '5.00',
      grandTotal: '105.00',
      restaurant: {
        id: restAUuid,
        publicId: 'SR001',
        name: 'ABC Restaurant',
        slug: 'abc-restaurant',
        logoUrl: null,
      },
      items: [],
      taxLines: [],
      payments: [],
    });

    expect(serialized.restaurantId).toBe(restAUuid);
    expect(serialized.restaurant?.id).toBe(restAUuid);
    expect(serialized.restaurant?.publicId).toBe('SR001');
  });
});
