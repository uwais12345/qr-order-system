# ServeQR — Security Audit Report

**Target:** ServeQR (React 19 + TypeScript + Vite frontend; Express + Prisma + PostgreSQL 16 + Socket.IO + Razorpay backend)
**Branch:** `fix/qa-run1`
**Scope:** Authorized local security assessment (OWASP Top 10, Auth/Session, RBAC/IDOR, QR Guest Security, Razorpay Payments, Input Validation/Injection, Socket.IO, Database/Infra, Frontend Security, Dependency Audit).
**Important Note:** Automated security checks and local exploit probes are clearly distinguished below from manual/live-browser/Dast scans (`NOT TESTED` where tools such as OWASP ZAP, Semgrep, Gitleaks, or Chrome DevTools were not installed/connected).

---

## 1. Executive Security Summary

- **High/Critical Application Vulnerabilities Fixed & Verified:**
  1. **Refresh Token Reuse After Logout (High):** Fixed with `jwtid` + bounded SHA-256 `revokedRefreshTokens` tracking + token rotation (`logout` + `refresh`).
  2. **QR Revocation / Rotation Bypass on Active Guest Sessions (High):** Fixed in HTTP guest middleware, Socket.IO guest handshake, and table QR rotation/revocation service.
  3. **Stored SVG XSS Vector in Media URL Validation (High):** Fixed by decoding and blocking `<script>`, `<foreignObject>`, `javascript:`, and `on*=` event handlers in `data:image/svg+xml;base64,...` URIs.
  4. **Production Placeholder Secret Fallback (Medium):** Fixed in `env.ts` by rejecting known placeholder/default secrets when `NODE_ENV=production`.
  5. **Missing Frontend Security Headers & Guest Token Log Redaction (Medium):** Added `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, and `Permissions-Policy` in `nginx.frontend.conf` & `vercel.json`, and added `x-guest-token` / `guestToken` to Pino redaction paths.
  6. **Express Body-Parser Error Status Leakage (Medium):** Fixed `400` (`entity.parse.failed`) and `413` (`entity.too.large`) responses in `errorHandler.ts` instead of falling through to `500`.

---

## 2. OWASP Top 10 Assessment

| Category | Status | Summary of Findings & Verification |
| :--- | :--- | :--- |
| **A01: Broken Access Control** | **PASS** (after fixes) | RBAC (`SUPER_ADMIN`, `OWNER`, `KITCHEN`, `Guest`) and multi-tenant isolation (`requireTenant`) enforced across endpoints and Socket.IO rooms. Fixed QR revocation bypass (`SEC-001`) and cross-table `guestToken` session reuse (`BUG-003`). |
| **A02: Cryptographic Failures** | **PASS** (after fixes) | Argon2id password hashing, HMAC-SHA256 QR/guest token hashing, timing-safe Razorpay HMAC comparison, and production secret guard in `env.ts` (`SEC-002`). |
| **A03: Injection** | **PASS** | Prisma parameterized ORM (`$queryRaw` used only for `SELECT 1` in `app.ts`), Zod schema validation rejects NoSQL object payloads (`400`), SVG XSS sanitized (`SEC-004`), and `src/` has 0 `dangerouslySetInnerHTML`/`innerHTML`/`eval(` sinks. |
| **A04: Insecure Design** | **PASS** (after fixes) | Server-side `decimal.js` financial calculation ignores client-supplied prices/totals/discounts; atomic checkout transaction + `idempotencyKey` + frontend double-tap lock (`BUG-004`). |
| **A05: Security Misconfiguration** | **PASS** (after fixes) | `helmet` headers, strict `CLIENT_ORIGIN` CORS, `1mb` JSON limit (`413`), proper `400` on malformed JSON (`BUG-006`), and frontend security headers added (`SEC-003`). |
| **A06: Vulnerable & Outdated Components** | **FAIL** (dev/prod transitive findings) | Root `npm audit`: **0** vulnerabilities. Backend `npm audit`: **4** findings (`zod` high: memory exhaustion on oversized constrained collections; `vitest`/`@vitest/mocker`/`tinypool` critical/moderate in devDependencies). Not upgraded to avoid unapproved dependency changes. |
| **A07: Identification & Authentication Failures** | **PASS** (after fixes) | Wrong credentials `401`, tampered/`alg:none` JWT `401`, `/auth` rate-limited (`100 req / 15m`), refresh token rotation & logout revocation implemented and verified (`BUG-002`). |
| **A08: Software & Data Integrity Failures** | **PASS** | Razorpay checkout & webhook signatures verified with timing-safe HMAC-SHA256 on raw `Buffer` body (`express.raw`) with `PaymentWebhookEvent` replay deduplication and captured-amount verification. |
| **A09: Security Logging & Monitoring Failures** | **PASS** (after fixes) | Structured Pino logging with `x-request-id` correlation, audit log entries on privileged mutations, and credential/token/guest-token redaction (`SEC-004`). |
| **A10: Server-Side Request Forgery (SSRF)** | **PASS** (with note) | Backend does not fetch user-supplied `logoUrl`/`imageUrl` server-side; URLs are validated with `safeMediaUrlSchema` (`http(s)`, relative `/`, or sanitized base64 raster/SVG image). |

---

## 3. Category Status Summary

| Security Area | Status | Notes |
| :--- | :--- | :--- |
| Authentication & Session Security | **PASS** | Verified via `api_audit.mjs`, `security_audit.mjs` (`alg:none` → `401`, logout reuse → `401`), and `auth.test.ts` (6/6). |
| Authorization & IDOR | **PASS** | Verified `KITCHEN` blocked from `/super-admin/*`, `/menu/categories`, `/payments/summary`, `CANCELLED`; cross-restaurant IDOR `403`; cross-table guest order read `404`. |
| QR Guest Security | **PASS** | Verified QR slug/table mismatch `400`, unknown token `404`, revoked QR immediately invalidates active guest HTTP (`401`) & Socket.IO sessions, client switches table cleanly (`BUG-003`). |
| Payment Security (Razorpay) | **PASS** | Automated & live webhook HMAC checks passed (`400` invalid sig, `200` valid sig). Live Razorpay API calls were not made (test placeholder keys). |
| Input Validation & Injection | **PASS** | Zod validation, NoSQL object payload `400`, malformed JSON `400`, >1MB payload `413`, SVG `<script>`/`onload=` blocked `400`. |
| Socket.IO Security | **PASS** | Handshake auth, cross-tenant `subscribe:branch` rejection, cross-session `subscribe:order` rejection, and revoked-QR socket rejection verified. |
| Database & Infrastructure | **PASS** | Parameterized Prisma queries, `.env` gitignored, `passwordHash` never returned in API responses, `DIST_SECRET_MATCHES:0` in `dist/`. |
| Frontend Security | **PASS** (partial) | Static scan found 0 XSS sinks and 0 leaked secrets in `dist/`; live browser CSP/clickjacking/DOM checks **NOT TESTED** (`DevToolsActivePort` unavailable). |
| Dependency & External Scanners | **PARTIAL** | `npm audit` executed (Root: 0; Backend: 4). **OWASP ZAP, Semgrep, Gitleaks:** **NOT TESTED** (not installed in environment). |

---

## 4. Vulnerability Inventory & Fixes Implemented

| ID | Severity | Vulnerability & Attack Scenario | Affected Files | Fix & Verification |
| :--- | :--- | :--- | :--- | :--- |
| **SEC-001** | **High** | **QR Revocation/Rotation Bypass:** An active guest token remained valid for 12h over HTTP and Socket.IO even after an owner revoked or rotated the table's QR code. | `backend/src/middlewares/guestAuth.ts`, `backend/src/realtime/socketAuth.ts`, `backend/src/modules/table/table.service.ts` | Checked `qrToken` (`status === 'ACTIVE'`, `!revokedAt`, `!expired`) in `guestAuth.ts` and `socketAuth.ts`, and closed active `GuestSession` rows on rotate/revoke. Verified live (`200 → 401`) + Vitest (`guestOrdering.test.ts`, `socketAuth.test.ts`). |
| **BUG-002** | **High** | **Refresh Token Reuse After Logout:** Calling `/auth/logout` did not invalidate the refresh token, allowing continued `/auth/refresh` token minting. | `backend/src/utils/jwt.ts`, `backend/src/modules/auth/auth.service.ts`, `backend/src/modules/auth/auth.controller.ts`, `src/services/apiClient.ts` | Added `jwtid`, bounded SHA-256 `revokedRefreshTokens` store + rotation, wired `logoutHandler` + `apiClient.auth.logout()`. Verified live (`401`) + Vitest (`auth.test.ts`). |
| **SEC-004a** | **High** | **Stored SVG XSS in Media Upload URLs:** `safeMediaUrlSchema` allowed arbitrary base64 `data:image/svg+xml` containing `<script>` or `onload=` event handlers. | `backend/src/utils/validation.ts` | Decoded base64 SVG payloads and rejected `<script`, `<foreignObject`, `javascript:`, and `on*=` attributes. Verified live (`400`) + Vitest (`tokenAndSubscription.test.ts`). |
| **BUG-003** | **High** | **Cross-Table Guest Session Reuse:** Scanning Table T02 in the same tab as Table T01 reused T01's `sessionStorage` guest token. | `src/views/customer/CustomerOrderApp.tsx` | Bound `serveqr_api_guest_context` to `slug::table::qrToken` and re-created session on mismatch. |
| **BUG-004** | **High** | **Missing Double-Tap Lock / Idempotency on Guest Checkout:** Concurrent taps could fire overlapping `clearCart()` + `placeOrder()` calls. | `src/views/customer/CustomerOrderApp.tsx` | Added `submittingOrderRef`, disabled submit state, stable `checkoutIdempotencyKeyRef`, and removed mock fallback in `backendMode`. |
| **SEC-002** | **Medium** | **Production Placeholder Secret Fallback:** `env.ts` defaulted `QR_TOKEN_PEPPER` and `GUEST_TOKEN_SECRET` to hardcoded strings even in `production`. | `backend/src/config/env.ts` | Added `.superRefine()` blocking known placeholder/default secrets when `NODE_ENV === 'production'`. |
| **SEC-003** | **Medium** | **Missing Frontend Security Headers:** `nginx.frontend.conf` and `vercel.json` omitted clickjacking and MIME-sniffing headers. | `nginx.frontend.conf`, `vercel.json` | Added `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`. |
| **SEC-004b** | **Medium** | **Guest Token Missing from Log Redaction:** `logger.ts` did not explicitly list `x-guest-token` / `guestToken` in `redact.paths`. | `backend/src/utils/logger.ts` | Added `guestToken`, `x-guest-token`, `req.headers["x-guest-token"]`, and `*.guestToken` to `redact.paths`. |
| **BUG-006 / 007** | **Medium** | **500 Error on Malformed JSON / >1MB Payload:** Body-parser `400`/`413` errors fell through to `500` handler. | `backend/src/middlewares/errorHandler.ts` | Handled `entity.parse.failed` (`400`) and `entity.too.large` (`413`) cleanly. Verified live + Vitest (`auth.test.ts`). |

---

## 5. Tests Executed & Actual Results (Post-Final-Fix)

- **Backend Vitest + Supertest (`npm test`):** **15 test files, 63 passed, 0 failed, 0 skipped.**
- **Backend TypeScript (`npx tsc --noEmit`):** **Passed** (0 errors).
- **Live Security Exploit Probes (`scratch/security_audit.mjs`):** **5/5 passed** (`algNoneRejected401`, `svgXssRejected400`, `jsUriRejected400`, `guestMenuBeforeRevoke200`, `guestMenuAfterRevoke401`).
- **Live API & Auth/RBAC/IDOR/Webhook Suites (`api_audit.mjs` + `full_api_audit.mjs`):** **35/35 checks passed** (18/18 + 17/17).
- **Frontend Checks (`npm run lint`, `serveqrLogic.test.ts` 14/14, `mappers.test.ts` 4/4, `vite build`, `dist/` secret scan):** **All passed**, `DIST_SECRET_MATCHES:0`.
- **Dependency Audit (`npm audit`):** Root = `0` vulnerabilities; Backend = `4` (`zod` high, `vitest`/`@vitest/mocker`/`tinypool` critical/moderate in devDependencies).

---

## 6. Remaining Risks & Production Recommendations

1. **Upgrade `zod` (High) & `vitest` (Dev Critical/Moderate):** Schedule an approved dependency update (`npm update zod` / `vitest` upgrade) in `backend/` to resolve the 4 `npm audit` advisories.
2. **Distributed Refresh Token Revocation:** `revokedRefreshTokens` in `auth.service.ts` is in-memory; for multi-instance production deployments, persist revoked `jti` hashes in Redis or a PostgreSQL table.
3. **Production Secrets & HTTPS/HSTS:** Generate unique ≥32-byte random secrets for `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `QR_TOKEN_PEPPER`, `GUEST_TOKEN_SECRET`, and live Razorpay credentials in your secret manager (enforced by `env.ts` in `NODE_ENV=production`), and terminate TLS with HSTS at your reverse proxy.
4. **Socket.IO Connection Rate Limiting & Browser DAST:** Consider per-IP connection throttling for Socket.IO and running an OWASP ZAP baseline + Playwright/Chrome DevTools scan once browser debugging is connected.
