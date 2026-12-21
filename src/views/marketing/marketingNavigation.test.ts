import test from 'node:test';
import assert from 'node:assert/strict';
import { MARKETING_PAGE_PATHS } from '../../domain/portalRoutes';
import { isSubPageRoute, landingDestination } from './marketingNavigation';

test('every public subpage sends shared navigation to real home sections or dedicated routes', () => {
  for (const path of Object.values(MARKETING_PAGE_PATHS).filter(path => path !== '/')) {
    assert.equal(isSubPageRoute(path), true, path);
    assert.equal(landingDestination('', path), '/', path);
    assert.equal(landingDestination('product', path), '/#product', path);
    assert.equal(landingDestination('demo', path), '/#demo', path);
    assert.equal(landingDestination('faqs', path), '/#faqs', path);
    assert.equal(landingDestination('pricing', path), '/pricing', path);
    assert.equal(landingDestination('how-it-works', path), '/how-it-works', path);
  }
  assert.equal(isSubPageRoute('/'), false);
  assert.equal(landingDestination('product', '/'), '#product');
});
