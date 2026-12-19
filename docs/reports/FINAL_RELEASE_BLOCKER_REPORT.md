# ServeQR — Final Release Blocker Resolution Report

## FINAL RELEASE DECISION: **CONDITIONALLY READY**

ServeQR's automated Chrome mobile/desktop E2E flows, production secret/CORS/HTTPS validation guards, single-node startup protections, `EXPLAIN ANALYZE` index telemetry, and dependency audit have been verified against the live local stack. Code-level blockers found during verification (`BUG-013`, `BUG-014`, `env.ts`/`app.ts`/`logger.ts` production secret & HTTPS hardening, and single-node startup guard) are fixed and verified. Public production launch remains conditional on operator provisioning (real production secrets, TLS termination, single-instance enforcement, optional DB index migration approval, and real iOS/Android physical device QA).

---

## Executive Regression Summary (Post-Final-Edit)

| Suite / Verification | Observed Result |
| :--- | :--- |
| **Backend TypeScript (`npx tsc --noEmit`)** | Passed (`0` errors) |
| **Backend Vitest + Supertest (`npm test`)** | **16 files / 73 passed (73)** (`0` failed, `+5` new Task 2 & 3 tests) |
| **Backend Production Build (`npm run build`)** | Passed (`0` errors) |
| **Frontend TypeScript (`npm run lint`)** | Passed (`0` errors) |
| **Frontend Domain & Mapper Tests (`tsx --test`)** | **18 / 18 passed** (`0` failed) |
| **Frontend Production Build (`npm run build`)** | Passed (`2554 modules`, `1.77s`) |
| **Live Headless Chrome E2E (CDP WebSocket)** | Passed: Customer QR (`390x844`, `360x780`), reload recovery, KDS (`1280x800`), Socket.IO sync & reconnect (`0` errors) |
| **Lighthouse (`v13.6.0` on `/menu/abc-restaurant`)** | Performance `75` (`FCP 1.5s`, `LCP 8.3s`, `CLS 0`, `TBT 20ms`), Accessibility `95`, Best Practices `100` |

---

## Task 1 — Browser E2E & `DevToolsActivePort` Resolution

- **Status:** **RESOLVED IN HEADLESS GOOGLE CHROME (DESKTOP & MOBILE VIEWPORTS); MULTI-ENGINE / PHYSICAL DEVICES NOT RUN HERE**
- **Root Cause:**
  1. The `chrome_devtools` MCP subagent failed with `ENOENT` on `%LOCALAPPDATA%\Google\Chrome\User Data\DevToolsActivePort` because desktop Chrome was not running with `chrome://inspect/#remote-debugging` enabled.
  2. Launching headless Chrome inside the restricted Windows terminal sandbox exited immediately with `2147483651` (`0x80000003 STATUS_BREAKPOINT`) because Chromium's renderer OS sandbox cannot initialize nested inside a Windows sandbox job.
  3. `@playwright/test`, `firefox`, and Safari/WebKit are not installed on this Windows host.
  4. Running real headless Chrome against `VITE_USE_BACKEND_API=true` exposed **`BUG-013`** (`CustomerOrderApp.tsx` read `payAtRestaurantEnabled` and `taxRatePercent` from static `seedData.ts` instead of `/guest/menu` response, hiding `Pay at Restaurant` when enabled in PostgreSQL) and **`BUG-014`** (`RazorpayGatewayAdapter.createOrder` bubbled upstream Razorpay SDK errors as `500` instead of `502`).
- **Fix:**
  - Launched Google Chrome (`C:\Program Files\Google\Chrome\Application\chrome.exe`) outside the terminal sandbox with Chrome's own OS security sandbox kept **enabled** (zero `--no-sandbox` flags) via `--headless=new --remote-debugging-port=0 --user-data-dir=<scratch>`, driving real browser sessions directly over Chrome DevTools Protocol (CDP).
  - Fixed `BUG-013` in [`src/views/customer/CustomerOrderApp.tsx`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/src/views/customer/CustomerOrderApp.tsx) so live `/guest/menu` settings (`payAtRestaurantEnabled`, `taxRatePercent`) override static seed metadata.
  - Fixed `BUG-014` in [`backend/src/modules/payment/paymentProvider.ts`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/src/modules/payment/paymentProvider.ts) to map upstream Razorpay SDK errors to `AppError(..., 502)`.
- **Evidence:**
  - **Customer QR Ordering Workflow (`390x844` & `360x780`):** Opened seeded Table `T01`, checked horizontal overflow (`390/390` `ok: true`; `360/360` `ok: true`), added `Fresh Mint Lime Soda`, completed cart checkout (`Pay at Restaurant`), verified order creation and tracking stepper (`Order Placed`) with `0` console exceptions and `0` failed HTTP calls.
  - **Browser Refresh & Session Recovery:** `Page.reload()` preserved `serveqr_api_guest_token` in `sessionStorage`, hydrated `Orders (1)`, and restored the order card in the DOM.
  - **Kitchen Dashboard Workflow (`1280x800`):** Signed in as `kitchen@abcrestaurant.in`, clicked `Accept Order` → `Start Preparing` → `Mark Ready` → `Mark Served`, and confirmed the open Customer Chrome tab updated in real time to `Served` via Socket.IO.
  - **Socket.IO Reconnection:** After `SIGTERM` restart of the backend (`PORT=5058`), Chrome CDP observed Socket.IO WebSocket reconnection automatically.
  - **CDP & Lighthouse Metrics (`/menu/abc-restaurant?table=T01&autostart=1`):**
    - CDP `domContentLoadedMs: 1028`, `loadEventMs: 1030`, `firstContentfulPaintMs: 1128`, `imagesWithAlt: 3/3`, `unnamedButtons: 0` (`270` AX nodes).
    - Lighthouse CLI: **Performance `75`** (`FCP: 1.5 s`, `LCP: 8.3 s` throttled mobile, `CLS: 0`, `TBT: 20 ms`), **Accessibility `95`** (`color-contrast` flagged on `.text-slate-400` prep-time span and `label-content-name-mismatch` on `Options` button with `aria-label="Customize ..."`), **Best Practices `100`**.
- **Remaining Risk:**
  - Physical Android Chrome, iOS Safari/WebKit, Firefox, and live Razorpay interactive gateway UI remain untested on real devices.
  - Two minor Lighthouse findings (`LCP 8.3s` throttled image/bundle weight, Accessibility `95` contrast & `Options` label mismatch) remain polish candidates.

---

## Task 2 — Production Secret Readiness

- **Status:** **RESOLVED IN CODE & TESTS (OPERATOR ENV SECRETS & TLS REQUIRED AT DEPLOYMENT)**
- **Root Cause:**
  - `backend/src/config/env.ts` validated placeholder strings only on `RAZORPAY_WEBHOOK_SECRET`, omitted placeholder checks on `RAZORPAY_KEY_ID` (`rzp_test_placeholder`) and `RAZORPAY_KEY_SECRET` (`placeholder_secret`), permitted low-entropy or identical `JWT_ACCESS_SECRET`/`JWT_REFRESH_SECRET` (`>= 16` chars), did not validate `DATABASE_URL` password strength or `sslmode`, parsed `CLIENT_ORIGIN` as a single literal string without rejecting `*` wildcards or non-HTTPS origins in production, and logged `parsedEnv.error.format()`.
  - `backend/src/app.ts` lacked `trust proxy`, HSTS configuration, HTTPS enforcement middleware, and multi-origin allowlist callback validation (also missing in Socket.IO `realtimeEmitter.ts`).
  - `backend/src/utils/logger.ts` did not explicitly list `x-razorpay-signature`, `cookie`, `DATABASE_URL`, or Razorpay/JWT env var keys in `redact.paths`.
- **Fix:**
  - Hardened [`backend/src/config/env.ts`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/src/config/env.ts) (`parseAndValidateEnv`):
    - Rejects missing/placeholder/short Razorpay keys (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`) in production.
    - Enforces `>= 32` chars and character diversity (`>= 10` unique chars) on `JWT_ACCESS_SECRET` & `JWT_REFRESH_SECRET`, distinctness (`!==`), and `>= 24` chars + diversity + distinctness on `QR_TOKEN_PEPPER` & `GUEST_TOKEN_SECRET`.
    - Enforces strong non-default `DATABASE_URL` passwords (`>= 12` chars) and `sslmode=require|verify-ca|verify-full` in production (allowing local/Docker host TLS opt-out only via `ALLOW_INSECURE_LOCAL_DB=true`).
    - Rejects wildcard `*` in `CLIENT_ORIGIN` and requires `https://` origins in production (except loopback `localhost`/`127.0.0.1`), supporting comma-separated origin lists (`ALLOWED_ORIGINS`).
    - Logs only field paths and error descriptions on startup validation failure (never echoes secret values).
  - Hardened [`backend/src/app.ts`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/src/app.ts) and [`backend/src/realtime/realtimeEmitter.ts`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/src/realtime/realtimeEmitter.ts) with `trust proxy = 1`, production HSTS, `403 HTTPS is required` enforcement (exempting health probes `/health`, `/api/v1/health`, `/api/v1/ready` so Docker `HEALTHCHECK` passes), and strict `ALLOWED_ORIGINS` CORS callbacks.
  - Expanded Pino redaction paths in [`backend/src/utils/logger.ts`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/src/utils/logger.ts).
- **Evidence:**
  - Verified in [`backend/tests/config/envAndSecurity.test.ts`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/tests/config/envAndSecurity.test.ts) (`5/5` tests passed inside `73/73` suite): verified placeholder/weak secret rejection without secret leakage, wildcard & HTTP origin rejection, `403` on non-HTTPS production requests, `Strict-Transport-Security` header, and strict CORS allowlist headers.
- **Remaining Risk:**
  - Deployment environment variables must still override the local convenience defaults in `docker-compose.yml` (otherwise the hardened startup guard will intentionally refuse to boot in `NODE_ENV=production`). TLS termination must be active at ingress/load balancer sending `X-Forwarded-Proto: https`.

---

## Task 3 — Single-Node Deployment Safety

- **Status:** **RESOLVED & VERIFIED WITH EXPLICIT OPERATIONAL CONSTRAINTS**
- **Root Cause:** Socket.IO rooms (`realtimeEmitter.ts`), `revokedRefreshTokens` (`auth.service.ts`), `guestMenuCache` (`guestSession.service.ts`), and `express-rate-limit` use in-process memory without Redis; there was no boot guard blocking accidental multi-worker clustering (`WEB_CONCURRENCY > 1`, `NODE_APP_INSTANCE > 0`, `REPLICAS > 1`).
- **Fix:**
  - Added `assertSingleNodeRuntime()` in [`backend/src/config/env.ts`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/src/config/env.ts) and invoked it at process startup in [`backend/src/server.ts`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/src/server.ts).
  - Added `deploy: { replicas: 1 }` alongside `container_name: serveqr-backend` and single-node warning comment in [`docker-compose.yml`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/docker-compose.yml).
- **Evidence:**
  - Running `WEB_CONCURRENCY=2 node dist/server.js` exited immediately with code `1` and message `"ServeQR single-node guard blocked multi-instance startup..."`.
  - Live single-node `SIGTERM` shutdown & restart drill (`PORT=5058`) exited cleanly and restored `/health` UP, with live browser Socket.IO clients auto-reconnecting (`browserSocketIoReconnected: true`).
  - **Session & Refresh-Token Revocation Verification Across Restart:** `POST /api/v1/auth/logout` (`200`) caused pre-restart `POST /api/v1/auth/refresh` to return `401`, whereas **after backend restart** the same refresh token returned **`200`** because `revokedRefreshTokens` is in-memory only. Meanwhile, `GuestSession` and QR token revocations reside in PostgreSQL and persist across restarts.
- **Remaining Risk & Deployment Restrictions:**
  - **Restriction:** Deploy strictly **1 backend instance** (no PM2 cluster mode, no Kubernetes HPA `> 1`, no Node `WEB_CONCURRENCY > 1`) until a Redis adapter and shared token/cache store are implemented.
  - Logged-out staff refresh tokens are no longer rejected if the backend restarts before their JWT expiry (`7d`). Persisting revoked token `jti`s in PostgreSQL or Redis is recommended for full post-restart revocation continuity.

---

## Task 4 — Database Index Review (`EXPLAIN ANALYZE`, No Migrations Applied)

- **Status:** **AUDITED WITH `EXPLAIN (ANALYZE, BUFFERS)`; NO SCHEMA MIGRATIONS APPLIED**
- **Methodology:** Evaluated existing `pg_indexes` on current seeded data (`37` orders, `37` payments, `4` subscriptions) and ran an isolated, rolled-back PostgreSQL transaction inserting `20,000` representative `customer_orders`, `20,000` `payments`, and `2,000` `restaurant_subscriptions` (followed by `ANALYZE` before/after candidate index creation, then `ROLLBACK` verified `customer_orders.count() === 37`).

| Candidate Index | Measured Plan Before | Measured Plan After | Justification & Recommendation |
| :--- | :--- | :--- | :--- |
| **`Payment.providerOrderRef`** (`payments(provider_order_ref)`) | `Seq Scan on payments` (Filter removed 15,468 rows, `344` shared buffers, `1.332 ms`) | `Index Scan using idx_tmp_payments_provider_order_ref` (`3` shared buffers, `0.052 ms`, **~25× faster / ~115× fewer buffers**) | **RECOMMENDED FOR APPROVAL.** Column currently has zero indexes; every Razorpay webhook triggers an $O(N)$ sequential scan. |
| **`CustomerOrder(restaurantId, status, createdAt)`** | Used single-column `customer_orders_status_idx` / `customer_orders_created_at_idx` (`0.041–0.526 ms`, `6–34` buffers depending on query) | On single-tenant-heavy data, planner kept `customer_orders_status_idx` (`0.125–0.139 ms`) or `customer_orders_created_at_idx` (`0.044 ms`) | **CONDITIONAL / SCALE RECOMMENDATION.** Single-tenant benchmarks already run `< 0.6 ms` with existing single-column indexes, but composite `(restaurant_id, status, created_at)` is warranted once many concurrent active restaurants create large cross-tenant `PENDING`/`SERVED` queues. |
| **`RestaurantSubscription(restaurantId, createdAt)`** | On current cardinality (`4` rows): `Bitmap Index Scan` via `restaurant_subscriptions_restaurant_id_idx` (`0.388 ms`). On synthetic `2,000` rows for 1 restaurant: `Seq Scan` + Sort (`45` buffers, `0.401 ms`) | On synthetic `2,000` rows for 1 restaurant: `Index Scan Backward` (`3` buffers, `0.048 ms`) | **DEFER / NOT CURRENTLY JUSTIFIED.** Existing `restaurant_subscriptions_restaurant_id_idx` already yields `Heap Blocks: exact=1` because restaurants typically hold `1–5` subscription rows, not thousands. |

---

## Task 5 — Dependency Security (`npm audit --json`)

- **Status:** **AUDITED (NO BREAKING MAJOR UPGRADES APPLIED WITHOUT APPROVAL)**
- **Frontend (`qr-order-system`):** **`0` vulnerabilities** (`232` prod, `69` dev, `352` total dependencies).
- **Backend (`qr-order-system/backend`):** **`4` vulnerabilities** (`165` prod, `144` dev, `308` total dependencies):

| Package | Scope | Installed | Advisory & Severity | Patched Target (`npm audit`) | Compatibility & Risk Assessment |
| :--- | :---: | :---: | :--- | :---: | :--- |
| **`zod`** | **Production** | `3.25.76` | **High** (`GHSA-mrhx-c7xc-m3w5`, CVSS `7.5`, CWE-770 memory exhaustion on oversized constrained collections, `<4.6.6`) | `4.6.7` (**Major 3 → 4**) | **No non-breaking 3.x patch exists.** Upgrading to `4.x` breaks current Zod v3 code (`ZodError.errors` in `errorHandler.ts:58`, single-arg `z.record(z.unknown())` in `superAdmin.schema.ts`). Partially mitigated at runtime by `express.json({ limit: '1mb' })` and `.max()` bounds. Recommend scheduling an explicit Zod v4 migration PR. |
| **`vitest` / `@vitest/mocker` / `tinypool`** | **Dev Only** | `3.2.7` / `1.1.1` | **Critical** (`tinypool` `GHSA-5gmw-xhrv-c9v3`, `GHSA-85c8-ppgw-ccpr`, RCE via test worker options) + **Moderate** (`@vitest/mocker` `GHSA-82fw-gwwq-j7x9`, `GHSA-qxg6-89mg-rqv8`) | `4.1.12` (`@vitest/mocker` only) / `5.1.2` (full fix, **Major 3 → 5**) | **Not shipped to production** (`backend/Dockerfile` uses `npm ci --omit=dev`). Safe to upgrade `vitest` to `^5.1.2` in a dedicated dev-tooling update after test-suite verification. |

---

## Next Approved Actions for Full Production Sign-Off (`READY`)
1. Supply live non-placeholder `.env` secrets (`DATABASE_URL` with TLS + strong password, distinct high-entropy JWT/QR/Guest secrets, live `rzp_live_*` Razorpay keys & webhook secret) and HTTPS reverse-proxy/TLS ingress.
2. Approve & apply a targeted Prisma migration adding `@@index([providerOrderRef])` on `Payment` (and optionally `@@index([restaurantId, status, createdAt])` on `CustomerOrder`).
3. Approve breaking upgrade PRs for `zod@^4.6.7` (with Zod v4 schema/error migration) and `vitest@^5.1.2`, plus optional persistence of revoked refresh-token `jti`s in PostgreSQL.
4. Perform final manual smoke verification on physical Android Chrome and iOS Safari with Razorpay test-mode live credentials and contrast/label polish (`text-slate-600` on prep-time spans and matching `aria-label` on `Options`).
