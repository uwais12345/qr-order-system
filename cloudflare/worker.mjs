// Marketing deployment only. Tenant and application hosts require a separate release.
const marketingHosts = new Set(['buffetqr.in', 'www.buffetqr.in']);
const preflightPattern = /^buffetqr\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.workers\.dev$/;
const privatePath = /^\/(?:api|restaurant|super-admin|login|activate-account|subscription|subscription-expired|payment-success|payment-failed|billing|menu|table)(?:\/|$)/;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const host = url.hostname.toLowerCase();
    const configuredHost = typeof env.PREFLIGHT_HOST === 'string'
      ? env.PREFLIGHT_HOST.trim().toLowerCase() : '';
    const preflight = preflightPattern.test(configuredHost) && host === configuredHost;
    if (!marketingHosts.has(host) && !preflight) return new Response('Not found', { status: 404 });
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405 });
    }
    if (privatePath.test(url.pathname)) return new Response('Not found', { status: 404 });
    return env.ASSETS.fetch(request);
  },
};
