import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getRestaurantSection,
  getRestaurantSectionPath,
  getSuperAdminRestaurantPath,
  getSuperAdminRoute,
  getSuperAdminSectionPath,
  isPortalRoutePath,
} from './portalRoutes';

test('restaurant portal paths map to their existing sections', () => {
  assert.equal(getRestaurantSection('/restaurant'), 'dashboard');
  assert.equal(getRestaurantSection('/restaurant/dashboard'), 'dashboard');
  assert.equal(getRestaurantSection('/restaurant/orders'), 'orders');
  assert.equal(getRestaurantSection('/restaurant/menu'), 'menu');
  assert.equal(getRestaurantSection('/restaurant/kitchen'), 'kds');
  assert.equal(getRestaurantSection('/restaurant/tables'), 'tables');
  assert.equal(getRestaurantSection('/restaurant/qr'), 'qr');
  assert.equal(getRestaurantSection('/restaurant/billing'), 'billing');
  assert.equal(getRestaurantSection('/restaurant/reports'), 'reports');
  assert.equal(getRestaurantSection('/restaurant/subscription'), 'subscription');
  assert.equal(getRestaurantSection('/restaurant/settings'), 'settings');
  assert.equal(getRestaurantSection('/restaurant/orders/'), 'orders');
  assert.equal(getRestaurantSectionPath('kds'), '/restaurant/kitchen');
});

test('super-admin paths map to existing sections and retain restaurant detail routes', () => {
  assert.deepEqual(getSuperAdminRoute('/super-admin'), {
    section: 'dashboard',
    restaurantId: null,
  });
  assert.deepEqual(getSuperAdminRoute('/super-admin/dashboard'), {
    section: 'dashboard',
    restaurantId: null,
  });
  assert.deepEqual(getSuperAdminRoute('/super-admin/restaurants'), {
    section: 'restaurants',
    restaurantId: null,
  });
  assert.deepEqual(getSuperAdminRoute('/super-admin/subscriptions'), {
    section: 'subscriptions',
    restaurantId: null,
  });
  assert.deepEqual(getSuperAdminRoute('/super-admin/reports'), {
    section: 'reports',
    restaurantId: null,
  });
  assert.deepEqual(getSuperAdminRoute('/super-admin/settings'), {
    section: 'settings',
    restaurantId: null,
  });
  assert.deepEqual(getSuperAdminRoute(getSuperAdminRestaurantPath('restaurant 1')), {
    section: 'restaurants',
    restaurantId: 'restaurant 1',
  });
  assert.equal(getSuperAdminSectionPath('dashboard'), '/super-admin/dashboard');
});

test('portal path matching does not treat similarly prefixed customer paths as admin portals', () => {
  assert.equal(isPortalRoutePath('/restaurant/orders', 'restaurant'), true);
  assert.equal(isPortalRoutePath('/restaurant', 'restaurant'), true);
  assert.equal(isPortalRoutePath('/restaurantish', 'restaurant'), false);
  assert.equal(isPortalRoutePath('/super-admin/dashboard', 'super-admin'), true);
  assert.equal(isPortalRoutePath('/super-administer', 'super-admin'), false);
});

test('public marketing and SaaS system routes resolve without conflicting with portals', async () => {
  const { resolveAppRoute } = await import('./portalRoutes');
  assert.deepEqual(resolveAppRoute('/'), { kind: 'marketing', page: 'home' });
  assert.deepEqual(resolveAppRoute('/how-it-works/'), { kind: 'marketing', page: 'howItWorks' });
  assert.deepEqual(resolveAppRoute('/pricing'), { kind: 'marketing', page: 'pricing' });
  assert.deepEqual(resolveAppRoute('/book-demo'), { kind: 'book-demo' });
  assert.deepEqual(resolveAppRoute('/book-demo/success'), { kind: 'book-demo-success' });
  assert.deepEqual(resolveAppRoute('/login'), { kind: 'login' });
  assert.deepEqual(resolveAppRoute('/activate-account'), { kind: 'activate-account' });
  assert.deepEqual(resolveAppRoute('/subscription'), { kind: 'billing', view: 'subscription' });
  assert.deepEqual(resolveAppRoute('/subscription-expired'), { kind: 'billing', view: 'expired' });
  assert.deepEqual(resolveAppRoute('/payment-success'), { kind: 'billing', view: 'success' });
  assert.deepEqual(resolveAppRoute('/payment-failed'), { kind: 'billing', view: 'failed' });
  assert.deepEqual(resolveAppRoute('/restaurant/dashboard'), { kind: 'restaurant' });
  assert.deepEqual(resolveAppRoute('/super-admin/demo-requests'), { kind: 'super-admin' });
  assert.deepEqual(resolveAppRoute('/restaurants'), { kind: 'not-found' });
  assert.deepEqual(resolveAppRoute('/does-not-exist'), { kind: 'not-found' });
});

test('super-admin demo request and payments sections resolve', () => {
  assert.deepEqual(getSuperAdminRoute('/super-admin/demo-requests'), {
    section: 'demoRequests',
    restaurantId: null,
  });
  assert.deepEqual(getSuperAdminRoute('/super-admin/payments'), {
    section: 'payments',
    restaurantId: null,
  });
  assert.equal(getSuperAdminSectionPath('demoRequests'), '/super-admin/demo-requests');
});
