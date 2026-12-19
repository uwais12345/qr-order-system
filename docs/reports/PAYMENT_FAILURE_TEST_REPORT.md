# ServeQR — Payment Failure & Reconciliation Test Report

**Payment Gateway:** Razorpay Adapter (`RazorpayGatewayAdapter` in `backend/src/modules/payment/paymentProvider.ts`) tested using local sandbox placeholder keys (`rzp_test_placeholder`, `placeholder_webhook_secret`) and Vitest mocked gateway responses.

| ID | Scenario | Expected | Actual / Evidence | Status |
| :--- | :--- | :--- | :--- | :---: |
| PAY-F01 | Invalid checkout HMAC signature (`POST /guest/payments/verify`) | `400`, payment remains non-`SUCCEEDED` | `400` (`payment.test.ts` + live `404/400`) | **PASS** |
| PAY-F02 | Invalid webhook HMAC signature (`POST /webhooks/razorpay`) | `400 Invalid webhook signature` | `400` (`full_api_audit.mjs` + `failure_scenarios.mjs`) | **PASS** |
| PAY-F03 | Duplicate webhook delivery (`x-razorpay-event-id` replay) | First `duplicate: false`, replay `duplicate: true` | `dup1=false, dup2=true` (`failure_scenarios.mjs` #12) | **PASS** |
| PAY-F04 | Delayed `payment.captured` webhook after client checkout | Transitions `PENDING/INITIATED -> SUCCEEDED` & emits `payment:updated` | Verified in `payment.test.ts` | **PASS** |
| PAY-F05 | Underpaid webhook amount (`capturedPaise < expectedPaise`) | Ignored, NOT marked `SUCCEEDED` | Verified in `payment.test.ts` | **PASS** |
| PAY-F06 | `payment.failed` webhook | Sets `FAILED`; cannot overwrite `SUCCEEDED` | Verified in `payment.test.ts` | **PASS** |
| PAY-F07 | `refund.processed` / `payment.refunded` webhook | Updates payment to `REFUNDED` | Verified in `payment.service.ts` + `payment.test.ts` | **PASS** |
| PAY-F08 | Partial refunds | Not implemented in schema/service | Marked **NOT APPLICABLE** | **NOT APPLICABLE** |
| PAY-F09 | Order ID substitution (`razorpayOrderId` mismatch) | `404 No matching payment attempt` | `404` (`failure_scenarios.mjs` #12) | **PASS** |
| PAY-F10 | Client-tampered `grandTotal`/`discount` at checkout | Ignored; server calculates from DB via `decimal.js` | Client `grandTotal: 1` ignored; server charged `189.00` (`api_audit.mjs`) | **PASS** |
| PAY-F11 | Offline settlement RBAC & double settlement | `KITCHEN` `403`, `OWNER` `200`, repeat `409`, `CANCELLED` order `400` | `403 / 200 / 409` (`PAY-01`), `400` (`PAY-02`) | **PASS** |
| PAY-F12 | Verified revenue summary accuracy | Counts strictly `SUCCEEDED` payments | `GET /payments/summary` `200`, `69.98` (`REP-01`) | **PASS** |
| PAY-F13 | Live Razorpay UPI redirect & browser close mid-payment | Browser return recovery | Browser UI unavailable (`DevToolsActivePort`) | **BLOCKED** |
