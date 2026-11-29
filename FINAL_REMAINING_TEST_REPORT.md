# ServeQR — Final Remaining Test Report

## 1. Execution Scope & Context
- Executed live headless Google Chrome browser E2E suites (Chrome OS sandbox intact, no `--no-sandbox`), Lighthouse audit (`v13.6.0`), isolated PostgreSQL failover/recovery drill, single-node clustering guard tests, `EXPLAIN (ANALYZE, BUFFERS)` benchmarks, and full backend/frontend regression runs.
- Cloudinary image upload/storage was excluded per release scope (`OUT OF SCOPE`).

---

## 2. Status Classification Summary

| Test Area / Scenario | Classification | Observed Evidence |
| :--- | :---: | :--- |
| **Desktop/Mobile Chrome QR Ordering + Modifiers + Validation** | **Executed and Passed** | `390x844` & `360x780` (`scrollWidth === clientWidth`), opened customization sheet (`Spice Level`), verified empty/invalid phone `[role="alert"]`, placed order (`Pay at Restaurant`), `0` runtime exceptions, `0` unexpected `5xx` |
| **Browser Refresh & Session Recovery** | **Executed and Passed** | `Page.reload()` retained `serveqr_api_guest_token`, hydrated `Orders (1)`, restored tracking card in DOM |
| **Desktop Chrome Kitchen Display System (KDS)** | **Executed and Passed** | `1280x800` login (`kitchen@abcrestaurant.in`), executed `Accept Order → Start Preparing → Mark Ready → Mark Served`; customer Chrome tab updated via Socket.IO to `Served` |
| **Desktop Chrome Owner & Super Admin Dashboards** | **Executed and Passed** | Owner (`rahul@abcrestaurant.in`) navigated `Menu`, `Tables`, `QR`, `Orders`, `Billing`, `Settings`; Super Admin (`admin@serveqr.io`) rendered `ABC Restaurant` (`desktopOverflowOk: true`) |
| **Error States & Session Expiry UI** | **Executed and Passed** | `/menu/unknown-slug?table=T01` → `"Table QR Code Not Recognized"`; missing table → clean landing fallback; invalid guest token → `401` |
| **Socket.IO Auto-Reconnect on Single-Node Restart** | **Executed and Passed** | Chrome CDP observed WebSocket reconnection automatically after backend restart (`PORT=5058`) |
| **Lighthouse (`performance`, `accessibility`, `best-practices`)** | **Executed and Passed (with findings)** | Performance `75` (`FCP 1.5s`, `LCP 8.3s`, `CLS 0`, `TBT 20ms`), Accessibility `95` (`color-contrast` on `.text-slate-400`, `label-content-name-mismatch` on `Options`), Best Practices `100` |
| **Single-Node Guard & DB Connection Recovery** | **Executed and Passed** | `WEB_CONCURRENCY=2` blocked (`exit 1`); `docker stop/start serveqr-postgres` transitioned `/api/v1/ready` `200` → `503` → `200` |
| **Staff Refresh-Token Revocation Across Process Restart** | **Executed and Failed (Known Single-Node Limit)** | `POST /auth/logout` (`200`) rejected refresh before restart (`401`), but `200` after process restart because `revokedRefreshTokens` is in-memory only |
| **Online Razorpay Live Gateway Popup** | **Blocked / Not Tested in Live Mode** | Placeholder keys in local env trigger clean `502` error alert after `BUG-014`; live `checkout.razorpay.com` flow requires live/sandbox keys (verified via Vitest + HMAC tests) |
| **Firefox, iOS Safari, Physical Android Chrome** | **Not Tested** | Firefox not installed; no Safari/WebKit or physical mobile devices attached on Windows host |
| **Redis Multi-Instance Adapter / Horizontal Scaling** | **Not Applicable** | Not implemented in repository |

---

## 3. Defects Fixed During Final Verification
- **`BUG-013` (High):** Synced `payAtRestaurantEnabled` and `taxRatePercent` from live `/guest/menu` response into [`src/views/customer/CustomerOrderApp.tsx`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/src/views/customer/CustomerOrderApp.tsx).
- **`BUG-014` (Medium):** Wrapped Razorpay SDK failures in `RazorpayGatewayAdapter.createOrder` ([`backend/src/modules/payment/paymentProvider.ts`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/src/modules/payment/paymentProvider.ts)) to return `502 AppError` instead of `500`.
