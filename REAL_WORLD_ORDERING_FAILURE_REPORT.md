# ServeQR — Real-World Restaurant Ordering Failure Report

**Environment:** Localhost (`http://127.0.0.1:5000` backend + Socket.IO, PostgreSQL 16 `serveqr` Docker DB, seed data + isolated test transactions).
**Payment Mode:** Mocked / Razorpay sandbox placeholder test keys (`rzp_test_placeholder`, `placeholder_webhook_secret`). No live Razorpay calls or real money were used.

---

## Summary of Bugs Caught & Fixed During Failure Testing

1. **Scenario 18 — Simultaneous Staff Order Status Updates Race Condition (P1 – High):**
   - **Expected:** When two staff members simultaneously update the same `PENDING` order (e.g., Kitchen sends `ACCEPTED` while Owner sends `CANCELLED`), only one transition commits (`200`) and the concurrent loser is rejected (`409 Conflict`).
   - **Actual (Before Fix):** Both returned `200 OK` and wrote conflicting `OrderStatusHistory` entries (`PENDING->ACCEPTED` and `PENDING->CANCELLED`), leaving the final state dependent on commit order.
   - **Root Cause:** `OrderService.transitionOrderStatus` read `existing.status` outside `$transaction` and updated `where: { id: orderId }` without checking `status: existing.status` inside the transaction.
   - **Fix:** Added atomic conditional claim `tx.customerOrder.updateMany({ where: { id: orderId, restaurantId, status: existing.status }, data: ... })` inside `$transaction` in [order.service.ts](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/src/modules/order/order.service.ts), throwing `ConflictError` (`409`) when `claim.count === 0`.
   - **Regression Test:** Added `rejects concurrent conflicting status update with 409 Conflict` in [orderKds.test.ts](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/tests/modules/orderKds.test.ts) + verified live (`statuses=[200,409]`).

2. **Scenario 7 — Concurrent Duplicate Checkout Race on Identical `idempotencyKey` (P1 – High):**
   - **Expected:** Concurrent duplicate `POST /api/v1/guest/orders` requests with the same `idempotencyKey` return the single created order without creating duplicates or confusing errors.
   - **Actual (Before Fix):** One request succeeded (`201`), while the concurrent request retried after `P2034`, saw the newly emptied active cart, and returned `400 Cannot place order with an empty cart`.
   - **Root Cause:** `CheckoutService.placeOrder` only checked `prisma.payment.findUnique({ where: { idempotencyKey } })` before `$transaction`, not after a concurrent winner committed inside `withCheckoutRetry`.
   - **Fix:** Added an idempotency lookup in the `catch` path of `placeOrder` in [checkout.service.ts](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/src/modules/guest/checkout.service.ts) so concurrent identical retries return `200 { idempotentReplay: true, order }`.
   - **Verified Live:** `s1=200(13777d77-0201-4e0d-a80e-a425b5ac9edb), s2=201(13777d77-0201-4e0d-a80e-a425b5ac9edb)` — 1 order created.

*(Plus prior fixes verified in this audit: `BUG-003` table-switch `guestToken` binding and `BUG-004` frontend double-tap lock + `idempotencyKey` in [CustomerOrderApp.tsx](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/src/views/customer/CustomerOrderApp.tsx), and `SEC-001` immediate invalidation of guest HTTP/Socket sessions upon QR revocation/rotation.)*

---

## All 24 Real-World Failure Scenarios — Detailed Results

| # | Test Scenario | Expected Result | Actual Result | Status | Severity | Evidence / Affected Files & Fix |
| :---: | :--- | :--- | :--- | :---: | :---: | :--- |
| **1** | QR scanning failures: expired QR, revoked QR, incorrect table mapping | Expired (`400`), wrong table (`400`), revoked (`404`), active guest session invalidated (`401`) | `exp=400, wrongMap=400, rev=404`, `guestMenuAfterRevoke401=true` | **PASS** | High | `failure_scenarios.mjs` #1, `security_audit.mjs`, `SEC-001` fix in `guestAuth.ts`, `socketAuth.ts`, `table.service.ts` |
| **2** | Multiple customers scanning the same table QR simultaneously | Distinct `guestSession` tokens issued without collision | 2 simultaneous `POST /guest/sessions` returned `201` with distinct tokens | **PASS** | Medium | `failure_scenarios.mjs` #2 (`g1a=201, g1b=201`) |
| **3** | Customer changing tables after scanning (T01 → T02) | Switching table QR creates new T02 session (not bound to T01) | Backend returned T02 session; frontend fixed (`BUG-003`) to clear mismatched `guestToken` | **PASS** | High | `failure_scenarios.mjs` #3; `CustomerOrderApp.tsx` (`serveqr_api_guest_context`) |
| **4** | Multiple customers ordering from one table | Both guests maintain independent carts & separate orders on T01 | Both placed independent `201` orders with distinct order IDs | **PASS** | Medium | `failure_scenarios.mjs` #2 (`71fba12c...` vs `aeee5c64...`) |
| **5** | Menu item becoming unavailable (`SOLD_OUT`) during checkout | Checkout blocked with `409 ITEMS_UNAVAILABLE` | Returned `409 ITEMS_UNAVAILABLE`; item availability restored afterward | **PASS** | High | `failure_scenarios.mjs` #5; `checkout.service.ts` |
| **6** | Price and tax changing during active cart session | Checkout blocked with `409 PRICE_CHANGED` when `acceptPriceChanges=false`; server uses DB price | Returned `409 PRICE_CHANGED` when price increased by ₹25 | **PASS** | High | `failure_scenarios.mjs` #6; `checkout.service.ts` |
| **7** | Duplicate checkout requests (concurrent + double-tap) | Only 1 order created; replay returns same order | Fixed concurrent retry (`400 → 200 idempotentReplay`); both returned same `orderId` | **PASS** | Critical | `failure_scenarios.mjs` #7; `checkout.service.ts`, `CustomerOrderApp.tsx` (`BUG-004`) |
| **8** | Customer refreshing / closing browser during checkout | Placed orders remain recoverable; post-checkout active cart is fresh/empty | `GET /guest/orders` returned order; `GET /guest/cart` returned fresh empty cart (`itemCount=0`) | **PASS** | Medium | `failure_scenarios.mjs` #8 (API verified; live Chrome refresh `NOT TESTED`) |
| **9** | Network interruption during order creation | Client catches error, unlocks submit button, keeps cart & `idempotencyKey` for safe retry | `CustomerOrderApp.tsx` `finally` unlocks `submittingOrderRef` & retains `checkoutIdempotencyKeyRef` | **PASS** | High | Code verified + `checkout.service.ts` idempotency; live browser offline toggle `NOT TESTED` |
| **10** | Payment success (`payment.captured` webhook) with delayed/client failure | Webhook verifies signature + amount and marks payment `SUCCEEDED` | Tested in `payment.test.ts` (webhook signature + amount check updates `SUCCEEDED`) | **PASS** | Critical | `payment.test.ts` (5/5 passed); `payment.service.ts` |
| **11** | Payment failure, timeout, and pending states | `payment.failed` sets `FAILED` (cannot overwrite `SUCCEEDED`); unpaid stays `INITIATED`/`PENDING` | Verified in `payment.test.ts`; `checkout.service.ts` creates `INITIATED` for `ONLINE` | **PASS** | High | `payment.test.ts`, `payment.service.ts` |
| **12** | Duplicate and delayed payment webhooks | Duplicate `x-razorpay-event-id` returns `duplicate: true` without double-processing | `dup1=false, dup2=true` (`200`) | **PASS** | Critical | `failure_scenarios.mjs` #12; `payment.service.ts` |
| **13** | Invalid payment signatures (checkout verify & webhook) | Rejected with `400` / `404`; payment never marked `SUCCEEDED` | `verify=404/400`, `whBad=400` | **PASS** | Critical | `failure_scenarios.mjs` #12, `payment.test.ts` |
| **14** | Payment amount and order ID manipulation | Underpaid webhook ignored; mismatched order ID rejected; client totals ignored | Underpayment ignored in `payment.test.ts`; client `grandTotal: 1` ignored in `api_audit.mjs` (`189`) | **PASS** | Critical | `payment.test.ts`, `api_audit.mjs` |
| **15** | Kitchen notification failure (transient Socket disconnect) | Kitchen recovers orders via HTTP resync on reconnect (`refreshFromBackend` / `GET /orders`) | Verified in `failure_scenarios.mjs` #17 (`foundAfterReconnect=true`) and `ServeQRStore.tsx` `onReconnect` | **PASS** | High | `failure_scenarios.mjs` #17, `ServeQRStore.tsx` |
| **16** | Duplicate kitchen orders | Same `idempotencyKey` creates 1 order; UI `setLiveBackendOrders` deduplicates by `order.id` | Verified 1 order in DB (`#7`) and deduplication guard in `CustomerOrderApp.tsx` | **PASS** | High | `failure_scenarios.mjs` #7, `CustomerOrderApp.tsx` |
| **17** | Socket.IO disconnection and reconnection | Reconnecting recovers missed orders & receives subsequent live updates | `foundAfterReconnect=true` in `failure_scenarios.mjs` #17; live `ACCEPTED→SERVED` in `realtime_audit.mjs` | **PASS** | High | `failure_scenarios.mjs` #17, `realtime_audit.mjs` |
| **18** | Simultaneous staff status updates on same order | Only 1 valid transition commits (`200`); concurrent conflict rejected (`409`) | Fixed race condition in `order.service.ts`: `statuses=[200,409]`, clean single transition | **PASS** | High | `failure_scenarios.mjs` #18, `orderKds.test.ts` |
| **19** | Order cancellation after kitchen preparation begins | `PREPARING -> CANCELLED` blocked by state machine (`400`) | Returned `400` (`Invalid order transition`) | **PASS** | High | `failure_scenarios.mjs` #19; `orderStateMachine.ts` |
| **20** | Restaurant closing (`INACTIVE`) during checkout | Checkout blocked (`402 SubscriptionInactiveError`) | Returned `402` when restaurant set `INACTIVE`, restored `ACTIVE` afterward | **PASS** | High | `failure_scenarios.mjs` #20; `checkout.service.ts` |
| **21** | Database, Redis, and backend interruption | DB health probe returns `503` when DB down; Redis N/A (not in stack); graceful `SIGTERM` | `/health` `503` error handling verified in `app.ts`; live DB-kill/restart drill **NOT TESTED** | **NOT TESTED** | Medium | `app.ts` `/health` & `server.ts` graceful shutdown inspected; live DB/process kill not executed |
| **22** | Cross-table and cross-restaurant order access | Table A guest blocked from Table B order (`404`); Owner A blocked from Restaurant B (`403`) | `crossTable=404`, `crossRest=403`, Socket `subscribe:branch` cross-tenant `ok=false` | **PASS** | Critical | `failure_scenarios.mjs` #22, `realtime_audit.mjs` |
| **23** | Customer order history and session recovery | Active guest session retrieves all prior placed orders via `GET /guest/orders` | Returned placed orders + empty fresh cart (`orders=1, cartItems=0`) | **PASS** | Medium | `failure_scenarios.mjs` #8 |
| **24** | Refund and payment reconciliation scenarios | `refund.processed` webhook transitions payment to `REFUNDED`; offline cashier settlement blocked on cancelled/already-paid orders | Verified in `payment.test.ts` (offline settlement, conflict on already-paid, webhook refund handling) | **PASS** | High | `payment.test.ts` (5/5 passed); `payment.service.ts` |

---

## Regression Verification (Post-Final-Fix)
- **Live Failure Suite (`scratch/failure_scenarios.mjs`):** **13/13 passed** (`0` failed).
- **Backend Vitest + Supertest (`npm test`):** **15 test files, 64/64 passed** (`0` failed, `0` skipped).
- **Backend & Frontend TypeScript (`tsc --noEmit`):** **Passed** (`0` errors).
- **Frontend Unit & Mapper Tests (`serveqrLogic.test.ts` + `mappers.test.ts`):** **18/18 passed**.
- **Production Build (`vite build`):** **Passed** in `2.75s`.
