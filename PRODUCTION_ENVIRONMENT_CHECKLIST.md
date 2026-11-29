# ServeQR — Production Environment Readiness Checklist

## 1. Environment Validation Verification ([`backend/src/config/env.ts`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/src/config/env.ts))

| Check | Status | Details & Evidence |
| :--- | :---: | :--- |
| **Placeholder Razorpay Keys Blocked in Production** | Verified | Rejects `rzp_test_placeholder`, `placeholder_secret`, `placeholder_webhook_secret`, `replace_me`, `changeme`, and short/invalid prefixes on `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` |
| **Default & Weak JWT Secrets Blocked** | Verified | Enforces `>= 32` chars, `>= 10` distinct chars, non-placeholder check, and `JWT_ACCESS_SECRET !== JWT_REFRESH_SECRET` in production (`envAndSecurity.test.ts` passed) |
| **QR & Guest Signing Secret Strength** | Verified | Enforces `>= 24` chars, `>= 8` distinct chars, non-default checks, and `QR_TOKEN_PEPPER !== GUEST_TOKEN_SECRET` |
| **Database Credentials & TLS Verified** | Verified | Rejects weak/default DB passwords (`postgres`, `password`, etc., `< 12` chars) and requires `sslmode=require\|verify-ca\|verify-full` unless `ALLOW_INSECURE_LOCAL_DB=true` on local/Docker host |
| **Frontend Env Secret Isolation** | Verified | Grep/scan of `src/`, `index.html`, and built `dist/assets/*.js` found `0` backend secret names or credentials |
| **Git Secret Hygiene** | Verified | `.gitignore` ignores `.env` and `.env.*` (except `!.env.example`); `git ls-files` contains only `.env.example` and `backend/.env.example` |
| **Secret Redaction in Logs & Validation Errors** | Verified | `env.ts` logs only schema paths/messages on failure; [`logger.ts`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/src/utils/logger.ts) redacts `password`, `authorization`, `cookie`, `x-guest-token`, `x-razorpay-signature`, JWT/Razorpay/DB secret keys |
| **Production CORS Allowlist** | Verified | Rejects `*` wildcards and plain `http://` origins in production; supports comma-separated HTTPS origins enforced on both Express (`app.ts`) and Socket.IO (`realtimeEmitter.ts`) |
| **HTTPS Enforcement & HSTS** | Verified | `app.set('trust proxy', 1)`, `helmet({ hsts: { maxAge: 31536000, includeSubDomains: true } })`, and `403 HTTPS is required` on non-HTTPS production requests (health probes exempt) |
| **Cookie Security Surface** | Verified (N/A) | App uses Bearer JWT + `x-guest-token` headers (`sessionStorage`/`localStorage`); no auth/session cookies are issued |
| **Debug Mode Disabled in Production** | Verified | `logger.level = 'info'` (not `'debug'`), `prisma` logs `['error']` only, and `errorHandler.ts` strips `stack` and internal error messages (`envAndSecurity.test.ts` passed) |

---

## 2. Manual Production Configuration Checklist (Required Before Launch)
- [ ] Copy [`backend/.env.example`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/.env.example) to secret manager and set unique high-entropy secrets (`>= 32` chars for JWT secrets, `>= 24` chars for `QR_TOKEN_PEPPER` and `GUEST_TOKEN_SECRET`).
- [ ] Provision managed PostgreSQL credentials (`>= 12`-char random password) with `?sslmode=require` (or `verify-full`) and automated daily backups + PITR.
- [ ] Configure live `RAZORPAY_KEY_ID` (`rzp_live_*`), `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` pointing to `https://<api-domain>/api/v1/webhooks/razorpay`.
- [ ] Set `CLIENT_ORIGIN=https://<frontend-domain>` and deploy behind a TLS-terminating reverse proxy forwarding `X-Forwarded-Proto: https` and WebSocket `Upgrade`/`Connection` headers.
- [ ] Set `NODE_ENV=production` and `VITE_USE_BACKEND_API=true` for frontend builds.
