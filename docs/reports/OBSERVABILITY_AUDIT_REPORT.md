# ServeQR — Observability & Monitoring Audit Report

## 1. Implemented Capabilities (Verified in Source)
- **Structured Logging (`backend/src/utils/logger.ts`):** `pino` (`debug` in dev, `info` in prod, `silent` in test) with automatic redaction (`password`, `passwordHash`, `token`, `guestToken`, `accessToken`, `refreshToken`, `secret`, `authorization`, `x-guest-token`).
- **Request Correlation (`backend/src/middlewares/requestLogger.ts`):** Assigns/propagates `x-request-id`, logs `{ requestId, method, path, statusCode, durationMs }` without query strings or sensitive headers.
- **Health & Readiness Probes (`backend/src/app.ts`):** `GET /health`, `GET /api/v1/health`, and `GET /api/v1/ready` run `SELECT 1` against PostgreSQL and return `200 UP` or `503 DOWN`.
- **Business Audit Trail (`backend/src/utils/audit.ts`):** Records immutable `AuditLog` entries for onboarding, subscriptions, menu/table/QR mutations, staff changes, order rejections/cancellations, and offline settlements.

---

## 2. Missing Observability (Recommended Before Scale)
- **Error Tracking:** No Sentry / Bugsnag integration for uncaught frontend or backend exceptions.
- **Metrics & APM:** No `/metrics` Prometheus endpoint, DB query duration histograms, or Socket.IO active-connection gauges.
- **Distributed Tracing:** No OpenTelemetry instrumentation.
- **Alerting Rules (Recommended to Configure at Hosting/APM Layer):**
  1. `5xx` API error rate `> 1%` over 5 minutes
  2. `/api/v1/ready` returning `503` (DB unreachable)
  3. Razorpay webhook/verify `400`/`500` failure spike
  4. API P95 latency `> 1000ms` or DB connection count `> 80%` of `max_connections`
  5. Repeated `/auth/login` `401` / `429` spikes
