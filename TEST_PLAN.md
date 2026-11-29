# ServeQR — QA Run 1 Test Plan

**Scope:** Phase 1 (Setup & Verification), Customer POV (mobile-first 360–430px), Kitchen / Staff POV (KDS), UI/UX & Flicker Elimination.
**Branch:** `fix/qa-run1` (off `develop`)
**Environment:** Localhost (`http://localhost:3000` frontend, `http://localhost:5000` backend + Socket.IO, local PostgreSQL 16 `serveqr` DB with seed data).

---

## 1. Phase 1 — Setup & Baseline Health
- **Prerequisites:** PostgreSQL 16 running on `localhost:5432` (via local PostgreSQL or Docker Desktop), `VITE_USE_BACKEND_API="true"` in `.env`.
- **Checks:**
  1. `npx prisma migrate deploy` / `migrate dev` and `npx prisma db seed` succeed cleanly.
  2. Backend starts on `http://localhost:5000` (`/health`, `/api/v1/health`, `/api/v1/ready` return `200 UP` with `database: "CONNECTED"`).
  3. Frontend starts on `http://localhost:3000` with zero console errors, zero uncaught page errors, and zero failed network requests on initial load.
  4. Vite proxy routes `/api/*` and `/socket.io/*` to `http://localhost:5000`.

---

## 2. Customer POV (Mobile-First: 360px – 430px)

### A. QR URL & Session Resolution
| ID | Scenario | Steps | Expected |
| :--- | :--- | :--- | :--- |
| CUST-01 | Valid QR URL | Open `/menu/abc-restaurant?table=T01&token=<valid_qr_token>` | Guest session created, restaurant branding & menu load, table `T01` shown and bound to order. |
| CUST-02 | Invalid QR token / slug | Open `/menu/unknown-slug?table=T01` or invalid `token` | Clear user-friendly error state (no crash/stack trace). |
| CUST-03 | Missing table ID | Open `/menu/abc-restaurant` without `?table=` | Graceful fallback/error message; cannot place an unbound order. |

### B. Menu Browsing & Filtering
| ID | Scenario | Steps | Expected |
| :--- | :--- | :--- | :--- |
| CUST-04 | Categories & Search | Switch category tabs; search dish name; clear search | Filtered list updates accurately; empty search shows clear empty state. |
| CUST-05 | Veg / Non-Veg Filter | Toggle dietary filters | Only matching items displayed; VegIndicator renders accurately. |
| CUST-06 | Images (slow / failed) | Throttle network or use broken image URL | Reserved image dimensions prevent layout shift (CLS); fallback renders cleanly without broken icon flicker. |
| CUST-07 | Out-of-stock / Unavailable | Mark item `SOLD_OUT` or `UNAVAILABLE` | Item clearly marked unavailable and cannot be added to cart. |
| CUST-08 | Price & Customization | Open `FoodCustomizationSheet`, select mandatory/optional modifiers | Unit price and line total update accurately in real time. |

### C. Cart & Persistence
| ID | Scenario | Steps | Expected |
| :--- | :--- | :--- | :--- |
| CUST-09 | Add / Remove / Qty | Add item, increment/decrement qty, remove item | Cart badge, subtotal, GST/tax, and grand total update immediately. |
| CUST-10 | Empty Cart State | Remove all items or open empty cart tab | Clean empty state with CTA to browse menu. |
| CUST-11 | Persistence on Refresh | Add items, reload browser tab | Cart items remain intact for the active guest session. |
| CUST-12 | Item Becomes Unavailable | Add item, staff marks item unavailable, customer checks out | Warning/validation prevents checkout of unavailable item; user informed clearly. |

### D. Checkout & Order Placement
| ID | Scenario | Steps | Expected |
| :--- | :--- | :--- | :--- |
| CUST-13 | Validation Messages | Submit empty name or invalid 10-digit Indian mobile | Inline validation errors shown; no API call sent. |
| CUST-14 | Successful Order (`PAY_AT_RESTAURANT`) | Fill valid name + 10-digit mobile, submit order | Order created, cart cleared, transitions to live order tracking view. |
| CUST-15 | Double-Tap Prevention | Rapidly double-click "Place Order" | Button disabled/locked during submission + `idempotencyKey` prevents duplicate orders. |
| CUST-16 | Network Drop / Server Error | Simulate offline or 500 error during checkout | User-friendly error message; cart preserved; retry works without duplicate orders. |

### E. Live Order Tracking
| ID | Scenario | Steps | Expected |
| :--- | :--- | :--- | :--- |
| CUST-17 | Live Status Without Refresh | Kitchen advances `PENDING -> ACCEPTED -> PREPARING -> READY -> SERVED` | Customer tracking stepper updates live via Socket.IO (`order:status_updated`, `order:estimate_updated`) without page reload. |
| CUST-18 | Reconnect After Offline | Go offline briefly while kitchen updates order, then reconnect | Socket reconnects and re-hydrates latest order status without missing updates. |
| CUST-19 | Refresh / Back Button | Reload tracking page or navigate back and return | Active orders remain visible and re-subscribe to `order:<id>` room. |
| CUST-20 | Multiple Orders / Two Phones Same Table | Place 2nd order from same phone; open same table on a 2nd browser/context | Each guest session tracks its own orders cleanly; table orders stay isolated to the restaurant/table. |

---

## 3. Kitchen / Staff POV (KDS)
| ID | Scenario | Steps | Expected |
| :--- | :--- | :--- | :--- |
| KDS-01 | Login & KDS Load | Log in as `kitchen@abcrestaurant.in` or `rahul@abcrestaurant.in` (`/restaurant`) | KDS loads active tickets cleanly with zero console errors. |
| KDS-02 | Instant New Order | Customer places order in another window | Ticket appears immediately in `New Orders` (`PENDING`) via Socket.IO `order:created` without refresh. |
| KDS-03 | Valid Status Flow | Advance ticket `Accepted -> Preparing -> Ready -> Served` + update prep estimate | Status updates persist in DB and broadcast to customer. |
| KDS-04 | Invalid Transitions & Role Guards | Attempt invalid jump or `CANCELLED` as `KITCHEN` role | Blocked with clear error (`validateOrderTransition` / role guard). |
| KDS-05 | Reject / Cancel with Reason | Reject `PENDING` order with reason (<3 chars vs >=3 chars); Owner cancels order | Validation enforces >=3 char reason; rejected/cancelled order moves out of active queue and notifies customer. |
| KDS-06 | Many Orders at Once | Submit burst of 5–10 orders | All tickets render cleanly without duplicates, dropped events, or UI freeze. |
| KDS-07 | Socket Reconnect & Long Idle Tab | Disconnect/reconnect network or leave KDS tab idle, then place new order | Reconnects and re-syncs queue; no missed or duplicate tickets. |

---

## 4. UI / UX & Flicker (Highest Priority)
| ID | Check | Method | Pass Criteria |
| :--- | :--- | :--- | :--- |
| UX-01 | Flicker on Load, Route Change, Socket Update, Cart Update | Chrome DevTools / React DevTools Profiler + screen capture before/after | No visual flash, FOUC, loading-state flash, or redundant full-tree re-renders; stable keys; memoized context/selectors. |
| UX-02 | Layout Shift & Image Pop-in | Visual inspection + CLS check during menu/image load | Reserved aspect-ratio/dimensions on `FoodImage` and cards; zero scroll jumps. |
| UX-03 | States on Every Screen | Inspect loading, empty, error, success states | Every view handles all 4 states cleanly; zero raw errors or stack traces. |
| UX-04 | Responsive Viewports | Test `320px`, `360px`, `390px`, `768px`, `1024px`, `1440px` | Zero horizontal overflow, zero clipped text, touch targets >= 44px. |
| UX-05 | Basic Accessibility | Inspect images, form inputs, buttons, contrast | Meaningful `alt` text, associated `<label>`s, readable contrast. |

---

## 5. Run 3 — API / Backend, Security, Performance & Automated Tests

### F. API & Backend Integrity
- **Endpoint Inventory & Contract Testing:** Enumerate every route in `backend/src/modules/*` (`/auth`, `/super-admin`, `/restaurants/:restaurantId/*`, `/guest/*`, `/webhooks/razorpay`, `/health`, `/ready`, `/openapi.json`) with HTTP method, auth requirement, and allowed role(s). Test valid input, invalid input, missing fields, wrong types, oversized payloads (>1MB), and wrong HTTP methods (`405`/`404`). Verify consistent `{ success, data | error }` shapes and status codes.
- **Auth & Role Escalation:** Test wrong credentials, expired JWT, tampered JWT signature, missing token, lower-role token (`KITCHEN` or `Guest`) calling `OWNER` / `SUPER_ADMIN` endpoints, cross-tenant `restaurantId` access, and refresh-token reuse after `/auth/logout`.
- **Price & Order Tampering:** Attempt to submit client-supplied `price`, `unitPrice`, `total`, `discount`, or `tax` in `/guest/cart` and `/guest/orders`. Confirm server recalculates strictly from DB prices/modifiers/tax rules via `decimal.js`.
- **Order Integrity:** Test ordering `SOLD_OUT`/`UNAVAILABLE`/deleted items, quantity `0` / negative / huge (`100000`), invalid or revoked `tableId`/QR token, duplicate submission with same `idempotencyKey`, and direct API calls for invalid `OrderStatus` transitions or `KITCHEN` attempting `CANCELLED`.
- **Security Checks (Localhost Only):**
  - Input validation (Zod) and injection payloads (`{"$ne": ""}`, SQL-like strings) in login and query params.
  - Stored/reflected XSS payloads in dish names, order notes, and customer names — verify escaping/rendering in Customer + KDS views.
  - CORS origin enforcement (`CLIENT_ORIGIN`, not `*` in production).
  - Rate limiting on `/api/v1/auth` (already configured) and check whether `/api/v1/guest/orders` has rate limiting (list under Needs Decision if adding middleware/config).
  - Security headers (`helmet`), no secrets/tokens/stack traces/raw Prisma errors in responses, logs, or frontend `dist/` bundle, and `.env` excluded in `.gitignore`.
- **Database & Error Handling:** Check Prisma schema indexes on frequently queried foreign keys/status columns, transactional atomicity on checkout (no partial order without items), concurrent writes/idempotency, and graceful error handling (no unhandled rejections or server crashes on malformed JSON/input).

### G. Performance (Mobile Customer Menu & Tracking)
- **Lighthouse (Mobile):** Run Lighthouse on Customer Menu (`/menu/abc-restaurant?table=T01...`) and Order Tracking views before and after safe, low-risk optimizations; record Performance, Accessibility, Best Practices, and SEO/PWA scores.
- **Bundle & Assets:** Inspect `vite build` chunk sizes, lazy-loaded portal modules, `FoodImage` dimensions/lazy loading, and static caching headers.
- **API & Network:** Measure API response times, check for N+1 Prisma queries, redundant polling, or over-fetching; test Slow 3G throttling and offline feedback on menu load & order placement.

### Phase 4: Automated Tests
- **Backend API & Integration Tests (Vitest + Supertest — already in `backend/package.json`):** Cover auth, role escalation, cross-tenant isolation, price tampering, invalid order transitions, validation errors, and rate limiting.
- **E2E Tests (Playwright — pending dependency approval):** Cover QR scan → browse → add to cart → place order → kitchen sees order live → kitchen updates status → customer tracking updates live; double-tap Place Order creates 1 order; Table 3 isolation from Table 5; `KITCHEN` blocked from admin-only pages.
