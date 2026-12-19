import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import {
  CartStatus,
  GuestSessionStatus,
  ItemAvailability,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  PlatformRole,
  RestaurantRole,
  RestaurantStatus,
  SubscriptionStatus,
  TableOccupancyStatus,
  TableStatus,
} from '@prisma/client';
import { generateAccessToken } from '../../src/utils/jwt.js';
import { hashGuestToken } from '../../src/utils/token.js';

const REST_A_ID = 'aaaa1111-1111-4111-8111-111111111111';
const REST_B_ID = 'bbbb2222-2222-4222-8222-222222222222';
const BRANCH_A_ID = 'aaaa3333-3333-4333-8333-333333333333';
const BRANCH_B_ID = 'bbbb3333-3333-4333-8333-333333333333';
const ORDER_A_ID = 'aaaa4444-4444-4444-8444-444444444444';
const ORDER_B_ID = 'bbbb4444-4444-4444-8444-444444444444';
const CAT_A_ID = 'aaaa5555-5555-4555-8555-555555555555';
const CAT_B_ID = 'bbbb5555-5555-4555-8555-555555555555';
const ITEM_A_ID = 'aaaa6666-6666-4666-8666-666666666666';
const ITEM_B_ID = 'bbbb6666-6666-4666-8666-666666666666';
const TABLE_A_ID = 'aaaa7777-7777-4777-8777-777777777777';
const TABLE_B_ID = 'bbbb7777-7777-4777-8777-777777777777';
const GUEST_SESSION_A_ID = 'aaaa8888-8888-4888-8888-888888888888';
const QR_A_ID = 'aaaa9999-9999-4999-8999-999999999999';
const GUEST_A_TOKEN = 'guest_token_restaurant_a_secret_123456';

interface StoreState {
  orders: Record<string, any>;
  categories: Record<string, any>;
  menuItems: Record<string, any>;
  tables: Record<string, any>;
  cartItems: any[];
}

const store: StoreState = {
  orders: {},
  categories: {},
  menuItems: {},
  tables: {},
  cartItems: [],
};

const ownerAUser = {
  id: 'user-owner-a',
  email: 'owner.a@serveqr.in',
  displayName: 'Owner A',
  platformRole: PlatformRole.RESTAURANT_USER,
  status: 'ACTIVE',
  tokenVersion: 1,
  memberships: [
    {
      id: 'mem-owner-a',
      restaurantId: REST_A_ID,
      role: RestaurantRole.OWNER,
      status: 'ACTIVE',
      restaurant: {
        id: REST_A_ID,
        tenantId: 'tenant-a',
        name: 'Restaurant A',
        slug: 'restaurant-a',
        status: RestaurantStatus.ACTIVE,
        subscriptions: [{ id: 'sub-a', status: SubscriptionStatus.ACTIVE, endsAt: null }],
      },
    },
  ],
};

const kitchenAUser = {
  id: 'user-kitchen-a',
  email: 'kitchen.a@serveqr.in',
  displayName: 'Kitchen A',
  platformRole: PlatformRole.RESTAURANT_USER,
  status: 'ACTIVE',
  tokenVersion: 1,
  memberships: [
    {
      id: 'mem-kitchen-a',
      restaurantId: REST_A_ID,
      role: RestaurantRole.KITCHEN,
      status: 'ACTIVE',
      restaurant: ownerAUser.memberships[0].restaurant,
    },
  ],
};

const restaurantsById: Record<string, any> = {
  [REST_A_ID]: {
    id: REST_A_ID,
    tenantId: 'tenant-a',
    name: 'Restaurant A',
    slug: 'restaurant-a',
    status: RestaurantStatus.ACTIVE,
    subscriptions: [{ id: 'sub-a', status: SubscriptionStatus.ACTIVE, endsAt: null }],
  },
  [REST_B_ID]: {
    id: REST_B_ID,
    tenantId: 'tenant-b',
    name: 'Restaurant B',
    slug: 'restaurant-b',
    status: RestaurantStatus.ACTIVE,
    subscriptions: [{ id: 'sub-b', status: SubscriptionStatus.ACTIVE, endsAt: null }],
  },
};

const prismaMock: any = {
  $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
  $transaction: vi.fn(async (cb: (tx: any) => Promise<any>) => cb(prismaMock)),
  user: {
    findUnique: vi.fn(async ({ where }: any) => {
      if (where.id === ownerAUser.id) return ownerAUser;
      if (where.id === kitchenAUser.id) return kitchenAUser;
      if (where.email === 'existing.other@b.in') {
        return { id: 'user-other-b', email: 'existing.other@b.in' };
      }
      if (where.email === ownerAUser.email) {
        return { id: ownerAUser.id, email: ownerAUser.email };
      }
      return null;
    }),
  },
  restaurant: {
    findFirst: vi.fn(async ({ where }: any) => {
      const orList = where?.OR ?? [];
      for (const clause of orList) {
        if (clause.id && restaurantsById[clause.id]) return restaurantsById[clause.id];
        const match = Object.values(restaurantsById).find((r) => r.slug === clause.slug);
        if (match) return match;
      }
      return null;
    }),
  },
  branch: {
    findFirst: vi.fn(async ({ where }: any) => {
      if (where.id === BRANCH_A_ID && where.restaurantId === REST_A_ID) {
        return { id: BRANCH_A_ID, restaurantId: REST_A_ID };
      }
      if (where.id === BRANCH_B_ID && where.restaurantId === REST_B_ID) {
        return { id: BRANCH_B_ID, restaurantId: REST_B_ID };
      }
      return null;
    }),
  },
  customerOrder: {
    findFirst: vi.fn(async ({ where }: any) => {
      const order = store.orders[where.id];
      if (!order || order.restaurantId !== where.restaurantId) return null;
      return order;
    }),
    findUniqueOrThrow: vi.fn(async ({ where }: any) => {
      const order = store.orders[where.id];
      if (!order) throw new Error('Order not found');
      return order;
    }),
    updateMany: vi.fn(async ({ where, data }: any) => {
      const order = store.orders[where.id];
      if (!order || order.restaurantId !== where.restaurantId || order.status !== where.status) {
        return { count: 0 };
      }
      store.orders[where.id] = { ...order, ...data };
      return { count: 1 };
    }),
  },
  orderStatusHistory: {
    create: vi.fn(async () => ({ id: 'hist-1' })),
  },
  menuCategory: {
    findFirst: vi.fn(async ({ where }: any) => {
      const cat = store.categories[where.id];
      if (!cat || cat.restaurantId !== where.restaurantId) return null;
      return { ...cat, _count: { items: 0 } };
    }),
    update: vi.fn(async ({ where, data }: any) => {
      store.categories[where.id] = { ...store.categories[where.id], ...data };
      return store.categories[where.id];
    }),
    delete: vi.fn(async ({ where }: any) => {
      delete store.categories[where.id];
      return { id: where.id };
    }),
  },
  menuItem: {
    findFirst: vi.fn(async ({ where }: any) => {
      const item = store.menuItems[where.id];
      if (!item) return null;
      const cat = store.categories[item.categoryId];
      if (where.category?.restaurantId && cat?.restaurantId !== where.category.restaurantId) {
        return null;
      }
      return { ...item, category: cat, modifierGroups: [] };
    }),
    update: vi.fn(async ({ where, data }: any) => {
      store.menuItems[where.id] = { ...store.menuItems[where.id], ...data };
      return { ...store.menuItems[where.id], modifierGroups: [] };
    }),
    delete: vi.fn(async ({ where }: any) => {
      delete store.menuItems[where.id];
      return { id: where.id };
    }),
  },
  diningTable: {
    findFirst: vi.fn(async ({ where }: any) => {
      const table = store.tables[where.id];
      if (!table) return null;
      if (where.branch?.restaurantId && table.restaurantId !== where.branch.restaurantId) {
        return null;
      }
      return table;
    }),
    update: vi.fn(async ({ where, data }: any) => {
      store.tables[where.id] = { ...store.tables[where.id], ...data };
      return store.tables[where.id];
    }),
    delete: vi.fn(async ({ where }: any) => {
      delete store.tables[where.id];
      return { id: where.id };
    }),
  },
  guestSession: {
    findUnique: vi.fn(async ({ where }: any) => {
      if (where.accessTokenHash !== hashGuestToken(GUEST_A_TOKEN)) return null;
      return {
        id: GUEST_SESSION_A_ID,
        qrTokenId: QR_A_ID,
        status: GuestSessionStatus.ACTIVE,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        customerName: 'Guest A',
        customerPhone: '9876543210',
        phoneVerified: true,
        qrToken: { status: 'ACTIVE', revokedAt: null, expiresAt: null },
        diningTable: {
          id: TABLE_A_ID,
          tableCode: 'T01',
          displayName: 'Table T01',
          status: TableStatus.ACTIVE,
          branch: {
            id: BRANCH_A_ID,
            name: 'Main A',
            status: 'ACTIVE',
            restaurant: {
              ...restaurantsById[REST_A_ID],
              logoUrl: null,
              payAtRestaurantEnabled: true,
              otpVerificationEnabled: false,
              paymentConfig: null,
            },
          },
        },
      };
    }),
  },
  cart: {
    findFirst: vi.fn(async () => ({ id: 'cart-a', guestSessionId: GUEST_SESSION_A_ID, status: CartStatus.ACTIVE })),
    findUnique: vi.fn(async () => ({
      id: 'cart-a',
      items: store.cartItems.map((ci) => ({
        ...ci,
        menuItem: {
          ...store.menuItems[ci.menuItemId],
          category: store.categories[store.menuItems[ci.menuItemId].categoryId],
        },
        selectedModifiers: [],
      })),
    })),
  },
  cartItem: {
    findMany: vi.fn(async () => []),
    create: vi.fn(async ({ data }: any) => {
      const created = { id: `ci-${store.cartItems.length + 1}`, ...data, selectedModifiers: [] };
      store.cartItems.push(created);
      return created;
    }),
    deleteMany: vi.fn(async () => ({ count: 0 })),
  },
  taxRule: {
    findMany: vi.fn(async () => []),
  },
  auditLog: {
    create: vi.fn(async () => ({ id: 'audit-1' })),
  },
  superAdminAuditLog: {
    create: vi.fn(async () => ({ id: 'sa-audit-1' })),
  },
};

vi.mock('../../src/config/prisma.js', () => ({
  prisma: prismaMock,
  default: prismaMock,
}));

vi.mock('../../src/realtime/realtimeEmitter.js', () => ({
  realtimeEmitter: {
    emitOrderStatusUpdated: vi.fn(),
    emitMenuUpdated: vi.fn(),
    emitTableUpdated: vi.fn(),
    emitRestaurantUpdated: vi.fn(),
  },
}));

describe('Phase 3.1 Cross-Tenant Security & Data Isolation Integration Tests', () => {
  let app: any;
  let ownerAToken: string;
  let kitchenAToken: string;

  beforeEach(async () => {
    vi.clearAllMocks();
    store.cartItems = [];
    store.categories = {
      [CAT_A_ID]: { id: CAT_A_ID, restaurantId: REST_A_ID, name: 'Starters A', isActive: true },
      [CAT_B_ID]: { id: CAT_B_ID, restaurantId: REST_B_ID, name: 'Starters B', isActive: true },
    };
    store.menuItems = {
      [ITEM_A_ID]: {
        id: ITEM_A_ID,
        categoryId: CAT_A_ID,
        name: 'Dish A',
        price: '250.00',
        availabilityStatus: ItemAvailability.AVAILABLE,
      },
      [ITEM_B_ID]: {
        id: ITEM_B_ID,
        categoryId: CAT_B_ID,
        name: 'Dish B',
        price: '450.00',
        availabilityStatus: ItemAvailability.AVAILABLE,
      },
    };
    store.tables = {
      [TABLE_A_ID]: {
        id: TABLE_A_ID,
        restaurantId: REST_A_ID,
        branchId: BRANCH_A_ID,
        tableCode: 'T01',
        displayName: 'Table A1',
        status: TableStatus.ACTIVE,
        occupancyStatus: TableOccupancyStatus.AVAILABLE,
      },
      [TABLE_B_ID]: {
        id: TABLE_B_ID,
        restaurantId: REST_B_ID,
        branchId: BRANCH_B_ID,
        tableCode: 'T09',
        displayName: 'Table B9',
        status: TableStatus.ACTIVE,
        occupancyStatus: TableOccupancyStatus.AVAILABLE,
      },
    };
    store.orders = {
      [ORDER_A_ID]: {
        id: ORDER_A_ID,
        orderNumber: 'ORD-A1',
        restaurantId: REST_A_ID,
        branchId: BRANCH_A_ID,
        diningTableId: TABLE_A_ID,
        guestSessionId: GUEST_SESSION_A_ID,
        status: OrderStatus.PENDING,
        paymentMethod: PaymentMethod.PAY_AT_RESTAURANT,
        paymentStatus: PaymentStatus.PENDING,
        subtotal: '250.00',
        taxTotal: '0.00',
        discountTotal: '0.00',
        grandTotal: '250.00',
        estimatedPrepMinutes: 15,
        createdAt: new Date(),
        branch: { id: BRANCH_A_ID, name: 'Main A' },
        diningTable: { id: TABLE_A_ID, tableCode: 'T01', displayName: 'Table A1' },
        items: [],
        taxLines: [],
        payments: [],
        statusHistory: [],
      },
      [ORDER_B_ID]: {
        id: ORDER_B_ID,
        orderNumber: 'ORD-B1',
        restaurantId: REST_B_ID,
        branchId: BRANCH_B_ID,
        diningTableId: TABLE_B_ID,
        guestSessionId: 'guest-b',
        status: OrderStatus.PENDING,
        paymentMethod: PaymentMethod.PAY_AT_RESTAURANT,
        paymentStatus: PaymentStatus.PENDING,
        subtotal: '450.00',
        taxTotal: '0.00',
        discountTotal: '0.00',
        grandTotal: '450.00',
        estimatedPrepMinutes: 15,
        createdAt: new Date(),
        branch: { id: BRANCH_B_ID, name: 'Main B' },
        diningTable: { id: TABLE_B_ID, tableCode: 'T09', displayName: 'Table B9' },
        items: [],
        taxLines: [],
        payments: [],
        statusHistory: [],
      },
    };

    ownerAToken = generateAccessToken({
      userId: ownerAUser.id,
      email: ownerAUser.email,
      platformRole: PlatformRole.RESTAURANT_USER,
      tokenVersion: 1,
    });
    kitchenAToken = generateAccessToken({
      userId: kitchenAUser.id,
      email: kitchenAUser.email,
      platformRole: PlatformRole.RESTAURANT_USER,
      tokenVersion: 1,
    });

    const { createApp } = await import('../../src/app.js');
    app = createApp();
  });

  it('1. Blocks Restaurant A from reading or modifying Restaurant B orders while allowing own orders', async () => {
    const crossGet = await request(app)
      .get(`/api/v1/restaurants/${REST_A_ID}/orders/${ORDER_B_ID}`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(crossGet.status).toBe(404);

    const crossPatch = await request(app)
      .patch(`/api/v1/restaurants/${REST_A_ID}/orders/${ORDER_B_ID}/status`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ toStatus: OrderStatus.ACCEPTED });
    expect(crossPatch.status).toBe(404);

    const directTenantJump = await request(app)
      .get(`/api/v1/restaurants/${REST_B_ID}/orders/${ORDER_B_ID}`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(directTenantJump.status).toBe(403);

    expect(store.orders[ORDER_B_ID].status).toBe(OrderStatus.PENDING);

    const ownGet = await request(app)
      .get(`/api/v1/restaurants/${REST_A_ID}/orders/${ORDER_A_ID}`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(ownGet.status).toBe(200);
  });

  it('2. Blocks Restaurant A from updating or deleting Restaurant B menu items and categories', async () => {
    const crossItemPatch = await request(app)
      .patch(`/api/v1/restaurants/${REST_A_ID}/menu/items/${ITEM_B_ID}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ name: 'Hacked Dish B' });
    expect(crossItemPatch.status).toBe(404);

    const crossItemDelete = await request(app)
      .delete(`/api/v1/restaurants/${REST_A_ID}/menu/items/${ITEM_B_ID}`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(crossItemDelete.status).toBe(404);

    const crossCatPatch = await request(app)
      .patch(`/api/v1/restaurants/${REST_A_ID}/menu/categories/${CAT_B_ID}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ name: 'Hacked Cat B' });
    expect(crossCatPatch.status).toBe(404);

    expect(store.menuItems[ITEM_B_ID].name).toBe('Dish B');
    expect(store.categories[CAT_B_ID].name).toBe('Starters B');

    const ownItemPatch = await request(app)
      .patch(`/api/v1/restaurants/${REST_A_ID}/menu/items/${ITEM_A_ID}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ name: 'Dish A Updated' });
    expect(ownItemPatch.status).toBe(200);
    expect(store.menuItems[ITEM_A_ID].name).toBe('Dish A Updated');
  });

  it('3. Blocks Restaurant A from updating or deleting Restaurant B dining tables', async () => {
    const crossTablePatch = await request(app)
      .patch(`/api/v1/restaurants/${REST_A_ID}/tables/${TABLE_B_ID}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ displayName: 'Hijacked Table' });
    expect(crossTablePatch.status).toBe(404);

    const crossTableDelete = await request(app)
      .delete(`/api/v1/restaurants/${REST_A_ID}/tables/${TABLE_B_ID}`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(crossTableDelete.status).toBe(404);

    expect(store.tables[TABLE_B_ID].displayName).toBe('Table B9');

    const ownTablePatch = await request(app)
      .patch(`/api/v1/restaurants/${REST_A_ID}/tables/${TABLE_A_ID}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ displayName: 'Table A1 VIP' });
    expect(ownTablePatch.status).toBe(200);
    expect(store.tables[TABLE_A_ID].displayName).toBe('Table A1 VIP');
  });

  it('4. Blocks Restaurant A guest session from adding Restaurant B menu item to cart', async () => {
    const crossGuestAdd = await request(app)
      .post('/api/v1/guest/cart/items')
      .set('x-guest-token', GUEST_A_TOKEN)
      .send({ menuItemId: ITEM_B_ID, quantity: 1 });
    expect(crossGuestAdd.status).toBe(404);
    expect(store.cartItems).toHaveLength(0);

    const ownGuestAdd = await request(app)
      .post('/api/v1/guest/cart/items')
      .set('x-guest-token', GUEST_A_TOKEN)
      .send({ menuItemId: ITEM_A_ID, quantity: 1 });
    expect(ownGuestAdd.status).toBe(201);
    expect(store.cartItems).toHaveLength(1);
    expect(store.cartItems[0].menuItemId).toBe(ITEM_A_ID);
  });

  it('5. Blocks Restaurant OWNER and KITCHEN staff from accessing Super Admin dashboard', async () => {
    const ownerRes = await request(app)
      .get('/api/v1/super-admin/dashboard')
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(ownerRes.status).toBe(403);

    const kitchenRes = await request(app)
      .get('/api/v1/super-admin/dashboard')
      .set('Authorization', `Bearer ${kitchenAToken}`);
    expect(kitchenRes.status).toBe(403);
  });

  it('Prevents staff email enumeration across restaurants with uniform 409 conflict message', async () => {
    const { restaurantService } = await import('../../src/modules/restaurant/restaurant.service.js');

    await expect(
      restaurantService.createStaffMember(
        REST_A_ID,
        {
          email: ownerAUser.email,
          displayName: 'Dup',
          password: 'StrongPassword123!',
          role: RestaurantRole.KITCHEN,
        },
        ownerAUser.id
      )
    ).rejects.toThrow('Unable to add staff member with this email address');

    await expect(
      restaurantService.createStaffMember(
        REST_A_ID,
        {
          email: 'existing.other@b.in',
          displayName: 'Other Tenant',
          password: 'StrongPassword123!',
          role: RestaurantRole.KITCHEN,
        },
        ownerAUser.id
      )
    ).rejects.toThrow('Unable to add staff member with this email address');
  });
});
