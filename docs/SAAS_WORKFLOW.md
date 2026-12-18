# Buffet QR — SaaS workflow (demo → trial → subscription)

This document covers the public marketing site, demo onboarding, the 30-day free trial and paid
subscriptions. Existing QR ordering, restaurant operations and Super Admin features are unchanged.

## 1. Application routes

Routing is resolved client-side in `src/App.tsx` via `resolveAppRoute()` (`src/domain/portalRoutes.ts`).
Customer QR routes are matched **first**, so they can never collide with marketing pages.

| Area | Route | Auth | Notes |
|---|---|---|---|
| Customer QR ordering | `/menu/:slug?table=…` | QR token | Unchanged, matched before everything else |
| Marketing | `/`, `/about`, `/features`, `/how-it-works`, `/pricing`, `/contact` | Public | `/` **always** shows the landing page — signed-in users are not redirected |
| Demo booking | `/book-demo`, `/book-demo/success` | Public | |
| Login alias | `/login` | Public | Redirects to `/restaurant/login` (or dashboard if signed in) |
| Account activation | `/activate-account?token=…` | Activation token | Sets the owner's password, then opens `/restaurant/dashboard` |
| Billing portal | `/subscription`, `/subscription-expired`, `/payment-success`, `/payment-failed` | Restaurant owner | Standalone (outside the dashboard shell) so it works after expiry |
| Super Admin | `/super-admin/login`, `/dashboard`, `/demo-requests`, `/restaurants`, `/subscriptions`, `/payments`, `/reports`, `/settings` | SUPER_ADMIN | |
| Restaurant | `/restaurant/login`, `/dashboard`, `/menu`, `/orders`, `/settings`, `/subscription`, … | OWNER / KITCHEN | Locked to `/subscription-expired` when the subscription lapses |
| Anything else | | | 404 page |

Hosting: `vercel.json` and `nginx.frontend.conf` already fall back to `index.html` for all paths.

Frontend guards only drive redirects. **Every sensitive check is enforced by the backend.**

## 2. Demo approval workflow

1. Visitor submits `/book-demo` → `POST /api/v1/public/demo-requests`
   - Zod validation (frontend mirrors it), honeypot field, per-IP rate limit, 24h duplicate detection.
   - Stored as `DemoRequest` with status `PENDING` and a unique reference code.
   - Emails: alert to `SUPER_ADMIN_NOTIFICATION_EMAILS`, acknowledgement to the customer.
   - **No credentials are issued at this stage.**
2. Super Admin reviews at `/super-admin/demo-requests` (`/api/v1/super-admin/demo-requests`, SUPER_ADMIN only):
   search, status filter, details, internal notes, approve or reject.
3. **Approve** (single DB transaction): creates the restaurant tenant + public ID + default branch,
   owner user and membership, a `TRIAL` subscription on the `FREE_TRIAL` plan
   (`startsAt = now`, `endsAt = now + TRIAL_DURATION_DAYS`) and an activation token.
   - Only the **SHA-256 digest** of the token is stored; it expires after `ACTIVATION_LINK_TTL_HOURS`
     and is single-use.
   - The welcome email contains the restaurant ID, login URL, activation link, trial length and expiry.
     **No password is ever emailed.**
   - If email delivery fails or is not configured, the Super Admin UI shows the link once so it can
     be shared manually. "Resend activation email" issues a fresh link.
4. **Reject**: optional reason, optional customer email.
5. Owner opens `/activate-account?token=…`, sets a password (hashed with the existing auth stack),
   is signed in and redirected to `/restaurant/dashboard`.

## 3. Trial lifecycle

| DB status | API lifecycle status | Access |
|---|---|---|
| `TRIAL` (within dates) | `FREE_TRIAL` | Full |
| `ACTIVE` (within dates) | `ACTIVE` | Full |
| `TRIAL`/`ACTIVE` past `endsAt` | `EXPIRED` (even before the sweep runs) | Locked |
| `EXPIRED`, `CANCELLED`, `SUSPENDED` | same | Locked |

- `requireTenant` (backend) returns **HTTP 402 `SUBSCRIPTION_REQUIRED`** for lapsed tenants on every
  operational route. Only routes marked `allowLapsedSubscription` (billing, profile,
  `/subscription-access`) stay open, so an expired owner can still log in and pay.
- Super Admin always bypasses the gate.
- **No data is deleted** on expiry; menus, orders, tables and settings are preserved.
- Frontend: `useSubscriptionAccess` polls `/restaurants/:id/subscription-access`; the restaurant module
  shows a days-remaining banner inside the reminder window and redirects lapsed tenants to
  `/subscription-expired`. Any 402 from any API call triggers an immediate re-check.

## 4. Subscription & payment workflow

1. `/subscription` lists ACTIVE catalogue plans (monthly/yearly prices come from `SubscriptionPlan`
   rows, editable by the Super Admin). Internal plans like `FREE_TRIAL` cannot be purchased.
2. "Subscribe Now" → backend creates the Razorpay order/subscription (existing billing module).
3. Razorpay Checkout runs in the browser; the result is sent to the backend for **HMAC signature
   verification**. Webhooks (`/api/v1/billing/webhooks/razorpay`) are signature-verified and deduplicated.
4. Only after verification: subscription → `ACTIVE`, validity dates set, payment recorded in the
   transaction ledger, payment confirmation email queued (idempotent). Browser redirects alone never
   activate anything.
5. `/payment-success` refreshes access and returns the owner to the dashboard; `/payment-failed`
   explains the failure and lets them retry.
6. Super Admin sees all payments at `/super-admin/payments`.

## 5. Background jobs

`startSubscriptionScheduler()` (started in `backend/src/server.ts`) runs every
`SUBSCRIPTION_JOB_INTERVAL_MINUTES` (default 60):

- Expire lapsed trials/subscriptions (sends "trial expired" email once).
- Trial expiry reminders at `TRIAL_REMINDER_DAYS` (default `7,3,1`).
- Renewal reminders at `RENEWAL_REMINDER_DAYS` (default `7,1`).
- Payment confirmations for verified payments.

All emails use dedupe keys, so each is sent once even across restarts or multiple instances.
Disable with `ENABLE_SUBSCRIPTION_JOBS=false` (e.g. for a dedicated worker setup).

## 6. Environment variables (backend)

| Variable | Default | Purpose |
|---|---|---|
| `APP_PUBLIC_URL` | first `CLIENT_ORIGIN` | Base URL used in email links (activation, login, billing) |
| `RESEND_API_KEY` | — | Transactional email provider (already used for OTP email) |
| `EMAIL_FROM` | falls back to `OTP_EMAIL_FROM` | Sender address, e.g. `Buffet QR <hello@yourdomain>` |
| `EMAIL_REPLY_TO` | — | Optional reply-to |
| `SUPER_ADMIN_NOTIFICATION_EMAILS` | — | Comma-separated recipients for new demo request alerts |
| `TRIAL_DURATION_DAYS` | `30` | Free trial length |
| `ACTIVATION_LINK_TTL_HOURS` | `72` | Activation link lifetime |
| `TRIAL_REMINDER_DAYS` | `7,3,1` | Days-before-expiry for trial reminders |
| `RENEWAL_REMINDER_DAYS` | `7,1` | Days-before-expiry for renewal reminders |
| `SUBSCRIPTION_JOB_INTERVAL_MINUTES` | `60` | Scheduler interval |
| `ENABLE_SUBSCRIPTION_JOBS` | enabled outside tests | Turn the scheduler on/off |
| `RAZORPAY_SUBSCRIPTION_KEY_ID` / `_KEY_SECRET` | — | Platform Razorpay account for SaaS billing (set both) |
| `RAZORPAY_SUBSCRIPTION_WEBHOOK_SECRET` | — | Verifies subscription webhooks |

## 7. Email configuration

Email is sent through Resend's HTTP API (`backend/src/modules/notifications/email.service.ts`).
Every message is recorded in `EmailNotification` (type, recipient, status, provider message ID, dedupe key).
If `RESEND_API_KEY` / `EMAIL_FROM` are missing, messages are recorded as `SKIPPED` and the app keeps working.
Tokens and secrets are never logged, and recipient addresses are masked in logs.

Templates (`email.templates.ts`, all HTML-escaped): demo alert (admin), demo acknowledgement, demo
approved/welcome, demo rejected, account activation, welcome after activation, trial expiry reminder,
trial expired, payment success, subscription renewal reminder.

## 8. Payment gateway configuration

1. Create a Razorpay account for platform billing and set `RAZORPAY_SUBSCRIPTION_KEY_ID`/`_KEY_SECRET`.
2. In Razorpay Dashboard → Webhooks, point to `https://<api-host>/api/v1/billing/webhooks/razorpay`
   with `RAZORPAY_SUBSCRIPTION_WEBHOOK_SECRET`; enable payment and subscription events.
3. Create paid plans as Super Admin (Subscription Mgmt → Create plan); keep `FREE_TRIAL` internal.

## 9. Database

Migration `backend/prisma/migrations/20261218090000_saas_demo_requests_trial_onboarding` adds the `demo_requests` and `email_notifications` tables, the `DR00001…` reference sequence,
`restaurants.invite_token_expires_at` (activation links reuse the existing hashed invite-token column, now
with an expiry) and the internal `FREE_TRIAL` plan. Tenants, owners, memberships, subscriptions, plans and
payments reuse the existing tables. Nothing is duplicated.

```bash
cd backend
npx prisma migrate deploy   # apply
npx prisma generate
```

## 10. Testing

```bash
npm test                 # frontend (routes, validation, UI logic)
cd backend && npm test   # backend, incl. tests/modules/saasOnboarding.test.ts
```

`saasOnboarding.test.ts` covers: validation, PENDING storage without credentials, honeypot, duplicates,
rate limiting, SUPER_ADMIN-only management, atomic approval with a 30-day trial, hashed/expiring/single-use
activation links, rejection, 402 lockout after expiry, expired owner can still reach billing, tenant
isolation, expiry sweep (data preserved), reminder dedupe and verified-only payment confirmations.
