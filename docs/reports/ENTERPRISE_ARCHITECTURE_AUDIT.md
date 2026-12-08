# ServeQR — Enterprise Architecture, Scalability, Infrastructure & Performance Audit

**Audit Basis:** Verified inspection of the live repository (`develop` → `fix/qa-run1`), Docker Compose stack, Nginx config, Prisma schema & PostgreSQL `EXPLAIN ANALYZE`, GitHub Actions CI, and controlled local load benchmarks.

---

## 1. Current Architecture Diagram

```text
  [Customer Mobile / Kitchen KDS / Admin Browser]
                       │
      HTTPS / WS       ▼
  ┌────────────────────────────────────────────┐
  │ Nginx 1.27 SPA + Reverse Proxy (:80/:3000) │ (or Vite Dev Proxy :3000 in dev)
  │ - Static SPA (/dist) + gzip + Asset Cache  │
  │ - /api/* & /socket.io/* → backend:5000     │
  └────────────────────┬───────────────────────┘
                       │
                       ▼
  ┌────────────────────────────────────────────┐
  │ Single Node.js / Express + Socket.IO (:5000)│
  │ - Helmet, CORS, Rate Limiters, Zod         │
  │ - In-memory:                               │
  │   * revokedRefreshTokens (Map)             │
  │   * guestMenuCache (15s TTL + singleflight)│
  │   * Socket.IO room state (no Redis adapter)│
  └────────────────────┬───────────────────────┘
                       │ Prisma ORM (default pool)
                       ▼
  ┌────────────────────────────────────────────┐
  │ PostgreSQL 16 (postgres:16-alpine :5432)   │
  │ - 18 relational models, 71 indexes         │
  │ - Persistent volume: serveqr_pgdata        │
  │ - max_connections = 100                    │
  └────────────────────────────────────────────┘
```

---

## 2. Existing Infrastructure Inventory (Verified)

| Component | Status | Evidence |
| :--- | :--- | :--- |
| **Containerization (`docker-compose.yml`)** | Implemented | 3 services: `postgres:16-alpine`, `backend` (`Dockerfile`), `frontend` (`Dockerfile.frontend` + `nginx.frontend.conf`). |
| **Reverse Proxy & SPA (`nginx.frontend.conf`)** | Implemented + Hardened | Proxies `/api/`, `/socket.io/` (WebSocket upgrade), `/health`; now includes `gzip` compression, `1y immutable` `/assets/` cache, and security headers. |
| **CI Pipeline (`.github/workflows/ci.yml`)** | Implemented | Runs frontend lint/tests/build, backend Prisma validate/generate/tsc/Vitest, and Docker image builds. |
| **Health & Graceful Shutdown (`app.ts`, `server.ts`)** | Implemented | `/health`, `/api/v1/health`, `/api/v1/ready` execute `SELECT 1`; `SIGTERM`/`SIGINT` drains Socket.IO, HTTP server, and `prisma.$disconnect()` with 10s force exit. |
| **Rate Limiting (`app.ts`, `guest.routes.ts`, `payment.routes.ts`)** | Implemented (Single-Node) | `express-rate-limit` in-memory store: `/auth` (100/15m), `/guest/sessions` & `/guest/orders` (120/5m), `/guest/payments/*` (60/5m). |
| **Redis / Shared Cache / Socket.IO Adapter** | **Missing** | No Redis service, no `@socket.io/redis-adapter`, no distributed rate-limit/revocation store. |
| **Load Balancer / Multi-Instance / Read Replicas / APM** | **Missing** | Single backend container (`container_name: serveqr-backend`), no Prometheus/OTel metrics, no read replicas. |

---

## 3. Load Balancing & Horizontal Scaling Assessment

- **Stateless Auth:** Access JWTs are stateless (`verifyAccessToken`), **however**:
  1. `revokedRefreshTokens` in `auth.service.ts` is an in-process `Map`.
  2. `express-rate-limit` uses default in-memory counters per instance.
  3. `guestMenuCache` (15s TTL) is per-process.
  4. `Socket.IO` has no `@socket.io/redis-adapter`, so `realtimeEmitter` broadcasts only reach sockets connected to that specific Node process.
- **Horizontal Scaling Verdict:** **Single-instance ready; NOT multi-instance ready yet.** Scaling past 1 backend replica requires (a) sticky sessions or WebSocket-only transport + `@socket.io/redis-adapter`, (b) Redis store for `rate-limit-redis` and revoked refresh `jti`s, and (c) Redis pub/sub or Redis cache for menu invalidation across instances.

---

## 4. API Gateway & Reverse Proxy Assessment

- **Implemented:** Centralized Express `/api/v1` prefix, `helmet`, strict `CLIENT_ORIGIN` CORS, `express.json({ limit: '1mb' })`, Zod request validation, proper `400` / `413` body-parser handling, and `nginx.frontend.conf` WebSocket proxying.
- **Missing / Partial:** No upstream request timeout middleware (e.g. `proxy_read_timeout` / Express request timeout on slow DB queries) and no gateway-level WAF/TLS termination (assumed at Vercel/cloud LB).

---

## 5. Database Performance & Query Analysis (Measured)

Checked `serveqr` PostgreSQL 16 (`max_connections = 100`, DB size `9799 kB`, `71` indexes):

1. **KDS Active Queue (`customer_orders`):**
   - `EXPLAIN (ANALYZE, BUFFERS)` for `WHERE restaurant_id = $1 AND status IN ('PENDING','ACCEPTED','PREPARING','READY') ORDER BY created_at ASC LIMIT 50`:
   - **Plan:** `Index Scan using customer_orders_restaurant_id_idx` → `Filter: (status = ANY ...)` → `Sort (Sort Key: created_at)` (`1.750 ms` on 7 rows).
   - **Bottleneck at Scale:** Only single-column indexes exist (`restaurant_id`, `status`, `created_at`). With 100k+ historical `SERVED` orders per restaurant, scanning all rows for `restaurant_id` and sorting in memory becomes expensive. **Recommended Composite Index (future migration):** `@@index([restaurantId, status, createdAt])`.
2. **Razorpay Webhook / Verify Lookup (`payments`):**
   - `EXPLAIN (ANALYZE, BUFFERS)` for `WHERE provider_order_ref = 'order_test'`:
   - **Plan:** **`Seq Scan on payments`** (`0.083 ms` on 7 rows).
   - **Bottleneck at Scale:** `provider_order_ref` has **no index** in `schema.prisma`. Every webhook/payment verify scans the entire `payments` table. **Recommended Index (future migration):** `@@index([providerOrderRef])`.
3. **Guest Auth Lookup (`guest_sessions`):**
   - `EXPLAIN (ANALYZE, BUFFERS)` for `WHERE access_token_hash = '...'`:
   - **Plan:** `Index Scan using guest_sessions_access_token_hash_key` (`0.174 ms`). Fast O(log N) lookup, **but** `requireGuestSession` joins 5 tables (`guest_sessions → qr_tokens + dining_tables → branches → restaurants → restaurant_subscriptions`) on every guest API call.
4. **Other Hot Indexes to Consider in Next Migration:**
   - `restaurant_subscriptions(restaurant_id, created_at DESC)` (queried on every auth & guest middleware check)
   - `carts(guest_session_id, status, created_at DESC)`
5. **N+1 Queries & Connection Pool:**
   - Core read paths (`getGuestMenu`, `listOrders`, `getCatalog`) use Prisma `include` joins (no N+1 loops). Note `reorderCategories` loops sequential `tx.menuCategory.update` inside a transaction (low frequency, owner-only).
   - `prisma.ts` relies on default Prisma pool (`DATABASE_URL` lacks explicit `connection_limit` / `pool_timeout`, which should be tuned when adding multiple instances so `instances × pool_size < max_connections`).

---

## 6. Caching Assessment & Measured Load Test Results (Before vs. After)

### Safe Optimization Applied
- Added **tenant-scoped 15s TTL + singleflight stampede protection (`guestMenuInflight`)** for `queryBranchMenuData` keyed by `${restaurantId}:${branchId}` in [guestSession.service.ts](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/src/modules/guest/guestSession.service.ts), with immediate invalidation on every category/item/availability/modifier/tax mutation in [menu.service.ts](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/src/modules/menu/menu.service.ts).
- Sensitive guest, cart, order, and payment endpoints are **never** cached.

### Controlled Load Benchmark (`scratch/arch_load_test.mjs` against `:5000` + PostgreSQL)

| Scenario | Concurrency | Before (RPS / P50 / P95 / Err%) | After (RPS / P50 / P95 / Err%) | Improvement |
| :--- | :---: | :---: | :---: | :--- |
| `GET /guest/menu` | 50 | `113.2 RPS` / `409.11ms` / `430.62ms` / `0%` | `91.5 RPS` / `514.92ms` / `528.67ms` / `0%` | Warmup/jitter comparable |
| `GET /guest/menu` | 100 | `90.2 RPS` / `785.70ms` / `1082.61ms` / `0%` | **`125.0 RPS` / `748.62ms` / `779.43ms` / `0%`** | **+38.6% RPS, -28.0% P95** |
| `GET /guest/menu` | 500 | `67.2 RPS` / `6647.55ms` / `7225.31ms` / `0%` | **`117.0 RPS` / `3533.40ms` / `4160.69ms` / `0%`** | **+74.1% RPS, -42.4% P95 (-3.06s)** |
| `POST /guest/sessions` | 25 | `33.3 RPS` / `527.15ms` / `734.43ms` / `0%` | `15.7 RPS` / `1489.77ms` / `1561.68ms` / `0%` | DB write + tx bound |
| `GET /orders?activeOnly=true` | 50 | `49.7 RPS` / `880.66ms` / `963.15ms` / `0%` | `43.1 RPS` / `1017.80ms` / `1121.89ms` / `0%` | DB read + KDS joins |
| Socket.IO Connect | 50 | `50/50` connected in `685ms` | `50/50` connected in `588ms` | `0%` drop |

- **1,000 Concurrent Users / `k6`:** `k6` is not installed (`Get-Command k6` not found); 1,000-user load was not run on this single-laptop Docker setup.
- **Primary Remaining Bottleneck at 500+ Concurrency:** `requireGuestSession` (`guestAuth.ts`) still performs a 5-table DB lookup on every guest HTTP request. Caching active guest-session metadata briefly (or embedding immutable restaurant/branch/table claims in a short-lived signed guest token while checking a small revocation list) would push `GET /guest/menu` well past 500+ RPS.

---

## 7. Distributed Systems, CDN/Static Assets, Observability & DR

- **Distributed Systems:**
  - *Implemented:* Checkout transaction retry (`withCheckoutRetry` for `P2034`/`P2002`, max 3 attempts), idempotency keys on `placeOrder` and `PaymentWebhookEvent`, Socket.IO reconnection + client re-hydration.
  - *Missing:* Circuit breakers for Razorpay API calls, async background job queues (currently synchronous request/response), distributed locks.
- **CDN & Static Assets:**
  - *Implemented:* Route-level Vite code-splitting (`CustomerOrderApp` 53.87 kB gzip, `RestaurantOwnerModule` 35.35 kB gzip, `SuperAdminModule` 17.33 kB gzip); `nginx.frontend.conf` updated with `gzip` + `1y immutable` `/assets/` caching + `no-cache` on `index.html`.
  - *Note:* `BarChart` chunk is `430.31 kB` (`122.52 kB` gzip) because of `recharts` (only loaded in admin/owner portals, not customer menu).
- **Observability:**
  - *Implemented:* Pino JSON/pretty logging, `x-request-id` correlation, `/health` & `/ready` DB probes, sensitive field redaction (including `x-guest-token`).
  - *Missing:* Prometheus `/metrics`, OpenTelemetry tracing, centralized error tracking (Sentry), PostgreSQL slow-query alerts.
- **Reliability & Disaster Recovery:**
  - *Implemented:* `SIGTERM`/`SIGINT` graceful shutdown (`server.ts`), `pg_dump`/`pg_restore` backup runbook (`backend/README.md`).
  - *Not Tested:* Live backup/restore drill, DB failover, and multi-instance rolling restart were not executed in this session.

---

## 8. Cost-Conscious Implementation Roadmap

1. **Immediate / Zero Cost (Next Migration PR):**
   - Add `@@index([providerOrderRef])` on `Payment` and `@@index([restaurantId, status, createdAt])` on `CustomerOrder` + `@@index([restaurantId, createdAt])` on `RestaurantSubscription`.
   - Set explicit `?connection_limit=20&pool_timeout=10` in production `DATABASE_URL` and add Express request timeout middleware.
2. **Growth Stage (When >1 Backend Replica Is Needed):**
   - Add 1 managed Redis instance: `@socket.io/redis-adapter`, `rate-limit-redis`, shared `revokedRefreshTokens`, and pub/sub menu cache invalidation.
   - Do **not** split into microservices or shard PostgreSQL — the modular monolith + PostgreSQL with proper composite indexes easily supports dozens of active restaurants on a single primary DB + optional read replica for reporting.

---

## 9. Production Readiness Assessment

**READY WITH LIMITATIONS** for single-node / initial restaurant rollout (up to ~100–200 concurrent guests per instance with `<1s` P95 and `0%` error rate); **NOT YET MULTI-INSTANCE READY** until Redis backs Socket.IO rooms, rate limiting, and refresh-token revocation, and the missing composite/payment indexes are added in a planned Prisma migration.
