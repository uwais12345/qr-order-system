# ServeQR – Real-Time Synchronization Report (Socket.IO)

**Implementation Date:** November 29, 2026  
**Scope:** End-to-end real-time synchronization across Customer QR Ordering, Restaurant Admin Dashboard, Kitchen Display System (KDS), and Super Admin Console using ServeQR's existing Socket.IO infrastructure.

---

## 1. Socket.IO Architecture & Room Isolation

All sockets are authenticated during the Socket.IO handshake in `backend/src/realtime/socketAuth.ts` and joined **only** to server-authorized rooms defined in `backend/src/realtime/rooms.ts`:

| Room | Pattern | Members Joined |
| :--- | :--- | :--- |
| **Restaurant Admin** | `restaurant:${restaurantId}:admin` | Authenticated `OWNER` staff of that restaurant |
| **Restaurant Kitchen** | `restaurant:${restaurantId}:kitchen` | Authenticated `OWNER` / `KITCHEN` staff of that restaurant |
| **Branch Kitchen** | `branch:${branchId}:kitchen` | Staff subscribed to a specific branch via verified `subscribe:branch` |
| **Restaurant Guests** | `restaurant:${restaurantId}:guests` | Authenticated active guest sessions for that restaurant |
| **Branch Guests** | `branch:${branchId}:guests` | Authenticated active guest sessions for that branch |
| **Guest Session** | `guest-session:${guestSessionId}` | Specific guest session (personal order/payment updates) |
| **Order Room** | `order:${orderId}` | Guest owning the order or authorized staff of that restaurant |
| **Super Admin** | `platform:super-admin` | Authenticated `PlatformRole.SUPER_ADMIN` staff only |

- **Strict Tenant Isolation:** Restaurant A events (`menu:updated`, `restaurant:updated`, `order:*`, `payment:*`) are emitted exclusively to Restaurant A's rooms (`restaurant:${rstA}:*`, `branch:${branchA}:*`, `guest-session:${gsA}`), never reaching Restaurant B clients.
- **No Client-Trusted Admin Events:** Guests and staff cannot join arbitrary rooms or broadcast admin events from the client.

---

## 2. Real-Time Events & Post-Commit Consistency

All emitters in `backend/src/realtime/realtimeEmitter.ts` execute **strictly after** the corresponding `prisma.$transaction(...)` commits and `invalidateGuestMenuCache(restaurantId)` purges the cache:

| Event | Triggering Mutations | Target Rooms |
| :--- | :--- | :--- |
| `menu:updated` | Category create/update/delete, Menu item create/update/availability/delete, Modifier group create/update, Tax rule update | `restaurantGuests`, `restaurantAdmin`, `restaurantKitchen` |
| `restaurant:updated` | Restaurant profile/payment toggle (`updateProfile`), Branch update (`updateBranch`), Super Admin status/subscription change (`updateRestaurant`, `assignSubscription`) | `restaurantGuests`, `restaurantAdmin`, `restaurantKitchen`, `superAdmin` |
| `order:created` | Guest checkout (`checkout.service.ts`) | `restaurantKitchen`, `branchKitchen`, `restaurantAdmin`, `superAdmin`, `guestSession` |
| `order:status_updated` | KDS / Admin status transitions (`order.service.ts`) | `restaurantKitchen`, `branchKitchen`, `restaurantAdmin`, `superAdmin`, `guestSession`, `order` |
| `order:estimate_updated` | Prep time estimate updates (`order.service.ts`) | `restaurantKitchen`, `branchKitchen`, `restaurantAdmin`, `guestSession`, `order` |
| `payment:updated` | Razorpay verify/webhook or offline cashier settlement (`payment.service.ts`) | `restaurantKitchen`, `restaurantAdmin`, `superAdmin`, `guestSession`, `order` |

---

## 3. Cart Reconciliation, Reconnect & Fallback Sync

- **Live Cart Reconciliation (`src/services/cartRealtimeSync.ts`):**
  - When `menu:updated` refreshes `menuItems`, `reconcileCartWithLiveMenu(rawCart, menuItems)` inspects every item and selected modifier in the customer's cart.
  - **Sold Out / Deleted / Unavailable Options:** Displays a clear alert banner listing the affected items and disables checkout until removed.
  - **Price Changes:** Updates cart line prices immediately, displays old → new prices in an alert banner, and requires explicit customer acceptance (`"I accept the updated menu prices"` checkbox) before checkout.
- **Reconnect & Fallback Polling:**
  - `ServeQRSocketClient` (`src/services/socketClient.ts`) exposes `onMenuUpdated`, `onRestaurantUpdated`, `onReconnect`, and `onConnectionChange`.
  - Both `ServeQRStore.tsx` (20s fallback when `!serveqrSocket.isConnected()`) and `CustomerOrderApp.tsx` (15s fallback when `!serveqrSocket.isConnected()`) automatically resynchronize via REST API if Socket.IO is temporarily disconnected, and immediately resync on `reconnect`.

---

## 4. Files Created & Modified

| File | Change |
| :--- | :--- |
| `backend/src/realtime/rooms.ts` | Added `restaurantGuests`, `branchGuests`, and `superAdmin` rooms. |
| `backend/src/realtime/socketAuth.ts` | Joined `SUPER_ADMIN` to `superAdmin` room and `GUEST` to `restaurantGuests` + `branchGuests` rooms. |
| `backend/src/realtime/realtimeEmitter.ts` | Added `emitMenuUpdated` and `emitRestaurantUpdated`; included `superAdmin` room on order/payment updates. |
| `backend/src/modules/menu/menu.service.ts` | Emitted `menu:updated` strictly post-transaction commit across category, item, availability, modifier, and tax updates. |
| `backend/src/modules/restaurant/restaurant.service.ts` | Emitted `restaurant:updated` strictly post-transaction commit on profile & branch updates. |
| `backend/src/modules/super-admin/superAdmin.service.ts` | Emitted `restaurant:updated` strictly post-transaction commit on status & subscription updates. |
| `src/services/socketClient.ts` | Added `menu:updated`, `restaurant:updated`, `onMenuUpdated`, `onRestaurantUpdated`, and `onConnectionChange`. |
| `src/store/ServeQRStore.tsx` | Subscribed staff dashboards to `menu:updated`, `restaurant:updated`, and added disconnected fallback polling. |
| `src/services/cartRealtimeSync.ts` *(New)* | Pure live cart reconciliation logic for Sold Out items, deleted items, and price/modifier changes. |
| `src/views/customer/CustomerOrderApp.tsx` | Subscribed guest client to `menu:updated` & `restaurant:updated`, wired reconnect/fallback sync, and enforced Sold Out / price-change acceptance before checkout. |
| `backend/tests/realtime/socketAuth.test.ts` | Added room-joining tests for `restaurantGuests`, `branchGuests`, and `superAdmin`. |
| `backend/tests/realtime/realtimeSync.test.ts` *(New)* | Live Socket.IO server/client integration test verifying multi-tenant isolation between Restaurant A and Restaurant B. |
| `src/services/cartRealtimeSync.test.ts` *(New)* | Unit tests covering Sold Out, Available again, deleted items, and item/modifier price updates. |

---

## 5. Verification Results

| Check | Command | Result |
| :--- | :--- | :--- |
| **Backend Test Suite (Vitest)** | `npm.cmd test` (in `backend/`) | **18 test files passed, 114 tests passed, 0 failed** |
| **Backend TypeScript (`tsc --noEmit`)** | `node node_modules\typescript\bin\tsc --noEmit` | **0 errors** |
| **Frontend Test Suite (`tsx --test`)** | `node node_modules\tsx\dist\cli.mjs --test src/domain/serveqrLogic.test.ts src/services/mappers.test.ts src/services/guestSessionPersistence.test.ts src/hooks/usePwaInstall.test.ts src/services/cartRealtimeSync.test.ts` | **31 passed, 0 failed** (5 files) |
| **Frontend TypeScript (`tsc --noEmit`)** | `node node_modules\typescript\bin\tsc --noEmit` | **0 errors** |
| **Production Build (`vite build`)** | `node node_modules\vite\bin\vite.js build` | **2,562 modules transformed, built in 1.69s** |

---

## 6. Remaining Limitations

- **Single-Node Socket.IO Adapter:** Currently uses Socket.IO's in-memory adapter (`replicas: 1`). Scaling horizontally across multiple backend containers requires attaching `@socket.io/redis-adapter`.
- **Fallback Polling Interval:** When WebSocket/polling transport is completely blocked, fallback REST sync runs every 15s (Customer) / 20s (Staff) while online.
