import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTableQrPath,
  buildTableQrUrl,
  calculateAuthoritativeBillTotals,
  calculateBillTotals,
  calculateCartItemUnitPrice,
  calculateOrderTotals,
  canTransitionOrderStatus,
  computeRestaurantMetrics,
  computeSubscriptionValidity,
  computeSuperAdminMetrics,
  deduplicateRestaurants,
  generateOrderId,
  DEFAULT_ORDER_CANCELLATION_REASON,
  formatBillingTableHeading,
  formatCustomerCancellationNotice,
  formatOrderDisplayId,
  generateRestaurantId,
  getAvailableCustomerPaymentMethods,
  getCustomerTrackingStepIndex,
  getEffectiveSubscriptionAmount,
  getNextOrderStatus,
  getRestaurantDisplayId,
  hasConfiguredCustomizations,
  hasRequiredCustomizations,
  findCartItemMissingRequiredCustomizations,
  isRestaurantOrderingAvailable,
  isValidIndianMobile,
  parseTableQrRoute,
  resolveAuthenticatedRestaurantWorkspace,
  resolvePaymentStatus,
  resolveScannableQrOrigin,
  scopeBillsByRestaurant,
  scopeMenuItemsByRestaurant,
  scopeOrdersByRestaurant,
  scopeTablesByRestaurant,
  selectOrdersForBilling,
  stripMockSeedWorkspaceData,
  SUBSCRIPTION_PLANS,
  syncAuthenticatedRestaurantWorkspaceState,
  updateCatalogPlanPriceWithoutMutatingTenants,
  upsertCustomizedCartItem,
  validateCustomerCheckout,
  validateCustomizationSelections,
  validateLoginForm,
  validateTableForm,
  validateCategoryName,
  addCategoryInState,
  renameCategoryInState,
  deleteCategoryInState,
} from './serveqrLogic';
import { createInitialSeedState } from './seedData';
import type {
  Bill,
  CartItem,
  CustomizationGroup,
  DiningTable,
  MenuItem,
  Order,
  Restaurant,
  ServeQRState,
} from './types';

test('QR route building and parsing round-trips restaurant slug, table, branch, and version', () => {
  const path = buildTableQrPath('abc-restaurant', 'T01', 'BR-1001-1', 2);
  assert.equal(path, '/menu/abc-restaurant?table=T01&branch=BR-1001-1&v=2');

  const parsed = parseTableQrRoute('/menu/abc-restaurant', '?table=t01&branch=BR-1001-1&v=2');
  assert.deepEqual(parsed, {
    restaurantSlug: 'abc-restaurant',
    tableNumber: 'T01',
    branchId: 'BR-1001-1',
    qrVersion: 2,
  });

  const fullUrl = buildTableQrUrl('https://serveqr.demo/', 'abc-restaurant', 'T05');
  assert.equal(fullUrl, 'https://serveqr.demo/menu/abc-restaurant?table=T05');
  assert.equal(parseTableQrRoute('/restaurant/dashboard', ''), null);
  assert.equal(parseTableQrRoute('/menu/%E0%A4%A', '?table=T01'), null);
});

test('cart pricing and order totals include customization add-ons and configured tax', () => {
  const cart: CartItem[] = [
    {
      cartItemId: 'c1',
      menuItemId: 'm1',
      name: 'Chicken Biryani',
      imageUrl: '',
      basePrice: 180,
      isVeg: false,
      prepTimeMinutes: 18,
      quantity: 2,
      selectedCustomizations: [
        { groupId: 'g1', groupName: 'Spice', choiceId: 's2', choiceLabel: 'Spicy', priceDelta: 0 },
        {
          groupId: 'g2',
          groupName: 'Add-ons',
          choiceId: 'a1',
          choiceLabel: 'Extra Chicken',
          priceDelta: 60,
        },
      ],
      specialInstructions: 'Less oil',
    },
    {
      cartItemId: 'c2',
      menuItemId: 'm7',
      name: 'Fresh Lime Juice',
      imageUrl: '',
      basePrice: 60,
      isVeg: true,
      prepTimeMinutes: 5,
      quantity: 1,
      selectedCustomizations: [],
      specialInstructions: '',
    },
  ];

  assert.equal(calculateCartItemUnitPrice(180, cart[0].selectedCustomizations), 240);
  const summary = calculateOrderTotals(cart, 5, 2);
  assert.equal(summary.itemCount, 3);
  assert.equal(summary.subtotal, 540);
  assert.equal(summary.taxAmount, 27);
  assert.equal(summary.totalAmount, 567);
  assert.equal(summary.estimatedPrepMinutes, 20);
});

test('combined table billing accurately aggregates multiple independent guest orders with discount and tax', () => {
  const orders: Order[] = [
    {
      id: 'SQ-1001',
      restaurantId: 'RST-1001',
      branchId: 'BR-1001-1',
      tableId: 'TBL-1001-T01',
      tableNumber: 'T01',
      customerSessionId: 'guest-a',
      customerName: 'Aarav',
      items: [],
      subtotal: 240,
      taxRatePercent: 5,
      taxAmount: 12,
      totalAmount: 252,
      status: 'Served',
      paymentStatus: 'Pending',
      estimatedPrepMinutes: 18,
      createdAt: '2026-11-20T12:00:00.000Z',
      updatedAt: '2026-11-20T12:15:00.000Z',
    },
    {
      id: 'SQ-1002',
      restaurantId: 'RST-1001',
      branchId: 'BR-1001-1',
      tableId: 'TBL-1001-T01',
      tableNumber: 'T01',
      customerSessionId: 'guest-b',
      customerName: 'Meera',
      items: [],
      subtotal: 160,
      taxRatePercent: 5,
      taxAmount: 8,
      totalAmount: 168,
      status: 'Served',
      paymentStatus: 'Pending',
      estimatedPrepMinutes: 12,
      createdAt: '2026-11-20T12:02:00.000Z',
      updatedAt: '2026-11-20T12:18:00.000Z',
    },
  ];

  const bill = calculateBillTotals(orders, 5, 10);
  assert.equal(bill.subtotal, 400);
  assert.equal(bill.discountAmount, 40);
  assert.equal(bill.taxableSubtotal, 360);
  assert.equal(bill.taxAmount, 18);
  assert.equal(bill.totalAmount, 378);
  assert.equal(resolvePaymentStatus(378, 378), 'Paid');
  assert.equal(resolvePaymentStatus(378, 200), 'Partially Paid');
  assert.equal(resolvePaymentStatus(378, 0), 'Pending');
});

test('KDS order status progression and customer tracking step alignment', () => {
  assert.equal(getNextOrderStatus('Pending'), 'Accepted');
  assert.equal(getNextOrderStatus('Accepted'), 'Preparing');
  assert.equal(getNextOrderStatus('Preparing'), 'Ready');
  assert.equal(getNextOrderStatus('Ready'), 'Served');
  assert.equal(getNextOrderStatus('Served'), 'Completed');
  assert.equal(getNextOrderStatus('Completed'), null);

  assert.equal(canTransitionOrderStatus('Pending', 'Preparing'), true);
  assert.equal(canTransitionOrderStatus('Served', 'Cancelled'), false);
  assert.equal(canTransitionOrderStatus('Completed', 'Pending'), false);

  assert.equal(getCustomerTrackingStepIndex('Pending'), 0);
  assert.equal(getCustomerTrackingStepIndex('Preparing'), 2);
  assert.equal(getCustomerTrackingStepIndex('Served'), 4);
  assert.equal(getCustomerTrackingStepIndex('Cancelled'), -1);
});

test('multi-tenant scoping isolates orders strictly by restaurantId', () => {
  const mixedOrders = [
    { id: 'SQ-1001', restaurantId: 'RST-1001', status: 'Pending', totalAmount: 200 },
    { id: 'SQ-1002', restaurantId: 'RST-1002', status: 'Ready', totalAmount: 350 },
  ] as Order[];

  const scoped = scopeOrdersByRestaurant(mixedOrders, 'RST-1001');
  assert.equal(scoped.length, 1);
  assert.equal(scoped[0].id, 'SQ-1001');
  assert.equal(generateRestaurantId(1004), 'RST-1004');
  assert.equal(generateOrderId(1015), 'Order 1015');
});

test('mandatory customer details enforce non-empty name and 10-digit Indian mobile numbers', () => {
  assert.equal(isValidIndianMobile('9876543210'), true);
  assert.equal(isValidIndianMobile('+91 98765 43210'), true);
  assert.equal(isValidIndianMobile('6123456789'), true);
  assert.equal(isValidIndianMobile('1234567890'), false);
  assert.equal(isValidIndianMobile('987654321'), false);
  assert.equal(isValidIndianMobile('5876543210'), false);

  const settings = {
    guestOrderingEnabled: true,
    customerNameRequirement: 'Mandatory' as const,
    mobileNumberRequirement: 'Mandatory' as const,
    otpVerificationEnabled: false,
    waiterApprovalRequired: false,
  };

  const emptyErr = validateCustomerCheckout('', '', settings, false);
  assert.ok(emptyErr.customerName);
  assert.ok(emptyErr.customerPhone);

  const invalidPhoneErr = validateCustomerCheckout('Riya', '1234567890', settings, false);
  assert.equal(invalidPhoneErr.customerName, undefined);
  assert.ok(invalidPhoneErr.customerPhone);

  assert.deepEqual(validateCustomerCheckout('Riya', '9876543210', settings, false), {});

  const otpSettings = { ...settings, otpVerificationEnabled: true };
  assert.ok(validateCustomerCheckout('Riya', '9876543210', otpSettings, false).otp);
  assert.deepEqual(validateCustomerCheckout('Riya', '9876543210', otpSettings, true), {});
});

test('payment method options always keep Online Payment enabled and gate Pay at Restaurant', () => {
  assert.deepEqual(getAvailableCustomerPaymentMethods(false), ['Online Payment']);
  assert.deepEqual(getAvailableCustomerPaymentMethods(true), [
    'Online Payment',
    'Pay at Restaurant',
  ]);
});

test('subscription validity and inactive subscription customer ordering lockout rules', () => {
  const refDate = new Date('2026-11-20T00:00:00Z');

  const active = computeSubscriptionValidity('ACTIVE', '2027-06-01', refDate);
  assert.equal(active.effectiveStatus, 'ACTIVE');
  assert.equal(active.isOrderAcceptanceAllowed, true);

  const expiringSoon = computeSubscriptionValidity('ACTIVE', '2026-11-28', refDate);
  assert.equal(expiringSoon.effectiveStatus, 'EXPIRING SOON');
  assert.equal(expiringSoon.daysRemaining, 8);
  assert.equal(expiringSoon.isOrderAcceptanceAllowed, true);

  const inactive = computeSubscriptionValidity('INACTIVE', '2027-06-01', refDate);
  assert.equal(inactive.effectiveStatus, 'INACTIVE');
  assert.equal(inactive.isOrderAcceptanceAllowed, false);

  const suspended = computeSubscriptionValidity('SUSPENDED', '2027-06-01', refDate);
  assert.equal(suspended.effectiveStatus, 'SUSPENDED');
  assert.equal(suspended.isOrderAcceptanceAllowed, false);

  const expired = computeSubscriptionValidity('ACTIVE', '2026-11-10', refDate);
  assert.equal(expired.effectiveStatus, 'INACTIVE');
  assert.equal(expired.isExpired, true);
  assert.equal(expired.isOrderAcceptanceAllowed, false);

  const activeRest = {
    status: 'Active',
    subscriptionStatus: 'ACTIVE',
    subscriptionExpiryDate: '2027-06-01',
  } as Restaurant;
  const inactiveSubRest = {
    status: 'Active',
    subscriptionStatus: 'INACTIVE',
    subscriptionExpiryDate: '2027-06-01',
  } as Restaurant;

  assert.equal(isRestaurantOrderingAvailable(activeRest, refDate), true);
  assert.equal(isRestaurantOrderingAvailable(inactiveSubRest, refDate), false);
});

test('standard plan price edits do NOT overwrite individual restaurant custom prices', () => {
  const tenantWithCustomPrice = {
    subscriptionPlan: 'Enterprise',
    billingCycle: 'Annual',
    monthlyPriceInr: 7500,
    customMonthlyPriceInr: 7500,
    customAnnualPriceInr: 78000,
  } as Restaurant;

  const updatedCatalog = updateCatalogPlanPriceWithoutMutatingTenants(
    SUBSCRIPTION_PLANS,
    'Enterprise',
    10999,
    109990
  );
  assert.equal(updatedCatalog.find((p) => p.name === 'Enterprise')?.monthlyPriceInr, 10999);

  // Tenant's individual billing remains unchanged at custom rate
  const eff = getEffectiveSubscriptionAmount(tenantWithCustomPrice);
  assert.equal(eff.amountInr, 78000);
  assert.equal(eff.monthlyEquivalentInr, 6500);
});

test('form validators and dashboard metrics compute active counts, revenue, and table stats accurately', () => {
  const loginErr = validateLoginForm('invalid', '123');
  assert.ok(loginErr.email);
  assert.ok(loginErr.password);
  assert.deepEqual(validateLoginForm('admin@serveqr.io', 'serveqr123'), {});

  const dupTable = validateTableForm('t01', 'Main Hall', 4, ['T01', 'T02']);
  assert.ok(dupTable.tableNumber);
  assert.deepEqual(validateTableForm('T06', 'Outdoor', 4, ['T01', 'T02']), {});

  const restaurants = [
    {
      status: 'Active',
      subscriptionStatus: 'ACTIVE',
      billingCycle: 'Monthly',
      monthlyPriceInr: 4499,
      customMonthlyPriceInr: 4499,
      customAnnualPriceInr: 44990,
    },
    {
      status: 'Setup Pending',
      subscriptionStatus: 'EXPIRING SOON',
      billingCycle: 'Monthly',
      monthlyPriceInr: 1999,
      customMonthlyPriceInr: 1999,
      customAnnualPriceInr: 19990,
    },
    {
      status: 'Suspended',
      subscriptionStatus: 'SUSPENDED',
      billingCycle: 'Monthly',
      monthlyPriceInr: 8999,
      customMonthlyPriceInr: 8999,
      customAnnualPriceInr: 89990,
    },
  ] as Restaurant[];
  const orders = [
    { status: 'Pending', totalAmount: 300 },
    { status: 'Preparing', totalAmount: 450 },
    { status: 'Completed', totalAmount: 600 },
    { status: 'Cancelled', totalAmount: 999 },
  ] as Order[];
  const tables = [
    { status: 'Occupied', qrGeneratedAt: '2026-11-20T08:00:00Z' },
    { status: 'Available', qrGeneratedAt: '2026-11-20T08:00:00Z' },
  ] as DiningTable[];

  const adminMetrics = computeSuperAdminMetrics(restaurants, orders);
  assert.equal(adminMetrics.totalRestaurants, 3);
  assert.equal(adminMetrics.activeRestaurants, 1);
  assert.equal(adminMetrics.pendingSetups, 1);
  assert.equal(adminMetrics.inactiveRestaurants, 1);
  assert.equal(adminMetrics.totalOrders, 3);
  assert.equal(adminMetrics.totalRevenue, 1350);
  assert.equal(adminMetrics.subscriptionMrr, 6498);

  const restMetrics = computeRestaurantMetrics(orders, tables);
  assert.equal(restMetrics.todayOrders, 3);
  assert.equal(restMetrics.totalSales, 1350);
  assert.equal(restMetrics.pendingOrders, 1);
  assert.equal(restMetrics.preparingOrders, 1);
  assert.equal(restMetrics.completedOrders, 1);
  assert.equal(restMetrics.totalTables, 2);
  assert.equal(restMetrics.activeQrTables, 2);
});

test('customization validation enforces mandatory groups and cart upsert merges identical variants cleanly', () => {
  const groups: CustomizationGroup[] = [
    {
      id: 'grp-portion',
      name: 'Portion Size',
      type: 'single',
      required: true,
      choices: [
        { id: 'c-reg', label: 'Regular', priceDelta: 0 },
        { id: 'c-full', label: 'Full', priceDelta: 120 },
      ],
    },
    {
      id: 'grp-addons',
      name: 'Add-ons',
      type: 'multiple',
      required: false,
      choices: [
        { id: 'c-raita', label: 'Extra Raita', priceDelta: 25 },
        { id: 'c-egg', label: 'Boiled Egg', priceDelta: 20 },
      ],
    },
  ];

  assert.equal(hasConfiguredCustomizations({ customizations: groups }), true);
  assert.equal(hasConfiguredCustomizations({ customizations: [] }), false);

  const missing = validateCustomizationSelections(groups, []);
  assert.equal(missing.valid, false);
  assert.deepEqual(missing.missingGroupIds, ['grp-portion']);
  assert.deepEqual(missing.missingGroupNames, ['Portion Size']);

  const selectedFullWithAddons = [
    {
      groupId: 'grp-portion',
      groupName: 'Portion Size',
      choiceId: 'c-full',
      choiceLabel: 'Full',
      priceDelta: 120,
    },
    {
      groupId: 'grp-addons',
      groupName: 'Add-ons',
      choiceId: 'c-raita',
      choiceLabel: 'Extra Raita',
      priceDelta: 25,
    },
  ];
  assert.equal(validateCustomizationSelections(groups, selectedFullWithAddons).valid, true);
  assert.equal(calculateCartItemUnitPrice(180, selectedFullWithAddons), 325);

  const dish: MenuItem = {
    id: 'MENU-101',
    restaurantId: 'RST-1001',
    name: 'Chicken Biryani',
    description: 'Hyderabadi dum biryani',
    imageUrl: '',
    price: 180,
    category: 'Biryani & Rice',
    isVeg: false,
    available: true,
    prepTimeMinutes: 18,
    customizations: groups,
  };

  let cart: CartItem[] = [];
  cart = upsertCustomizedCartItem(cart, dish, {
    selectedCustomizations: selectedFullWithAddons,
    specialInstructions: 'Less oil',
    quantity: 1,
  });
  assert.equal(cart.length, 1);
  assert.equal(cart[0].quantity, 1);

  // Adding the exact same customization + note merges quantity
  cart = upsertCustomizedCartItem(cart, dish, {
    selectedCustomizations: [...selectedFullWithAddons].reverse(),
    specialInstructions: '  less oil ',
    quantity: 2,
  });
  assert.equal(cart.length, 1);
  assert.equal(cart[0].quantity, 3);

  // Editing existing cart line updates in place
  cart = upsertCustomizedCartItem(
    cart,
    dish,
    {
      selectedCustomizations: [selectedFullWithAddons[0]],
      specialInstructions: '',
      quantity: 2,
    },
    cart[0].cartItemId
  );
  assert.equal(cart.length, 1);
  assert.equal(cart[0].quantity, 2);
  assert.equal(cart[0].selectedCustomizations.length, 1);
});

test('Category CRUD: creation, validation, atomic renaming with dish preservation, deletion with reassignment, and tenant isolation', () => {
  const mockState: ServeQRState = {
    planCatalog: [],
    restaurants: [],
    categoriesByRestaurant: {
      'RST-1001': ['Biryani & Rice', 'Starters', 'Desserts'],
      'RST-1002': ['Starters', 'Beverages'],
    },
    menuItems: [
      {
        id: 'M1',
        restaurantId: 'RST-1001',
        name: 'Paneer Tikka',
        description: 'Tandoori paneer',
        imageUrl: '',
        price: 220,
        category: 'Starters',
        isVeg: true,
        available: true,
        prepTimeMinutes: 15,
        customizations: [],
      },
      {
        id: 'M2',
        restaurantId: 'RST-1001',
        name: 'Gulab Jamun',
        description: 'Sweet dumplings',
        imageUrl: '',
        price: 90,
        category: 'Desserts',
        isVeg: true,
        available: true,
        prepTimeMinutes: 5,
        customizations: [],
      },
      {
        id: 'M3',
        restaurantId: 'RST-1002',
        name: 'RST-1002 Starter',
        description: 'Other rest starter',
        imageUrl: '',
        price: 150,
        category: 'Starters',
        isVeg: false,
        available: true,
        prepTimeMinutes: 10,
        customizations: [],
      },
    ],
    tables: [],
    orders: [],
    bills: [],
    activities: [],
    nextOrderSeq: 1,
    nextRestaurantSeq: 1,
    nextBillSeq: 1,
  };

  // 1. Creating a valid category (trims spaces)
  const validCheck = validateCategoryName('  Wood-Fired Pizza  ', mockState.categoriesByRestaurant['RST-1001']);
  assert.equal(validCheck.valid, true);
  assert.equal(validCheck.cleanName, 'Wood-Fired Pizza');

  const addRes = addCategoryInState(mockState, 'RST-1001', '  Wood-Fired Pizza  ');
  assert.equal(addRes.ok, true);
  assert.equal(addRes.nextState.categoriesByRestaurant['RST-1001'].includes('Wood-Fired Pizza'), true);
  // RST-1002 unaffected
  assert.deepEqual(addRes.nextState.categoriesByRestaurant['RST-1002'], ['Starters', 'Beverages']);

  // 2. Rejecting empty category names
  const emptyCheck = validateCategoryName('   ', mockState.categoriesByRestaurant['RST-1001']);
  assert.equal(emptyCheck.valid, false);
  assert.equal(emptyCheck.error, 'Category name cannot be empty.');

  // 3. Rejecting duplicate names regardless of letter case
  const duplicateCheck = validateCategoryName('starters', mockState.categoriesByRestaurant['RST-1001']);
  assert.equal(duplicateCheck.valid, false);
  assert.equal(duplicateCheck.error, 'A category named "starters" already exists.');

  // 4. Renaming a category and updating every associated menu item atomically
  const renameRes = renameCategoryInState(mockState, 'RST-1001', 'Starters', 'Appetizers & Starters');
  assert.equal(renameRes.ok, true);
  assert.equal(renameRes.nextState.categoriesByRestaurant['RST-1001'].includes('Appetizers & Starters'), true);
  assert.equal(renameRes.nextState.categoriesByRestaurant['RST-1001'].includes('Starters'), false);

  // 5. Associated menu items for RST-1001 updated, preserving all other properties
  const m1Updated = renameRes.nextState.menuItems.find((m) => m.id === 'M1');
  assert.equal(m1Updated?.category, 'Appetizers & Starters');
  assert.equal(m1Updated?.name, 'Paneer Tikka');
  assert.equal(m1Updated?.price, 220);

  // 6. Tenant isolation: RST-1002 menu item M3 with category 'Starters' must NOT be renamed
  const m3Untouched = renameRes.nextState.menuItems.find((m) => m.id === 'M3');
  assert.equal(m3Untouched?.category, 'Starters');
  assert.equal(renameRes.nextState.categoriesByRestaurant['RST-1002'].includes('Starters'), true);

  // 7. Case-only renaming (e.g. 'desserts' -> 'DESSERTS')
  const caseRenameRes = renameCategoryInState(mockState, 'RST-1001', 'Desserts', 'DESSERTS');
  assert.equal(caseRenameRes.ok, true);
  assert.equal(caseRenameRes.nextState.categoriesByRestaurant['RST-1001'].includes('DESSERTS'), true);
  const m2Updated = caseRenameRes.nextState.menuItems.find((m) => m.id === 'M2');
  assert.equal(m2Updated?.category, 'DESSERTS');

  // 8. Deleting a category with menu item reassignment
  const deleteRes = deleteCategoryInState(mockState, 'RST-1001', 'Desserts', 'Biryani & Rice');
  assert.equal(deleteRes.ok, true);
  assert.equal(deleteRes.nextState.categoriesByRestaurant['RST-1001'].includes('Desserts'), false);
  assert.equal(deleteRes.nextState.categoriesByRestaurant['RST-1001'].length, 2);

  // 9. Preventing orphaned menu items: M2 must now have category 'Biryani & Rice'
  const m2Reassigned = deleteRes.nextState.menuItems.find((m) => m.id === 'M2');
  assert.equal(m2Reassigned?.category, 'Biryani & Rice');

  // 10. Cannot delete when it is the last remaining category
  const singleCatState: ServeQRState = {
    ...mockState,
    categoriesByRestaurant: {
      'RST-1001': ['OnlyCategory'],
    },
  };
  const lastCatRes = deleteCategoryInState(singleCatState, 'RST-1001', 'OnlyCategory', 'AnyOther');
  assert.equal(lastCatRes.ok, false);
  assert.match(lastCatRes.error ?? '', /Cannot delete the only remaining category/);

  // 11. Cannot reassign to the same category being deleted
  const selfReassignRes = deleteCategoryInState(mockState, 'RST-1001', 'Desserts', 'Desserts');
  assert.equal(selfReassignRes.ok, false);
  assert.match(selfReassignRes.error ?? '', /cannot be the same/);
});

test('Customer Portal Scenarios 1-7: complete ordering journey, validation, payment gating, and tracking', () => {
  // Scenario 1: Scan/open valid restaurant QR -> Select food -> Add to cart -> Online Payment -> Order placed -> Tracking
  const qrPath = buildTableQrPath('green-leaf-bistro', 'T01', 'BR-01');
  const parsed = parseTableQrRoute('/menu/green-leaf-bistro', '?table=T01&branch=BR-01');
  assert.equal(parsed?.restaurantSlug, 'green-leaf-bistro');
  assert.equal(parsed?.tableNumber, 'T01');

  const baseDish: MenuItem = {
    id: 'DISH-1',
    restaurantId: 'RST-1',
    name: 'Paneer Tikka',
    description: 'Charcoal grilled cottage cheese',
    imageUrl: '',
    price: 320,
    category: 'Starters',
    isVeg: true,
    available: true,
    prepTimeMinutes: 15,
    customizations: [],
  };

  const initialCart = upsertCustomizedCartItem([], baseDish, {
    selectedCustomizations: [],
    specialInstructions: 'Make it spicy',
    quantity: 2,
  });
  assert.equal(initialCart.length, 1);
  assert.equal(initialCart[0].quantity, 2);

  const totals = calculateOrderTotals(initialCart, 5, 3);
  assert.equal(totals.subtotal, 640);
  assert.equal(totals.taxAmount, 32);
  assert.equal(totals.totalAmount, 672);

  // Tracking step progression
  assert.equal(getCustomerTrackingStepIndex('Pending'), 0);
  assert.equal(getCustomerTrackingStepIndex('Accepted'), 1);
  assert.equal(getCustomerTrackingStepIndex('Preparing'), 2);
  assert.equal(getCustomerTrackingStepIndex('Ready'), 3);
  assert.equal(getCustomerTrackingStepIndex('Served'), 4);

  // Scenario 2: Pay at Restaurant allowed when enabled
  const payAtRestMethods = getAvailableCustomerPaymentMethods(true);
  assert.deepEqual(payAtRestMethods, ['Online Payment', 'Pay at Restaurant']);

  // Scenario 3: Pay at Restaurant disabled in settings
  const onlineOnlyMethods = getAvailableCustomerPaymentMethods(false);
  assert.deepEqual(onlineOnlyMethods, ['Online Payment']);
  assert.equal(onlineOnlyMethods.includes('Pay at Restaurant'), false);

  // Scenario 4: Validation rejects empty name or invalid Indian mobile
  const custSettings = {
    guestOrderingEnabled: true,
    customerNameRequirement: 'Mandatory' as const,
    mobileNumberRequirement: 'Mandatory' as const,
    otpVerificationEnabled: false,
    waiterApprovalRequired: false,
  };
  const invalidNameErr = validateCustomerCheckout('', '9876543210', custSettings, false);
  assert.ok(invalidNameErr.customerName);

  const invalidPhoneErr = validateCustomerCheckout('Aarav', '12345', custSettings, false);
  assert.ok(invalidPhoneErr.customerPhone);

  const validCheckoutErr = validateCustomerCheckout('Aarav', '9876543210', custSettings, false);
  assert.deepEqual(validCheckoutErr, {});

  // Scenario 5: Restaurant with inactive/suspended subscription blocks new ordering
  const now = new Date('2026-11-20T00:00:00Z');
  const inactiveRestaurant = {
    status: 'Active',
    subscriptionStatus: 'INACTIVE',
    subscriptionExpiryDate: '2027-01-01',
  } as Restaurant;
  assert.equal(isRestaurantOrderingAvailable(inactiveRestaurant, now), false);

  const activeRestaurant = {
    status: 'Active',
    subscriptionStatus: 'ACTIVE',
    subscriptionExpiryDate: '2027-01-01',
  } as Restaurant;
  assert.equal(isRestaurantOrderingAvailable(activeRestaurant, now), true);

  // Scenario 6: Item with mandatory and optional customizations
  const biryaniDish: MenuItem = {
    id: 'DISH-2',
    restaurantId: 'RST-1',
    name: 'Hyderabadi Dum Biryani',
    description: 'Fragrant basmati rice',
    imageUrl: '',
    price: 350,
    category: 'Mains',
    isVeg: true,
    available: true,
    prepTimeMinutes: 20,
    customizations: [
      {
        id: 'portion',
        name: 'Portion Size',
        type: 'single',
        required: true,
        choices: [
          { id: 'regular', label: 'Regular', priceDelta: 0 },
          { id: 'large', label: 'Large (Serves 2)', priceDelta: 120 },
        ],
      },
      {
        id: 'addons',
        name: 'Add-ons',
        type: 'multiple',
        required: false,
        choices: [
          { id: 'mirchi', label: 'Mirchi Ka Salan', priceDelta: 40 },
          { id: 'raita', label: 'Extra Raita', priceDelta: 25 },
        ],
      },
    ],
  };

  const selectedCustomizations = [
    { groupId: 'portion', groupName: 'Portion Size', choiceId: 'large', choiceLabel: 'Large (Serves 2)', priceDelta: 120 },
    { groupId: 'addons', groupName: 'Add-ons', choiceId: 'mirchi', choiceLabel: 'Mirchi Ka Salan', priceDelta: 40 },
  ];

  // Unit price = 350 + 120 + 40 = 510
  const customUnitPrice = calculateCartItemUnitPrice(biryaniDish.price, selectedCustomizations);
  assert.equal(customUnitPrice, 510);

  const customizedCart = upsertCustomizedCartItem([], biryaniDish, {
    selectedCustomizations,
    specialInstructions: 'Spicy',
    quantity: 1,
  });
  const customTotals = calculateOrderTotals(customizedCart, 5, 0);
  assert.equal(customTotals.subtotal, 510);
  assert.equal(customTotals.taxAmount, 25.5);
  assert.equal(customTotals.totalAmount, 535.5);

  // Scenario 7: Cart item hash uniqueness merges identical variants and separates different variants
  const identicalCart = upsertCustomizedCartItem(customizedCart, biryaniDish, {
    selectedCustomizations,
    specialInstructions: 'Spicy',
    quantity: 2,
  });
  assert.equal(identicalCart.length, 1);
  assert.equal(identicalCart[0].quantity, 3); // 1 + 2 = 3

  const differentVariantCart = upsertCustomizedCartItem(identicalCart, biryaniDish, {
    selectedCustomizations: [
      { groupId: 'portion', groupName: 'Portion Size', choiceId: 'regular', choiceLabel: 'Regular', priceDelta: 0 },
    ],
    specialInstructions: '',
    quantity: 1,
  });
  assert.equal(differentVariantCart.length, 2);
  assert.equal(differentVariantCart[0].quantity, 3);
  assert.equal(differentVariantCart[1].quantity, 1);
});

test('Regression & Acceptance Suite: multi-tenant isolation, KDS state machine, cashier settlement, and storage partitioning', () => {
  // 1. KDS State Machine & Transition Rules
  assert.equal(canTransitionOrderStatus('Pending', 'Accepted'), true);
  assert.equal(canTransitionOrderStatus('Accepted', 'Preparing'), true);
  assert.equal(canTransitionOrderStatus('Preparing', 'Ready'), true);
  assert.equal(canTransitionOrderStatus('Ready', 'Served'), true);
  assert.equal(canTransitionOrderStatus('Served', 'Completed'), true);

  // Cancellation rules
  assert.equal(canTransitionOrderStatus('Pending', 'Cancelled'), true);
  assert.equal(canTransitionOrderStatus('Accepted', 'Cancelled'), true);
  assert.equal(canTransitionOrderStatus('Preparing', 'Cancelled'), false);
  assert.equal(canTransitionOrderStatus('Ready', 'Cancelled'), false);
  assert.equal(canTransitionOrderStatus('Served', 'Cancelled'), false);
  assert.equal(canTransitionOrderStatus('Cancelled', 'Pending'), false);
  assert.equal(canTransitionOrderStatus('Completed', 'Pending'), false);

  // 2. Cashier Settlement & Payment Status Resolution
  assert.equal(resolvePaymentStatus(500, 500), 'Paid');
  assert.equal(resolvePaymentStatus(500, 300), 'Partially Paid');
  assert.equal(resolvePaymentStatus(500, 0), 'Pending');

  // Multi-order bill totals calculation
  const mockOrdersForTable: Order[] = [
    {
      id: 'ORD-101',
      restaurantId: 'RST-1001',
      branchId: 'BR-101',
      tableId: 'TBL-1',
      tableNumber: 'T01',
      customerName: 'Guest 1',
      customerPhone: '9876543210',
      customerSessionId: 'sess-1',
      items: [
        {
          id: 'item-1',
          menuItemId: 'm1',
          name: 'Butter Chicken',
          basePrice: 300,
          unitPrice: 300,
          quantity: 2,
          isVeg: false,
          selectedCustomizations: [],
          specialInstructions: '',
        },
      ],
      subtotal: 600,
      taxRatePercent: 5,
      taxAmount: 30,
      totalAmount: 630,
      status: 'Served',
      paymentStatus: 'Pending',
      orderPaymentMethod: 'Pay at Restaurant',
      estimatedPrepMinutes: 15,
      createdAt: '2026-11-20T12:00:00Z',
      updatedAt: '2026-11-20T12:00:00Z',
    },
    {
      id: 'ORD-102',
      restaurantId: 'RST-1001',
      branchId: 'BR-101',
      tableId: 'TBL-1',
      tableNumber: 'T01',
      customerName: 'Guest 1',
      customerPhone: '9876543210',
      customerSessionId: 'sess-1',
      items: [
        {
          id: 'item-2',
          menuItemId: 'm2',
          name: 'Garlic Naan',
          basePrice: 50,
          unitPrice: 50,
          quantity: 4,
          isVeg: true,
          selectedCustomizations: [],
          specialInstructions: '',
        },
      ],
      subtotal: 200,
      taxRatePercent: 5,
      taxAmount: 10,
      totalAmount: 210,
      status: 'Served',
      paymentStatus: 'Pending',
      orderPaymentMethod: 'Pay at Restaurant',
      estimatedPrepMinutes: 10,
      createdAt: '2026-11-20T12:15:00Z',
      updatedAt: '2026-11-20T12:15:00Z',
    },
  ];

  // 5% GST and 10% discount
  // calculateBillTotals(orders, taxRatePercent, discountPercent)
  const billCalc = calculateBillTotals(mockOrdersForTable, 5, 10);
  assert.equal(billCalc.subtotal, 800);
  assert.equal(billCalc.discountAmount, 80);
  assert.equal(billCalc.taxAmount, 36);
  assert.equal(billCalc.totalAmount, 756);

  // 3. Multi-Tenant Scoping Isolation
  const crossTenantOrders: Order[] = [
    ...mockOrdersForTable,
    {
      id: 'ORD-201',
      restaurantId: 'RST-1002',
      branchId: 'BR-201',
      tableId: 'TBL-99',
      tableNumber: 'T01', // Same table number, different restaurant!
      customerName: 'Guest 2',
      customerPhone: '9123456789',
      customerSessionId: 'sess-2',
      items: [],
      subtotal: 450,
      taxRatePercent: 5,
      taxAmount: 22.5,
      totalAmount: 472.5,
      status: 'Pending',
      paymentStatus: 'Paid',
      orderPaymentMethod: 'Online Payment',
      estimatedPrepMinutes: 15,
      createdAt: '2026-11-20T12:20:00Z',
      updatedAt: '2026-11-20T12:20:00Z',
    },
  ];

  const rst1Orders = scopeOrdersByRestaurant(crossTenantOrders, 'RST-1001');
  const rst2Orders = scopeOrdersByRestaurant(crossTenantOrders, 'RST-1002');
  assert.equal(rst1Orders.length, 2);
  assert.equal(rst2Orders.length, 1);
  assert.ok(rst1Orders.every((o) => o.restaurantId === 'RST-1001'));
  assert.ok(rst2Orders.every((o) => o.restaurantId === 'RST-1002'));

  // 4. Guest Cart Partition Key Format
  const makeGuestKey = (restaurantId: string, tableNumber: string, guestSessionId: string) =>
    `${restaurantId}::${tableNumber.toUpperCase()}::${guestSessionId}`;

  const cartKey1 = makeGuestKey('RST-1001', 't01', 'guest-abc');
  const cartKey2 = makeGuestKey('RST-1001', 'T01', 'guest-xyz'); // Different guest at same table
  const cartKey3 = makeGuestKey('RST-1002', 'T01', 'guest-abc'); // Same guest at different restaurant

  assert.notEqual(cartKey1, cartKey2);
  assert.notEqual(cartKey1, cartKey3);
  assert.equal(cartKey1, 'RST-1001::T01::guest-abc');
});

test('hasRequiredCustomizations and findCartItemMissingRequiredCustomizations enforce required modifier groups', () => {
  const optionalOnlyItem: MenuItem = {
    id: 'item-opt',
    restaurantId: 'RST-1001',
    name: 'Lime Soda',
    description: 'Fresh lime',
    imageUrl: '',
    price: 90,
    category: 'Beverages',
    isVeg: true,
    available: true,
    prepTimeMinutes: 5,
    customizations: [
      {
        id: 'grp-ice',
        name: 'Ice Preference',
        type: 'single',
        required: false,
        choices: [{ id: 'c-no-ice', label: 'No Ice', priceDelta: 0 }],
      },
    ],
  };

  const requiredItem: MenuItem = {
    id: 'item-biryani',
    restaurantId: 'RST-1001',
    name: 'Royal Dum Chicken Biryani',
    description: 'Aromatic basmati rice',
    imageUrl: '',
    price: 320,
    category: 'Biryani & Rice',
    isVeg: false,
    available: true,
    prepTimeMinutes: 18,
    customizations: [
      {
        id: 'grp-portion',
        name: 'Portion Size',
        type: 'single',
        required: true,
        choices: [{ id: 'c-reg', label: 'Regular', priceDelta: 0 }],
      },
    ],
  };

  assert.equal(hasRequiredCustomizations(optionalOnlyItem), false);
  assert.equal(hasRequiredCustomizations(requiredItem), true);

  const invalidCart: CartItem[] = [
    {
      cartItemId: 'ci-1',
      menuItemId: 'item-biryani',
      name: 'Royal Dum Chicken Biryani',
      imageUrl: '',
      basePrice: 320,
      isVeg: false,
      prepTimeMinutes: 18,
      quantity: 1,
      selectedCustomizations: [],
      specialInstructions: '',
    },
  ];

  const missing = findCartItemMissingRequiredCustomizations(invalidCart, [
    optionalOnlyItem,
    requiredItem,
  ]);
  assert.ok(missing);
  assert.deepEqual(missing.missingGroupNames, ['Portion Size']);

  const validCart: CartItem[] = [
    {
      ...invalidCart[0],
      selectedCustomizations: [
        {
          groupId: 'grp-portion',
          groupName: 'Portion Size',
          choiceId: 'c-reg',
          choiceLabel: 'Regular',
          priceDelta: 0,
        },
      ],
    },
  ];
  assert.equal(
    findCartItemMissingRequiredCustomizations(validCart, [optionalOnlyItem, requiredItem]),
    null
  );
  assert.equal(formatOrderDisplayId({ id: 'uuid-1234', orderNumber: 'SQ-1002' }), 'Order 1002');
  assert.equal(formatOrderDisplayId({ id: 'SQ-1001' }), 'Order 1001');
});

test('Multi-table combined billing helpers select orders across checked tables and format headings', () => {
  const unpaidOrders = [
    { id: 'ord-1', tableNumber: 'T01', subtotal: 200, taxAmount: 10, totalAmount: 210 },
    { id: 'ord-2', tableNumber: 'T02', subtotal: 300, taxAmount: 15, totalAmount: 315 },
    { id: 'ord-3', tableNumber: 'T03', subtotal: 150, taxAmount: 7.5, totalAmount: 157.5 },
  ];

  // Default individual mode selects one requested order
  const individual = selectOrdersForBilling(unpaidOrders, 'individual', ['T01', 'T02'], 'ord-2');
  assert.deepEqual(
    individual.map((o) => o.id),
    ['ord-2']
  );

  // Combined mode merges orders from all checked tables (e.g. family seated at T01 + T02)
  const combined = selectOrdersForBilling(unpaidOrders, 'combined', ['T01', 'T02'], 'ord-1');
  assert.deepEqual(
    combined.map((o) => o.id),
    ['ord-1', 'ord-2']
  );

  // No tables checked yields empty selection instead of snapping back
  const cleared = selectOrdersForBilling(unpaidOrders, 'combined', [], 'ord-1');
  assert.deepEqual(cleared, []);

  assert.equal(formatBillingTableHeading('T01'), 'Table T01');
  assert.equal(formatBillingTableHeading('T01, T02'), 'Tables T01, T02');
});

test('Customer cancellation notice displays clear default food-unavailable message and payment reassurance', () => {
  const defaultNotice = formatCustomerCancellationNotice({
    cancellationReason: undefined,
    paymentStatus: 'Pending',
    orderPaymentMethod: 'Pay at Restaurant',
  });
  assert.equal(defaultNotice.reasonText, DEFAULT_ORDER_CANCELLATION_REASON);
  assert.match(defaultNotice.reassuranceText, /No amount has been charged/i);

  const genericReplacedNotice = formatCustomerCancellationNotice({
    cancellationReason: 'Rejected by kitchen staff',
    paymentStatus: 'Paid',
    orderPaymentMethod: 'Online Payment',
  });
  assert.equal(genericReplacedNotice.reasonText, DEFAULT_ORDER_CANCELLATION_REASON);
  assert.match(genericReplacedNotice.reassuranceText, /refunded or adjusted/i);

  const customNotice = formatCustomerCancellationNotice({
    cancellationReason: 'Chicken Dum Biryani just finished — Veg Biryani is available.',
    paymentStatus: 'Refunded',
    orderPaymentMethod: 'Online Payment',
  });
  assert.equal(
    customNotice.reasonText,
    'Chicken Dum Biryani just finished — Veg Biryani is available.'
  );
  assert.match(customNotice.reassuranceText, /marked as refunded/i);
});

test('resolveScannableQrOrigin rewrites localhost to LAN IP and respects custom tunnel overrides', () => {
  assert.equal(
    resolveScannableQrOrigin('http://localhost:3000', '172.19.196.140'),
    'http://172.19.196.140:3000'
  );
  assert.equal(
    resolveScannableQrOrigin('http://127.0.0.1:3000', '192.168.1.25'),
    'http://192.168.1.25:3000'
  );
  assert.equal(
    resolveScannableQrOrigin('https://serveqr.in', '192.168.1.25'),
    'https://serveqr.in'
  );
  assert.equal(
    resolveScannableQrOrigin(
      'http://localhost:3000',
      '172.19.196.140',
      'https://my-cafe.trycloudflare.com/'
    ),
    'https://my-cafe.trycloudflare.com'
  );
});

test('getAvailableCustomerPaymentMethods enforces multi-tenant online and offline availability', () => {
  assert.deepEqual(getAvailableCustomerPaymentMethods(true, true), [
    'Online Payment',
    'Pay at Restaurant',
  ]);
  assert.deepEqual(getAvailableCustomerPaymentMethods(true, false), ['Pay at Restaurant']);
  assert.deepEqual(getAvailableCustomerPaymentMethods(false, true), ['Online Payment']);
  assert.deepEqual(getAvailableCustomerPaymentMethods(false, false), []);
});

test('P0 Cashier balance preserves discounted partial-payment remainingBalance and 0% tax without fallback recalculation', () => {
  const initialOrder: Order = {
    id: 'ord-p0-repro',
    restaurantId: 'rst-1',
    branchId: 'br-1',
    tableId: 'tbl-1',
    tableNumber: 'T01',
    customerSessionId: 'gs-1',
    items: [],
    subtotal: 1000,
    discountAmount: 0,
    taxRatePercent: 5,
    taxAmount: 50,
    totalAmount: 1050,
    status: 'Served',
    paymentStatus: 'Pending',
    paidAmount: 0,
    remainingBalance: 1050,
    estimatedPrepMinutes: 15,
    createdAt: '2026-12-04T10:00:00Z',
    updatedAt: '2026-12-04T10:00:00Z',
  };

  // Step 2-3: Apply 10% discount -> ₹945 total (₹100 discount, ₹45 tax)
  const discountedPreview = calculateAuthoritativeBillTotals([initialOrder], 10, {
    preservePersistedOrders: true,
    fallbackTaxRatePercent: 5,
  });
  assert.equal(discountedPreview.subtotal, 1000);
  assert.equal(discountedPreview.discountAmount, 100);
  assert.equal(discountedPreview.taxAmount, 45);
  assert.equal(discountedPreview.totalAmount, 945);
  assert.equal(discountedPreview.remainingPayable, 945);
  assert.equal(discountedPreview.discountLocked, false);

  // Step 4-8: After collecting ₹500 partial, reopen order (even if restaurant tax setting later changes to 18%)
  const reopenedPartialOrder: Order = {
    ...initialOrder,
    discountAmount: 100,
    taxAmount: 45,
    totalAmount: 945,
    paidAmount: 500,
    remainingBalance: 445,
    paymentStatus: 'Partially Paid',
  };
  const reopenedPreview = calculateAuthoritativeBillTotals([reopenedPartialOrder], 25, {
    preservePersistedOrders: true,
    fallbackTaxRatePercent: 18,
  });
  assert.equal(reopenedPreview.discountLocked, true);
  assert.equal(reopenedPreview.effectiveDiscountToApply, 0);
  assert.equal(reopenedPreview.discountAmount, 100);
  assert.equal(reopenedPreview.taxAmount, 45);
  assert.equal(reopenedPreview.totalAmount, 945);
  assert.equal(reopenedPreview.alreadyPaidTotal, 500);
  assert.equal(reopenedPreview.remainingPayable, 445);

  // 0% tax restaurant order retains 0% tax even when discounted or when fallback is non-zero
  const zeroTaxOrder: Order = {
    ...initialOrder,
    id: 'ord-zero-tax',
    subtotal: 800,
    taxRatePercent: 0,
    taxAmount: 0,
    totalAmount: 800,
    remainingBalance: 800,
  };
  const zeroTaxBill = calculateAuthoritativeBillTotals([zeroTaxOrder], 0, {
    preservePersistedOrders: true,
    fallbackTaxRatePercent: 0,
  });
  assert.equal(zeroTaxBill.taxAmount, 0);
  assert.equal(zeroTaxBill.totalAmount, 800);
  assert.equal(zeroTaxBill.remainingPayable, 800);

  const zeroTaxDiscounted = calculateAuthoritativeBillTotals([zeroTaxOrder], 10, {
    preservePersistedOrders: true,
    fallbackTaxRatePercent: 0,
  });
  assert.equal(zeroTaxDiscounted.discountAmount, 80);
  assert.equal(zeroTaxDiscounted.taxAmount, 0);
  assert.equal(zeroTaxDiscounted.totalAmount, 720);
});

test('Restaurant ID contract: UUID scoping, publicId display, duplicate prevention, and cross-tenant isolation', () => {
  const seed = createInitialSeedState();
  const restAUuid = '11111111-1111-4111-8111-111111111111';
  const restBUuid = '22222222-2222-4222-8222-222222222222';

  const restA: Restaurant = {
    ...seed.restaurants[0],
    id: restAUuid,
    publicId: 'SR001',
    slug: 'abc-restaurant',
    name: 'ABC Restaurant',
  };
  const restB: Restaurant = {
    ...seed.restaurants[1],
    id: restBUuid,
    publicId: 'SR002',
    slug: 'spice-courtyard',
    name: 'Spice Courtyard',
  };

  assert.equal(getRestaurantDisplayId(restA), 'SR001');
  assert.equal(getRestaurantDisplayId({ id: restAUuid }), restAUuid);

  const deduped = deduplicateRestaurants([restA, { ...restA, name: 'Duplicate SR001' }, restB]);
  assert.equal(deduped.length, 2);
  assert.equal(deduped[0].name, 'ABC Restaurant');

  assert.equal(resolveAuthenticatedRestaurantWorkspace([restB], restAUuid, true), null);
  assert.equal(resolveAuthenticatedRestaurantWorkspace([restA, restB], null, true), null);
  assert.equal(resolveAuthenticatedRestaurantWorkspace([restA, restB], restBUuid, true)?.id, restBUuid);
  assert.equal(resolveAuthenticatedRestaurantWorkspace([restA], 'SR001', false)?.id, restAUuid);
  assert.equal(resolveAuthenticatedRestaurantWorkspace([restA], 'SR001', true), null);

  const stripped = stripMockSeedWorkspaceData({
    ...seed,
    restaurants: [restA, ...seed.restaurants],
  });
  assert.equal(stripped.restaurants.length, 1);
  assert.equal(stripped.restaurants[0].id, restAUuid);
  assert.equal(stripped.orders.length, 0);
  assert.equal(stripped.activities.length, 0);

  const orderA: Order = {
    ...seed.orders[0],
    id: 'ord-a-1',
    restaurantId: restAUuid,
    tableId: 'tbl-a-1',
  };
  const orderB: Order = {
    ...seed.orders[0],
    id: 'ord-b-1',
    restaurantId: restBUuid,
    tableId: 'tbl-b-1',
  };
  const tableA: DiningTable = {
    ...seed.tables[0],
    id: 'tbl-a-1',
    restaurantId: restAUuid,
  };
  const tableB: DiningTable = {
    ...seed.tables[0],
    id: 'tbl-b-1',
    restaurantId: restBUuid,
  };
  const itemA: MenuItem = {
    ...seed.menuItems[0],
    id: 'item-a-1',
    restaurantId: restAUuid,
  };
  const itemB: MenuItem = {
    ...seed.menuItems[0],
    id: 'item-b-1',
    restaurantId: restBUuid,
  };
  const billA: Bill = {
    ...seed.bills[0],
    id: 'bill-a-1',
    restaurantId: restAUuid,
  };
  const billB: Bill = {
    ...seed.bills[0],
    id: 'bill-b-1',
    restaurantId: restBUuid,
  };

  const dirtyPrev: ServeQRState = {
    ...seed,
    restaurants: [{ ...restA, id: 'SR001' }, restB, ...seed.restaurants],
    bills: [billA, billB],
    orders: [orderB],
    tables: [tableB],
    menuItems: [itemB],
  };

  const synced = syncAuthenticatedRestaurantWorkspaceState(dirtyPrev, {
    restaurant: restA,
    categories: ['Starters'],
    menuItems: [itemA, itemB],
    tables: [tableA, tableB],
    orders: [orderA, orderB],
  });

  assert.deepEqual(
    synced.restaurants.map((r) => r.id),
    [restAUuid]
  );
  assert.equal(synced.restaurants[0].publicId, 'SR001');
  assert.deepEqual(scopeOrdersByRestaurant(synced.orders, synced.restaurants[0].id).map((o) => o.id), ['ord-a-1']);
  assert.deepEqual(scopeTablesByRestaurant(synced.tables, synced.restaurants[0].id).map((t) => t.id), ['tbl-a-1']);
  assert.deepEqual(scopeMenuItemsByRestaurant(synced.menuItems, synced.restaurants[0].id).map((m) => m.id), ['item-a-1']);
  assert.deepEqual(scopeBillsByRestaurant(synced.bills, synced.restaurants[0].id).map((b) => b.id), ['bill-a-1']);
  assert.deepEqual(Object.keys(synced.categoriesByRestaurant), [restAUuid]);
});



