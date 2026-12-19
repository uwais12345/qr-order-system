# ServeQR — Single-Node Deployment Verification Report

## 1. Architecture Constraint Summary
Redis and distributed coordination stores are **not implemented** in ServeQR (`docker-compose.yml`, `backend/package.json`). The backend uses in-process memory for:
- Socket.IO room subscriptions and broadcasts ([`realtimeEmitter.ts`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/src/realtime/realtimeEmitter.ts))
- Staff refresh-token revocation (`revokedRefreshTokens` Map in [`auth.service.ts`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/src/modules/auth/auth.service.ts))
- Guest menu 15s TTL cache (`guestMenuCache` Map in [`guestSession.service.ts`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/src/modules/guest/guestSession.service.ts))
- IP rate limiters (`authLimiter` in `app.ts`, `guestActionLimiter` in `guest.routes.ts`)

**Horizontal scaling (> 1 backend instance) is NOT supported in this release.**

---

## 2. Verification Results

| Requirement | Result | Observed Evidence |
| :--- | :---: | :--- |
| **Single-Instance Startup Guard** | **Passed** | Added `assertSingleNodeRuntime()` in [`env.ts`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/src/config/env.ts) & [`server.ts`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/src/server.ts) plus `deploy.replicas: 1` & `container_name: serveqr-backend` in [`docker-compose.yml`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/docker-compose.yml). Spawning `WEB_CONCURRENCY=2 node dist/server.js` failed fast with exit code `1` |
| **Single-Node Restart & Socket.IO Reconnect** | **Passed** | Restarted backend on `PORT=5058`; `/health` recovered UP and live Chrome CDP tabs automatically re-established Socket.IO connections |
| **Database Connection Recovery (`/ready`)** | **Passed** | Stopped `serveqr-postgres` → `/api/v1/ready` returned `503 DISCONNECTED`; restarted Postgres → `/api/v1/ready` automatically recovered `200 CONNECTED` without restarting backend (`db_recovery_and_deploy_drill.mjs`) |
| **Health & Readiness Endpoints** | **Passed** | `/health`, `/api/v1/health`, and `/api/v1/ready` return `200 UP` when PostgreSQL responds to `SELECT 1` and `503 DOWN` when unreachable |
| **Refresh-Token Revocation Behaviour** | **Partial (Memory-Only Limit)** | `POST /auth/logout` (`200`) caused pre-restart `POST /auth/refresh` to return `401`; **after process restart**, `POST /auth/refresh` returned `200` because `revokedRefreshTokens` clears on restart. `GuestSession` and `QRToken` revocations persist in PostgreSQL and survive restarts |

---

## 3. Mandatory Deployment Rules (Until Redis Is Approved)
1. Run strictly **1 backend container/process** (`REPLICAS=1`, `WEB_CONCURRENCY=1`, no PM2 cluster mode).
2. Use single-instance rolling/recreate deploy windows (`container_name: serveqr-backend`), noting that in-flight WebSocket clients auto-reconnect within 1–10s (`socketClient.ts`) and previously logged-out refresh tokens become accepted again after process restart until expired (`7d`).
3. To enable multi-instance scaling later, install `@socket.io/redis-adapter` + `ioredis` and migrate `revokedRefreshTokens`, `guestMenuCache`, and `rate-limit-redis` to shared Redis.
