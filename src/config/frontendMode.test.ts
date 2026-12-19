import assert from 'node:assert/strict';
import test from 'node:test';
import { isMarketingHost, isMarketingOnlyMode } from './frontendMode';
import { resolveAppRoute } from '../domain/portalRoutes';

test('Cloudflare build always enables marketing-only mode', () => {
  assert.equal(isMarketingOnlyMode('false', 'cloudflare-marketing'), true);
  assert.equal(isMarketingOnlyMode(undefined, 'cloudflare-marketing'), true);
  assert.equal(isMarketingOnlyMode('true', 'production'), true);
  assert.equal(isMarketingOnlyMode(undefined, 'production'), false);
  assert.equal(isMarketingOnlyMode('false', 'development'), false);
});

test('marketing hosts exclude app, tenant and deceptive hosts', () => {
  for (const host of ['buffetqr.in', 'www.buffetqr.in', 'localhost', '127.0.0.1', 'buffetqr.example.workers.dev']) {
    assert.equal(isMarketingHost(host), true, host);
  }
  for (const host of ['app.buffetqr.in', 'cafe.buffetqr.in', 'api.buffetqr.in', 'buffetqr.in.evil.test', 'evil.test']) {
    assert.equal(isMarketingHost(host), false, host);
  }
});

test('workspace and enquiry routes remain distinguishable from marketing pages', () => {
  for (const path of ['/login', '/restaurant/login', '/super-admin', '/activate-account', '/subscription', '/book-demo/success', '/table/T01', '/menu/cafe']) {
    assert.notEqual(resolveAppRoute(path).kind, 'marketing', path);
  }
  for (const path of ['/', '/about', '/features', '/pricing', '/contact', '/privacy']) {
    assert.equal(resolveAppRoute(path).kind, 'marketing', path);
  }
});
