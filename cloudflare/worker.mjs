const reserved = new Set(['app', 'api', 'www', 'admin', 'auth', 'mail', 'assets', 'static', 'support', 'staging', 'status']);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const host = url.hostname.toLowerCase();
    // Permit only the explicitly configured workers.dev hostname for preflight.
    // Tenant host validation below remains restricted to buffetqr.in.
    const preflightHost = typeof env.PREFLIGHT_HOST === 'string'
      ? env.PREFLIGHT_HOST.trim().toLowerCase()
      : '';
    const preflight = /^[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(preflightHost) && host === preflightHost;
    const slug = host.endsWith('.buffetqr.in') ? host.slice(0, -'.buffetqr.in'.length) : '';
    const tenant = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])$/.test(slug) && !reserved.has(slug);
    if (!['buffetqr.in', 'app.buffetqr.in', 'www.buffetqr.in'].includes(host) && !tenant && !preflight) {
      return new Response('Not found', { status: 404 });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
    if (tenant && /^\/(?:restaurant|super-admin|login|activate|billing)(?:\/|$)/.test(url.pathname)) {
      return new Response('Not found', { status: 404 });
    }
    return env.ASSETS.fetch(request);
  },
};
