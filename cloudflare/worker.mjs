const marketingHosts = new Set(['buffetqr.in', 'www.buffetqr.in']);
const pilotHosts = new Set(['xyzhotel.buffetqr.in', 'xyz-hotel.buffetqr.in']);
const preflightPattern = /^buffetqr\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.workers\.dev$/;
const pages = new Set(['/', '/features', '/how-it-works', '/pricing', '/about', '/contact', '/privacy', '/qr-ordering-software-india', '/restaurant-software-tamil-nadu', '/restaurant-software-tirunelveli', '/hotel-restaurant-qr-ordering', '/cinema-food-ordering']);
// Explicit opt-in for the application release. Marketing stays the default.
const appPath = /^\/(?:login|restaurant|super-admin|book-demo|activate-account|subscription|subscription-expired|payment-success|payment-failed)(?:\/|$)/;
const resources = new Set(['/robots.txt', '/sitemap.xml', '/favicon.ico', '/mark.svg', '/mark-light.svg', '/index.html', '/social-preview.png', '/manifest.webmanifest', '/sw.js', '/offline.html', '/offline', '/tour.mp4']);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const host = url.hostname.toLowerCase();
    const configuredHost = typeof env.PREFLIGHT_HOST === 'string' ? env.PREFLIGHT_HOST.trim().toLowerCase() : '';
    const preflight = preflightPattern.test(configuredHost) && host === configuredHost;
    const pilot = env.FULL_APP_ENABLED === 'true' && pilotHosts.has(host);
    if (!marketingHosts.has(host) && !preflight && !pilot) return new Response('Not found', { status: 404 });
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
    const path = url.pathname;
    const normalized = path === '/' ? '/' : path.replace(/\/$/, '');
    const asset = resources.has(path) || /^\/(?:assets|src\/assets|icons|images|img)\//.test(path) || /^\/(?:workbox-[\w-]+\.js)$/.test(path);
    if (pilot) {
      const customerPage = normalized === '/' || normalized === '/menu' || /^\/table\/[a-z0-9_-]{1,64}$/i.test(normalized);
      const customerAsset = asset && !['/index.html', '/robots.txt', '/sitemap.xml', '/tour.mp4', '/offline.html', '/offline'].includes(path);
      if (!customerPage && !customerAsset) return new Response('Not found', { status: 404, headers: { 'X-Robots-Tag': 'noindex, nofollow' } });
      // Serve the unprerendered app shell while keeping the customer's URL in the browser.
      const assetRequest = customerPage
        ? new Request(new URL('/tenant-shell', url), { method: request.method, headers: request.headers })
        : request;
      const response = await env.ASSETS.fetch(assetRequest);
      const headers = new Headers(response.headers);
      headers.set('X-Robots-Tag', 'noindex, nofollow');
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    }
    const application = env.FULL_APP_ENABLED === 'true' && marketingHosts.has(host) && appPath.test(normalized);
    if (!pages.has(normalized) && !asset && !application) return new Response('Not found', { status: 404, headers: { 'X-Robots-Tag': 'noindex' } });
    if (host === 'www.buffetqr.in' || (pages.has(normalized) && path !== normalized)) {
      url.hostname = preflight ? host : 'buffetqr.in';
      url.pathname = normalized;
      return Response.redirect(url.toString(), 301);
    }
    // Serve the service worker's precache URLs without HTML redirects.
    const assetPath = path === '/offline.html' ? '/offline' : path === '/index.html' ? '/' : null;
    const assetRequest = assetPath
      ? new Request(new URL(assetPath, url), { method: request.method, headers: request.headers })
      : request;
    const response = await env.ASSETS.fetch(assetRequest);
    const headers = new Headers(response.headers);
    if (preflight) headers.set('X-Robots-Tag', 'noindex, nofollow');
    if (application) headers.set('X-Robots-Tag', 'noindex, nofollow');
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
};
