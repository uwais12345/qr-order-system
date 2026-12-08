# ServeQR Unified Progressive Web App

ServeQR uses one installable web app identity for the Customer, Restaurant Admin, and Super Admin portals. Each portal remains part of the existing SPA and keeps its current routing, authentication, and tenant boundaries.

## Already Implemented — Kept

- The root manifest and `/` scope already covered all three portal route families.
- Customer ordering already had optional install guidance, offline checkout protection, and Socket.IO reconnect handling.
- Staff portals already validated sessions through the existing fail-closed auth flow.
- Staff data already refreshes after Socket.IO reconnect; KDS event handling and backend business logic were not changed.

## Changes

- Updated `public/manifest.webmanifest` with one stable root app ID, a unified app description, and both 192px and 512px `any`/`maskable` icons.
- Replaced the generic cloche favicon and Apple touch icon with resized ServeQR brand assets. The generated PNGs are 192×192 and 180×180; the ICO is 32×32.
- Updated `public/sw.js` to version 2:
  - Limits caching to the app shell and known public asset paths.
  - Bypasses non-GET requests, API and health routes, Socket.IO, cross-origin requests, authorization headers, and sensitive query parameters.
  - Does not cache private, `no-store`, redirected, opaque, or non-200 responses.
  - Preserves unrelated origin caches and only removes obsolete `serveqr-*` caches.
  - Waits for explicit user consent before activating an update.
- Added one shared PWA runtime for install status, connection status, service-worker registration, update notices, and retry behavior across all portals.
- Added browser-specific installation instructions for Windows Chrome/Edge, Android Chrome, and iOS Safari. A prompt acceptance is shown as pending until `appinstalled` or standalone mode confirms installation.
- Added install actions to the Customer menu and authenticated Restaurant/Super Admin headers. The action is hidden for installed apps and unsupported/insecure contexts.
- Replaced the separate Customer offline banner with one shared offline/reconnecting/recovered status. No server-backed operations are queued.
- Scoped development cleanup to the ServeQR root `/sw.js` registration; unrelated service workers are left untouched.
- Added explicit Nginx MIME types and `no-cache` revalidation headers for the manifest and worker. Hashed assets retain immutable caching.

## Security and Realtime Preservation

- No backend APIs, payment flows, auth guards, tenant filters, or database fields were changed.
- The worker does not intercept API, Socket.IO, health, payment, or mutation requests and does not cache authenticated responses.
- Staff Socket.IO reconnect refresh and Customer reconnect/fallback behavior remain in the existing store and portal code.
- The application continues to work as a normal website without installation. A cached app shell does not bypass login or restore protected data offline.

## Verification

- `npm run lint` — passed.
- `npm test` — 79 passed, 0 failed, including PWA manifest/icon checks, worker lifecycle/cache tests, service-worker registration scoping, auth-session guards, and existing KDS/tenant tests.
- `npm run build` — passed; 2,581 modules transformed.
- `node --check public/sw.js` and `git diff --check` — passed.
- Production build artifacts include the manifest, worker, offline page, favicon, and all referenced icons.
- The Nginx config passed `nginx -t`. Local header probes returned:
  - Manifest: `application/manifest+json`, `Cache-Control: no-cache`.
  - Worker: `application/javascript`, `Cache-Control: no-cache`.
  - Maskable icon: `image/png`.
- The local production preview registered the root-scoped worker and created `serveqr-shell-v2` / `serveqr-assets-v2` caches.

## Verification Limits

- The local preview had no running backend, so browser login and authenticated portal interactions could not be completed; its API probe returned 404/502. Existing auth and route-guard unit tests passed.
- Windows Chrome/Edge native install dialogs and creation of Start Menu, desktop, or taskbar shortcuts were not exercised. Those surfaces are browser/OS-managed and were not claimed as verified.
- Real offline mode was covered with service-worker simulation, not by disconnecting a user browser. Physical Android/iOS devices and a deployed HTTPS origin were not tested.
- Production HTTPS must be provided by the deployment’s external TLS terminator; the bundled Nginx serves HTTP behind the existing local deployment boundary.
