import { test } from 'node:test';
import assert from 'node:assert/strict';
import { restaurantSlugFromHostname, isInvalidBuffetHostname } from './tenantHostname';
import { resolveRestaurantQrUrl } from './serveqrLogic';

test('tenant routing excludes reserved and nested hosts', () => {
  assert.equal(restaurantSlugFromHostname('green-leaf.buffetqr.in'), 'green-leaf');
  assert.equal(restaurantSlugFromHostname('app.buffetqr.in'), null);
  assert.equal(isInvalidBuffetHostname('x.y.buffetqr.in'), true);
  assert.equal(isInvalidBuffetHostname('localhost'), false);
});
test('new QR URL preserves the existing signed QR parameters', () => {
  const url = new URL(resolveRestaurantQrUrl('https://app.buffetqr.in', 'green-leaf', '/menu/green-leaf?table=T01&token=example&branch=b1'));
  assert.equal(url.hostname, 'green-leaf.buffetqr.in');
  assert.equal(url.pathname, '/table/T01');
  assert.equal(url.searchParams.get('token'), 'example');
  assert.equal(url.searchParams.get('branch'), 'b1');
});

test('XYZ Hotel QR uses the hyphenated tenant host', () => {
  const url = new URL(resolveRestaurantQrUrl('https://buffetqr.in', 'xyz-hotel', '/menu/xyz-hotel?table=T01&token=example&branch=b1'));
  assert.equal(url.hostname, 'xyz-hotel.buffetqr.in');
  assert.equal(restaurantSlugFromHostname(url.hostname), 'xyz-hotel');
  assert.equal(url.pathname, '/table/T01');
  assert.equal(url.searchParams.get('token'), 'example');
  assert.equal(url.searchParams.get('branch'), 'b1');
});
