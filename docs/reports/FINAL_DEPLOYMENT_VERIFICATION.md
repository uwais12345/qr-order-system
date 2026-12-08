# ServeQR — Final Deployment & Staging Verification Report

## 1. Staging Build, Migration & Probe Verification

| Deployment Gate | Result | Evidence |
| :--- | :---: | :--- |
| **Lockfile Consistency (`npm ls --depth=0`)** | Passed (`0`) | Root & backend dependency trees verified consistent |
| **Docker Compose Validation (`docker compose config --quiet`)** | Passed (`0`) | Multi-service topology (`postgres`, `backend` with `replicas: 1`, `frontend` Nginx) valid |
| **Backend TypeScript & Build (`tsc`)** | Passed (`0`) | Clean compilation into `backend/dist/` |
| **Frontend TypeScript (`npm run lint`)** | Passed (`0`) | Zero strict TS errors |
| **Frontend Vite Production Build (`npm run build`)** | Passed (`1.65s`) | `2554 modules` transformed cleanly into `dist/` |
| **Prisma Migration Status (`npx prisma migrate status`)** | Passed | `Database schema is up to date!` |
| **Environment Startup Guard (`NODE_ENV=production`)** | Passed | `parseAndValidateEnv` + `assertSingleNodeRuntime` tested on valid & invalid configurations (`74/74`) |
| **Health (`/health`) & Readiness (`/api/v1/ready`)** | Passed | `200 UP / CONNECTED`; `docker stop` -> `503 DOWN / DISCONNECTED`; `docker start` -> `200 UP / CONNECTED` |
| **Auth, QR Ordering, KDS, Super Admin, Socket.IO** | Passed | Verified end-to-end in live Google Chrome headless (`0` runtime exceptions, `0` unexpected `5xx`) |
| **Sandbox Checkout Verification** | Passed (API) / Partial (Popup) | `payment.test.ts` (`7/7`) verifies mocked Razorpay order/verify/webhook/refund; live external `checkout.razorpay.com` JS popup not invoked without live credentials (`BUG-014` returns structured `502`) |
| **Graceful Shutdown (`SIGTERM`)** | Verified | Code closes Socket.IO, HTTP server, and `prisma.$disconnect()` within 10s timeout ([`server.ts`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/src/server.ts)); live process stop observed on `SIGTERM` |
| **Direct Production Deploy** | Safeguarded | Explicitly NOT deployed to production (`staging/local isolated only`) |

---

## 2. Deployment & Rollback Verification Runbook
1. **Pre-Deploy Backup:** Create PostgreSQL logical backup (`pg_dump -Fc serveqr > serveqr_pre_deploy.dump`) before running `prisma migrate deploy`.
2. **Single-Node Deploy:** Build `serveqr-backend` and `serveqr-frontend`, deploy exactly `1` backend replica, verify `/api/v1/ready` returns `200 CONNECTED`.
3. **Rollback Procedure:**
   - Stop new backend image/process and re-launch previous known-good image tag (`serveqr-backend:<prev-tag>`).
   - If a migration was applied and must be reverted, restore from `serveqr_pre_deploy.dump` (`pg_restore --clean --if-exists`) or apply down-SQL before restarting previous image.
   - Verify `/health`, `/api/v1/ready`, guest `/guest/menu`, and Socket.IO `/socket.io/` health before reopening traffic.
*(Rollback data-integrity & crashed-server recovery drills previously verified in [`CRASH_RECOVERY_REPORT.md`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/CRASH_RECOVERY_REPORT.md) and [`BACKUP_RESTORE_VERIFICATION_REPORT.md`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/BACKUP_RESTORE_VERIFICATION_REPORT.md).)*
