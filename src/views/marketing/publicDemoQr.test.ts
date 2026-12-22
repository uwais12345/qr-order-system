import assert from 'node:assert/strict';
import test from 'node:test';
import { resolvePublicDemoQr } from './publicDemoQr';

test('only the approved test restaurant produces a signed customer table URL', () => {
  const entries = [{ slug: 'xyz-hotel', tables: [{ qrPath: '/menu/xyz-hotel?table=T01&token=example&branch=b1' }] }];
  const result = resolvePublicDemoQr('https://buffetqr.in', entries);
  assert.ok(result);
  const url = new URL(result);
  assert.equal(url.origin, 'https://xyz-hotel.buffetqr.in');
  assert.equal(url.pathname, '/table/T01');
  assert.equal(url.searchParams.get('token'), 'example');
  assert.equal(url.searchParams.get('branch'), 'b1');
  assert.equal(resolvePublicDemoQr('https://preview.example.com', entries), null);
  assert.equal(resolvePublicDemoQr('https://buffetqr.in', [{ slug: 'other', tables: entries[0].tables }]), null);
  assert.equal(resolvePublicDemoQr('https://buffetqr.in', [{ slug: 'xyz-hotel', tables: [{ qrPath: 'https://evil.test/menu/xyz-hotel?table=T01&token=example' }] }]), null);
  assert.equal(resolvePublicDemoQr('https://buffetqr.in', [{ slug: 'xyz-hotel', tables: [{ qrPath: '/menu/xyz-hotel?table=T01' }] }]), null);
});
