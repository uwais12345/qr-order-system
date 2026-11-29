# ServeQR — Regression Test Report

**All suites below were executed AFTER the final code edits on branch `fix/qa-run1`.**

---

## 1. Automated Test Suites

| Suite | Command | Files / Cases | Passed | Failed | Skipped |
| :--- | :--- | :---: | :---: | :---: | :---: |
| Backend Vitest + Supertest | `cd backend && npm test` | 15 files / 66 tests | **66** | 0 | 0 |
| Frontend Domain Logic | `npx tsx --test src/domain/serveqrLogic.test.ts` | 14 tests | **14** | 0 | 0 |
| Frontend Mappers | `npx tsx --test src/services/mappers.test.ts` | 4 tests | **4** | 0 | 0 |
| Backend TypeScript | `cd backend && npx tsc --noEmit` | Full backend | **PASS** | 0 | — |
| Frontend TypeScript | `npm run lint` (`tsc --noEmit`) | Full frontend | **PASS** | 0 | — |
| Frontend Production Build | `npm run build` (`vite build`) | 2,554 modules (`2.75s`) | **PASS** | 0 | — |

---

## 2. Live Integration, Security & Failure Suites (Against `:5000` + PostgreSQL 16)

| Script | Scope | Checks | Passed | Failed |
| :--- | :--- | :---: | :---: | :---: |
| `scratch/api_audit.mjs` | Helmet, CORS, Auth, RBAC, IDOR, Logout Revocation, Tampered Prices, Transitions | 18 | **18** | 0 |
| `scratch/full_api_audit.mjs` | Malformed JSON (`400`), >1MB (`413`), UUIDs, QR, Razorpay Webhook HMAC, Cross-Table IDOR | 17 | **17** | 0 |
| `scratch/security_audit.mjs` | `alg:none` JWT, SVG XSS, `javascript:` URI, Live QR Revocation `200→401` | 5 | **5** | 0 |
| `scratch/realtime_audit.mjs` | Guest & Kitchen Socket.IO, Cross-Tenant Branch Reject, Live `ACCEPTED→SERVED` | 6 | **6** | 0 |
| `scratch/failure_scenarios.mjs` | Real-World Failure Scenarios (Concurrent Checkout, KDS Race, Sold-Out, Price Change, Reconnect) | 13 | **13** | 0 |
| `scratch/advanced_edge_cases.mjs` | Modifiers, Qty > 50, Tamil/Emoji/Decimal Rounding, Offline Settle, Role Downgrade, Suspension | 13 | **13** | 0 |
| `scratch/arch_load_test.mjs` | `50 / 100 / 500` Concurrent Menu, `25` QR Sessions, `50` KDS, `50` Socket.IO | 6 benches | **6 (0% err)** | 0 |

---

## 3. Regression Tests Added in Repository
- [auth.test.ts](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/tests/modules/auth.test.ts): Logout refresh-token revocation (`BUG-002`), malformed JSON `400` (`BUG-006`), and >1MB `413` (`BUG-007`).
- [guestOrdering.test.ts](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/tests/modules/guestOrdering.test.ts): Revoked QR invalidates active guest session (`SEC-001`) and concurrent duplicate checkout replay (`BUG-008`).
- [socketAuth.test.ts](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/tests/realtime/socketAuth.test.ts): Revoked QR blocks guest Socket.IO handshake (`SEC-001`).
- [tokenAndSubscription.test.ts](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/tests/utils/tokenAndSubscription.test.ts): SVG XSS `<script>`/`onload=` validation (`SEC-004`).
- [orderKds.test.ts](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/tests/modules/orderKds.test.ts): Concurrent conflicting KDS status update returns `409 Conflict` (`BUG-009`).
