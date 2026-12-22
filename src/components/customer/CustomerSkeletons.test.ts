import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Order, Restaurant } from '../../domain/types';
import {
  CartSkeleton,
  CustomerPageSkeleton,
  MenuCategorySkeleton,
  MenuItemSkeleton,
  OrderConfirmationSkeleton,
  OrderProgressSkeleton,
  OrderSummarySkeleton,
  OrderTrackingSkeleton,
  RestaurantHeaderSkeleton,
} from './CustomerSkeletons';
import { CustomerOrderTrackingView } from './CustomerOrderTrackingView';

const mockRestaurant: Restaurant = {
  id: 'rst-1',
  slug: 'royal-spice',
  name: 'Royal Spice Kitchen',
  logoText: 'RS',
  logoColor: '#087F5B',
  businessType: 'Restaurant',
  email: 'hello@royalspice.test',
  phone: '9876543210',
  address: '12 MG Road',
  city: 'Bengaluru',
  state: 'KA',
  country: 'India',
  postalCode: '560001',
  ownerName: 'Owner',
  ownerEmail: 'owner@royalspice.test',
  ownerPhone: '9876543210',
  subscriptionPlan: 'Professional',
  billingCycle: 'Monthly',
  subscriptionStartDate: '2026-01-01',
  subscriptionExpiryDate: '2026-12-31',
  subscriptionStatus: 'ACTIVE',
  subscriptionPaymentStatus: 'Paid',
  monthlyPriceInr: 4499,
  customMonthlyPriceInr: 4499,
  customAnnualPriceInr: 44990,
  subscriptionBillingHistory: [],
  status: 'Active',
  registeredAt: '2026-01-01',
  inviteToken: 'INV-1',
  inviteSetupCompleted: true,
  branches: [{ id: 'br-1', restaurantId: 'rst-1', name: 'Main Branch', address: '12 MG Road', city: 'Bengaluru', phone: '9876543210', isMain: true }],
  settings: {
    operatingHours: '10 AM - 11 PM',
    taxRatePercent: 5,
    taxLabel: 'GST',
    currencySymbol: '₹',
    currencyCode: 'INR',
    autoAcceptOrders: false,
    estimatedPrepBufferMin: 5,
    welcomeMessage: 'Welcome',
    payAtRestaurantEnabled: true,
    customerSettings: {
      guestOrderingEnabled: true,
      customerNameRequirement: 'Mandatory',
      mobileNumberRequirement: 'Mandatory',
      otpVerificationEnabled: false,
      waiterApprovalRequired: false,
    },
  },
};

const basePwa = {
  showSubtleHint: false,
  isInstallPromptPending: false,
  hintDismissed: true,
  installStatus: 'unsupported' as const,
  isIosSafari: false,
  installGuide: { title: 'Install', instructions: 'Add to Home Screen' },
  installError: null,
  triggerInstall: async () => {},
  dismissOneTimeHint: () => {},
  showIosGuide: false,
  setShowIosGuide: () => {},
  showUnsupportedInfo: false,
  setShowUnsupportedInfo: () => {},
  clearInstallError: () => {},
};

test('Customer skeleton components render independently with aria-busy and scoped customer-skeleton-shimmer class', () => {
  const pageMenuHtml = renderToStaticMarkup(
    React.createElement(CustomerPageSkeleton, { variant: 'menu', tableLabel: 'T02' })
  );
  assert.match(pageMenuHtml, /aria-busy="true"/);
  assert.match(pageMenuHtml, /customer-skeleton-shimmer/);
  assert.match(pageMenuHtml, /Loading Table T02/);

  const pageCartHtml = renderToStaticMarkup(
    React.createElement(CustomerPageSkeleton, { variant: 'cart' })
  );
  assert.match(pageCartHtml, /Loading cart/);

  const trackingSkelHtml = renderToStaticMarkup(React.createElement(OrderTrackingSkeleton));
  assert.match(trackingSkelHtml, /Loading your order tracking details/);
  assert.match(trackingSkelHtml, /customer-skeleton-shimmer/);

  // Verify individual exported composable pieces render cleanly
  for (const el of [
    React.createElement(RestaurantHeaderSkeleton),
    React.createElement(MenuCategorySkeleton),
    React.createElement(MenuItemSkeleton, { count: 2 }),
    React.createElement(CartSkeleton),
    React.createElement(OrderConfirmationSkeleton),
    React.createElement(OrderProgressSkeleton),
    React.createElement(OrderSummarySkeleton),
  ]) {
    const html = renderToStaticMarkup(el);
    assert.match(html, /customer-skeleton-shimmer/);
  }
});

test('CustomerOrderTrackingView displays skeleton only on initial load and never flashes skeleton when orders are present', () => {
  // 1. Initial load -> skeleton shown
  const loadingHtml = renderToStaticMarkup(
    React.createElement(CustomerOrderTrackingView, {
      restaurant: mockRestaurant,
      tableNumber: 'T01',
      currencySymbol: '₹',
      orders: [],
      selectedOrderId: null,
      onSelectOrder: () => {},
      confirmedOrder: null,
      ordersLoading: true,
      ordersError: null,
      socketConnected: true,
      backendMode: true,
      soundMuted: false,
      onToggleSoundMuted: () => {},
      retryingOrderId: null,
      retryPaymentError: null,
      onRetryOnlinePayment: () => {},
      onBrowseMenu: () => {},
      pwa: basePwa,
    })
  );
  assert.match(loadingHtml, /aria-busy="true"/);
  assert.match(loadingHtml, /customer-skeleton-shimmer/);

  // 2. API Error -> shows retry state without fake orders
  const errorHtml = renderToStaticMarkup(
    React.createElement(CustomerOrderTrackingView, {
      restaurant: mockRestaurant,
      tableNumber: 'T01',
      currencySymbol: '₹',
      orders: [],
      selectedOrderId: null,
      onSelectOrder: () => {},
      confirmedOrder: null,
      ordersLoading: false,
      ordersError: 'Network unavailable',
      onRetryLoadOrders: () => {},
      socketConnected: false,
      backendMode: true,
      soundMuted: false,
      onToggleSoundMuted: () => {},
      retryingOrderId: null,
      retryPaymentError: null,
      onRetryOnlinePayment: () => {},
      onBrowseMenu: () => {},
      pwa: basePwa,
    })
  );
  assert.match(errorHtml, /Could not load your orders/);
  assert.match(errorHtml, /Retry/);

  // 3. Multiple orders + background refresh (`ordersLoading: true`) -> NO skeleton flash, keeps selected order visible
  const activeOrder: Order = {
    id: 'ord-1',
    orderNumber: 'Order 201',
    restaurantId: 'rst-1',
    branchId: 'br-1',
    tableId: 'tbl-1',
    tableNumber: 'T01',
    customerSessionId: 'gs-1',
    items: [
      {
        id: 'oi-1',
        menuItemId: 'mi-1',
        name: 'Paneer Tikka',
        basePrice: 280,
        unitPrice: 280,
        quantity: 1,
        isVeg: true,
        selectedCustomizations: [],
        specialInstructions: '',
      },
    ],
    subtotal: 280,
    taxRatePercent: 5,
    taxAmount: 14,
    totalAmount: 294,
    status: 'Preparing',
    backendStatus: 'PREPARING',
    paymentStatus: 'Paid',
    orderPaymentMethod: 'Online Payment',
    estimatedPrepMinutes: 15,
    createdAt: '2026-12-08T10:00:00.000Z',
    updatedAt: '2026-12-08T10:05:00.000Z',
  };
  const cancelledOrder: Order = {
    ...activeOrder,
    id: 'ord-2',
    orderNumber: 'Order 202',
    status: 'Cancelled',
    backendStatus: 'CANCELLED',
    cancellationReason: 'Sold out',
  };

  const liveHtml = renderToStaticMarkup(
    React.createElement(CustomerOrderTrackingView, {
      restaurant: mockRestaurant,
      tableNumber: 'T01',
      currencySymbol: '₹',
      orders: [activeOrder, cancelledOrder],
      selectedOrderId: 'ord-1',
      onSelectOrder: () => {},
      confirmedOrder: activeOrder,
      ordersLoading: true,
      ordersError: null,
      socketConnected: true,
      backendMode: true,
      soundMuted: false,
      onToggleSoundMuted: () => {},
      retryingOrderId: null,
      retryPaymentError: null,
      onRetryOnlinePayment: () => {},
      onBrowseMenu: () => {},
      pwa: basePwa,
    })
  );
  assert.doesNotMatch(liveHtml, /customer-skeleton-shimmer/);
  assert.match(liveHtml, /Order 201/);
  assert.match(liveHtml, /Order 202/);
  assert.match(liveHtml, /Preparing/);
  assert.match(liveHtml, /Order status timeline/);
  assert.match(liveHtml, /Payment paid/);
  assert.match(liveHtml, /aria-label="Tracking details for Order 201"/);
  assert.match(liveHtml, /<select/);
  assert.match(liveHtml, /lucide-cooking-pot/);
  assert.match(liveHtml, /lucide-bell-ring/);
  assert.match(liveHtml, /lucide-utensils-crossed/);

  for (const [status, backendStatus, expectedLabel] of [
    ['Pending', 'PENDING', 'Order placed'], ['Accepted', 'ACCEPTED', 'Accepted'],
    ['Preparing', 'PREPARING', 'Preparing'], ['Ready', 'READY', 'Ready'],
    ['Served', 'SERVED', 'Served'],
  ] as const) {
    const order = { ...activeOrder, status, backendStatus, paymentStatus: 'Pending' as const, statusHistory: [] };
    const html = renderToStaticMarkup(React.createElement(CustomerOrderTrackingView, {
      restaurant: mockRestaurant, tableNumber: 'T01', currencySymbol: '₹', orders: [order],
      selectedOrderId: order.id, onSelectOrder: () => {}, confirmedOrder: null,
      ordersLoading: false, ordersError: null, socketConnected: true, backendMode: true,
      soundMuted: false, onToggleSoundMuted: () => {}, retryingOrderId: null,
      retryPaymentError: null, onRetryOnlinePayment: () => {}, onBrowseMenu: () => {}, pwa: basePwa,
    }));
    assert.match(html, new RegExp(expectedLabel));
    assert.match(html, /Payment pending/);
    assert.doesNotMatch(html, /Order placed successfully/);
    assert.equal((html.match(/<time /g) ?? []).length, 1, 'only creation time is available');
  }

  const cancelledHtml = renderToStaticMarkup(
    React.createElement(CustomerOrderTrackingView, {
      restaurant: mockRestaurant,
      tableNumber: 'T01',
      currencySymbol: '₹',
      orders: [activeOrder, cancelledOrder],
      selectedOrderId: 'ord-2',
      onSelectOrder: () => {},
      confirmedOrder: null,
      ordersLoading: false,
      ordersError: null,
      socketConnected: true,
      backendMode: true,
      soundMuted: false,
      onToggleSoundMuted: () => {},
      retryingOrderId: null,
      retryPaymentError: null,
      onRetryOnlinePayment: () => {},
      onBrowseMenu: () => {},
      pwa: basePwa,
    })
  );
  assert.match(cancelledHtml, /Sold out/);
  assert.doesNotMatch(cancelledHtml, /Order status timeline/);
});
