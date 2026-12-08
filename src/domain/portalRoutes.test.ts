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
