# ServeQR — Payment Reconciliation & Refund Reliability Report

**Gateway:** Razorpay (`RazorpayGatewayAdapter` in `backend/src/modules/payment/paymentProvider.ts`) verified with sandbox placeholder keys, mocked gateway unit tests (`payment.test.ts` 7/7), and live local HTTP webhook/checkout checks.

---

## 1. Confirmed Defects Found, Fixed & Verified
- **BUG-011 (P1 – High | Concurrent `createGatewayOrder` Overwrite Race):**
  - **Root Cause:** `createGatewayOrder` updated `pendingOnlineWithoutRef` (`status: INITIATED, providerOrderRef: null`) without claiming `providerOrderRef: null` atomically, allowing two simultaneous `create-order` calls to create two Razorpay orders and overwrite the first `providerOrderRef`.
  - **Files Changed:** `backend/src/modules/payment/payment.service.ts`.
  - **Fix Applied:** Added atomic `prisma.payment.updateMany({ where: { id, providerOrderRef: null, status: PaymentStatus.INITIATED } })` with winner lookup reuse fallback.
- **BUG-012 (P1 – High | Refund State Overwrite & Unpaid Refund Webhook):**
  - **Root Cause:** `verifyGatewayPayment` only short-circuited `SUCCEEDED` (not `REFUNDED`), allowing a replay of `verify` to revert a `REFUNDED` payment back to `SUCCEEDED`; `processWebhook` also transitioned `refund.processed`/`payment.refunded` without verifying `payment.status === PaymentStatus.SUCCEEDED`.
  - **Files Changed:** `backend/src/modules/payment/payment.service.ts`, `backend/tests/modules/payment.test.ts`.
  - **Fix Applied:** Rejected `verify` on `REFUNDED` (`409 Conflict`) and restricted refund webhook transitions to `status === PaymentStatus.SUCCEEDED`.
  - **Verification:** `payment.test.ts` **7/7 passed** (including both new `BUG-012` regression tests).

---

## 2. Payment Scenario Coverage
| Scenario | Status | Evidence |
| :--- | :---: | :--- |
| Payment order creation & idempotent reuse | **PASS** | `payment.test.ts` + `BUG-011` atomic claim |
| Client signature verification & order-ID mismatch | **PASS** | `payment.test.ts` (`400` spoofed sig) & `failure_scenarios.mjs` (`404` mismatch) |
| Delayed / duplicate `payment.captured` webhook | **PASS** | `payment.test.ts` + `failure_scenarios.mjs` (`dup1=false, dup2=true`) |
| Underpaid webhook amount rejection | **PASS** | `payment.test.ts` (`capturedPaise < expectedPaise` ignored) |
| Offline settlement RBAC & double-settlement block | **PASS** | `PAY-01` (`403 / 200 / 409`), `PAY-02` (`400` on cancelled order) |
| Refund webhook idempotency & unpaid guard | **PASS** | `payment.test.ts` (7/7) |
| Customer-initiated refund API / partial refunds | **NOT APPLICABLE** | Only Razorpay webhook `refund.processed` / `payment.refunded` exists in codebase |
| Live Razorpay test-mode gateway API / UPI redirect | **NOT TESTED** | Placeholder test keys used; live browser UPI redirect blocked by `DevToolsActivePort` |
