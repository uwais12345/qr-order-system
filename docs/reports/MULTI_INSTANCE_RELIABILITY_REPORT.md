# ServeQR — Multi-Instance & Socket.IO Reliability Report

## 1. Architecture Inspection Result
- **Redis Implemented?** **No.** Inspected `docker-compose.yml`, `backend/package.json`, `backend/src/realtime/realtimeEmitter.ts`, and `backend/src/modules/auth/auth.service.ts`:
  - `Socket.IO` runs with the default in-memory adapter (no `@socket.io/redis-adapter`).
  - `revokedRefreshTokens` (`auth.service.ts`) and `guestMenuCache` (`guestSession.service.ts`) are in-process `Map`s.
  - `express-rate-limit` uses its default in-memory store.

## 2. Verification Summary
- **Single-Instance Socket.IO Reliability:** **PASS** — Guest & Kitchen handshakes, server-side room authorization, cross-tenant `subscribe:branch` rejection, revoked-QR handshake rejection (`SEC-001`), live `order:created` / `order:status_updated`, `50` concurrent connections (`588ms`, `0%` drop), and disconnect/reconnect HTTP resync all verified live.
- **Multi-Instance Cross-Node Delivery / Redis Failover:** **NOT APPLICABLE / NOT READY** — Redis is not implemented in this codebase, so running >1 backend replica behind a load balancer without sticky sessions + Redis adapter would drop cross-instance Socket.IO room broadcasts and split refresh-token revocation state.
- **Recommended Approved Architecture (When Scaling >1 Replica):** Add 1 managed Redis service with `@socket.io/redis-adapter`, `rate-limit-redis`, shared refresh `jti` revocation set, and Redis pub/sub menu cache invalidation (with sticky sessions on `/socket.io/*` or WebSocket-only transport).
