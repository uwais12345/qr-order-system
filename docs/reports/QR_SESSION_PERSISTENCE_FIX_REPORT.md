# ServeQR – QR Session Persistence Fix Report

## 1. Root Cause Analysis

Customers refreshing the ordering page or closing and reopening the browser were losing their ordering page state and/or authenticated guest session due to four compounding issues:

1. **Volatile `sessionStorage` Usage for Guest Tokens & Context:**
   - `tokenStore.getGuestToken()` / `setGuestToken()` in `src/services/apiClient.ts`, `GUEST_SESSION_KEY` & `GUEST_CART_KEY` in `src/store/ServeQRStore.tsx`, and `serveqr_api_guest_context` in `src/views/customer/CustomerOrderApp.tsx` all relied on `window.sessionStorage`.
   - Closing and reopening the browser (or opening the URL in a new tab) wiped `sessionStorage`, destroying the guest access token and session ID.
2. **Unpersisted Ordering Navigation State:**
   - `enteredMenu`, `activeTab`, and `confirmedOrderId` in `CustomerOrderApp.tsx` were initialized with ephemeral `useState` defaults (`autoStart`, `'menu'`, `null`).
   - Any page refresh reset `enteredMenu` back to `false` (kicking the customer out of the menu back to the QR landing pass) and reset `activeTab` back to `'menu'`.
3. **Missing Session Restoration & Loading Guard in `CustomerOrderApp.tsx`:**
   - `bootGuestSession` previously exited early when `qrToken` was absent from the URL (`if (!backendMode || !qrToken) return;`), preventing restoration of a valid stored backend `accessToken` when reopening `/menu/:slug?table=T01`.
   - There was no `loading` guard while validating the guest session on refresh, and dynamically created backend restaurants not present in local seed state could trigger a premature `"Table QR Code Not Recognized"` screen.
   - Expired or invalid guest sessions (`401`/`403`/`404`) were silently swallowed instead of clearing the stale token and prompting the customer to rescan the QR code.

---

## 2. Files Modified & Created

| File | Change Summary |
|---|---|
| `src/services/guestSessionPersistence.ts` *(New)* | Added tenant- and table-scoped `localStorage` persistence (`serveqr_guest_ui_sessions_v1`) with expiry checks (`isGuestSessionExpired`), token reuse validation (`shouldReuseStoredAccessToken`), and safe token clearing (`clearGuestAccessTokenForContext`). |
| `src/services/apiClient.ts` | Migrated `tokenStore.getGuestToken()` / `setGuestToken()` from `sessionStorage` to `localStorage` with automatic migration of legacy `sessionStorage` tokens. |
| `src/store/ServeQRStore.tsx` | Migrated `GUEST_SESSION_KEY` and `GUEST_CART_KEY` persistence from `sessionStorage` to `localStorage` (with legacy `sessionStorage` fallback read) so guest cart items and session IDs survive browser close/reopen. |
| `src/views/customer/CustomerOrderApp.tsx` | Integrated scoped session restoration, `sessionBootState` (`idle`, `loading`, `ready`, `expired`, `invalid`), loading & expired/invalid QR screens, persistence of `enteredMenu` / `activeTab` / `confirmedOrderId`, and backend-resolved restaurant/branch/table metadata fallback. |
| `src/services/guestSessionPersistence.test.ts` *(New)* | Added automated regression tests covering refresh persistence, browser reopen without `qrToken`, session expiry, rotated QR token invalidation, cross-restaurant/cross-table isolation, and post-checkout refresh safety. |

---

## 3. Security Guarantees Preserved

- **No URL Token Exposure:** `accessToken` is never written to or read from URL query parameters; it stays strictly in scoped `localStorage` and is sent via the `x-guest-token` request header.
- **Backend Validation Always Enforced:** Stored sessions are always verified against `/api/v1/guest/menu` (`requireGuestSession` middleware in `backend/src/middlewares/guestAuth.ts`).
- **No Indefinite Extension:** Expired sessions (`expiresAt <= now` or backend `401`) are cleared immediately and prompt the customer to rescan the table QR code unless a valid `qrToken` is provided.
- **Strict Tenant & Table Isolation:** Persisted records are keyed and verified by `(restaurantSlug, tableNumber)`. Switching to a different restaurant or table never reuses another context's session, and scanning a newly rotated `qrToken` invalidates reuse of the old `accessToken`.

---

## 4. Tests & Verification Executed

All checks were executed after the final code edit:

| Check | Command | Result |
|---|---|---|
| Frontend Tests (including new QR persistence regression suite) | `node node_modules\tsx\dist\cli.mjs --test src/domain/serveqrLogic.test.ts src/services/mappers.test.ts src/services/guestSessionPersistence.test.ts` | **24 passed, 0 failed** |
| Backend Test Suite | `npm.cmd test` (in `backend/`) | **17 test files passed, 109 tests passed, 0 failed** |
| TypeScript Check | `node node_modules\typescript\bin\tsc --noEmit` | **0 errors** |
| Production Build | `node node_modules\vite\bin\vite.js build` | **2,559 modules transformed, built in 1.55s** |

---

## 5. Remaining Notes / Observations

- Existing Vite chunk size warning on `index-*.js` (> 500 kB) is pre-existing and unrelated to session persistence.
- In-browser manual QA with live PostgreSQL + Docker (`docker compose up -d postgres`) was not run interactively in this step; backend HTTP/E2E tests and frontend persistence unit tests cover the session, expiry, and isolation flows.
