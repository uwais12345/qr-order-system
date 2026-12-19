import assert from 'node:assert/strict';
import test from 'node:test';
import { isMarketingHost, isMarketingOnlyMode } from './frontendMode';
import { resolveAppRoute } from '../domain/portalRoutes';

test('marketing-only mode requires an explicit opt-in', () => {
  assert.equal(isMarketingOnlyMode('true'), true);
  assert.equal(isMarketingOnlyMode('false'), false);
  assert.equal(isMarketingOnlyMode('TRUE'), false);
});

test('marketing-only hosts exclude application and tenant subdomains', () => {
  assert.equal(isMarketingHost('buffetqr.in'), true);
  assert.equal(isMarketingHost('www.buffetqr.in'), true);
  assert.equal(isMarketingHost('buffetqr-frontend.example.workers.dev'), true);
  assert.equal(isMarketingHost('app.buffetqr.in'), false);
  assert.equal(isMarketingHost('cafe.buffetqr.in'), false);
});

test('workspace and enquiry routes are distinguishable from public pages', () => {
  for (const path of ['/login', '/restaurant/login', '/super-admin', '/activate-account', '/subscription', '/book-demo/success']) {
    assert.notEqual(resolveAppRoute(path).kind, 'marketing');
  }
  for (const path of ['/', '/about', '/features', '/pricing', '/contact', '/privacy']) {
    assert.equal(resolveAppRoute(path).kind, 'marketing');
  }
});
