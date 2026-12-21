# Buffet QR — Cloudflare Pages Deployment Handover Report

**Prepared for:** Mydeen (Deployment Lead)  
**Target Platform:** Cloudflare Pages (Official Production — `main` branch)  
**Secondary / Dev Platform:** Vercel (Development & Testing — `develop` branch, retained for rollback)  
**Backend & Database:** Node.js + Express + Socket.IO on Render; PostgreSQL with Prisma  

---

## 1. Migration Summary

The Buffet QR frontend is being migrated to **Cloudflare Pages** as the official primary production host (`main` branch), while retaining **Vercel** (`develop` branch) for development testing and instant rollback, and keeping the **Render** backend and **PostgreSQL** database unchanged.

All code-level compatibility changes are implemented on branch `chore/cloudflare-pages-compatibility` (branched from `origin/develop` at `b16779c`) without modifying `vercel.json`, backend business logic, or database schemas.

---

## 2. Modified & Added Files

| File | Change | Reason |
| :--- | :--- | :--- |
| `public/_headers` | Added | Configures Cloudflare Pages security headers on `/*` and non-overlapping `Cache-Control` rules (`no-cache, no-store, must-revalidate` on `/`, `/index.html`, `/sw.js`, `/offline.html`, and SPA routes; `no-cache, must-revalidate` on `/manifest.webmanifest`; `immutable` strictly on Vite-hashed `/assets/*`) so `/*` does not emit duplicate `Cache-Control` headers on `/assets/*`. |
| `src/services/apiClient.ts` | Modified | Added `resolveBackendOrigin`, `getBackendHealthUrl`, `isValidBackendHealthResponse`, and `getSocketOrigin` to derive the Render backend origin from `VITE_API_BASE_URL` and reject non-JSON SPA `200` responses on `/health`. |
| `src/components/pwa/PwaRuntime.tsx` | Modified | Updated `fetch('/health')` to `fetch(getBackendHealthUrl())` and validated `isValidBackendHealthResponse(response, payload)` (`application/json` + `status === 'UP'`). |
| `src/services/socketClient.ts` | Modified | Uses `getSocketOrigin()` (`VITE_SOCKET_URL` → `VITE_API_BASE_URL` origin → `window.location.origin`) so Socket.IO connects to Render rather than Cloudflare Pages. |
| `src/views/super-admin/BillingGatewayAndPaymentsPanels.tsx` | Modified | Displays the Razorpay billing webhook URL using `resolveBackendOrigin()` so Super Admin sees the Render backend webhook URL instead of the Cloudflare Pages frontend origin. |
| `src/services/apiClient.test.ts` | Modified | Added unit tests for `resolveBackendOrigin`, `getBackendHealthUrl`, and `getSocketOrigin`. |
| `src/hooks/usePwaInstall.test.ts` | Modified | Added unit test validating `public/_headers` cache and security directives. |
| `CLOUDFLARE_DEPLOYMENT_HANDOVER.md` | Added | Deployment, environment isolation, verification, and rollback guide. |

> **`vercel.json` is preserved untouched** to maintain full Vercel compatibility for `develop` and instant rollback.

---

## 3. Environment & Branch Strategy

| Environment | Hosting | Git Branch | Backend / Database |
| :--- | :--- | :--- | :--- |
| **Production** | **Cloudflare Pages** | `main` | Production Render backend + Production PostgreSQL |
| **Development / Testing** | **Vercel** | `develop` | **Pending Confirmation:** Provision/confirm a separate non-production Render backend + staging PostgreSQL instance |
| **Production Rollback Standby** | **Vercel (Last-Known-Good Production)** | `main` (verified LKG deployment) | Production Render backend + Production PostgreSQL |

> **Infrastructure Requirement (Pending Confirmation):** Do **not** assume a separate staging backend or database is already provisioned. Before using Vercel `develop` for active testing, confirm or provision a separate staging Render backend + PostgreSQL database and point Vercel's `develop` env vars (`VITE_API_BASE_URL`, `VITE_SOCKET_URL`) to it so development testing cannot modify live restaurant data.

**Intended Merge Workflow (after lead approval):**  
`chore/cloudflare-pages-compatibility` → `develop` → `main`

---

## 4. Cloudflare Pages Build Settings

Configure in **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**:

- **Production branch:** `main`
- **Framework preset:** `Vite` (or `None`)
- **Root directory:** `/` (leave blank / repository root)
- **Build command:** `npm run build`
- **Build output directory:** `dist`
- **SPA Routing:** Do **not** add `404.html`. Cloudflare Pages automatically serves `index.html` (HTTP `200`) for all unknown non-file routes (`/menu/*`, `/restaurant/*`, `/super-admin/*`, `/login`, marketing pages) while serving `/sw.js`, `/manifest.webmanifest`, and `/assets/*` directly.

---

## 5. Required Environment Variables (Names Only)

### Cloudflare Pages (Production — `main`)
Set under **Settings → Environment variables → Production**:
- `NODE_VERSION` = `22`
- `VITE_USE_BACKEND_API` = `true`
- `VITE_API_BASE_URL` = `https://<production-render-backend>.onrender.com/api/v1`
- `VITE_SOCKET_URL` = `https://<production-render-backend>.onrender.com`

*(Optional marketing analytics, if used: `VITE_GA_MEASUREMENT_ID`)*

### Cloudflare Pages (Preview Deployments — optional)
- Set `NODE_VERSION`, `VITE_USE_BACKEND_API`, `VITE_API_BASE_URL`, `VITE_SOCKET_URL` pointing to **staging/dev** backend (never production) if preview deployments are enabled.

---

## 6. Render CORS & WebSocket Configuration

1. **CORS Allowlist (`CLIENT_ORIGIN` on Render):**
   - In **Render Dashboard → Backend Service → Environment**, update `CLIENT_ORIGIN` to a **comma-separated list** containing both the new Cloudflare Pages production origin(s) and the existing Vercel origin (for rollback/parallel access):
     ```text
     https://<cloudflare-project>.pages.dev,https://<production-custom-domain>,https://<existing-vercel-domain>
     ```
   - **Important:** `backend/src/config/env.ts` strictly forbids `*` wildcards in `CLIENT_ORIGIN`. Every origin must be an explicit `https://...` URL without a trailing slash.
2. **WebSocket / Socket.IO:**
   - Socket.IO (`src/services/socketClient.ts`) connects directly from the browser to `VITE_SOCKET_URL` (the Render backend) using `['websocket', 'polling']`.
   - Cloudflare Pages only serves static assets and does not proxy WebSockets; Render handles WebSocket upgrades natively (`numInstances: 1` per `render.yaml`).

---

## 7. Step-by-Step Deployment Instructions for Mydeen

1. Wait until `chore/cloudflare-pages-compatibility` is merged into `develop`, verified on Vercel (`develop`), and merged into `main`.
2. In **Cloudflare Dashboard**, create a Pages project linked to the GitHub repository with **Production branch = `main`**, **Build command = `npm run build`**, and **Build output directory = `dist`**.
3. Add the environment variables from Section 5 (`NODE_VERSION`, `VITE_USE_BACKEND_API`, `VITE_API_BASE_URL`, `VITE_SOCKET_URL`).
4. Trigger the initial deployment on `main` and note the assigned `https://<project>.pages.dev` URL (and custom domain, if attached).
5. In **Render Dashboard** (production backend), add the Cloudflare Pages origin(s) to `CLIENT_ORIGIN` (comma-separated, preserving existing origins) and allow Render to apply the env update.
6. Execute the **Production Smoke-Testing Checklist** below before switching any custom domain DNS.
7. Once verified, point the production custom domain DNS to Cloudflare Pages (keeping Vercel intact as warm standby).

---

## 8. Verification Status & Production Smoke-Testing Checklist

### Local Verification (Completed on `chore/cloudflare-pages-compatibility`)
- `npm run lint` (`tsc --noEmit`): passed.
- `npm test`: unit tests passed (including `public/_headers` non-overlapping cache rules, `isValidBackendHealthResponse`, and origin helpers).
- `npm run build` (`vite build`): passed (`dist/_headers` generated; all files in `dist/assets/` content-hashed; `dist/404.html` absent).
- Local `vite preview` SPA route probes: `/`, `/sw.js`, `/manifest.webmanifest`, `/menu/abc-restaurant`, `/restaurant/orders`, `/super-admin/dashboard` returned HTTP `200`.

### Pending Cloudflare Production Verification (Execute After Deploy to `main`)
- [ ] **SPA Routing & Refresh:** Direct navigation and browser refresh on `/`, `/login`, `/menu/abc-restaurant?table=T01`, `/restaurant/orders`, and `/super-admin/dashboard` return HTTP `200` (`index.html`).
- [ ] **Printed QR Code Continuity:** Scan/open existing printed restaurant QR URLs and confirm they resolve to the menu cleanly (via custom domain cutover or redirect from the legacy Vercel domain).
- [ ] **Cache & Security Headers:** Verify live Cloudflare response headers on `/`, `/sw.js` (`Cache-Control: no-cache, no-store, must-revalidate`), `/manifest.webmanifest` (`no-cache, must-revalidate`), and `/assets/*.js` (`public, max-age=31536000, immutable` with no duplicate `Cache-Control` header).
- [ ] **Health Check & Auth:** No `"Reconnecting… Please wait."` banner; Super Admin and Restaurant Owner login succeed; `localStorage` tokens persist across page refresh.
- [ ] **Real-Time Socket.IO:** WebSocket connects to Render (`VITE_SOCKET_URL`); order creation and KDS status transitions (`PENDING -> ACCEPTED -> PREPARING -> READY -> SERVED`) update live without refresh.
- [ ] **Pay at Restaurant Flow:** Customer QR scan loads menu with Pay at Restaurant only, places order, and Cashier settles via Cash / External UPI / External Card Terminal with receipt generation and table session closure.
- [ ] **PWA & Offline Lifecycle:** Service worker registers cleanly at `/sw.js`, install prompt works, offline fallback renders when offline, and no persistent `"Reload to update"` banner loop appears.

---

## 9. Known Limitations & Unresolved Blockers

- **Preview Branch CORS Restriction:** Cloudflare Pages preview deployments generate dynamic URLs (`<branch>.<project>.pages.dev`). Because Render's `CLIENT_ORIGIN` rejects `*` wildcards, preview URLs will fail CORS unless explicitly added to a staging backend's `CLIENT_ORIGIN`.
- **Printed QR Code Origin Continuity:** Existing printed table QR codes encode the original domain in their URL. If changing domains, keep the old Vercel domain redirecting or attach the existing custom domain to Cloudflare Pages.
- **Cloudflare Pages Free-Plan Limits:** 500 builds/month, 25 MiB max per file, 20,000 files max (current `dist/` is well within limits), unlimited static bandwidth.

---

## 10. Emergency Production Rollback Instructions to Vercel

Because `vercel.json`, the Vercel project, Render backend, and PostgreSQL database remain intact and `CLIENT_ORIGIN` retains the Vercel production origin:

1. **Do NOT roll back production to an arbitrary `develop` deployment.** Always roll back using the **verified last-known-good (LKG) Vercel production deployment** (from `main` prior to cutover).
2. In **Vercel Dashboard → Deployments**, confirm the verified LKG **Production** deployment is active/promoted (or promote that specific LKG production deployment).
3. Revert the production custom domain DNS `CNAME` / `A` record back to Vercel (or disable Cloudflare proxy if applicable).
4. No database rollback, Prisma migration reversal, or backend code redeploy is required.
