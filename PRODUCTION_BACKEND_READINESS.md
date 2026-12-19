# Production backend readiness — Phase 3

## Status

Local engineering checks **PASS** for the corrected offline scope. Production release remains **NOT READY**. No deployment, DNS change, production database access or purchase was performed. Phase 4 requires owner approval.

The product supports Pay at Restaurant and manually recorded subscription payments. Online checkout, gateway onboarding and gateway webhooks are outside the approved scope. Existing payment records and migrations remain intact. Legacy gateway implementations and their dependency remain in the repository because historical types, tests and services still reference them. The application does not mount the gateway webhook or guest checkout routers. Protected billing and onboarding endpoints reject online actions.

## Architecture

```text
Cloudflare public website / tenant frontend
          |
          | HTTPS and Socket.IO
          v
Render single Node API instance (api.buffetqr.in)
          |
          | private PostgreSQL connection, TLS as required
          v
Render Postgres
          |
          +-- encrypted backups and tested restore

Cloudinary: tenant-scoped media
SMTP / optional OTP providers: configured separately
```

Use one paid, always-on API instance initially. In-process socket rooms, revocation, caching and rate limits preclude safe multi-instance scaling today. Review shared state and a Socket.IO adapter before scaling out. Select a region close to India, preferably Singapore if available for both services, and verify actual availability and latency in the account. Existing Render blueprint is a template; account resources and credentials have not been verified.

## Cost model

Indicative USD/month before tax, workspace fees, egress, backups beyond included retention, Cloudflare paid features, email and Cloudinary usage. Illustrative INR uses 85 INR/USD as a planning assumption, not a live exchange rate. Prices reviewed 19 December 2026. Verify quotes and available regions before purchase.

| Restaurants | Illustrative configuration | USD | INR |
| --- | --- | ---: | ---: |
| 20 | $7 API + $19 Postgres + 5 GB at $0.30 | 27.50 | 2,338 |
| 50 | $25 API + $19 Postgres + 10 GB at $0.30 | 47 | 3,995 |
| 100 | $25 API + $40 Postgres + 20 GB at $0.30 | 71 | 6,035 |
| 500 | $25 API + $75 Postgres + 50 GB at $0.30 | 115 | 9,775 |

These are planning scenarios, not verified capacity or guaranteed quotes. Storage billing rules and workspace allowances may change the total. At 500 restaurants the single-process architecture is likely a constraint; obtain staging measurements and a separate scaling plan first.

For 20 restaurants assume 10 concurrent diners each, 1 menu refresh per diner per minute, 2 orders per restaurant per minute at peak, and 2 staff sockets per restaurant. This implies 200 diner sessions, 3.3 menu requests/s, 0.67 orders/s and 40 staff sockets. Scale assumptions linearly for planning only. Track CPU, memory, DB connections, p95 latency and error rates before upgrading. Local request bursts do not establish this production capacity.

Official references reviewed 19 December 2026

- [Render pricing](https://render.com/pricing)
- [Render compute examples](https://render.com/articles/render-vs-aws-amplify-pricing-the-cost-of-an-always-on-worker)
- [Render API and WebSocket hosting](https://render.com/hosting/apis)
- [Neon plans](https://neon.com/docs/introduction/plans) — usage-based compute and storage, configurable scale-to-zero on paid plans; evaluate region, connection pooling and history charges.
- [Supabase pricing](https://supabase.com/pricing) — Pro starts at $25/month with daily backups; assess extra compute and PITR separately.

Render Postgres is preferred initially for private same-region connectivity and simpler operations. Neon and Supabase are alternatives if their regional availability, recovery and total costs better fit the approved workload.

## Configuration and deployment procedure

Render backend root `backend`, build `npm ci && npx prisma generate && npm run build`, start `node dist/server.js`, one instance, health `/api/v1/health`. The blueprint currently uses npm install and a migration pre-deploy command. Review the migration plan and obtain explicit approval before enabling any production deployment or migration. Use `/api/v1/ready` to verify database readiness. Verify trusted proxy behavior, origin handling and actual WebSocket upgrades in staging.

Required configuration names include NODE_ENV, PORT, API_PREFIX, CLIENT_ORIGIN, DATABASE_URL, JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, QR_TOKEN_PEPPER and GUEST_TOKEN_SECRET. Use distinct high-entropy secrets, HTTPS origins, TLS database connections and ENFORCE_HTTPS=true. Set ENABLE_CUSTOMER_ONLINE_PAYMENTS=false. Configure APP_PUBLIC_URL, EMAIL_FROM, EMAIL_REPLY_TO, SUPER_ADMIN_NOTIFICATION_EMAILS and the existing SMTP or provider settings as needed. Configure CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET together for media. OTP settings are optional and must be validated if enabled. Never put secrets in VITE variables. Frontend needs public VITE_API_BASE_URL and VITE_SOCKET_URL pointing at the API origin as appropriate.

## Recovery and operations

Take encrypted, access-controlled backups before migrations. Test restore into a separate database, verify counts and tenant relationships, then run read-only smoke checks. Proposed initial RPO 24 hours and RTO 4 hours require owner approval and a staging drill. Daily backups alone cannot guarantee these objectives. Choose PITR if required. Keep backup retention and restoration permissions documented.

Use backwards-compatible migrations, a reviewed migration diff and staged deployment. Roll back application versions only when schema compatible. For database problems, stop writes, preserve the incident state and use a reviewed forward repair or isolated restore with owner approval. Never reset a production database.

Monitor readiness, HTTP error rate and p95 latency, socket reconnects, order failures, database connections, CPU and memory. Alert on sustained 5xx, failed readiness and backup failures. Correlate requests using request IDs. Document on-call ownership and escalation before launch.

## Local verification

- All 16 existing Prisma migrations applied to a dedicated local PostgreSQL database.
- Backup restored into a second isolated database. Synthetic restaurant/order/payment counts and joined ownership counts matched 1/1/1/1.
- Real PostgreSQL integration suite: 36 passed. Includes concurrent offline settlement and billing integrity.
- Real authenticated Socket.IO tenant check passed staff room/event isolation, guest isolation, revoked session rejection and suspension eviction.
- Manual subscription payment recorded in isolated PostgreSQL with server-calculated amount and MANUAL provider.
- Frontend 133 tests passed; backend 221 passed and 16 legacy online-gateway cases skipped as retired scope. Retired API rejection and offline ordering/KDS are tested actively. Review skipped legacy cases before any future gateway work.
- Frontend typecheck and production build, backend TypeScript build passed. Backend has no separate lint script.
- Dependency audit after updating Zod, Vitest and ws: zero reported vulnerabilities in both projects. Legacy gateway SDK remains referenced and is not an unused install.
- Pattern scan of tracked files and frontend build found no private-key, GitHub, AWS, Google or live-payment patterns in the bundle. One pre-existing test file contains synthetic gateway-looking literals. Pattern scanning is not a complete secret audit.

## Measured local baseline

On the local Windows development machine, a real API with synthetic PostgreSQL data served public-menu reads. At 20 concurrent clients, 60 requests completed with zero failures, 128 requests/s, p50 136.4 ms, p95 223.2 ms and p99 228.3 ms. At 50 clients, 50 requests completed with zero failures, 207 requests/s, p50 206.9 ms, p95 229.8 ms and p99 230.3 ms. Process RSS was 141 and 146 MiB respectively. Requests were kept below the existing per-IP limiter. These short runs do not establish production capacity or WAN latency. Offline settlement concurrency is covered separately by PostgreSQL integration tests.

A separate 20-way offline checkout burst initially returned 10 successes and 10 conflicts. Bounded randomized backoff was added to serializable transaction retries. Three subsequent runs each returned 20 successes and 20 received events. Order p95 was 1,719 / 2,247 / 1,739 ms and request-to-event p95 was 1,719 / 2,247 / 1,738 ms. The baseline scripts require NODE_ENV=test and the dedicated localhost buffetqr_phase3_test database. They create synthetic records and must never be run against production. These are short local synthetic runs. The isolated room test measured two authorized local event deliveries at 1.3 and 0.3 ms after emission.

## Release gates still pending

- Owner approval of hosting, region, cost, secrets and provisioning.
- Production read-only slug audit, backup/PITR configuration and recovery drill.
- Review legacy subscriptions with stored gateway mandates before migration; historical records are preserved and gateway-linked cancellation requires manual reconciliation.
- Cloudflare staging, DNS, wildcard TLS, API route exclusion and actual Socket.IO connectivity.
- Live email delivery and domain SPF/DKIM/DMARC verification, Cloudinary isolation, physical mobile/PWA testing.
- Staging load tests covering order creation, kitchen updates, real-time latency and reconnection under realistic traffic.
- Administrative MFA decision, proxy and rate-limit review in the deployed topology, alerting and incident ownership.
- Explicit release approval after all live gates pass.
