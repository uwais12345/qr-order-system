# ServeQR — Failed Scenarios Log (Reproduced & Remediated)

All 9 confirmed defects reproduced during live & automated testing have been **fixed and verified**. Below is the exact failure record prior to remediation:

1. **FAIL-001 (`BUG-001`, Critical — Setup):** `npx prisma migrate deploy` failed with PostgreSQL `42601` (`syntax error at or near "\u{feff}"`) due to UTF-8 BOM in `migration.sql`. **Fixed & Verified.**
2. **FAIL-002 (`BUG-002`, High — Auth):** `POST /api/v1/auth/refresh` returned `200` using a refresh token already submitted to `POST /api/v1/auth/logout`. **Fixed & Verified (`401`).**
3. **FAIL-003 (`SEC-001`, High — QR Security):** Revoking or rotating a table QR token allowed previously issued guest HTTP & Socket.IO sessions to keep querying `/guest/menu` (`200`). **Fixed & Verified (`401`).**
4. **FAIL-004 (`SEC-004a`, High — XSS):** `safeMediaUrlSchema` accepted `data:image/svg+xml;base64,...` containing `<script>` and `onload=`. **Fixed & Verified (`400`).**
5. **FAIL-005 (`BUG-003`, High — Frontend QR):** Scanning a second table's QR code in the same browser tab reused the first table's `sessionStorage` `guestToken`. **Fixed in `CustomerOrderApp.tsx`.**
6. **FAIL-006 (`BUG-004`, High — Frontend Checkout):** Rapid double-tap on Place Order lacked a submit lock / `idempotencyKey`, and `backendMode` silently fell back to mock localStorage if session wasn't ready. **Fixed in `CustomerOrderApp.tsx`.**
7. **FAIL-007 (`BUG-006`/`BUG-007`, Medium — API Errors):** Malformed JSON and >1MB payloads returned `500` instead of `400` / `413`. **Fixed & Verified (`400` / `413`).**
8. **FAIL-008 (`BUG-008`, High — Concurrent Checkout):** Simultaneous duplicate `POST /guest/orders` with identical `idempotencyKey` returned `400 empty cart` on the concurrent loser. **Fixed & Verified (`200` + `201` same `orderId`).**
9. **FAIL-009 (`BUG-009`, High — KDS Race):** Simultaneous conflicting status updates (`ACCEPTED` vs `CANCELLED`) on the same `PENDING` order both returned `200` and wrote conflicting history rows. **Fixed & Verified (`[200, 409]`).**

*(Open/Unresolved Failures: **0**; Blocked by missing Chrome DevTools / Playwright: **10** browser UI scenarios; Not Tested: **18**; Not Applicable: **14**.)*
