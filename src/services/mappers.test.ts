import assert from 'node:assert/strict';
import test from 'node:test';
import {
  mapBackendAuditLogsToUiActivities,
  mapBackendMenuToUi,
  mapBackendOrderStatusToUi,
  mapBackendOrderToUi,
  mapBackendPaymentMethodToUi,
  mapBackendPaymentsToUiStatus,
  mapBackendPlansToUi,
  mapBackendRestaurantToUi,
  mapBackendSubscriptionStatusToUi,
  mapBackendTableToUi,
  mapUiOrderStatusToBackend,
  mapUiSubscriptionStatusToBackend,
} from './mappers.ts';

test('order status and payment status mappers round-trip accurately', () => {
  assert.equal(mapBackendOrderStatusToUi('PENDING'), 'Pending');
  assert.equal(mapBackendOrderStatusToUi('ACCEPTED'), 'Accepted');
  assert.equal(mapBackendOrderStatusToUi('PREPARING'), 'Preparing');
  assert.equal(mapBackendOrderStatusToUi('READY'), 'Ready');
  assert.equal(mapBackendOrderStatusToUi('SERVED'), 'Served');
  assert.equal(mapBackendOrderStatusToUi('REJECTED'), 'Cancelled');
  assert.equal(mapBackendOrderStatusToUi('CANCELLED'), 'Cancelled');

  assert.equal(mapUiOrderStatusToBackend('Pending'), 'PENDING');
  assert.equal(mapUiOrderStatusToBackend('Preparing'), 'PREPARING');
  assert.equal(mapUiOrderStatusToBackend('Completed'), 'SERVED');

  assert.equal(mapBackendPaymentsToUiStatus([{ status: 'SUCCEEDED' }]), 'Paid');
  assert.equal(mapBackendPaymentsToUiStatus([{ status: 'REFUNDED' }]), 'Refunded');
  assert.equal(mapBackendPaymentsToUiStatus([{ status: 'PENDING' }]), 'Pending');
  assert.equal(mapBackendPaymentMethodToUi([{ method: 'PAY_AT_RESTAURANT' }]), 'Pay at Restaurant');
  assert.equal(mapBackendPaymentMethodToUi([{ method: 'ONLINE' }]), 'Online Payment');

  assert.equal(mapBackendSubscriptionStatusToUi('ACTIVE'), 'ACTIVE');
  assert.equal(mapBackendSubscriptionStatusToUi('PAST_DUE'), 'EXPIRING SOON');
  assert.equal(mapBackendSubscriptionStatusToUi('EXPIRED'), 'INACTIVE');
});

test('mapBackendOrderToUi maps decimal strings, modifiers, and customer details into UI Order', () => {
  const uiOrder = mapBackendOrderToUi({
    id: 'ord-1',
    restaurantId: 'rst-1',
    orderNumber: 'SQ-1002',
    branchId: 'br-1',
    diningTableId: 'tbl-1',
    guestSessionId: 'gs-1',
    customerName: 'Aarav',
    customerPhone: '9845022190',
    status: 'PREPARING',
    subtotal: '640.00',
    taxTotal: '32.00',
    grandTotal: '672.00',
    estimatedPrepMinutes: 20,
    table: { id: 'tbl-1', tableCode: 'T01' },
    items: [
      {
        id: 'oi-1',
        menuItemId: 'mi-1',
        name: 'Royal Biryani',
        quantity: 2,
        unitPrice: '320.00',
        modifiers: [{ id: 'm-1', modifierName: 'Spice', optionName: 'Medium', priceDelta: '0.00' }],
      },
    ],
    payments: [{ method: 'ONLINE', status: 'SUCCEEDED' }],
    createdAt: '2026-11-26T12:00:00.000Z',
    updatedAt: '2026-11-26T12:05:00.000Z',
  });

  assert.equal(uiOrder.id, 'ord-1');
  assert.equal(uiOrder.orderNumber, 'SQ-1002');
  assert.equal(uiOrder.tableNumber, 'T01');
  assert.equal(uiOrder.status, 'Preparing');
  assert.equal(uiOrder.paymentStatus, 'Paid');
  assert.equal(uiOrder.subtotal, 640);
  assert.equal(uiOrder.taxAmount, 32);
  assert.equal(uiOrder.totalAmount, 672);
  assert.equal(uiOrder.taxRatePercent, 5);
  assert.equal(uiOrder.items[0].selectedCustomizations[0].choiceLabel, 'Medium');

  const cancelledOrder = mapBackendOrderToUi({
    id: 'ord-2',
    orderNumber: 'SQ-1003',
    status: 'REJECTED',
    subtotal: '200.00',
    taxTotal: '30.00',
    grandTotal: '230.00',
    statusHistory: [
      { toStatus: 'PENDING', reason: 'Order placed by guest via QR menu' },
      {
        toStatus: 'REJECTED',
        reason: "We're sorry — Chicken Biryani has finished for today.",
      },
    ],
  });
  assert.equal(cancelledOrder.status, 'Cancelled');
  assert.equal(
    cancelledOrder.cancellationReason,
    "We're sorry — Chicken Biryani has finished for today."
  );
});

test('mapBackendMenuToUi, mapBackendTableToUi, and mapBackendRestaurantToUi transform catalogs cleanly', () => {
  const { categories, menuItems } = mapBackendMenuToUi('rst-1', {
    categories: [
      {
        id: 'cat-1',
        name: 'Biryani & Rice',
        items: [
          {
            id: 'item-1',
            name: 'Dum Biryani',
            description: 'Spiced rice',
            price: '320.00',
            isVeg: false,
            availabilityStatus: 'AVAILABLE',
            modifierGroups: [
              {
                modifierGroup: {
                  id: 'grp-1',
                  name: 'Portion',
                  maxSelect: 1,
                  isRequired: true,
                  options: [{ id: 'opt-1', name: 'Regular', priceDelta: '0.00' }],
                },
              },
              {
                modifierGroup: {
                  id: 'grp-2',
                  name: 'Spice Level',
                  minSelect: 1,
                  maxSelect: 1,
                  isRequired: false,
                  options: [{ id: 'opt-2', name: 'Medium', priceDelta: '0.00' }],
                },
              },
            ],
          },
        ],
      },
    ],
  });

  assert.deepEqual(categories, ['Biryani & Rice']);
  assert.equal(menuItems[0].price, 320);
  assert.equal(menuItems[0].available, true);
  assert.equal(menuItems[0].customizations[0].required, true);
  assert.equal(menuItems[0].customizations[0].choices[0].label, 'Regular');
  assert.equal(menuItems[0].customizations[1].required, true);

  const table = mapBackendTableToUi('rst-1', {
    id: 'tbl-1',
    branchId: 'br-1',
    tableCode: 'T02',
    displayName: 'Patio',
    capacity: 6,
    status: 'ACTIVE',
  });
  assert.equal(table.tableNumber, 'T02');
  assert.equal(table.status, 'Available');

  const rest = mapBackendRestaurantToUi({
    id: 'rst-1',
    slug: 'abc-restaurant',
    name: 'ABC Restaurant',
    status: 'ACTIVE',
    payAtRestaurantEnabled: true,
    otpVerificationEnabled: true,
    branches: [{ id: 'br-1', name: 'Main Branch', city: 'Bengaluru' }],
    taxRules: [
      { rate: '2.50', calculationType: 'PERCENTAGE', isActive: true },
      { rate: '2.50', calculationType: 'PERCENTAGE', isActive: true },
    ],
  });
  assert.equal(rest.settings.payAtRestaurantEnabled, true);
  assert.equal(rest.settings.customerSettings.otpVerificationEnabled, true);
  assert.equal(rest.settings.taxRatePercent, 5);
  assert.equal(rest.branches[0].isMain, true);

  const updatedRest = mapBackendRestaurantToUi(
    {
      id: 'rst-1',
      slug: 'abc-restaurant',
      name: 'ABC Restaurant',
      status: 'ACTIVE',
      payAtRestaurantEnabled: false,
      otpVerificationEnabled: false,
      branches: [{ id: 'br-1', name: 'Main Branch', city: 'Bengaluru' }],
    },
    rest
  );
  assert.equal(updatedRest.settings.customerSettings.otpVerificationEnabled, false);
});

test('mapUiSubscriptionStatusToBackend, mapBackendPlansToUi, and mapBackendAuditLogsToUiActivities sync Super Admin state', () => {
  assert.equal(mapUiSubscriptionStatusToBackend('ACTIVE'), 'ACTIVE');
  assert.equal(mapUiSubscriptionStatusToBackend('EXPIRING SOON'), 'PAST_DUE');
  assert.equal(mapUiSubscriptionStatusToBackend('SUSPENDED'), 'CANCELLED');
  assert.equal(mapUiSubscriptionStatusToBackend('INACTIVE'), 'EXPIRED');

  const baseCatalog = [
    {
      name: 'Basic' as const,
      audience: 'Single outlets',
      monthlyPriceInr: 1999,
      annualPriceInr: 19990,
      maxBranches: 1,
      maxTables: 10,
      features: ['Core QR menu'],
    },
    {
      name: 'Professional' as const,
      audience: 'Growing teams',
      monthlyPriceInr: 4499,
      annualPriceInr: 44990,
      maxBranches: 3,
      maxTables: 30,
      features: ['KDS'],
    },
  ];

  const mappedPlans = mapBackendPlansToUi(
    [
      {
        id: 'plan-basic-uuid',
        code: 'BASIC',
        price: '2499.00',
        billingPeriod: 'MONTHLY',
        featureConfig: { maxTables: 15, maxBranches: 2 },
      },
    ],
    baseCatalog
  );

  assert.equal(mappedPlans.planIdByCode.BASIC, 'plan-basic-uuid');
  assert.equal(mappedPlans.planCatalog[0].monthlyPriceInr, 2499);
  assert.equal(mappedPlans.planCatalog[0].annualPriceInr, 24990);
  assert.equal(mappedPlans.planCatalog[0].maxTables, 15);
  assert.equal(mappedPlans.planCatalog[0].maxBranches, 2);

  const activities = mapBackendAuditLogsToUiActivities([
    {
      id: 'log-1',
      action: 'RESTAURANT_CREATED',
      entityType: 'Restaurant',
      createdAt: '2026-11-27T01:00:00.000Z',
      restaurant: { name: 'ABC Restaurant' },
      metadata: { planCode: 'PROFESSIONAL', city: 'Bengaluru' },
    },
  ]);

  assert.equal(activities.length, 1);
  assert.equal(activities[0].restaurantName, 'ABC Restaurant');
  assert.equal(activities[0].action, 'RESTAURANT CREATED');
  assert.match(activities[0].detail, /planCode: PROFESSIONAL/);
});

test('mappers map AWAITING_PAYMENT orders and restaurant paymentConfig summary safely', () => {
  assert.equal(mapBackendOrderStatusToUi('AWAITING_PAYMENT'), 'Awaiting Payment');
  assert.equal(mapUiOrderStatusToBackend('Awaiting Payment'), 'AWAITING_PAYMENT');

  const mappedRest = mapBackendRestaurantToUi({
    id: 'rst-pay-1',
    slug: 'spice-hub',
    name: 'Spice Hub',
    status: 'ACTIVE',
    payAtRestaurantEnabled: true,
    paymentConfig: {
      provider: 'RAZORPAY',
      linkedAccountId: 'acc_route_123456',
      onboardingStatus: 'ACTIVE',
      onlinePaymentEnabled: true,
      platformSuspended: false,
      isOnlineCheckoutReady: true,
    },
  });

  assert.equal(mappedRest.paymentConfig?.linkedAccountId, 'acc_route_123456');
  assert.equal(mappedRest.paymentConfig?.onboardingStatus, 'ACTIVE');
  assert.equal(mappedRest.paymentConfig?.isOnlineCheckoutReady, true);
});

test('mapBackendTableToUi preserves AVAILABLE, OCCUPIED, and RESERVED occupancy states (F-08)', () => {
  const base = {
    id: 'tbl-occ-1',
    branchId: 'br-1',
    tableCode: 'T05',
    displayName: 'Window Booth',
    capacity: 4,
    status: 'ACTIVE',
  };

  assert.equal(mapBackendTableToUi('rst-1', { ...base, occupancyStatus: 'AVAILABLE' }).status, 'Available');
  assert.equal(mapBackendTableToUi('rst-1', { ...base, occupancyStatus: 'OCCUPIED' }).status, 'Occupied');
  assert.equal(mapBackendTableToUi('rst-1', { ...base, occupancyStatus: 'RESERVED' }).status, 'Reserved');
  assert.equal(mapBackendTableToUi('rst-1', { ...base, status: 'INACTIVE', occupancyStatus: 'AVAILABLE' }).status, 'Reserved');
});

test('mapBackendPaymentsToUiStatus distinguishes Partially Paid from Paid across split settlements (F-04)', () => {
  const partialOrder = mapBackendOrderToUi({
    id: 'ord-split-1',
    subtotal: '1000.00',
    taxTotal: '0.00',
    grandTotal: '1000.00',
    status: 'SERVED',
    payments: [
      { id: 'p1', method: 'PAY_AT_RESTAURANT', status: 'SUCCEEDED', amount: '400.00' },
    ],
  });
  assert.equal(partialOrder.paymentStatus, 'Partially Paid');

  const fullSplitOrder = mapBackendOrderToUi({
    id: 'ord-split-2',
    subtotal: '1000.00',
    taxTotal: '0.00',
    grandTotal: '1000.00',
    status: 'SERVED',
    payments: [
      { id: 'p1', method: 'ONLINE', status: 'SUCCEEDED', amount: '400.00' },
      { id: 'p2', method: 'PAY_AT_RESTAURANT', status: 'SUCCEEDED', amount: '300.00' },
      { id: 'p3', method: 'PAY_AT_RESTAURANT', status: 'SUCCEEDED', amount: '300.00' },
    ],
  });
  assert.equal(fullSplitOrder.paymentStatus, 'Paid');
  assert.equal(fullSplitOrder.paidAmount, 1000);
  assert.equal(fullSplitOrder.remainingBalance, 0);

  const partialRefundOrder = mapBackendOrderToUi({
    id: 'ord-refund-partial',
    subtotal: '1000.00',
    taxTotal: '0.00',
    grandTotal: '1000.00',
    status: 'SERVED',
    payments: [
      {
        id: 'p1',
        method: 'ONLINE',
        status: 'SUCCEEDED',
        amount: '1000.00',
        refundedAmount: '300.00',
      },
    ],
  });
  assert.equal(partialRefundOrder.paymentStatus, 'Partially Paid');
  assert.equal(partialRefundOrder.paidAmount, 700);
  assert.equal(partialRefundOrder.remainingBalance, 300);
  assert.equal(partialRefundOrder.refundedAmount, 300);

  const excessReconcileOrder = mapBackendOrderToUi({
    id: 'ord-excess-1',
    subtotal: '1000.00',
    taxTotal: '0.00',
    grandTotal: '1000.00',
    status: 'CANCELLED',
    payments: [
      {
        id: 'p1',
        method: 'ONLINE',
        status: 'SUCCEEDED',
        amount: '1000.00',
        isReconciliationExcess: true,
      },
    ],
  });
  assert.equal(excessReconcileOrder.paymentStatus, 'Pending');
  assert.equal(excessReconcileOrder.paidAmount, 0);
  assert.equal(excessReconcileOrder.remainingBalance, 1000);
  assert.equal(excessReconcileOrder.hasReconciliationExcess, true);
  assert.equal(excessReconcileOrder.excessAmount, 1000);
});

test('mappers preserve discountAmount and 0% tax rates without artificial 5% fallback', () => {
  const discountedPartial = mapBackendOrderToUi({
    id: 'ord-disc-part',
    subtotal: '1000.00',
    discountTotal: '100.00',
    taxTotal: '45.00',
    grandTotal: '945.00',
    paidAmount: '500.00',
    remainingBalance: '445.00',
    paymentStatus: 'PARTIALLY_PAID',
    status: 'SERVED',
  });
  assert.equal(discountedPartial.subtotal, 1000);
  assert.equal(discountedPartial.discountAmount, 100);
  assert.equal(discountedPartial.taxAmount, 45);
  assert.equal(discountedPartial.totalAmount, 945);
  assert.equal(discountedPartial.paidAmount, 500);
  assert.equal(discountedPartial.remainingBalance, 445);
  assert.equal(discountedPartial.taxRatePercent, 5);
  assert.equal(discountedPartial.paymentStatus, 'Partially Paid');

  const zeroTaxOrder = mapBackendOrderToUi({
    id: 'ord-zero-tax',
    subtotal: '500.00',
    discountTotal: '0.00',
    taxTotal: '0.00',
    grandTotal: '500.00',
    status: 'SERVED',
  });
  assert.equal(zeroTaxOrder.taxRatePercent, 0);
  assert.equal(zeroTaxOrder.taxAmount, 0);
  assert.equal(zeroTaxOrder.totalAmount, 500);

  const zeroTaxRestaurant = mapBackendRestaurantToUi({
    id: 'rst-zero-tax',
    slug: 'zero-tax-cafe',
    name: 'Zero Tax Cafe',
    status: 'ACTIVE',
    taxRules: [],
  });
  assert.equal(zeroTaxRestaurant.settings.taxRatePercent, 0);

  const inactiveRuleRestaurant = mapBackendRestaurantToUi({
    id: 'rst-inactive-tax',
    slug: 'inactive-tax-cafe',
    name: 'Inactive Tax Cafe',
    status: 'ACTIVE',
    taxRules: [{ rate: '18.00', calculationType: 'PERCENTAGE', isActive: false }],
  });
  assert.equal(inactiveRuleRestaurant.settings.taxRatePercent, 0);
});

test('mapBackendRestaurantToUi and mapBackendPlansToUi round-trip custom pricing, accountStatus, invite metadata, and analytics', () => {
  const mappedPlans = mapBackendPlansToUi(
    [
      {
        id: 'plan-pro-uuid',
        code: 'PROFESSIONAL',
        price: '4999.00',
        annualPrice: '45990.00',
        billingPeriod: 'MONTHLY',
        featureConfig: { maxBranches: 5, maxTables: 50 },
      },
    ],
    [
      {
        name: 'Professional',
        audience: 'Restaurants',
        monthlyPriceInr: 4499,
        annualPriceInr: 44990,
        maxBranches: 3,
        maxTables: 30,
        features: ['KDS'],
      },
    ]
  );

  assert.equal(mappedPlans.planCatalog[0].monthlyPriceInr, 4999);
  assert.equal(mappedPlans.planCatalog[0].annualPriceInr, 45990);

  const rest = mapBackendRestaurantToUi({
    id: 'rst-prod-1',
    slug: 'prod-bistro',
    name: 'Prod Bistro',
    status: 'INACTIVE',
    accountStatus: 'SETUP_PENDING',
    businessType: 'Casual Dining',
    contactEmail: 'desk@prodbistro.in',
    contactPhone: '+91 80000 11111',
    ownerPhone: '+91 90000 22222',
    currencyCode: 'USD',
    currencySymbol: '$',
    inviteToken: 'INV-ABC123',
    inviteSetupCompleted: false,
    mustChangePassword: true,
    analytics: {
      tableCount: 12,
      orderCount: 42,
      orderRevenue: 19500,
    },
    branches: [{ id: 'br-1', name: 'Main Branch', city: 'Bengaluru', state: 'KA', pincode: '560001' }],
    subscriptions: [
      {
        id: 'sub-2',
        status: 'ACTIVE',
        billingCycle: 'ANNUAL',
        customMonthlyPrice: '3999.00',
        customAnnualPrice: '38990.00',
        paymentStatus: 'PENDING',
        providerReference: 'Launch discount',
        startsAt: '2026-12-01T00:00:00.000Z',
        endsAt: '2027-12-01T00:00:00.000Z',
        createdAt: '2026-12-01T00:00:00.000Z',
        plan: { name: 'Professional', price: '4499.00', annualPrice: '44990.00' },
      },
    ],
  });

  assert.equal(rest.status, 'Setup Pending');
  assert.equal(rest.businessType, 'Casual Dining');
  assert.equal(rest.ownerPhone, '+91 90000 22222');
  assert.equal(rest.inviteToken, 'INV-ABC123');
  assert.equal(rest.inviteSetupCompleted, false);
  assert.equal(rest.mustChangePassword, true);
  assert.equal(rest.billingCycle, 'Annual');
  assert.equal(rest.customMonthlyPriceInr, 3999);
  assert.equal(rest.customAnnualPriceInr, 38990);
  assert.equal(rest.hasCustomPricing, true);
  assert.equal(rest.subscriptionPaymentStatus, 'Pending');
  assert.equal(rest.subscriptionBillingHistory.length, 1);
  assert.equal(rest.subscriptionBillingHistory[0].amountInr, 38990);
  assert.equal(rest.analytics?.tableCount, 12);
  assert.equal(rest.analytics?.orderCount, 42);
  assert.equal(rest.settings.currencyCode, 'USD');
  assert.equal(rest.settings.currencySymbol, '$');
});

test('mapBackendRestaurantToUi preserves canonical UUID id, stores publicId separately, clears removed logoUrl, and uses invoiceRef', () => {
  const canonicalUuid = '11111111-1111-4111-8111-111111111117';
  const initial = mapBackendRestaurantToUi({
    id: canonicalUuid,
    publicId: 'SR007',
    slug: 'lotus-kitchen',
    name: 'Lotus Kitchen',
    logoUrl: 'https://res.cloudinary.com/serveqr/image/upload/v1/lotus.png',
    status: 'ACTIVE',
    branches: [{ id: '22222222-2222-4222-8222-222222222217', name: 'Main Branch', city: 'Pune' }],
    subscriptions: [
      {
        id: 'INV-SR007-1',
        invoiceRef: 'INV-SR007-1',
        status: 'ACTIVE',
        billingCycle: 'MONTHLY',
        paymentStatus: 'PAID',
        plan: { id: 'PROFESSIONAL', code: 'PROFESSIONAL', name: 'Professional', price: '4499.00' },
      },
    ],
  });

  assert.equal(initial.id, canonicalUuid);
  assert.equal(initial.publicId, 'SR007');
  assert.equal(initial.branches[0].restaurantId, canonicalUuid);
  assert.equal(initial.logoImageUrl, 'https://res.cloudinary.com/serveqr/image/upload/v1/lotus.png');
  assert.equal(initial.subscriptionBillingHistory[0].id, 'INV-SR007-1');

  const clearedLogo = mapBackendRestaurantToUi(
    {
      id: canonicalUuid,
      publicId: 'SR007',
      slug: 'lotus-kitchen',
      name: 'Lotus Kitchen',
      logoUrl: null,
      status: 'ACTIVE',
    },
    initial
  );

  assert.equal(clearedLogo.id, canonicalUuid);
  assert.equal(clearedLogo.publicId, 'SR007');
  assert.equal(clearedLogo.logoImageUrl, undefined);

  const superAdminDto = mapBackendRestaurantToUi({
    id: 'SR007',
    publicId: 'SR007',
    slug: 'lotus-kitchen',
    name: 'Lotus Kitchen',
    status: 'ACTIVE',
    branches: [{ id: 'SR007-B1', name: 'Main Branch', city: 'Pune' }],
  });
  assert.equal(superAdminDto.id, 'SR007');
  assert.equal(superAdminDto.publicId, 'SR007');
  assert.equal(superAdminDto.branches[0].restaurantId, 'SR007');
});
