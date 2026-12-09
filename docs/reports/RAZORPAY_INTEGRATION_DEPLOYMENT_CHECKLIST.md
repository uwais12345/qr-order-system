# ServeQR — Razorpay Integration & Staging Deployment Checklist (`TEST_MODE_ONLY`)

> **Important:** Keep Razorpay in **Test Mode** (`rzp_test_*`) until production sign-off is complete. Never place `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, or live credentials inside frontend bundles (`VITE_*`) or Git commits.

---

## 1. Razorpay Dashboard Webhook Setup (Test Mode)

ServeQR uses **two isolated raw-body HMAC webhook endpoints** so customer food-order settlements and restaurant SaaS subscriptions stay cleanly separated:

### A. Customer Food Ordering & Route Transfers Webhook
- **Webhook URL:** `https://<YOUR_RENDER_BACKEND_DOMAIN>/api/v1/webhooks/razorpay`
- **Secret Environment Variable (Backend):** `RAZORPAY_WEBHOOK_SECRET`
- **Active Events to Select:**
  - `payment.captured`
  - `payment.failed`
  - `refund.processed`
  - `refund.failed`
  - `transfer.processed` *(required if using Razorpay Route linked accounts)*
  - `transfer.failed`
  - `settlement.processed`
  - `account.under_review`, `account.activated`, `product.route.activated` *(optional Route onboarding sync)*

### B. Restaurant SaaS Monthly/Annual Subscriptions Webhook
- **Webhook URL:** `https://<YOUR_RENDER_BACKEND_DOMAIN>/api/v1/billing/webhooks/razorpay`
- **Secret Environment Variable (Backend):** `RAZORPAY_SUBSCRIPTION_WEBHOOK_SECRET` *(falls back to `RAZORPAY_WEBHOOK_SECRET` if omitted and using one Razorpay account)*
- **Active Events to Select:**
  - `subscription.authenticated`
  - `subscription.activated`
  - `subscription.charged`
  - `invoice.paid`
  - `subscription.pending`
  - `subscription.halted`
  - `invoice.payment_failed`
  - `subscription.cancelled`
  - `subscription.completed`
  - `payment.captured`
  - `order.paid`
  - `payment.failed`

> For local development against Razorpay webhooks, expose `http://localhost:5000` with HTTPS tunneling (e.g., ngrok or Cloudflare Tunnel) and register the tunnel URL in Razorpay Test Mode Webhooks.

---

## 2. Backend Environment Variables (Render)

| Variable | Required | Purpose |
|---|---|---|
| `NODE_ENV` | Yes (`production` on Render) | Enables production startup secret validation & security headers |
| `PORT` | Yes (`5000`) | Express + Socket.IO listener port |
| `API_PREFIX` | Yes (`/api/v1`) | REST API prefix |
| `CLIENT_ORIGIN` | Yes | Comma-separated Vercel HTTPS origin(s), no `*` |
| `ENFORCE_HTTPS` | Yes (`true`) | Enforces TLS behind Render proxy |
| `ALLOW_INSECURE_LOCAL_DB` | `false` | Set `false` for managed PostgreSQL with SSL (`?sslmode=require`) |
| `DATABASE_URL` | Yes | PostgreSQL connection string (`>=12` char password, SSL required in prod) |
| `JWT_ACCESS_SECRET` | Yes | High-entropy random secret (`>=32` chars) |
| `JWT_REFRESH_SECRET` | Yes | Distinct high-entropy random secret (`>=32` chars) |
| `QR_TOKEN_PEPPER` | Yes | High-entropy random secret (`>=24` chars) |
| `GUEST_TOKEN_SECRET` | Yes | Distinct high-entropy random secret (`>=24` chars) |
| `RAZORPAY_KEY_ID` | Yes | Test key ID (`rzp_test_...`) |
| `RAZORPAY_KEY_SECRET` | Yes | Test key secret (backend only) |
| `RAZORPAY_WEBHOOK_SECRET` | Yes | Webhook secret matching Webhook A |
| `RAZORPAY_SUBSCRIPTION_KEY_ID` | Optional | Separate key ID for platform SaaS billing (falls back to `RAZORPAY_KEY_ID`) |
| `RAZORPAY_SUBSCRIPTION_KEY_SECRET` | Optional | Separate key secret for platform SaaS billing |
| `RAZORPAY_SUBSCRIPTION_WEBHOOK_SECRET` | Optional | Webhook secret matching Webhook B |

---

## 3. Frontend Environment Variables (Vercel)

| Variable | Purpose |
|---|---|
| `VITE_USE_BACKEND_API` | Set to `true` to connect frontend to Render backend |
| `VITE_API_BASE_URL` | `https://<YOUR_RENDER_BACKEND_DOMAIN>/api/v1` |
| `VITE_BACKEND_ORIGIN` | `https://<YOUR_RENDER_BACKEND_DOMAIN>` |
| `VITE_SOCKET_URL` | `https://<YOUR_RENDER_BACKEND_DOMAIN>` |

---

## 4. Verification Checklist Before Staging Sign-Off

1. Confirm `prisma migrate status` reports all migrations applied cleanly with zero drift.
2. Verify `/api/v1/health` and `/api/v1/ready` return HTTP `200`.
3. In Super Admin -> Billing & Revenue -> Gateway Settings, confirm gateway mode shows `TEST` (not `LIVE` or `UNCONFIGURED`).
4. Place a guest order using **Online Payment** -> complete Razorpay Test Checkout -> verify `POST /api/v1/guest/payments/verify` promotes order cleanly and customer receives Socket.IO status update.
5. Trigger a test `subscription.charged` / `subscription.halted` webhook delivery from Razorpay Test Dashboard and inspect `SubscriptionWebhookEvent` idempotency and tenant subscription validity.
6. Verify inactive subscriptions allow Restaurant Owner login & billing invoice access while blocking new guest order placement (`403`).
