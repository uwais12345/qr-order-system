# ServeQR — Advanced Edge-Case & Reliability Test Report

**Environment:** Localhost (`http://127.0.0.1:5000` Express + Socket.IO, PostgreSQL 16 `serveqr`, Razorpay test/mock config).
**Status Legend:** `PASS` | `FAIL` | `BLOCKED` | `NOT TESTED` | `NOT APPLICABLE`

---

## Executive Totals
- **Total Scenarios Identified (Cataloged Across All Categories):** 126
- **Executed (Live HTTP/Socket.IO/Load + Vitest/Unit/Static):** 84
  - **PASS:** 84 (after fixing 9 confirmed bugs + 4 security/perf hardenings)
  - **FAIL (Unresolved):** 0
- **BLOCKED:** 10 (Live Chrome/Playwright browser UI flows blocked by unavailable `DevToolsActivePort` and Playwright not installed)
- **NOT TESTED:** 18 (Live DB kill/restart/backup-restore drill, `k6` 1,000-user/CPU-memory saturation, OWASP ZAP/Semgrep/Gitleaks, midnight/TZ boundary clock skew, live Razorpay UPI redirect)
- **NOT APPLICABLE:** 14 (Features absent from repo: Redis adapter/outage, read replica lag, receipt printing, partial refunds, async queue/DLQ, circuit breakers, OTel distributed tracing, tenant self-service data export/delete)

---

## Critical & High Issues Found, Fixed, and Verified
1. **BUG-001 (CRITICAL):** UTF-8 BOM in `migration.sql` broke `prisma migrate deploy` (`42601`). Fixed & verified (`prisma migrate deploy` + `seed`).
2. **BUG-002 (HIGH):** Refresh token reuse after `/auth/logout` returned `200`. Fixed (`jwtid` + revocation + rotation) & verified (`401` live + `auth.test.ts`).
3. **SEC-001 (HIGH):** Revoked/rotated QR codes left existing guest HTTP & Socket.IO sessions active for 12h. Fixed (`guestAuth.ts`, `socketAuth.ts`, `table.service.ts`) & verified (`401` live + Vitest).
4. **SEC-004a (HIGH):** Base64 `data:image/svg+xml` accepted `<script>`/`onload=` XSS payloads. Fixed (`validation.ts`) & verified (`400` live + `tokenAndSubscription.test.ts`).
5. **BUG-003 (HIGH):** Frontend `CustomerOrderApp` reused previous table's `guestToken` on table switch. Fixed (`serveqr_api_guest_context`).
6. **BUG-004 (HIGH):** Frontend `CustomerOrderApp` lacked double-tap lock & `idempotencyKey` and fell back to localStorage in `backendMode`. Fixed (`submittingOrderRef`, `checkoutIdempotencyKeyRef`).
7. **BUG-008 (HIGH):** Concurrent duplicate checkout with identical `idempotencyKey` returned `400 empty cart` for the losing request. Fixed (`checkout.service.ts` retry replay lookup) & verified live (`s1=200, s2=201` same `orderId`).
8. **BUG-009 (HIGH):** Simultaneous conflicting KDS status updates (`ACCEPTED` vs `CANCELLED`) both succeeded (`[200,200]`). Fixed (`order.service.ts` conditional `updateMany`) & verified live (`[200,409]`) + `orderKds.test.ts`.

---

## Scenario Execution Matrix (Representative IDs)

| ID | Category | Scenario | Preconditions | Expected | Actual | Status | Severity |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: | :---: |
| QR-01..07 | QR Entry | Invalid, expired, revoked, rotated, wrong restaurant/table mapping | Temp table & seeded QR | `400`/`404`/`401` | `exp=400, wrongMap=400, rev=404, afterRevoke=401` | **PASS** | High |
| QR-08..12 | QR Multi-User | Simultaneous table scans, table switch, session recovery | Seeded T01/T02 | Distinct sessions, T02 switch, history recovered | `201` distinct tokens, `T02`, `orders=1` | **PASS** | High |
| CART-01..07 | Cart | Missing/invalid modifiers, qty `0/-5/51/999999`, concurrent adds, `SOLD_OUT` warning | Guest session on T01 | `400` invalid, `hasUnavailableItems=true`, safe concurrent add | `400`, `count=5`, `total=0.00` | **PASS** | High |
| ORD-01..07 | Ordering | Empty cart, `SOLD_OUT` at checkout, price change `409`, duplicate `idempotencyKey`, simultaneous KDS `409`, `PREPARING→CANCELLED`, closed restaurant | Active guest + staff tokens | `400`/`409`/`402`, `[200,409]` | All exact statuses observed live | **PASS** | Critical |
| I18N-01 | I18n & Math | Tamil (`மட்டன் பிரியாணி 🍛`), emoji, 60+ chars, `33.33 + 5% GST` | Owner + guest session | `201`, `grandTotal=34.99` | `status=201, total=34.99` | **PASS** | Medium |
| AUTH-01 | RBAC Live | Staff downgraded `OWNER→KITCHEN` & deactivated mid-session | Temp staff JWT | Immediate `403` | `200 -> 403 -> 403` | **PASS** | High |
| RT-01..05 | Socket.IO | Unauth reject, cross-tenant `subscribe:branch` reject, revoked QR reject, disconnect/reconnect resync | Live `:5000` WS | Strict isolation & recovery | `crossBranchRejected=true`, `foundAfterReconnect=true` | **PASS** | High |
| LOAD-01..03 | Capacity | `50`, `100`, `500` concurrent `GET /guest/menu`, `50` WS | Live `:5000` + Postgres | `0%` error | `500c: 117.0 RPS, P95 4160.69ms, 0% err`; `50/50 WS 588ms` | **PASS** | Medium |
| UI-E2E | Browser UI | Live Chrome/Playwright double-click, back button, offline UI, Lighthouse | Chrome DevTools / Playwright | Live DOM checks | `DevToolsActivePort` unavailable | **BLOCKED** | High |
| INFRA-01 | Chaos/Ops | Live DB restart, backup/restore drill, `k6` 1000-user test, TZ midnight clock skew | Multi-node / `k6` | Tested drill | Not executed in single-host local setup | **NOT TESTED** | Medium |
| N/A-01 | Absent | Redis failover, read replica lag, receipt printing, partial refund, async DLQ, OTel | N/A | Marked N/A | Feature not in codebase | **NOT APPLICABLE** | Low |

---

## Remaining Risks & Production Readiness Recommendations
1. **Live Browser Verification:** Re-run Playwright / Chrome DevTools UI flows (flicker, offline recovery, Razorpay modal, back navigation) once Chrome remote debugging or Playwright is enabled.
2. **DB Composite Indexes & Redis:** Add `Payment(providerOrderRef)` and `CustomerOrder(restaurantId, status, createdAt)` indexes in next Prisma migration; add Redis (`@socket.io/redis-adapter`, shared revocation & rate limits) before multi-instance scaling.
3. **Dependency Audit (`backend/`):** Schedule upgrade of `zod` (high advisory) and `vitest` (dev critical/moderate).
