# ServeQR — Deployment & Environment Audit Report

## 1. Environment & Secret Configuration
- **Gitignore:** `.env` and `.env.*` (except `!.env.example`) are excluded in both root `.gitignore` and `backend/.gitignore`.
- **Production Secret Validation (`backend/src/config/env.ts`):** Added `.superRefine()` so `NODE_ENV=production` refuses to boot with placeholder `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `QR_TOKEN_PEPPER`, `GUEST_TOKEN_SECRET`, or `RAZORPAY_WEBHOOK_SECRET`.
- **Frontend Bundle Scan (`dist/`):** `vite build` (`2.22s`) produced clean chunks with `0` secret matches and `0` hardcoded `localhost` references in `src/`.
- **Error Exposure (`backend/src/middlewares/errorHandler.ts`):** Stack traces are only included when `NODE_ENV !== 'production'`; `400` (`entity.parse.failed`) and `413` (`entity.too.large`) are explicitly handled.

## 2. Reverse Proxy, Docker & CI/CD
- **Docker Compose (`docker-compose.yml`):** `docker compose config -q` passed (`postgres:16-alpine` healthcheck, `backend` `node:22-alpine` non-root `USER node` + `prisma migrate deploy`, `frontend` `nginx:1.27-alpine`).
- **Nginx (`nginx.frontend.conf`) & Vercel (`vercel.json`):** Hardened with `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, plus `gzip` and immutable `/assets/` caching in Nginx.
- **CORS & Cookies:** `cors({ origin: env.CLIENT_ORIGIN, credentials: true })` rejects untrusted origins; auth uses `Authorization: Bearer` + `x-guest-token` headers (`localStorage`/`sessionStorage`) rather than auth cookies.
- **HTTPS Enforcement:** Not enforced inside Express (`app.ts`) — must be terminated and redirected HTTP→HTTPS at the cloud load balancer / Vercel / Nginx TLS ingress.
- **CI Workflow (`.github/workflows/ci.yml`):** Verifies frontend lint/tests/build, backend `prisma validate`/`generate`/`tsc`/`vitest`, and Docker image builds cleanly. *(Note: CI runs on `main`, `develop`, `feat/**` — `fix/**` branches are not in `on.push.branches` unless opened as a PR into `develop`/`main`.)*
