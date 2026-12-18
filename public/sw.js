/* eslint-disable no-restricted-globals */
/**
 * Buffet QR Service Worker
 * ======================
 * Safe, versioned caching strategy:
 * - Never caches API requests (/api/*), Socket.IO (/socket.io/*), health checks, or non-GET methods.
 * - Only caches public app-shell assets and responses without private/no-store directives.
 * - Pre-caches the offline fallback and essential public assets.
 * - Activates updates only after the user requests them.
 */

const SW_VERSION = 'v4';
const SHELL_CACHE = `serveqr-shell-${SW_VERSION}`;
const ASSET_CACHE = `serveqr-assets-${SW_VERSION}`;

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/offline.html',
  '/manifest.webmanifest',
  '/favicon.ico',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-192.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    event.waitUntil(self.skipWaiting());
  }
});

self.addEventListener('activate', (event) => {
  const validCaches = new Set([SHELL_CACHE, ASSET_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (key.startsWith('serveqr-') && !validCaches.has(key)) {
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
    pathname === '/api' ||
    pathname.startsWith('/api/') ||
    pathname === '/socket.io' ||
    pathname.startsWith('/socket.io/') ||
    pathname === '/health' ||
    pathname.startsWith('/health/')
  );
}

function isStaticAsset(pathname) {
  return (
    pathname.startsWith('/assets/') ||
    pathname.startsWith('/icons/') ||
    pathname.startsWith('/src/assets/') ||
    pathname === '/favicon.ico'
  );
}

function isCacheableResponse(response) {
  if (
    !response ||
    response.status !== 200 ||
    !response.ok ||
    response.type === 'opaque' ||
    response.redirected
  ) {
    return false;
  }
  const cacheControl = response.headers.get('Cache-Control') || '';
  return (
    !/\b(?:private|no-store)\b/i.test(cacheControl) &&
    !response.headers.has('Set-Cookie')
  );
}

function hasSensitiveQuery(url) {
  for (const key of url.searchParams.keys()) {
    if (/(?:token|auth|session|credential|secret|password|code|signature)/i.test(key)) {
      return true;
    }
  }
  return false;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Never intercept non-GET requests (POST checkout, PATCH cart, DELETE, etc.)
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Only handle same-origin requests; never cache third-party payment SDKs or APIs
  if (url.origin !== self.location.origin) return;

  // Authenticated requests and tokenized URLs must never enter the public asset cache.
  if (request.headers.has('Authorization') || hasSensitiveQuery(url)) return;

  // Never cache private/authenticated API, Socket.IO, or health endpoints
  if (isBypassPath(url.pathname)) return;

  // Navigation requests: network-first with a self-contained offline fallback.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if (isCacheableResponse(response)) {
            try {
              const cache = await caches.open(SHELL_CACHE);
              await cache.put('/index.html', response.clone());
            } catch (error) {
              console.warn('Buffet QR could not update the offline app shell cache.', error);
            }
          }
          return response;
        })
        .catch(async () => {
          // A first visit may not have cached the shell's entry assets yet.
          const cachedShell = await caches.match('/index.html');
          if (cachedShell) {
            const html = await cachedShell.clone().text();
            const assets = [...html.matchAll(/(?:src|href)=["'](\/assets\/[^"']+)["']/g)]
              .map((match) => match[1]);
            const cachedAssets = await Promise.all(assets.map((asset) => caches.match(asset)));
            if (assets.length && cachedAssets.every(Boolean)) return cachedShell;
          }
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
    const networkPromise = fetch(request)
      .then(async (response) => {
        if (isCacheableResponse(response)) {
          try {
            const cache = await caches.open(ASSET_CACHE);
            await cache.put(request, response.clone());
          } catch (error) {
            console.warn('Buffet QR could not update its public asset cache.', error);
          }
        }
        return response;
      })
      .catch(() => null);

    event.waitUntil(networkPromise.then(() => undefined));
    event.respondWith(
      caches.open(ASSET_CACHE).then(async (cache) => {
        const cached = await cache.match(request);

        if (cached) {
          return cached;
        }
        const networkRes = await networkPromise;
        return (
          networkRes ||
          new Response('', { status: 504, statusText: 'Offline asset unavailable' })
        );
      }).catch(async (error) => {
        console.warn('Buffet QR could not read its public asset cache.', error);
        const networkResponse = await networkPromise;
        return (
          networkResponse ||
          new Response('', { status: 504, statusText: 'Offline asset unavailable' })
        );
      })
    );
  }
});
