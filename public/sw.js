/* eslint-disable no-restricted-globals */
/**
 * ServeQR Service Worker
 * ======================
 * Safe, versioned caching strategy:
 * - Never caches API requests (/api/*), Socket.IO (/socket.io/*), health checks, or non-GET methods.
 * - Never caches auth tokens, checkout responses, or payment payloads.
 * - Pre-caches minimal app shell + offline fallback.
 * - Cleans up old cache versions automatically on activate.
 */

const SW_VERSION = 'v1';
const SHELL_CACHE = `serveqr-shell-${SW_VERSION}`;
const ASSET_CACHE = `serveqr-assets-${SW_VERSION}`;

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/offline.html',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  const validCaches = new Set([SHELL_CACHE, ASSET_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (!validCaches.has(key)) {
              return caches.delete(key);
            }
            return Promise.resolve(false);
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

function isBypassPath(pathname) {
  return (
    pathname.startsWith('/api/') ||
    pathname.startsWith('/socket.io/') ||
    pathname === '/health'
  );
}

function isStaticAsset(pathname) {
  return (
    pathname.startsWith('/assets/') ||
    pathname.startsWith('/icons/') ||
    pathname.startsWith('/src/assets/') ||
    /\.(?:js|css|png|jpg|jpeg|webp|svg|ico|woff2?)$/i.test(pathname)
  );
}

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Never intercept non-GET requests (POST checkout, PATCH cart, DELETE, etc.)
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Only handle same-origin requests; never cache third-party payment SDKs or APIs
  if (url.origin !== self.location.origin) return;

  // Never cache private/authenticated API, Socket.IO, or health endpoints
  if (isBypassPath(url.pathname)) return;

  // Navigation requests: Network-First with SPA shell fallback -> offline.html
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const clone = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put('/index.html', clone)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cachedShell = await caches.match('/index.html');
          if (cachedShell) return cachedShell;
          const offlineFallback = await caches.match('/offline.html');
          return (
            offlineFallback ||
            new Response('Offline — please reconnect to continue ordering.', {
              status: 503,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            })
          );
        })
    );
    return;
  }

  // Static assets: Stale-While-Revalidate for fast loads & safe updates
  if (isStaticAsset(url.pathname)) {
    event.respondWith(
      caches.open(ASSET_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((response) => {
            if (response && response.ok) {
              cache.put(request, response.clone()).catch(() => {});
            }
            return response;
          })
          .catch(() => null);

        if (cached) {
          return cached;
        }
        const networkRes = await networkPromise;
        return (
          networkRes ||
          new Response('', { status: 504, statusText: 'Offline asset unavailable' })
        );
      })
    );
  }
});
