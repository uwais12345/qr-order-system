import { describe, expect, it } from 'vitest';
import { isRestaurantSubdomain, tenantFromOrigin } from '../../src/utils/tenantHostname.js';

describe('tenant host validation', () => {
  it('accepts canonical restaurant origins', () => {
    expect(tenantFromOrigin('https://green-leaf.buffetqr.in')).toBe('green-leaf');
    expect(tenantFromOrigin('https://xyz-hotel.buffetqr.in')).toBe('xyz-hotel');
    expect(isRestaurantSubdomain('green-leaf')).toBe(true);
  });
  it.each(['https://app.buffetqr.in', 'https://api.buffetqr.in', 'https://a.b.buffetqr.in', 'https://evilbuffetqr.in', 'https://green-leaf.buffetqr.in.evil.com', 'http://green-leaf.buffetqr.in', 'https://green-leaf.buffetqr.in:8443', 'https://green-leaf.buffetqr.in/path'])( 'rejects %s', (origin) => {
    expect(tenantFromOrigin(origin)).toBeNull();
  });
});
