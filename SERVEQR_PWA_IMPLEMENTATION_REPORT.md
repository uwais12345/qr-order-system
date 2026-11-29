# ServeQR – PWA Implementation Report (Optional Native App Experience)

**Implementation Date:** November 29, 2026  
**Scope:** Optional, production-ready Progressive Web App (PWA) for ServeQR Customer Ordering without forcing installation or breaking normal browser usage.

---

## 1. Files Created and Modified

| File | Action | Purpose |
| :--- | :---: | :--- |
| `public/manifest.webmanifest` | Created | Web App Manifest (`name: "ServeQR"`, `short_name: "ServeQR"`, `display: "standalone"`, `start_url: "/"`, `scope: "/"`, `theme_color: "#087F5B"`, `background_color: "#F7F9FC"`, 192px/512px/maskable PNG icons). |
| `public/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png` | Created | Branded ServeQR PNG icons for Android Chrome, Desktop, and iOS Home Screen. |
| `public/sw.js` | Created | Versioned Service Worker (`v1`) with strict API/auth/payment/Socket.IO bypass, network-first navigation with SPA shell + `/offline.html` fallback, and automatic cleanup of old caches. |
| `public/offline.html` | Created | Clean iOS-style offline fallback page when neither network nor cached shell is available. |
| `index.html` | Modified | Added `manifest.webmanifest`, `theme-color`, `apple-touch-icon`, `apple-mobile-web-app-capable`, and `apple-mobile-web-app-title`. |
| `src/main.tsx` | Modified | Registered `/sw.js` cleanly on `load` with update check (non-fatal if unsupported). |
| `src/hooks/usePwaInstall.ts` | Created | Handles `beforeinstallprompt`, `appinstalled`, standalone detection, iOS Safari detection (`detectIsIosSafari`), online/offline state, and optional one-time dismissible hint. |
| `src/components/customer/CustomerOverflowMenu.tsx` | Created | Customer 3-dot (`⋮`) menu with **Install App** / **App Installed**, **Refresh Menu**, **My Table Orders**, **Help & Support**, and iOS Share → Add to Home Screen visual guide modal. |
| `src/views/customer/CustomerOrderApp.tsx` | Modified | Added 3-dot menu to the sticky header, non-intrusive offline status banner with **Retry**, optional one-time install bar, and strict **offline checkout/payment block**. |
| `src/components/common/motionTokens.ts` | Modified | Fixed strict `Easing` typing on `dropdownVariants` and `toastVariants`. |
| `src/hooks/usePwaInstall.test.ts` | Created | Automated PWA verification tests (iOS Safari detection, install status resolution, manifest/icon verification, and Service Worker security bypass checks). |

---

## 2. PWA Configuration

- **App Name / Short Name:** `ServeQR`
- **Display Mode:** `standalone` (`orientation: portrait-primary`)
- **Theme Color:** `#087F5B` | **Background Color:** `#F7F9FC`
- **Start URL & Scope:** `/` (covers all `/menu/:slug` customer routes as well as workspace routes)
- **Icons:** `192x192` (`any`), `512x512` (`any`), `512x512` (`maskable`), `180x180` (`apple-touch-icon.png`)

---

## 3. Installation Behaviour by Browser / Platform

- **Android Chrome / Desktop Chrome & Edge (`beforeinstallprompt`):**
  - Captures `beforeinstallprompt` without nagging.
  - Clicking **Install App** inside the customer 3-dot menu (or optional one-time pill) triggers the native browser install dialog.
  - Once installed or launched in `standalone` mode, the menu shows **App Installed** instead of a redundant install button.
- **iOS Safari (`Share → Add to Home Screen`):**
  - Detects iOS Safari (`detectIsIosSafari`, excluding `CriOS`/`FxiOS`/`EdgiOS`).
  - Clicking **Install App** opens a clean 3-step visual guide: **Tap Share → Add to Home Screen → Tap Add**.
- **Unsupported Browsers:**
  - Displays **Add to Home Screen** which opens a clear, honest info dialog explaining how to continue in browser or use Chrome/Safari for installation — never a broken button.
- **Normal Browser Usage:**
  - 100% optional; customers can browse, add to cart, pay, and track orders directly in the browser without installing anything.

---

## 4. Service Worker & Caching Strategy

- **Cache Versioning (`SW_VERSION = 'v1'`):**
  - `serveqr-shell-v1`: Pre-caches `/`, `/index.html`, `/offline.html`, `/manifest.webmanifest`, `/icons/icon-192.png`, `/icons/icon-512.png`.
  - `serveqr-assets-v1`: Uses **Stale-While-Revalidate** for static `/assets/*`, `/icons/*`, fonts, and images.
- **Navigation (`request.mode === 'navigate'`):**
  - **Network-First**, falling back to cached `/index.html` (allowing the SPA shell to render offline with the offline banner), and `/offline.html` if `/index.html` is unavailable.
- **Old Cache Cleanup:**
  - `activate` event deletes all caches not matching `serveqr-shell-v1` or `serveqr-assets-v1` and claims clients immediately.

---

## 5. Offline Functionality & Security Considerations

- **Never Cached by Service Worker:**
  - All non-`GET` requests (`POST`, `PATCH`, `DELETE`, etc.).
  - All `/api/*` endpoints (auth, login/refresh, guest session, menu prices, cart mutations, checkout, payments).
  - All `/socket.io/*` and `/health` requests, as well as cross-origin payment SDKs (e.g. Razorpay).
- **Offline Checkout & Price Safety:**
  - When `navigator.onLine === false`, an amber **Offline Banner** with a **Retry** button appears, **Refresh Menu** is disabled, and the **Checkout / Place Order / Payment** button is disabled with a clear message requiring reconnection to verify live prices.
- **QR Session & Cart Persistence Compatibility:**
  - Scoped `localStorage` persistence (`guestSessionPersistence.ts` + `ServeQRStore`) preserves valid QR sessions, carts, and active tabs across both browser refreshes and standalone PWA launches without bypassing backend validation or extending expired sessions.

---

## 6. Test & Build Verification Results

| Check | Command | Result |
| :--- | :--- | :--- |
| **Frontend + PWA Test Suite** | `node node_modules\tsx\dist\cli.mjs --test src/domain/serveqrLogic.test.ts src/services/mappers.test.ts src/services/guestSessionPersistence.test.ts src/hooks/usePwaInstall.test.ts` | **28 passed, 0 failed** (4 files) |
| **Frontend TypeScript (`tsc --noEmit`)** | `node node_modules\typescript\bin\tsc --noEmit` | **0 errors** |
| **Production Build (`vite build`)** | `node node_modules\vite\bin\vite.js build` | **2,561 modules transformed, built in 1.73s** |
| **Dist PWA Artifacts Verified** | `Get-ChildItem dist\manifest.webmanifest, dist\sw.js, dist\offline.html, dist\icons\*.png` | **All 7 PWA assets present in `dist/`** |

---

## 7. Known Limitations

- **Lighthouse Audit:** Live Lighthouse CLI / Chrome DevTools audit against a deployed HTTPS origin was not run interactively in this offline sandbox step; manifest, icons, service worker registration, and mobile viewport/theme tags were verified in the built `dist/` bundle and automated tests.
- **HTTPS Requirement in Production:** Browsers require HTTPS (or `localhost` during development) to register Service Workers and fire `beforeinstallprompt`.
- **iOS Standalone Session Storage:** On iOS, Safari browser tabs and installed Home Screen PWAs maintain separate `localStorage` sandboxes per Apple WebKit policy; customers opening the installed app at a table scan/open the table QR URL cleanly within the installed app.
