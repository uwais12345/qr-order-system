import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {
  detectIsIosSafari,
  detectPwaBrowser,
  getPwaInstallGuide,
  getRestaurantInstallSteps,
  resolvePwaInstallStatus,
} from './usePwaInstall';
import {
  attachServiceWorkerUpdateLifecycle,
  isCustomerQrRoute,
  type PwaServiceWorker,
  type PwaServiceWorkerContainer,
  type PwaServiceWorkerRegistration,
} from '../services/pwaServiceWorker';

interface WorkerRequest {
  method: string;
  url: string;
  mode: string;
  headers: Headers;
}

interface WorkerEvent {
  request?: WorkerRequest;
  data?: { type?: string };
  waitUntil: (promise: Promise<unknown>) => void;
  respondWith?: (promise: Promise<unknown>) => void;
}

type WorkerHandler = (event: WorkerEvent) => void;

function createServiceWorkerHarness(cacheKeys: string[] = []) {
  const handlers = new Map<string, WorkerHandler[]>();
  const deletedCaches: string[] = [];
  const putCalls: string[] = [];
  const precachedUrls: string[] = [];
  let skipWaitingCalls = 0;
  let claimCalls = 0;
  let response = new Response('asset', { status: 200 });
  let fetchHandler: () => Promise<Response> = async () => response;
  let cachedShell: Response | null = null;
  let cachedOfflinePage: Response | null = null;
  const cachedAssets = new Map<string, Response>();

  const cache = {
    addAll: async (urls: string[]) => {
      precachedUrls.push(...urls);
    },
    match: async () => null,
    put: async (request: WorkerRequest | string) => {
      putCalls.push(typeof request === 'string' ? request : request.url);
    },
  };
  const caches = {
    open: async () => cache,
    keys: async () => cacheKeys,
    delete: async (key: string) => {
      deletedCaches.push(key);
      return true;
    },
    match: async (request: string) => {
      if (request === '/index.html') return cachedShell;
      if (request === '/offline.html') return cachedOfflinePage;
      return cachedAssets.get(request) ?? null;
    },
  };
  const self = {
    location: { origin: 'https://serveqr.test' },
    clients: { claim: async () => { claimCalls += 1; } },
    skipWaiting: async () => { skipWaitingCalls += 1; },
    addEventListener: (type: string, handler: WorkerHandler) => {
      const currentHandlers = handlers.get(type) ?? [];
      currentHandlers.push(handler);
      handlers.set(type, currentHandlers);
    },
  };
  const getHandler = (type: string) => handlers.get(type)?.[0];
  const source = fs.readFileSync(path.resolve(process.cwd(), 'public', 'sw.js'), 'utf8');

  vm.runInNewContext(source, {
    self,
    caches,
    URL,
    Headers,
    Response,
    Promise,
    Set,
    fetch: () => fetchHandler(),
    console: { warn: () => undefined },
  });

  return {
    cache,
    deletedCaches,
    getHandler,
    precachedUrls,
    putCalls,
    setResponse: (nextResponse: Response) => { response = nextResponse; },
    setFetchHandler: (handler: () => Promise<Response>) => { fetchHandler = handler; },
    setCachedShell: (shell: Response | null) => { cachedShell = shell; },
    setCachedOfflinePage: (page: Response | null) => { cachedOfflinePage = page; },
    setCachedAsset: (url: string, asset: Response) => { cachedAssets.set(url, asset); },
    getSkipWaitingCalls: () => skipWaitingCalls,
    getClaimCalls: () => claimCalls,
  };
}

test('detectIsIosSafari identifies iOS Safari and excludes Chrome/Firefox on iOS and Android/Desktop', () => {
  const iphoneSafari =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
  const iphoneChrome =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/123.0.6312.52 Mobile/15E148 Safari/604.1';
  const androidChrome =
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Mobile Safari/537.36';
  const desktopChrome =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36';

  assert.equal(detectIsIosSafari(iphoneSafari), true);
  assert.equal(detectIsIosSafari(iphoneChrome), false);
  assert.equal(detectIsIosSafari(androidChrome), false);
  assert.equal(detectIsIosSafari(desktopChrome), false);
});

test('PWA browser help identifies Windows Chrome and Edge and gives browser-specific steps', () => {
  const windowsChrome =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/123.0.0.0 Safari/537.36';
  const windowsEdge =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/123.0.0.0 Safari/537.36 Edg/123.0.0.0';

  assert.equal(detectPwaBrowser(windowsChrome), 'windows-chrome');
  assert.equal(detectPwaBrowser(windowsEdge), 'windows-edge');
  assert.match(getPwaInstallGuide('windows-chrome').instructions, /Install page as app/);
  assert.match(getPwaInstallGuide('windows-edge').instructions, /Apps/);
  assert.match(getRestaurantInstallSteps('windows-chrome')[3], /Cast, save and share.*Install page as app/);
  assert.match(getRestaurantInstallSteps('windows-edge')[2], /Apps.*Install this site as an app/);
  assert.match(getRestaurantInstallSteps('windows-chrome')[5], /desktop or Start menu/);
  assert.match(getRestaurantInstallSteps('windows-edge')[4], /desktop or Start menu/);
  assert.match(getPwaInstallGuide('unsupported').instructions, /latest Chrome or Edge/);
});

test('resolvePwaInstallStatus handles standalone, beforeinstallprompt, iOS Safari, and unsupported browsers', () => {
  assert.equal(
    resolvePwaInstallStatus({ isStandalone: true, hasDeferredPrompt: true, isIosSafari: true }),
    'installed'
  );
  assert.equal(
    resolvePwaInstallStatus({ isStandalone: false, hasDeferredPrompt: true, isIosSafari: false }),
    'prompt-ready'
  );
  assert.equal(
    resolvePwaInstallStatus({ isStandalone: false, hasDeferredPrompt: false, isIosSafari: true }),
    'ios-manual'
  );
  assert.equal(
    resolvePwaInstallStatus({ isStandalone: false, hasDeferredPrompt: false, isIosSafari: false }),
    'unsupported'
  );
  assert.equal(
    resolvePwaInstallStatus({
      isStandalone: false,
      hasDeferredPrompt: false,
      isIosSafari: false,
      isPromptPending: true,
    }),
    'install-pending'
  );
});

test('Web App Manifest is valid, installable, and all referenced icons exist', () => {
  const publicDir = path.resolve(process.cwd(), 'public');
  const manifestPath = path.join(publicDir, 'manifest.webmanifest');
  assert.equal(fs.existsSync(manifestPath), true);

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.name, 'Buffet QR');
  assert.equal(manifest.short_name, 'Buffet QR');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.id, '/');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display_override, undefined);
  assert.equal(manifest.theme_color, '#161412');
  assert.equal(manifest.background_color, '#F7F9FC');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 4);

  for (const icon of manifest.icons) {
    const iconFile = path.join(publicDir, icon.src.replace(/^\//, ''));
    assert.equal(fs.existsSync(iconFile), true, `Missing icon file: ${iconFile}`);
    assert.ok(fs.statSync(iconFile).size > 100, `Icon file too small: ${iconFile}`);
    const png = fs.readFileSync(iconFile);
    assert.equal(png.readUInt32BE(16), Number(icon.sizes.split('x')[0]), `Incorrect width: ${icon.src}`);
    assert.equal(png.readUInt32BE(20), Number(icon.sizes.split('x')[1]), `Incorrect height: ${icon.src}`);
  }

  const appleTouchIcon = fs.readFileSync(path.join(publicDir, 'icons', 'apple-touch-icon.png'));
  assert.equal(appleTouchIcon.readUInt32BE(16), 180);
  assert.equal(appleTouchIcon.readUInt32BE(20), 180);
  const favicon = fs.readFileSync(path.join(publicDir, 'favicon.ico'));
  assert.equal(favicon.readUInt16LE(0), 0);
  assert.equal(favicon.readUInt16LE(2), 1);
});

test('Nginx serves the manifest and worker with explicit MIME and revalidation headers', () => {
  const config = fs.readFileSync(path.resolve(process.cwd(), 'nginx.frontend.conf'), 'utf8');
  assert.match(
    config,
    /location = \/manifest\.webmanifest\s*\{[^}]*default_type application\/manifest\+json;[^}]*Cache-Control "no-cache" always;/s
  );
  assert.match(
    config,
    /location = \/sw\.js\s*\{[^}]*default_type application\/javascript;[^}]*Cache-Control "no-cache" always;/s
  );
});

test('service worker activates only on request and deletes only obsolete ServeQR caches', async () => {
  const harness = createServiceWorkerHarness([
    'serveqr-shell-v1',
    'serveqr-assets-v1',
    'serveqr-shell-v2',
    'serveqr-assets-v2',
    'serveqr-shell-v3',
    'serveqr-assets-v3',
    'another-app-cache',
  ]);
  const installWaits: Promise<unknown>[] = [];
  harness.getHandler('install')?.({
    waitUntil: (promise) => installWaits.push(promise),
  });
  await Promise.all(installWaits);
  assert.equal(harness.getSkipWaitingCalls(), 0);
  assert.ok(harness.precachedUrls.includes('/icons/icon-maskable-192.png'));

  const messageWaits: Promise<unknown>[] = [];
  harness.getHandler('message')?.({
    data: { type: 'SKIP_WAITING' },
    waitUntil: (promise) => messageWaits.push(promise),
  });
  await Promise.all(messageWaits);
  assert.equal(harness.getSkipWaitingCalls(), 1);

  const activateWaits: Promise<unknown>[] = [];
  harness.getHandler('activate')?.({
    waitUntil: (promise) => activateWaits.push(promise),
  });
  await Promise.all(activateWaits);
  assert.deepEqual(harness.deletedCaches.sort(), [
    'serveqr-assets-v1',
    'serveqr-assets-v2',
    'serveqr-assets-v3',
    'serveqr-shell-v1',
    'serveqr-shell-v2',
    'serveqr-shell-v3',
  ]);
  assert.equal(harness.getClaimCalls(), 1);
});

test('service worker bypasses APIs, authenticated asset requests, and non-GET requests', async () => {
  const harness = createServiceWorkerHarness();
  const handleFetch = harness.getHandler('fetch');
  assert.ok(handleFetch);

  for (const request of [
    { method: 'GET', url: 'https://serveqr.test/api/v1/orders', mode: 'cors', headers: new Headers() },
    {
      method: 'GET',
      url: 'https://serveqr.test/assets/app.js',
      mode: 'cors',
      headers: new Headers({ Authorization: 'Bearer private-token' }),
    },
    { method: 'POST', url: 'https://serveqr.test/api/v1/orders', mode: 'cors', headers: new Headers() },
    { method: 'GET', url: 'https://third-party.test/assets/app.js', mode: 'cors', headers: new Headers() },
    { method: 'GET', url: 'https://serveqr.test/restaurant/private.js', mode: 'cors', headers: new Headers() },
    { method: 'GET', url: 'https://serveqr.test/assets/app.js?token=private', mode: 'cors', headers: new Headers() },
  ]) {
    let intercepted = false;
    handleFetch({
      request,
      waitUntil: () => undefined,
      respondWith: () => { intercepted = true; },
    });
    assert.equal(intercepted, false);
  }
});

test('service worker caches only public successful assets without private/no-store headers', async () => {
  const harness = createServiceWorkerHarness();
  const handleFetch = harness.getHandler('fetch');
  assert.ok(handleFetch);

  const dispatch = async (cacheControl: string) => {
    harness.setResponse(new Response('asset', { status: 200, headers: { 'Cache-Control': cacheControl } }));
    let responsePromise: Promise<unknown> | undefined;
    const waits: Promise<unknown>[] = [];
    handleFetch({
      request: {
        method: 'GET',
        url: 'https://serveqr.test/assets/app.js',
        mode: 'cors',
        headers: new Headers(),
      },
      waitUntil: (promise) => waits.push(promise),
      respondWith: (promise) => { responsePromise = promise; },
    });
    await Promise.all(waits);
    await responsePromise;
  };

  await dispatch('public, max-age=60');
  await dispatch('private, max-age=60');
  await dispatch('no-store');
  assert.equal(harness.putCalls.length, 1);
  assert.equal(harness.putCalls[0], 'https://serveqr.test/assets/app.js');
});

test('service worker serves the recovery page instead of a potentially incomplete shell offline', async () => {
  const harness = createServiceWorkerHarness();
  const handleFetch = harness.getHandler('fetch');
  assert.ok(handleFetch);
  harness.setFetchHandler(async () => {
    throw new Error('Network unavailable');
  });
  harness.setCachedShell(new Response('cached app shell', { status: 200 }));
  harness.setCachedOfflinePage(new Response('offline recovery', { status: 200 }));

  const waits: Promise<unknown>[] = [];
  let responsePromise: Promise<unknown> | null = null;
  handleFetch({
    request: {
      method: 'GET',
      url: 'https://serveqr.test/restaurant/dashboard',
      mode: 'navigate',
      headers: new Headers(),
    },
    waitUntil: (promise) => waits.push(promise),
    respondWith: (promise) => { responsePromise = promise; },
  });
  assert.ok(responsePromise);
  const shellResponse = await responsePromise as Response;
  assert.equal(await shellResponse.text(), 'offline recovery');

  harness.setCachedShell(new Response('<script src="/assets/app.js"></script>', { status: 200 }));
  harness.setCachedAsset('/assets/app.js', new Response('cached script', { status: 200 }));
  responsePromise = null;
  handleFetch({
    request: {
      method: 'GET',
      url: 'https://serveqr.test/restaurant/dashboard',
      mode: 'navigate',
      headers: new Headers(),
    },
    waitUntil: (promise) => waits.push(promise),
    respondWith: (promise) => { responsePromise = promise; },
  });
  assert.ok(responsePromise);
  assert.match(await (await responsePromise as Response).text(), /assets\/app\.js/);

  harness.setCachedShell(null);
  harness.setCachedOfflinePage(new Response('offline fallback', { status: 200 }));
  responsePromise = null;
  handleFetch({
    request: {
      method: 'GET',
      url: 'https://serveqr.test/super-admin/dashboard',
      mode: 'navigate',
      headers: new Headers(),
    },
    waitUntil: (promise) => waits.push(promise),
    respondWith: (promise) => { responsePromise = promise; },
  });
  assert.ok(responsePromise);
  const offlineResponse = await responsePromise as Response;
  assert.equal(await offlineResponse.text(), 'offline fallback');
});

function createMockWorker(initialState = 'installed') {
  const listeners = new Map<string, Set<EventListener>>();
  const postedMessages: unknown[] = [];
  const worker: PwaServiceWorker & {
    setState: (next: string) => void;
    postedMessages: unknown[];
  } = {
    scriptURL: 'https://buffetqr.test/sw.js',
    state: initialState,
    postedMessages,
    addEventListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
    },
    postMessage(msg) {
      postedMessages.push(msg);
    },
    setState(next: string) {
      worker.state = next;
      for (const l of listeners.get('statechange') ?? []) {
        l(new Event('statechange'));
      }
    },
  };
  return worker;
}

function createMockSwEnv(controller: PwaServiceWorker | null, waiting: PwaServiceWorker | null) {
  const containerListeners = new Map<string, Set<EventListener>>();
  const regListeners = new Map<string, Set<EventListener>>();

  const registration: PwaServiceWorkerRegistration = {
    scope: 'https://buffetqr.test/',
    active: controller,
    waiting,
    installing: null,
    addEventListener(type, listener) {
      if (!regListeners.has(type)) regListeners.set(type, new Set());
      regListeners.get(type)!.add(listener);
    },
    removeEventListener(type, listener) {
      regListeners.get(type)?.delete(listener);
    },
    async update() {},
    async unregister() {
      return true;
    },
  };

  const serviceWorkers: PwaServiceWorkerContainer & {
    emitControllerChange: () => void;
    emitUpdateFound: (installing: PwaServiceWorker) => void;
  } = {
    controller,
    async register() {
      return registration;
    },
    async getRegistrations() {
      return [registration];
    },
    addEventListener(type, listener) {
      if (!containerListeners.has(type)) containerListeners.set(type, new Set());
      containerListeners.get(type)!.add(listener);
    },
    removeEventListener(type, listener) {
      containerListeners.get(type)?.delete(listener);
    },
    emitControllerChange() {
      for (const l of containerListeners.get('controllerchange') ?? []) {
        l(new Event('controllerchange'));
      }
    },
    emitUpdateFound(installing) {
      registration.installing = installing;
      for (const l of regListeners.get('updatefound') ?? []) {
        l(new Event('updatefound'));
      }
    },
  };

  return { registration, serviceWorkers };
}

test('Vercel config disables HTTP caching on SPA routes and sw.js, and caches only hashed assets immutably', () => {
  const vercel = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8'));
  const bySource = new Map<string, Array<{ key: string; value: string }>>(
    (vercel.headers ?? []).map((h: { source: string; headers: Array<{ key: string; value: string }> }) => [
      h.source,
      h.headers,
    ])
  );
  assert.match(bySource.get('/(.*)')?.[0]?.value ?? '', /no-cache/i);
  assert.match(bySource.get('/sw.js')?.[0]?.value ?? '', /no-cache/i);
  assert.match(bySource.get('/manifest.webmanifest')?.[0]?.value ?? '', /no-cache/i);
  assert.match(bySource.get('/assets/(.*)')?.[0]?.value ?? '', /immutable/i);
});

test('PwaRuntime update banner includes pointer-events-auto so Reload to update is clickable', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src', 'components', 'pwa', 'PwaRuntime.tsx'),
    'utf8'
  );
  assert.match(src, /updateAvailable && \([\s\S]*?pointer-events-auto[\s\S]*?Reload to update/);
});

test('SW update lifecycle shows banner only for waiting worker, prevents reload loops, and clears across tabs', () => {
  const active = createMockWorker('activated');
  const waiting = createMockWorker('installed');
  const { registration, serviceWorkers } = createMockSwEnv(active, waiting);

  let tabAAvailable = false;
  let tabAReloads = 0;
  let allowReload = true;

  const tabA = attachServiceWorkerUpdateLifecycle({
    serviceWorkers,
    registration,
    isCustomerPortal: false,
    onUpdateAvailable: (v) => {
      tabAAvailable = v;
    },
    shouldAllowReload: () => allowReload,
    onReload: () => {
      tabAReloads += 1;
      allowReload = false;
    },
  });

  // Tab B represents a second open admin tab that did NOT click Reload
  let tabBAvailable = false;
  let tabBReloads = 0;
  const tabB = attachServiceWorkerUpdateLifecycle({
    serviceWorkers,
    registration,
    isCustomerPortal: false,
    onUpdateAvailable: (v) => {
      tabBAvailable = v;
    },
    onReload: () => {
      tabBReloads += 1;
    },
  });

  assert.equal(tabAAvailable, true);
  assert.equal(tabBAvailable, true);

  // User clicks "Reload to update" on Tab A
  assert.equal(tabA.applyUpdate(), true);
  assert.deepEqual(waiting.postedMessages, [{ type: 'SKIP_WAITING' }]);
  assert.equal(tabAAvailable, false);

  // New SW activates and controllerchange fires on both tabs
  registration.waiting = null;
  waiting.setState('activated');
  serviceWorkers.controller = waiting;
  serviceWorkers.emitControllerChange();
  serviceWorkers.emitControllerChange(); // duplicate event must not loop

  assert.equal(tabAReloads, 1);
  assert.equal(tabBAvailable, false);
  assert.equal(tabBReloads, 0);

  tabA.cleanup();
  tabB.cleanup();
});

test('Customer QR routes suppress update banners and apply waiting updates silently without mid-session reload', () => {
  assert.equal(isCustomerQrRoute('/menu/abc-restaurant'), true);
  assert.equal(isCustomerQrRoute('/menu'), true);
  assert.equal(isCustomerQrRoute('/super-admin/dashboard'), false);
  assert.equal(isCustomerQrRoute('/restaurant/orders'), false);

  const active = createMockWorker('activated');
  const waiting = createMockWorker('installed');
  const { registration, serviceWorkers } = createMockSwEnv(active, waiting);

  let available = false;
  let reloads = 0;
  const customerTab = attachServiceWorkerUpdateLifecycle({
    serviceWorkers,
    registration,
    isCustomerPortal: true,
    onUpdateAvailable: (v) => {
      available = v;
    },
    onReload: () => {
      reloads += 1;
    },
  });

  assert.equal(available, false);
  assert.equal(customerTab.applySilentUpdateIfWaiting(), true);
  assert.deepEqual(waiting.postedMessages, [{ type: 'SKIP_WAITING' }]);

  waiting.setState('activated');
  serviceWorkers.emitControllerChange();
  assert.equal(reloads, 0);
  assert.equal(available, false);

  customerTab.cleanup();
});

test('Cloudflare Pages public/_headers avoids overlapping Cache-Control on /* and caches only hashed assets immutably', () => {
  const headersPath = path.resolve(process.cwd(), 'public', '_headers');
  assert.equal(fs.existsSync(headersPath), true);
  const content = fs.readFileSync(headersPath, 'utf8');
  // /* must contain security headers without Cache-Control so /assets/* does not inherit duplicate Cache-Control
  const wildcardBlock = content.match(/^\/\*\s*\r?\n((?:[ \t]+.+\r?\n?)*)/m)?.[1] ?? '';
  assert.match(wildcardBlock, /X-Frame-Options:\s*SAMEORIGIN/);
  assert.match(wildcardBlock, /X-Content-Type-Options:\s*nosniff/);
  assert.equal(/Cache-Control:/i.test(wildcardBlock), false);

  assert.match(content, /^\/\s*\r?\n\s*Cache-Control:\s*no-cache, no-store, must-revalidate/m);
  assert.match(content, /^\/sw\.js\s*\r?\n\s*Cache-Control:\s*no-cache, no-store, must-revalidate/m);
  assert.match(content, /^\/menu\/\*\s*\r?\n\s*Cache-Control:\s*no-cache, no-store, must-revalidate/m);
  assert.match(content, /^\/manifest\.webmanifest\s*\r?\n\s*Cache-Control:\s*no-cache, must-revalidate/m);
  assert.match(content, /^\/assets\/\*\s*\r?\n\s*Cache-Control:\s*public, max-age=31536000, immutable/m);
});
