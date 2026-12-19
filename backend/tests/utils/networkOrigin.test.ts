import { describe, expect, it } from 'vitest';
import { getLocalLanIpv4Hosts, isAllowedCorsOrigin } from '../../src/utils/networkOrigin.js';

describe('Network Origin & LAN CORS Utilities', () => {
  it('allows LAN IPv4 origins only in development mode', () => {
    const allowed = ['http://localhost:3000'];

    expect(isAllowedCorsOrigin('http://localhost:3000', allowed, 'development')).toBe(true);
    expect(isAllowedCorsOrigin('http://172.19.196.140:3000', allowed, 'development')).toBe(true);
    expect(isAllowedCorsOrigin('http://192.168.1.45:3000', allowed, 'development')).toBe(true);
    expect(isAllowedCorsOrigin('http://10.0.0.12:3000', allowed, 'development')).toBe(true);
    expect(isAllowedCorsOrigin('https://evil.example.com', allowed, 'development')).toBe(false);

    // Strictly blocked in production unless explicitly listed in ALLOWED_ORIGINS
    expect(isAllowedCorsOrigin('http://192.168.1.45:3000', allowed, 'production')).toBe(false);
    expect(isAllowedCorsOrigin('http://localhost:3000', allowed, 'production')).toBe(true);
  });

  it('returns an array of candidate IPv4 hosts', () => {
    const hosts = getLocalLanIpv4Hosts();
    expect(Array.isArray(hosts)).toBe(true);
    for (const host of hosts) {
      expect(host).toMatch(/^\d+\.\d+\.\d+\.\d+$/);
    }
  });
});
