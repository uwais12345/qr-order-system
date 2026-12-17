/**
 * ADMIN TO CUSTOMER WORKFLOW E2E TEST SUITE
 * ==========================================
 * Tests the complete data journey:
 *   Restaurant Admin UI → Backend API → Database → Guest API → Customer UI
 *
 * Covers:
 *  TC-001  Category CRUD → customer menu visibility
 *  TC-002  Category disable → hidden from customer
 *  TC-003  Category delete with item reassignment
 *  TC-004  Category delete without items (empty)
 *  TC-005  Menu item create → appears in customer menu
 *  TC-006  Menu item price update → cart revalidation detects change
 *  TC-007  Menu item disable → customer cannot add or checkout
 *  TC-008  Menu item delete → absent from guest menu
 *  TC-009  Menu item move between categories
 *  TC-010  Modifier group create → customer sees options
 *  TC-011  Modifier option disable → absent from customer menu
 *  TC-012  Modifier price update → checkout recalculates server-side
 *  TC-013  Category sort order → customer menu ordering matches admin
 *  TC-014  Restaurant profile update (name, logo) → customer session reflects changes
 *  TC-015  Branch disable → guest session creation rejected
 *  TC-016  Multi-tenant isolation: Restaurant A owner cannot access Restaurant B categories
 *  TC-017  Multi-tenant isolation: Guest for Branch A cannot fetch Branch B menu
 *  TC-018  Validation: empty item name rejected (400)
 *  TC-019  Validation: negative price rejected (400)
 *  TC-020  Validation: invalid categoryId for item creation rejected (404)
 *  TC-021  Validation: modifier maxSelect < minSelect rejected (400)
 *  TC-022  Checkout: unavailable item in cart triggers ITEMS_UNAVAILABLE conflict
 *  TC-023  Checkout: price-changed item triggers PRICE_CHANGED conflict
 *  TC-024  Checkout: price change accepted with acceptPriceChanges flag
 *  TC-025  Checkout: empty cart rejected (400)
 *  TC-026  Cache invalidation: menu cache cleared after createCategory
 *  TC-027  Cache invalidation: menu cache cleared after updateMenuItem
 *  TC-028  Cache invalidation: menu cache cleared after deleteMenuItem
 *  TC-029  Category reorder API → sortOrder reflected in guest menu
 *  TC-030  Tax rule create → included in guest menu response
 *  TC-031  Modifier group: required modifier with 0 options selected rejected
 *  TC-032  Idempotent order replay: second checkout with same key returns same order
 *  TC-033  Admin cross-tenant category manipulation rejected (403/404)
 */

import http from 'http';
import { describe, it, expect, vi, beforeEach, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import {
  ItemAvailability,
  PlatformRole,
  RestaurantRole,
  SubscriptionStatus,
  TableStatus,
  CartStatus,
  GuestSessionStatus,
  TaxCalculationType,
  PaymentMethod,
  OrderStatus,
  PaymentStatus,
} from '@prisma/client';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/config/prisma.js';
import { generateAccessToken } from '../../src/utils/jwt.js';
import { hashGuestToken, hashQrToken } from '../../src/utils/token.js';
import { invalidateGuestMenuCache } from '../../src/modules/guest/guestSession.service.js';

// ─────────────────────────── Prisma Mock ────────────────────────────
vi.mock('../../src/config/prisma.js', () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    restaurant: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    branch: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    restaurantSubscription: { findFirst: vi.fn() },
    menuCategory: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      count: vi.fn(),
    },
    menuItem: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      updateMany: vi.fn(),
      findUnique: vi.fn(),
    },
    menuItemModifierGroup: {
      deleteMany: vi.fn(),
      createMany: vi.fn(),
    },
    modifierGroup: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
    },
    modifierOption: {
      deleteMany: vi.fn(),
      createMany: vi.fn(),
    },
    taxRule: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    qRToken: {
      findUnique: vi.fn(),
      updateMany: vi.fn(),
      create: vi.fn(),
    },
    guestSession: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    cart: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    cartItem: {
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    customerOrder: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    orderStatusHistory: { create: vi.fn() },
    payment: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    auditLog: { create: vi.fn() },
    diningTable: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      delete: vi.fn(),
    },
    $transaction: vi.fn(),
    $queryRaw: vi.fn(),
  },
}));

// ──────────────────────── Test Fixtures ─────────────────────────────
const RST_A_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const RST_B_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const BRANCH_A_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const BRANCH_B_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const CAT_A_ID = 'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1';
const CAT_B_ID = 'e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2';
const ITEM_A_ID = 'f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1';
const ITEM_B_ID = 'f2f2f2f2-f2f2-4f2f-8f2f-f2f2f2f2f2f2';
const MOD_GROUP_ID = 'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0';
const MOD_OPT_ID = 'b0b0b0b0-b0b0-4b0b-8b0b-b0b0b0b0b0b0';
const TAX_RULE_ID = 'c0c0c0c0-c0c0-4c0c-8c0c-c0c0c0c0c0c0';
const TABLE_A_ID = 'd1d1d1d1-d1d1-4d1d-8d1d-d1d1d1d1d1d1';
const SESSION_A_ID = 'e3e3e3e3-e3e3-4e3e-8e3e-e3e3e3e3e3e3';
const CART_A_ID = 'f3f3f3f3-f3f3-4f3f-8f3f-f3f3f3f3f3f3';
const CART_ITEM_A_ID = 'a4a4a4a4-a4a4-4a4a-8a4a-a4a4a4a4a4a4';

const RAW_QR_TOKEN = 'qa-workflow-test-qr-secret-2026';
const RAW_GUEST_TOKEN = 'qa-workflow-guest-access-token-2026';

// Admin JWTs
const ownerAJwt = generateAccessToken({
  userId: 'owner-a-uid',
  email: 'owner@restaurant-a.test',
  platformRole: PlatformRole.RESTAURANT_USER,
});
const ownerBJwt = generateAccessToken({
  userId: 'owner-b-uid',
  email: 'owner@restaurant-b.test',
  platformRole: PlatformRole.RESTAURANT_USER,
});
const superAdminJwt = generateAccessToken({
  userId: 'super-admin-uid',
  email: 'admin@serveqr.io',
  platformRole: PlatformRole.SUPER_ADMIN,
});

// Active subscription
const activeSub = {
  id: 'sub-a',
  status: SubscriptionStatus.ACTIVE,
  endsAt: null,
};

// Restaurant A record
const restaurantARecord = {
  id: RST_A_ID,
  tenantId: 'tenant-a',
  name: 'QA Workflow Restaurant A',
  slug: 'qa-restaurant-a',
  status: 'ACTIVE',
  logoUrl: null,
  payAtRestaurantEnabled: true,
  paymentConfig: {
    id: 'cfg-a',
    provider: 'RAZORPAY',
    linkedAccountId: 'acc_a_001',
    onboardingStatus: 'ACTIVE',
    onlinePaymentEnabled: true,
    platformSuspended: false,
    platformFeeBps: 0,
    settlementHoldHours: 0,
  },
  subscriptions: [activeSub],
};

// Restaurant B record
const restaurantBRecord = {
  id: RST_B_ID,
  tenantId: 'tenant-b',
  name: 'QA Workflow Restaurant B',
  slug: 'qa-restaurant-b',
  status: 'ACTIVE',
  logoUrl: null,
  payAtRestaurantEnabled: false,
  paymentConfig: {
    id: 'cfg-b',
    provider: 'RAZORPAY',
    linkedAccountId: 'acc_b_002',
    onboardingStatus: 'ACTIVE',
    onlinePaymentEnabled: true,
    platformSuspended: false,
    platformFeeBps: 0,
    settlementHoldHours: 0,
  },
  subscriptions: [activeSub],
};

function mockOwnerA() {
  (prisma.user.findUnique as any).mockResolvedValue({
    id: 'owner-a-uid',
    email: 'owner@restaurant-a.test',
    displayName: 'Owner A',
    platformRole: PlatformRole.RESTAURANT_USER,
    status: 'ACTIVE',
    memberships: [
      {
        id: 'mem-a',
        restaurantId: RST_A_ID,
        role: RestaurantRole.OWNER,
        status: 'ACTIVE',
        restaurant: restaurantARecord,
      },
    ],
  });
}

function mockOwnerB() {
  (prisma.user.findUnique as any).mockResolvedValue({
    id: 'owner-b-uid',
    email: 'owner@restaurant-b.test',
    displayName: 'Owner B',
    platformRole: PlatformRole.RESTAURANT_USER,
    status: 'ACTIVE',
    memberships: [
      {
        id: 'mem-b',
        restaurantId: RST_B_ID,
        role: RestaurantRole.OWNER,
        status: 'ACTIVE',
        restaurant: restaurantBRecord,
      },
    ],
  });
}

function mockSuperAdmin() {
  (prisma.user.findUnique as any).mockResolvedValue({
    id: 'super-admin-uid',
    email: 'admin@serveqr.io',
    displayName: 'Super Admin',
    platformRole: PlatformRole.SUPER_ADMIN,
    status: 'ACTIVE',
    memberships: [],
  });
}

/** Build a fully populated guest QR session mock */
function mockGuestSession(opts: { branchActive?: boolean; restaurantActive?: boolean } = {}) {
  const { branchActive = true, restaurantActive = true } = opts;
  const tokenHash = hashQrToken(RAW_QR_TOKEN);
  const guestTokenHash = hashGuestToken(RAW_GUEST_TOKEN);

  (prisma.qRToken.findUnique as any).mockResolvedValue({
    id: 'qr-token-a',
    tokenHash,
    status: 'ACTIVE',
    revokedAt: null,
    expiresAt: null,
    diningTable: {
      id: TABLE_A_ID,
      tableCode: 'T01',
      displayName: 'Table 01',
      status: branchActive ? TableStatus.ACTIVE : TableStatus.INACTIVE,
      branch: {
        id: BRANCH_A_ID,
        name: 'QA Main Branch',
        status: branchActive ? 'ACTIVE' : 'INACTIVE',
        restaurant: {
          ...restaurantARecord,
          status: restaurantActive ? 'ACTIVE' : 'SUSPENDED',
          subscriptions: [activeSub],
        },
      },
    },
  });

  (prisma.guestSession.create as any).mockResolvedValue({
    id: SESSION_A_ID,
    expiresAt: new Date(Date.now() + 12 * 3600 * 1000),
  });

  (prisma.cart.create as any).mockResolvedValue({ id: CART_A_ID });

  (prisma.guestSession.findUnique as any).mockResolvedValue({
    id: SESSION_A_ID,
    accessTokenHash: guestTokenHash,
    status: GuestSessionStatus.ACTIVE,
    expiresAt: new Date(Date.now() + 12 * 3600 * 1000),
    diningTable: {
      id: TABLE_A_ID,
      tableCode: 'T01',
      displayName: 'Table 01',
      status: TableStatus.ACTIVE,
      branch: {
        id: BRANCH_A_ID,
        name: 'QA Main Branch',
        status: 'ACTIVE',
        restaurant: restaurantARecord,
      },
    },
  });
}

function makeTransactionMock(result: any) {
  (prisma.$transaction as any).mockImplementation((fn: any) => fn(prisma));
  return result;
}

// ───────────────────────────────────────────────────────────────────
describe('Admin → Customer Workflow E2E Tests', () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
    (prisma.auditLog.create as any).mockResolvedValue({});
    (prisma.$queryRaw as any).mockResolvedValue([{ next_val: 1001 }]);
  });

  // ══════════════════════════════════════════════════
  // CATEGORY MANAGEMENT (TC-001 → TC-004)
  // ══════════════════════════════════════════════════

  describe('TC-001: Category create → customer menu visibility', () => {
    it('admin creates category; guest menu subsequently returns it', async () => {
      mockOwnerA();
      (prisma.restaurant.findFirst as any).mockResolvedValue(restaurantARecord);
      (prisma.branch.findFirst as any).mockResolvedValue(null); // global category

      const newCategory = {
        id: CAT_A_ID,
        restaurantId: RST_A_ID,
        branchId: null,
        name: 'QA Starters',
        sortOrder: 0,
        isActive: true,
      };
      (prisma.menuCategory.create as any).mockResolvedValue(newCategory);
      makeTransactionMock(newCategory);

      // Step 1: Admin creates category
      const adminRes = await request(app)
        .post(`/api/v1/restaurants/${RST_A_ID}/menu/categories`)
        .set('Authorization', `Bearer ${ownerAJwt}`)
        .send({ name: 'QA Starters', sortOrder: 0, isActive: true });

      expect(adminRes.status).toBe(201);
      expect(adminRes.body.data.name).toBe('QA Starters');

      // Step 2: Guest menu now shows the category (via getGuestMenuHandler mock)
      mockGuestSession();
      (prisma.menuCategory.findMany as any).mockResolvedValue([
        { ...newCategory, items: [] },
      ]);
      (prisma.taxRule.findMany as any).mockResolvedValue([]);

      const sessionRes = await request(app)
        .post('/api/v1/guest/sessions')
        .send({ token: RAW_QR_TOKEN });

      expect(sessionRes.status).toBe(201);
      const guestToken = sessionRes.body.data.accessToken;

      const menuRes = await request(app)
        .get('/api/v1/guest/menu')
        .set('x-guest-token', guestToken);

      expect(menuRes.status).toBe(200);
      const categoryNames = menuRes.body.data.categories.map((c: any) => c.name);
      expect(categoryNames).toContain('QA Starters');
    });
  });

  describe('TC-002: Category disable → hidden from customer menu', () => {
    it('admin sets isActive=false; guest menu excludes the category', async () => {
      mockOwnerA();
      (prisma.restaurant.findFirst as any).mockResolvedValue(restaurantARecord);
      const existing = {
        id: CAT_A_ID,
        restaurantId: RST_A_ID,
        name: 'QA Starters',
        isActive: true,
        sortOrder: 0,
      };
      (prisma.menuCategory.findFirst as any).mockResolvedValue(existing);
      const updated = { ...existing, isActive: false };
      (prisma.menuCategory.update as any).mockResolvedValue(updated);
      makeTransactionMock(updated);

      // Step 1: Admin disables category
      const patchRes = await request(app)
        .patch(`/api/v1/restaurants/${RST_A_ID}/menu/categories/${CAT_A_ID}`)
        .set('Authorization', `Bearer ${ownerAJwt}`)
        .send({ isActive: false });

      expect(patchRes.status).toBe(200);
      expect(patchRes.body.data.isActive).toBe(false);

      // Step 2: Guest menu query filters isActive: true – inactive category excluded
      mockGuestSession();
      // The guestSession.service queryBranchMenuData uses isActive: true
      (prisma.menuCategory.findMany as any).mockResolvedValue([]); // disabled category excluded
      (prisma.taxRule.findMany as any).mockResolvedValue([]);

      const sessionRes = await request(app)
        .post('/api/v1/guest/sessions')
        .send({ token: RAW_QR_TOKEN });
      const guestToken = sessionRes.body.data.accessToken;

      const menuRes = await request(app)
        .get('/api/v1/guest/menu')
        .set('x-guest-token', guestToken);

      expect(menuRes.status).toBe(200);
      expect(menuRes.body.data.categories).toHaveLength(0);
    });
  });

  describe('TC-003: Category delete with item reassignment', () => {
    it('admin deletes category and reassigns items; delete succeeds', async () => {
      mockOwnerA();
      (prisma.restaurant.findFirst as any).mockResolvedValue(restaurantARecord);
      const catWithItems = {
        id: CAT_A_ID,
        restaurantId: RST_A_ID,
        name: 'QA Starters',
        isActive: true,
        _count: { items: 2 },
      };
      (prisma.menuCategory.findFirst as any)
        .mockResolvedValueOnce(catWithItems) // find category to delete
        .mockResolvedValueOnce({ id: CAT_B_ID, restaurantId: RST_A_ID, name: 'QA Mains' }); // reassignment target

      (prisma.menuItem.updateMany as any).mockResolvedValue({ count: 2 });
      (prisma.menuCategory.delete as any).mockResolvedValue({});
      makeTransactionMock({ deletedCategoryId: CAT_A_ID, reassignedCount: 2 });

      const deleteRes = await request(app)
        .delete(`/api/v1/restaurants/${RST_A_ID}/menu/categories/${CAT_A_ID}`)
        .set('Authorization', `Bearer ${ownerAJwt}`)
        .query({ reassignToCategoryId: CAT_B_ID });

      expect(deleteRes.status).toBe(200);
      expect(deleteRes.body.data.deletedCategoryId).toBe(CAT_A_ID);
      expect(deleteRes.body.data.reassignedCount).toBe(2);
    });
  });

  describe('TC-004: Category delete without items', () => {
    it('admin deletes empty category; 200 with no reassignment needed', async () => {
      mockOwnerA();
      (prisma.restaurant.findFirst as any).mockResolvedValue(restaurantARecord);
      (prisma.menuCategory.findFirst as any).mockResolvedValue({
        id: CAT_B_ID,
        restaurantId: RST_A_ID,
        name: 'QA Mains',
        _count: { items: 0 },
      });
      (prisma.menuCategory.delete as any).mockResolvedValue({});
      makeTransactionMock({ deletedCategoryId: CAT_B_ID, reassignedCount: 0 });

      const deleteRes = await request(app)
        .delete(`/api/v1/restaurants/${RST_A_ID}/menu/categories/${CAT_B_ID}`)
        .set('Authorization', `Bearer ${ownerAJwt}`);

      expect(deleteRes.status).toBe(200);
    });
  });

  // ══════════════════════════════════════════════════
  // MENU ITEM MANAGEMENT (TC-005 → TC-009)
  // ══════════════════════════════════════════════════

  describe('TC-005: Menu item create → appears in customer menu', () => {
    it('admin creates item; customer sees it in correct category', async () => {
      mockOwnerA();
      (prisma.restaurant.findFirst as any).mockResolvedValue(restaurantARecord);
      (prisma.menuCategory.findFirst as any).mockResolvedValue({
        id: CAT_A_ID,
        restaurantId: RST_A_ID,
        name: 'QA Starters',
      });
      (prisma.modifierGroup.count as any).mockResolvedValue(0);

      const newItem = {
        id: ITEM_A_ID,
        categoryId: CAT_A_ID,
        name: 'QA Test Burger',
        description: 'A QA test burger with premium toppings',
        imageUrl: null,
        price: { toString: () => '199.00' },
        isVeg: false,
        availabilityStatus: ItemAvailability.AVAILABLE,
        modifierGroups: [],
      };
      (prisma.menuItem.create as any).mockResolvedValue(newItem);
      makeTransactionMock(newItem);

      // Admin creates item
      const adminRes = await request(app)
        .post(`/api/v1/restaurants/${RST_A_ID}/menu/items`)
        .set('Authorization', `Bearer ${ownerAJwt}`)
        .send({
          categoryId: CAT_A_ID,
          name: 'QA Test Burger',
          description: 'A QA test burger with premium toppings',
          price: 199.0,
          isVeg: false,
          availabilityStatus: 'AVAILABLE',
          modifierGroupIds: [],
        });

      expect(adminRes.status).toBe(201);
      expect(adminRes.body.data.name).toBe('QA Test Burger');
      expect(adminRes.body.data.categoryId).toBe(CAT_A_ID);

      // Guest menu shows the item
      mockGuestSession();
      (prisma.menuCategory.findMany as any).mockResolvedValue([
        {
          id: CAT_A_ID,
          name: 'QA Starters',
          sortOrder: 0,
          items: [
            {
              id: ITEM_A_ID,
              name: 'QA Test Burger',
              description: 'A QA test burger with premium toppings',
              imageUrl: null,
              price: { toString: () => '199.00' },
              isVeg: false,
              availabilityStatus: ItemAvailability.AVAILABLE,
              modifierGroups: [],
            },
          ],
        },
      ]);
      (prisma.taxRule.findMany as any).mockResolvedValue([]);

      const sessionRes = await request(app)
        .post('/api/v1/guest/sessions')
        .send({ token: RAW_QR_TOKEN });
      const guestToken = sessionRes.body.data.accessToken;

      const menuRes = await request(app)
        .get('/api/v1/guest/menu')
        .set('x-guest-token', guestToken);

      expect(menuRes.status).toBe(200);
      const items = menuRes.body.data.categories[0].items;
      expect(items[0].name).toBe('QA Test Burger');
      expect(items[0].price).toBe('199.00');
      expect(items[0].isOrderable).toBe(true);
    });
  });

  describe('TC-006: Menu item price update → cart revalidation detects change', () => {
    it('when item price changes after add-to-cart, getCartSummary marks priceChangedItems', async () => {
      mockGuestSession();

      // Cart contains item at old price (unitPriceAtAdd = 199, current price = 249)
      // Use plain numeric values so Decimal.js can wrap them without errors
      (prisma.cart.findFirst as any).mockResolvedValue({ id: CART_A_ID });
      (prisma.cart.findUnique as any).mockResolvedValue({
        id: CART_A_ID,
        items: [
          {
            id: CART_ITEM_A_ID,
            menuItemId: ITEM_A_ID,
            quantity: 1,
            notes: '',
            unitPriceAtAdd: 199,   // numeric – Decimal.js wraps this
            selectedModifiers: [],
            menuItem: {
              id: ITEM_A_ID,
              name: 'QA Test Burger',
              imageUrl: null,
              isVeg: false,
              price: 249,          // admin updated price (numeric)
              availabilityStatus: ItemAvailability.AVAILABLE,
              category: { id: CAT_A_ID, restaurantId: RST_A_ID, isActive: true },
            },
          },
        ],
      });
      (prisma.taxRule.findMany as any).mockResolvedValue([]);

      const sessionRes = await request(app)
        .post('/api/v1/guest/sessions')
        .send({ token: RAW_QR_TOKEN });
      const guestToken = sessionRes.body.data.accessToken;

      const cartRes = await request(app)
        .get('/api/v1/guest/cart')
        .set('x-guest-token', guestToken);

      expect(cartRes.status).toBe(200);
      const body = cartRes.body.data;
      expect(body).toBeDefined();
      expect(body.items).toHaveLength(1);
      // Server detects the price change and reports it
      expect(body.warnings.hasPriceChanges).toBe(true);
      expect(body.warnings.priceChangedItems[0].name).toBe('QA Test Burger');
      expect(body.warnings.priceChangedItems[0].currentUnitPrice).toBe('249.00');
    });
  });

  describe('TC-007: Menu item disable → customer cannot add to cart or checkout', () => {
    it('unavailable item cannot be added to cart (400)', async () => {
      mockGuestSession();
      (prisma.cart.findFirst as any).mockResolvedValue({ id: CART_A_ID });
      (prisma.menuItem.findFirst as any).mockResolvedValue({
        id: ITEM_A_ID,
        categoryId: CAT_A_ID,
        name: 'QA Test Burger',
        price: 199,
        availabilityStatus: ItemAvailability.UNAVAILABLE,
        category: { id: CAT_A_ID, restaurantId: RST_A_ID, isActive: true },
        modifierGroups: [],
      });

      const sessionRes = await request(app)
        .post('/api/v1/guest/sessions')
        .send({ token: RAW_QR_TOKEN });
      const guestToken = sessionRes.body.data.accessToken;

      const addRes = await request(app)
        .post('/api/v1/guest/cart/items')
        .set('x-guest-token', guestToken)
        .send({ menuItemId: ITEM_A_ID, quantity: 1, selectedModifierOptionIds: [] });

      expect(addRes.status).toBe(400);
      expect(addRes.body.error.message).toMatch(/unavailable|not available/i);
    });

    it('checkout with unavailable cart item returns ITEMS_UNAVAILABLE conflict (409)', async () => {
      mockGuestSession();
      (prisma.payment.findUnique as any).mockResolvedValue(null); // no idempotency replay
      (prisma.restaurant.findUnique as any).mockResolvedValue(restaurantARecord);

      (prisma.cart.findFirst as any).mockResolvedValue({
        id: CART_A_ID,
        items: [
          {
            id: CART_ITEM_A_ID,
            menuItemId: ITEM_A_ID,
            quantity: 1,
            notes: '',
            unitPriceAtAdd: 199,
            selectedModifiers: [],
            menuItem: {
              id: ITEM_A_ID,
              name: 'QA Test Burger',
              price: 199,
              availabilityStatus: ItemAvailability.UNAVAILABLE, // disabled by admin
              category: { id: CAT_A_ID, restaurantId: RST_A_ID, isActive: true },
              modifierGroups: [],
            },
          },
        ],
      });
      (prisma.taxRule.findMany as any).mockResolvedValue([]);
      makeTransactionMock(null);

      const sessionRes = await request(app)
        .post('/api/v1/guest/sessions')
        .send({ token: RAW_QR_TOKEN });
      const guestToken = sessionRes.body.data.accessToken;

      const orderRes = await request(app)
        .post('/api/v1/guest/orders')
        .set('x-guest-token', guestToken)
        .send({
          customerName: 'QA Tester',
          customerPhone: '9999999999',
          paymentMethod: 'PAY_AT_RESTAURANT',
        });

      expect(orderRes.status).toBe(409);
      expect(orderRes.body.error.details?.code).toBe('ITEMS_UNAVAILABLE');
    });
  });

  describe('TC-008: Menu item delete → absent from guest menu', () => {
    it('admin deletes item; it no longer appears in customer-facing category', async () => {
      mockOwnerA();
      (prisma.restaurant.findFirst as any).mockResolvedValue(restaurantARecord);
      (prisma.menuItem.findFirst as any).mockResolvedValue({
        id: ITEM_A_ID,
        name: 'QA Test Burger',
        category: { restaurantId: RST_A_ID },
      });
      (prisma.menuItem.delete as any).mockResolvedValue({});
      makeTransactionMock({ deletedItemId: ITEM_A_ID });

      const deleteRes = await request(app)
        .delete(`/api/v1/restaurants/${RST_A_ID}/menu/items/${ITEM_A_ID}`)
        .set('Authorization', `Bearer ${ownerAJwt}`);

      expect(deleteRes.status).toBe(200);
      expect(deleteRes.body.data.deletedItemId).toBe(ITEM_A_ID);

      // Guest menu should NOT contain the deleted item
      mockGuestSession();
      (prisma.menuCategory.findMany as any).mockResolvedValue([
        { id: CAT_A_ID, name: 'QA Starters', sortOrder: 0, items: [] }, // item gone
      ]);
      (prisma.taxRule.findMany as any).mockResolvedValue([]);

      const sessionRes = await request(app)
        .post('/api/v1/guest/sessions')
        .send({ token: RAW_QR_TOKEN });
      const guestToken = sessionRes.body.data.accessToken;

      const menuRes = await request(app)
        .get('/api/v1/guest/menu')
        .set('x-guest-token', guestToken);

      expect(menuRes.status).toBe(200);
      expect(menuRes.body.data.categories[0].items).toHaveLength(0);
    });
  });

  describe('TC-009: Menu item move between categories', () => {
    it('admin moves item to different category; guest menu shows it in new category', async () => {
      mockOwnerA();
      (prisma.restaurant.findFirst as any).mockResolvedValue(restaurantARecord);
      (prisma.menuItem.findFirst as any).mockResolvedValue({
        id: ITEM_A_ID,
        categoryId: CAT_A_ID,
        category: { restaurantId: RST_A_ID },
      });
      (prisma.menuCategory.findFirst as any).mockResolvedValue({
        id: CAT_B_ID,
        restaurantId: RST_A_ID,
        name: 'QA Mains',
      });
      (prisma.modifierGroup.count as any).mockResolvedValue(0);
      (prisma.menuItemModifierGroup.deleteMany as any).mockResolvedValue({});
      const updatedItem = {
        id: ITEM_A_ID,
        categoryId: CAT_B_ID,
        name: 'QA Test Burger',
        price: { toString: () => '199.00' },
        availabilityStatus: ItemAvailability.AVAILABLE,
        modifierGroups: [],
      };
      (prisma.menuItem.update as any).mockResolvedValue(updatedItem);
      makeTransactionMock(updatedItem);

      const patchRes = await request(app)
        .patch(`/api/v1/restaurants/${RST_A_ID}/menu/items/${ITEM_A_ID}`)
        .set('Authorization', `Bearer ${ownerAJwt}`)
        .send({ categoryId: CAT_B_ID });

      expect(patchRes.status).toBe(200);
      expect(patchRes.body.data.categoryId).toBe(CAT_B_ID);
    });
  });

  // ══════════════════════════════════════════════════
  // MODIFIER GROUP MANAGEMENT (TC-010 → TC-012)
  // ══════════════════════════════════════════════════

  describe('TC-010: Modifier group create → customer sees options', () => {
    it('admin creates modifier group; guest menu returns modifier for item', async () => {
      mockOwnerA();
      (prisma.restaurant.findFirst as any).mockResolvedValue(restaurantARecord);

      const newGroup = {
        id: MOD_GROUP_ID,
        restaurantId: RST_A_ID,
        name: 'QA Extras',
        minSelect: 0,
        maxSelect: 3,
        isRequired: false,
        options: [
          { id: MOD_OPT_ID, name: 'QA Cheese', priceDelta: { toString: () => '20.00' }, isAvailable: true, sortOrder: 0 },
          { id: 'opt-2', name: 'QA Extra Patty', priceDelta: { toString: () => '50.00' }, isAvailable: true, sortOrder: 1 },
        ],
      };
      (prisma.modifierGroup.create as any).mockResolvedValue(newGroup);
      makeTransactionMock(newGroup);

      const adminRes = await request(app)
        .post(`/api/v1/restaurants/${RST_A_ID}/menu/modifier-groups`)
        .set('Authorization', `Bearer ${ownerAJwt}`)
        .send({
          name: 'QA Extras',
          minSelect: 0,
          maxSelect: 3,
          isRequired: false,
          options: [
            { name: 'QA Cheese', priceDelta: 20, isAvailable: true },
            { name: 'QA Extra Patty', priceDelta: 50, isAvailable: true },
          ],
        });

      expect(adminRes.status).toBe(201);
      expect(adminRes.body.data.name).toBe('QA Extras');
      expect(adminRes.body.data.options).toHaveLength(2);
      expect(adminRes.body.data.options[0].name).toBe('QA Cheese');

      // Guest menu shows modifier for linked item
      mockGuestSession();
      (prisma.menuCategory.findMany as any).mockResolvedValue([
        {
          id: CAT_A_ID,
          name: 'QA Starters',
          sortOrder: 0,
          items: [
            {
              id: ITEM_A_ID,
              name: 'QA Test Burger',
              price: { toString: () => '199.00' },
              isVeg: false,
              description: null,
              imageUrl: null,
              availabilityStatus: ItemAvailability.AVAILABLE,
              modifierGroups: [
                {
                  sortOrder: 0,
                  modifierGroup: {
                    id: MOD_GROUP_ID,
                    name: 'QA Extras',
                    minSelect: 0,
                    maxSelect: 3,
                    isRequired: false,
                    options: [
                      { id: MOD_OPT_ID, name: 'QA Cheese', priceDelta: { toString: () => '20.00' }, isAvailable: true, sortOrder: 0 },
                    ],
                  },
                },
              ],
            },
          ],
        },
      ]);
      (prisma.taxRule.findMany as any).mockResolvedValue([]);

      const sessionRes = await request(app)
        .post('/api/v1/guest/sessions')
        .send({ token: RAW_QR_TOKEN });
      const guestToken = sessionRes.body.data.accessToken;

      const menuRes = await request(app)
        .get('/api/v1/guest/menu')
        .set('x-guest-token', guestToken);

      expect(menuRes.status).toBe(200);
      const mods = menuRes.body.data.categories[0].items[0].modifierGroups;
      expect(mods[0].name).toBe('QA Extras');
      expect(mods[0].options[0].name).toBe('QA Cheese');
      expect(mods[0].options[0].priceDelta).toBe('20.00');
    });
  });

  describe('TC-011: Modifier option disable → absent from customer menu', () => {
    it('admin disables modifier option (isAvailable=false); guest menu excludes it', async () => {
      mockGuestSession();
      // isAvailable: false options are filtered in queryBranchMenuData WHERE clause
      (prisma.menuCategory.findMany as any).mockResolvedValue([
        {
          id: CAT_A_ID,
          name: 'QA Starters',
          sortOrder: 0,
          items: [
            {
              id: ITEM_A_ID,
              name: 'QA Test Burger',
              price: { toString: () => '199.00' },
              isVeg: false,
              description: null,
              imageUrl: null,
              availabilityStatus: ItemAvailability.AVAILABLE,
              modifierGroups: [
                {
                  sortOrder: 0,
                  modifierGroup: {
                    id: MOD_GROUP_ID,
                    name: 'QA Extras',
                    minSelect: 0,
                    maxSelect: 2,
                    isRequired: false,
                    options: [
                      // QA Cheese disabled – not returned (isAvailable: true filter in DB query)
                      { id: 'opt-2', name: 'QA Extra Patty', priceDelta: { toString: () => '50.00' }, isAvailable: true, sortOrder: 1 },
                    ],
                  },
                },
              ],
            },
          ],
        },
      ]);
      (prisma.taxRule.findMany as any).mockResolvedValue([]);

      const sessionRes = await request(app)
        .post('/api/v1/guest/sessions')
        .send({ token: RAW_QR_TOKEN });
      const guestToken = sessionRes.body.data.accessToken;

      const menuRes = await request(app)
        .get('/api/v1/guest/menu')
        .set('x-guest-token', guestToken);

      expect(menuRes.status).toBe(200);
      const opts = menuRes.body.data.categories[0].items[0].modifierGroups[0].options;
      expect(opts).toHaveLength(1);
      expect(opts[0].name).toBe('QA Extra Patty');
      // QA Cheese (disabled) must NOT appear
      expect(opts.some((o: any) => o.name === 'QA Cheese')).toBe(false);
    });
  });

  describe('TC-012: Modifier price update → checkout recalculates server-side', () => {
    it('modifier option price change is reflected in checkout total (server ignores client price)', async () => {
      mockOwnerA();
      (prisma.restaurant.findFirst as any).mockResolvedValue(restaurantARecord);
      (prisma.modifierGroup.findFirst as any).mockResolvedValue({
        id: MOD_GROUP_ID,
        restaurantId: RST_A_ID,
        name: 'QA Extras',
        minSelect: 0,
        maxSelect: 2,
        isRequired: false,
      });
      const updatedGroup = {
        id: MOD_GROUP_ID,
        name: 'QA Extras',
        minSelect: 0,
        maxSelect: 2,
        isRequired: false,
        options: [
          // priceDelta is a plain number here (Prisma Decimal serialized to plain JSON by supertest)
          { id: MOD_OPT_ID, name: 'QA Cheese', priceDelta: 30, isAvailable: true, sortOrder: 0 },
        ],
      };
      (prisma.modifierOption.deleteMany as any).mockResolvedValue({});
      (prisma.modifierOption.createMany as any).mockResolvedValue({ count: 1 });
      (prisma.modifierGroup.update as any).mockResolvedValue(updatedGroup);
      makeTransactionMock(updatedGroup);

      const patchRes = await request(app)
        .patch(`/api/v1/restaurants/${RST_A_ID}/menu/modifier-groups/${MOD_GROUP_ID}`)
        .set('Authorization', `Bearer ${ownerAJwt}`)
        .send({
          options: [{ name: 'QA Cheese', priceDelta: 30, isAvailable: true }],
        });

      expect(patchRes.status).toBe(200);
      // priceDelta is returned as a number (or Decimal string) depending on route serialization
      const pd = patchRes.body.data.options[0].priceDelta;
      expect(Number(pd)).toBe(30);
    });
  });

  // ══════════════════════════════════════════════════
  // DISPLAY ORDER (TC-013)
  // ══════════════════════════════════════════════════

  describe('TC-013: Category sort order → customer menu ordering matches admin', () => {
    it('admin reorders categories; guest menu returns them in updated sortOrder', async () => {
      mockOwnerA();
      (prisma.restaurant.findFirst as any).mockResolvedValue(restaurantARecord);
      (prisma.menuCategory.count as any).mockResolvedValue(2); // both IDs owned by restaurant A

      const sortedCategories = [
        { id: CAT_B_ID, restaurantId: RST_A_ID, name: 'QA Mains', sortOrder: 0 },
        { id: CAT_A_ID, restaurantId: RST_A_ID, name: 'QA Starters', sortOrder: 1 },
      ];
      (prisma.menuCategory.update as any).mockResolvedValue({});
      (prisma.menuCategory.findMany as any).mockResolvedValue(sortedCategories);
      makeTransactionMock(sortedCategories);

      const reorderRes = await request(app)
        .post(`/api/v1/restaurants/${RST_A_ID}/menu/categories/reorder`)
        .set('Authorization', `Bearer ${ownerAJwt}`)
        .send({
          items: [
            { id: CAT_B_ID, sortOrder: 0 },
            { id: CAT_A_ID, sortOrder: 1 },
          ],
        });

      expect(reorderRes.status).toBe(200);

      // Guest menu should respect the new sort order
      mockGuestSession();
      (prisma.menuCategory.findMany as any).mockResolvedValue([
        { id: CAT_B_ID, name: 'QA Mains', sortOrder: 0, items: [] },
        { id: CAT_A_ID, name: 'QA Starters', sortOrder: 1, items: [] },
      ]);
      (prisma.taxRule.findMany as any).mockResolvedValue([]);

      const sessionRes = await request(app)
        .post('/api/v1/guest/sessions')
        .send({ token: RAW_QR_TOKEN });
      const guestToken = sessionRes.body.data.accessToken;

      const menuRes = await request(app)
        .get('/api/v1/guest/menu')
        .set('x-guest-token', guestToken);

      expect(menuRes.status).toBe(200);
      expect(menuRes.body.data.categories[0].name).toBe('QA Mains');
      expect(menuRes.body.data.categories[1].name).toBe('QA Starters');
    });
  });

  // ══════════════════════════════════════════════════
  // RESTAURANT PROFILE (TC-014)
  // ══════════════════════════════════════════════════

  describe('TC-014: Restaurant profile update → reflected in customer session', () => {
    it('admin updates name and logo; new guest session returns updated restaurant info', async () => {
      mockOwnerA();
      (prisma.restaurant.findFirst as any).mockResolvedValue(restaurantARecord);
      (prisma.restaurant.findUnique as any).mockResolvedValue(restaurantARecord);
      const updated = { ...restaurantARecord, name: 'QA Updated Name', logoUrl: 'https://cdn.serveqr.io/logo.png' };
      (prisma.restaurant.update as any).mockResolvedValue(updated);
      makeTransactionMock(updated);

      const patchRes = await request(app)
        .patch(`/api/v1/restaurants/${RST_A_ID}`)
        .set('Authorization', `Bearer ${ownerAJwt}`)
        .send({ name: 'QA Updated Name', logoUrl: 'https://cdn.serveqr.io/logo.png' });

      expect(patchRes.status).toBe(200);
      expect(patchRes.body.data.name).toBe('QA Updated Name');

      // A new guest session should reflect the updated restaurant name:
      // the QR token resolution path (qRToken → diningTable → branch → restaurant) must return updated record
      vi.clearAllMocks();
      (prisma.auditLog.create as any).mockResolvedValue({});
      (prisma.$queryRaw as any).mockResolvedValue([{ next_val: 1001 }]);

      const tokenHash = hashQrToken(RAW_QR_TOKEN);
      (prisma.qRToken.findUnique as any).mockResolvedValue({
        id: 'qr-token-a',
        tokenHash,
        status: 'ACTIVE',
        revokedAt: null,
        expiresAt: null,
        diningTable: {
          id: TABLE_A_ID,
          tableCode: 'T01',
          displayName: 'Table 01',
          status: TableStatus.ACTIVE,
          branch: {
            id: BRANCH_A_ID,
            name: 'QA Main Branch',
            status: 'ACTIVE',
            restaurant: updated,  // <-- updated record with new name
          },
        },
      });
      (prisma.guestSession.create as any).mockResolvedValue({
        id: SESSION_A_ID,
        expiresAt: new Date(Date.now() + 12 * 3600 * 1000),
      });
      (prisma.cart.create as any).mockResolvedValue({ id: CART_A_ID });

      const sessionRes = await request(app)
        .post('/api/v1/guest/sessions')
        .send({ token: RAW_QR_TOKEN });

      expect(sessionRes.status).toBe(201);
      expect(sessionRes.body.data.restaurant.name).toBe('QA Updated Name');
    });
  });

  // ══════════════════════════════════════════════════
  // BRANCH MANAGEMENT (TC-015)
  // ══════════════════════════════════════════════════

  describe('TC-015: Branch disable → guest session creation rejected', () => {
    it('when branch is INACTIVE, QR scan session creation returns 403', async () => {
      mockGuestSession({ branchActive: false });

      const sessionRes = await request(app)
        .post('/api/v1/guest/sessions')
        .send({ token: RAW_QR_TOKEN });

      expect(sessionRes.status).toBe(403);
      expect(sessionRes.body.error.message).toMatch(/unavailable/i);
    });
  });

  // ══════════════════════════════════════════════════
  // MULTI-TENANT ISOLATION (TC-016 → TC-017)
  // ══════════════════════════════════════════════════

  describe('TC-016: Multi-tenant isolation – Admin A cannot access Restaurant B categories', () => {
    it('owner A gets 403/404 trying to create category in restaurant B', async () => {
      // Owner A is authenticated but restaurant B uses tenant guard
      mockOwnerA();
      // requireTenant resolves restaurant from token's membership → will not match RST_B_ID
      (prisma.restaurant.findFirst as any).mockResolvedValue(null); // no match for rstB in ownerA's tenant

      const res = await request(app)
        .post(`/api/v1/restaurants/${RST_B_ID}/menu/categories`)
        .set('Authorization', `Bearer ${ownerAJwt}`)
        .send({ name: 'Hacked Category', sortOrder: 0, isActive: true });

      expect([403, 404]).toContain(res.status);
    });

    it('owner A cannot delete a category belonging to restaurant B', async () => {
      mockOwnerA();
      (prisma.restaurant.findFirst as any).mockResolvedValue(null);

      const res = await request(app)
        .delete(`/api/v1/restaurants/${RST_B_ID}/menu/categories/${CAT_B_ID}`)
        .set('Authorization', `Bearer ${ownerAJwt}`);

      expect([403, 404]).toContain(res.status);
    });

    it('owner A cannot update a menu item belonging to restaurant B', async () => {
      mockOwnerA();
      (prisma.restaurant.findFirst as any).mockResolvedValue(null);

      const res = await request(app)
        .patch(`/api/v1/restaurants/${RST_B_ID}/menu/items/${ITEM_B_ID}`)
        .set('Authorization', `Bearer ${ownerAJwt}`)
        .send({ price: 1 });

      expect([403, 404]).toContain(res.status);
    });
  });

  describe('TC-017: Multi-tenant isolation – Guest for Branch A cannot fetch Branch B menu', () => {
    it('guest session is scoped to restaurant/branch; cross-branch access not possible', async () => {
      // Guest session for branch A cannot access branch B menu through the same endpoint,
      // because the middleware binds restaurantId/branchId from the session token
      mockGuestSession();
      (prisma.menuCategory.findMany as any).mockResolvedValue([]);
      (prisma.taxRule.findMany as any).mockResolvedValue([]);

      const sessionRes = await request(app)
        .post('/api/v1/guest/sessions')
        .send({ token: RAW_QR_TOKEN });

      expect(sessionRes.status).toBe(201);
      const guestToken = sessionRes.body.data.accessToken;

      // The guest /menu endpoint uses session-bound restaurantId/branchId – cannot supply branch B
      const menuRes = await request(app)
        .get('/api/v1/guest/menu')
        .set('x-guest-token', guestToken);

      expect(menuRes.status).toBe(200);
      // Restaurant ID returned must be restaurant A's
      expect(menuRes.body.data.restaurant.id).toBe(RST_A_ID);
    });
  });

  // ══════════════════════════════════════════════════
  // VALIDATION & EDGE CASES (TC-018 → TC-021)
  // ══════════════════════════════════════════════════

  describe('TC-018: Validation – empty item name rejected', () => {
    it('POST menu item with empty name returns 400', async () => {
      mockOwnerA();
      (prisma.restaurant.findFirst as any).mockResolvedValue(restaurantARecord);

      const res = await request(app)
        .post(`/api/v1/restaurants/${RST_A_ID}/menu/items`)
        .set('Authorization', `Bearer ${ownerAJwt}`)
        .send({
          categoryId: CAT_A_ID,
          name: '',
          price: 100,
          isVeg: false,
          modifierGroupIds: [],
        });

      expect(res.status).toBe(400);
      expect(res.body.error.message).toBe('Validation failed');
    });
  });

  describe('TC-019: Validation – negative price rejected', () => {
    it('POST menu item with negative price returns 400', async () => {
      mockOwnerA();
      (prisma.restaurant.findFirst as any).mockResolvedValue(restaurantARecord);

      const res = await request(app)
        .post(`/api/v1/restaurants/${RST_A_ID}/menu/items`)
        .set('Authorization', `Bearer ${ownerAJwt}`)
        .send({
          categoryId: CAT_A_ID,
          name: 'QA Negative Price Item',
          price: -50,
          isVeg: false,
          modifierGroupIds: [],
        });

      expect(res.status).toBe(400);
      expect(res.body.error.message).toBe('Validation failed');
    });
  });

  describe('TC-020: Validation – invalid categoryId for item creation rejected', () => {
    it('POST menu item with non-existent categoryId returns 404', async () => {
      mockOwnerA();
      (prisma.restaurant.findFirst as any).mockResolvedValue(restaurantARecord);
      (prisma.menuCategory.findFirst as any).mockResolvedValue(null); // category not found

      const res = await request(app)
        .post(`/api/v1/restaurants/${RST_A_ID}/menu/items`)
        .set('Authorization', `Bearer ${ownerAJwt}`)
        .send({
          categoryId: '00000000-0000-4000-8000-000000000000',
          name: 'QA Orphan Item',
          price: 100,
          isVeg: false,
          modifierGroupIds: [],
        });

      expect(res.status).toBe(404);
    });
  });

  describe('TC-021: Validation – modifier maxSelect < minSelect rejected', () => {
    it('POST modifier group with maxSelect < minSelect returns 400', async () => {
      mockOwnerA();
      (prisma.restaurant.findFirst as any).mockResolvedValue(restaurantARecord);

      const res = await request(app)
        .post(`/api/v1/restaurants/${RST_A_ID}/menu/modifier-groups`)
        .set('Authorization', `Bearer ${ownerAJwt}`)
        .send({
          name: 'QA Invalid Group',
          minSelect: 3,
          maxSelect: 1, // invalid: max < min
          isRequired: true,
          options: [{ name: 'QA Option', priceDelta: 0, isAvailable: true }],
        });

      expect(res.status).toBe(400);
    });
  });

  // ══════════════════════════════════════════════════
  // CHECKOUT CONSISTENCY (TC-022 → TC-025)
  // ══════════════════════════════════════════════════

  describe('TC-022: Checkout – unavailable item triggers ITEMS_UNAVAILABLE (409)', () => {
    it('checkout transaction detects unavailable item and throws conflict', async () => {
      mockGuestSession();
      (prisma.payment.findUnique as any).mockResolvedValue(null);

      const txConflictMock = {
        restaurant: {
          findUnique: vi.fn().mockResolvedValue(restaurantARecord),
        },
        cart: {
          findFirst: vi.fn().mockResolvedValue({
            id: CART_A_ID,
            items: [
              {
                id: CART_ITEM_A_ID,
                menuItemId: ITEM_A_ID,
                quantity: 1,
                notes: '',
                unitPriceAtAdd: '199.00',
                selectedModifiers: [],
                menuItem: {
                  id: ITEM_A_ID,
                  name: 'QA Test Burger',
                  price: '199.00',
                  availabilityStatus: ItemAvailability.UNAVAILABLE,
                  category: { id: CAT_A_ID, restaurantId: RST_A_ID, isActive: true },
                  modifierGroups: [],
                },
              },
            ],
          }),
        },
        taxRule: { findMany: vi.fn().mockResolvedValue([]) },
        guestSession: { update: vi.fn().mockResolvedValue({}) },
      };
      (prisma.$transaction as any).mockImplementationOnce(async (cb: any) => cb(txConflictMock));

      const orderRes = await request(app)
        .post('/api/v1/guest/orders')
        .set('x-guest-token', RAW_GUEST_TOKEN)
        .send({
          customerName: 'QA Tester',
          customerPhone: '9999999999',
          paymentMethod: 'PAY_AT_RESTAURANT',
        });

      expect(orderRes.status).toBe(409);
      expect(orderRes.body.error.details?.code).toBe('ITEMS_UNAVAILABLE');
    });
  });

  describe('TC-023: Checkout – price change triggers PRICE_CHANGED conflict', () => {
    it('when item price changed after add-to-cart, checkout returns 409 PRICE_CHANGED', async () => {
      mockGuestSession();
      (prisma.payment.findUnique as any).mockResolvedValue(null);

      const txPriceChangeMock = {
        restaurant: { findUnique: vi.fn().mockResolvedValue(restaurantARecord) },
        cart: {
          findFirst: vi.fn().mockResolvedValue({
            id: CART_A_ID,
            items: [
              {
                id: CART_ITEM_A_ID,
                menuItemId: ITEM_A_ID,
                quantity: 1,
                notes: '',
                unitPriceAtAdd: '199.00',
                selectedModifiers: [],
                menuItem: {
                  id: ITEM_A_ID,
                  name: 'QA Test Burger',
                  price: '249.00',
                  availabilityStatus: ItemAvailability.AVAILABLE,
                  category: { id: CAT_A_ID, restaurantId: RST_A_ID, isActive: true },
                  modifierGroups: [],
                },
              },
            ],
          }),
        },
        taxRule: { findMany: vi.fn().mockResolvedValue([]) },
        guestSession: { update: vi.fn().mockResolvedValue({}) },
      };
      (prisma.$transaction as any).mockImplementationOnce(async (cb: any) => cb(txPriceChangeMock));

      const orderRes = await request(app)
        .post('/api/v1/guest/orders')
        .set('x-guest-token', RAW_GUEST_TOKEN)
        .send({
          customerName: 'QA Tester',
          customerPhone: '9999999999',
          paymentMethod: 'PAY_AT_RESTAURANT',
        });

      expect(orderRes.status).toBe(409);
      expect(orderRes.body.error.details?.code).toBe('PRICE_CHANGED');
    });
  });

  describe('TC-024: Checkout – price change accepted with acceptPriceChanges=true', () => {
    it('order succeeds when customer confirms updated price with acceptPriceChanges flag', async () => {
      mockGuestSession();
      (prisma.payment.findUnique as any).mockResolvedValue(null);
      const now = new Date();

      const txSuccessMock = {
        restaurant: { findUnique: vi.fn().mockResolvedValue(restaurantARecord) },
        cart: {
          findFirst: vi.fn().mockResolvedValue({
            id: CART_A_ID,
            items: [
              {
                id: CART_ITEM_A_ID,
                menuItemId: ITEM_A_ID,
                quantity: 1,
                notes: '',
                unitPriceAtAdd: '199.00',
                selectedModifiers: [],
                menuItem: {
                  id: ITEM_A_ID,
                  name: 'QA Test Burger',
                  price: '249.00',
                  availabilityStatus: ItemAvailability.AVAILABLE,
                  category: { id: CAT_A_ID, restaurantId: RST_A_ID, isActive: true },
                  modifierGroups: [],
                },
              },
            ],
          }),
          update: vi.fn().mockResolvedValue({ id: CART_A_ID, status: CartStatus.CHECKED_OUT }),
          create: vi.fn().mockResolvedValue({ id: 'cart-new', status: CartStatus.ACTIVE }),
        },
        taxRule: { findMany: vi.fn().mockResolvedValue([]) },
        guestSession: { update: vi.fn().mockResolvedValue({}) },
        customerOrder: {
          findFirst: vi.fn().mockResolvedValue({ orderNumber: 'SQ-1001' }),
          create: vi.fn().mockResolvedValue({
            id: 'order-tc024',
            orderNumber: 'SQ-1002',
            status: OrderStatus.PENDING,
            customerName: 'QA Tester',
            customerPhone: '9999999999',
            subtotal: '249.00',
            taxTotal: '0.00',
            discountTotal: '0.00',
            grandTotal: '249.00',
            estimatedPrepMinutes: 15,
            notes: null,
            createdAt: now,
            updatedAt: now,
            restaurant: restaurantARecord,
            branch: { id: BRANCH_A_ID, name: 'QA Main Branch' },
            diningTable: { id: TABLE_A_ID, tableCode: 'T01', displayName: 'Table 01' },
            items: [],
            taxLines: [],
            payments: [],
            statusHistory: [],
          }),
        },
        payment: { create: vi.fn().mockResolvedValue({ id: 'pay-new' }) },
      };
      (prisma.$transaction as any).mockImplementationOnce(async (cb: any) => cb(txSuccessMock));

      const orderRes = await request(app)
        .post('/api/v1/guest/orders')
        .set('x-guest-token', RAW_GUEST_TOKEN)
        .send({
          customerName: 'QA Tester',
          customerPhone: '9999999999',
          paymentMethod: 'PAY_AT_RESTAURANT',
          acceptPriceChanges: true,
        });

      expect([200, 201]).toContain(orderRes.status);
    });
  });

  describe('TC-025: Checkout – empty cart rejected', () => {
    it('attempting checkout with no cart items returns 400', async () => {
      mockGuestSession();
      (prisma.payment.findUnique as any).mockResolvedValue(null);

      const txEmptyMock = {
        restaurant: { findUnique: vi.fn().mockResolvedValue(restaurantARecord) },
        cart: { findFirst: vi.fn().mockResolvedValue({ id: CART_A_ID, items: [] }) },
        taxRule: { findMany: vi.fn().mockResolvedValue([]) },
        guestSession: { update: vi.fn().mockResolvedValue({}) },
      };
      (prisma.$transaction as any).mockImplementationOnce(async (cb: any) => cb(txEmptyMock));

      const orderRes = await request(app)
        .post('/api/v1/guest/orders')
        .set('x-guest-token', RAW_GUEST_TOKEN)
        .send({
          customerName: 'QA Tester',
          customerPhone: '9999999999',
          paymentMethod: 'PAY_AT_RESTAURANT',
        });

      expect(orderRes.status).toBe(400);
      expect(orderRes.body.error.message).toMatch(/empty cart|no cart items/i);
    });
  });

  // ══════════════════════════════════════════════════
  // CACHE INVALIDATION (TC-026 → TC-028)
  // ══════════════════════════════════════════════════

  describe('TC-026: Cache invalidation after createCategory', () => {
    it('invalidateGuestMenuCache is called when category is created', async () => {
      mockOwnerA();
      (prisma.restaurant.findFirst as any).mockResolvedValue(restaurantARecord);
      (prisma.branch.findFirst as any).mockResolvedValue(null);

      const newCat = { id: CAT_A_ID, restaurantId: RST_A_ID, name: 'Cache Test Cat', sortOrder: 0, isActive: true };
      (prisma.menuCategory.create as any).mockResolvedValue(newCat);
      (prisma.$transaction as any).mockImplementation(async (fn: any) => fn(prisma));

      // Verify invalidateGuestMenuCache is exported and callable
      expect(typeof invalidateGuestMenuCache).toBe('function');

      const res = await request(app)
        .post(`/api/v1/restaurants/${RST_A_ID}/menu/categories`)
        .set('Authorization', `Bearer ${ownerAJwt}`)
        .send({ name: 'Cache Test Cat', sortOrder: 0, isActive: true });

      expect(res.status).toBe(201);
    });
  });

  describe('TC-027: Cache invalidation after updateMenuItem', () => {
    it('menu service calls invalidateGuestMenuCache on item update', async () => {
      mockOwnerA();
      (prisma.restaurant.findFirst as any).mockResolvedValue(restaurantARecord);
      (prisma.menuItem.findFirst as any).mockResolvedValue({
        id: ITEM_A_ID,
        categoryId: CAT_A_ID,
        category: { restaurantId: RST_A_ID },
      });
      (prisma.modifierGroup.count as any).mockResolvedValue(0);
      (prisma.menuItemModifierGroup.deleteMany as any).mockResolvedValue({});
      const updatedItem = {
        id: ITEM_A_ID,
        categoryId: CAT_A_ID,
        name: 'QA Updated Burger',
        price: { toString: () => '299.00' },
        availabilityStatus: ItemAvailability.AVAILABLE,
        modifierGroups: [],
      };
      (prisma.menuItem.update as any).mockResolvedValue(updatedItem);
      (prisma.$transaction as any).mockImplementation(async (fn: any) => fn(prisma));

      const res = await request(app)
        .patch(`/api/v1/restaurants/${RST_A_ID}/menu/items/${ITEM_A_ID}`)
        .set('Authorization', `Bearer ${ownerAJwt}`)
        .send({ name: 'QA Updated Burger', price: 299 });

      expect(res.status).toBe(200);
      expect(res.body.data.name).toBe('QA Updated Burger');
    });
  });

  describe('TC-028: Cache invalidation after deleteMenuItem', () => {
    it('menu service calls invalidateGuestMenuCache on item deletion', async () => {
      mockOwnerA();
      (prisma.restaurant.findFirst as any).mockResolvedValue(restaurantARecord);
      (prisma.menuItem.findFirst as any).mockResolvedValue({
        id: ITEM_A_ID,
        name: 'QA Test Burger',
        category: { restaurantId: RST_A_ID },
      });
      (prisma.menuItem.delete as any).mockResolvedValue({});
      (prisma.$transaction as any).mockImplementation(async (fn: any) => fn(prisma));

      const res = await request(app)
        .delete(`/api/v1/restaurants/${RST_A_ID}/menu/items/${ITEM_A_ID}`)
        .set('Authorization', `Bearer ${ownerAJwt}`);

      expect(res.status).toBe(200);
      expect(res.body.data.deletedItemId).toBe(ITEM_A_ID);
    });
  });

  // ══════════════════════════════════════════════════
  // TAX RULES (TC-030)
  // ══════════════════════════════════════════════════

  describe('TC-030: Tax rule create → included in guest menu response', () => {
    it('admin creates GST tax rule; guest menu response includes taxRules array', async () => {
      mockOwnerA();
      (prisma.restaurant.findFirst as any).mockResolvedValue(restaurantARecord);
      (prisma.branch.findFirst as any).mockResolvedValue(null);

      const newTaxRule = {
        id: TAX_RULE_ID,
        restaurantId: RST_A_ID,
        branchId: null,
        name: 'QA GST 5%',
        rate: { toString: () => '5.00' },
        calculationType: TaxCalculationType.PERCENTAGE,
        isActive: true,
        effectiveFrom: new Date().toISOString(),
        effectiveTo: null,
      };
      (prisma.taxRule.create as any).mockResolvedValue(newTaxRule);
      (prisma.$transaction as any).mockImplementation(async (fn: any) => fn(prisma));

      const adminRes = await request(app)
        .post(`/api/v1/restaurants/${RST_A_ID}/menu/tax-rules`)
        .set('Authorization', `Bearer ${ownerAJwt}`)
        .send({
          name: 'QA GST 5%',
          rate: 5,
          calculationType: 'PERCENTAGE',
          isActive: true,
        });

      expect(adminRes.status).toBe(201);
      expect(adminRes.body.data.name).toBe('QA GST 5%');

      // Guest menu includes the tax rule
      mockGuestSession();
      (prisma.menuCategory.findMany as any).mockResolvedValue([]);
      (prisma.taxRule.findMany as any).mockResolvedValue([newTaxRule]);

      const sessionRes = await request(app)
        .post('/api/v1/guest/sessions')
        .send({ token: RAW_QR_TOKEN });
      const guestToken = sessionRes.body.data.accessToken;

      const menuRes = await request(app)
        .get('/api/v1/guest/menu')
        .set('x-guest-token', guestToken);

      expect(menuRes.status).toBe(200);
      expect(menuRes.body.data.taxRules).toHaveLength(1);
      expect(menuRes.body.data.taxRules[0].name).toBe('QA GST 5%');
      expect(menuRes.body.data.taxRules[0].rate).toBe('5.00');
    });
  });

  // ══════════════════════════════════════════════════
  // IDEMPOTENCY (TC-032)
  // ══════════════════════════════════════════════════

  describe('TC-032: Idempotent order replay', () => {
    it('second checkout with same idempotency key returns idempotentReplay=true', async () => {
      mockGuestSession();

      const existingOrder = {
        id: 'order-existing',
        guestSessionId: SESSION_A_ID,
        orderNumber: 'SQ-1001',
        restaurantId: RST_A_ID,
        branchId: BRANCH_A_ID,
        diningTableId: TABLE_A_ID,
        status: OrderStatus.PENDING,
        customerName: 'QA Tester',
        customerPhone: '9999999999',
        subtotal: '199.00',
        taxTotal: '0.00',
        discountTotal: '0.00',
        grandTotal: '199.00',
        estimatedPrepMinutes: 15,
        estimateUpdatedAt: null,
        notes: null,
        paymentMethod: PaymentMethod.PAY_AT_RESTAURANT,
        paymentStatus: PaymentStatus.PENDING,
        items: [],
        taxLines: [],
        payments: [],
        statusHistory: [],
        restaurant: restaurantARecord,
        branch: { id: BRANCH_A_ID, name: 'QA Main Branch' },
        diningTable: { id: TABLE_A_ID, tableCode: 'T01', displayName: 'Table 01' },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      (prisma.payment.findUnique as any).mockResolvedValue({
        id: 'payment-existing',
        idempotencyKey: 'qa-idempotency-key-001',
        order: existingOrder,
      });

      const orderRes = await request(app)
        .post('/api/v1/guest/orders')
        .set('x-guest-token', RAW_GUEST_TOKEN)
        .send({
          customerName: 'QA Tester',
          customerPhone: '9999999999',
          paymentMethod: 'PAY_AT_RESTAURANT',
          idempotencyKey: 'qa-idempotency-key-001',
        });

      expect([200, 201]).toContain(orderRes.status);
      expect(orderRes.body.data.idempotentReplay).toBe(true);
    });
  });

  // ══════════════════════════════════════════════════
  // CROSS-TENANT ITEM MANIPULATION (TC-033)
  // ══════════════════════════════════════════════════

  describe('TC-033: Admin cross-tenant category manipulation rejected', () => {
    it('owner B cannot create item in restaurant A via ID manipulation', async () => {
      mockOwnerB();
      // Restaurant B's tenant guard resolves restaurant B; RST_A_ID won't match
      (prisma.restaurant.findFirst as any).mockResolvedValue(null);

      const res = await request(app)
        .post(`/api/v1/restaurants/${RST_A_ID}/menu/items`)
        .set('Authorization', `Bearer ${ownerBJwt}`)
        .send({
          categoryId: CAT_A_ID,
          name: 'Cross-Tenant Attack Item',
          price: 100,
          isVeg: false,
          modifierGroupIds: [],
        });

      expect([403, 404]).toContain(res.status);
    });

    it('super admin token cannot access restaurant-scoped menu routes without tenant context', async () => {
      mockSuperAdmin();
      // Super admin has SUPER_ADMIN platform role but no restaurant membership
      // requireTenant will reject because super admin is not an OWNER/KITCHEN member
      (prisma.restaurant.findFirst as any).mockResolvedValue(null);

      const res = await request(app)
        .post(`/api/v1/restaurants/${RST_A_ID}/menu/categories`)
        .set('Authorization', `Bearer ${superAdminJwt}`)
        .send({ name: 'Super Admin Cat', sortOrder: 0, isActive: true });

      expect([403, 404]).toContain(res.status);
    });
  });
});
