# ServeQR — Database & Backend Crash Recovery Report

**Simulation Environment:** Isolated local Node.js backend (`PORT=5055`, `dist/server.js`) connected to local PostgreSQL 16 (`serveqr`), plus mocked Prisma failure tests.

---

## 1. Executed Crash & Transaction Recovery Simulations
1. **Backend Process Termination (`SIGTERM`) & Restart Recovery (`scratch/crash_and_restore_drill.mjs`):**
   - Started isolated backend on `:5055` (`initialHealth: "CONNECTED"`).
   - Placed an `ONLINE` order (`PaymentStatus.INITIATED`).
   - Sent `SIGTERM` (`termination: { code: null, signal: "SIGTERM" }`), restarted `node dist/server.js` on `:5055`.
   - **Observed:** `restartedHealth: "CONNECTED"`, `pendingOrderRecovered: true`, `recoveredPaymentStatus: "INITIATED"` — order, items, tax lines, and `INITIATED` payment remained intact and retrievable after restart.
2. **Transaction Rollback & Concurrency Recovery:**
   - Verified `checkout.service.ts` wraps order + items + modifiers + tax lines + payment + cart closure + new cart creation in a single `Prisma.TransactionIsolationLevel.Serializable` transaction (`withCheckoutRetry`, max 3 attempts on `P2034`/`P2002`).
   - Verified `BUG-008` concurrent duplicate checkout recovery (`200 idempotentReplay`) and `BUG-009` atomic KDS status claim (`[200, 409]`).
3. **Database Restored Integrity (`serveqr_restore_test`):**
   - Executed Prisma `customerOrder.findMany({ take: 10, include: { items: true, taxLines: true, payments: true } })` against restored DB: `queriedOrders: 10, orphanPayments: 0, orphanItems: 0`.
4. **Not Tested:** Live mid-flight `SIGKILL` during PostgreSQL `COMMIT`, live PostgreSQL container kill mid-transaction, and connection-pool exhaustion (`>100` open DB transactions).
