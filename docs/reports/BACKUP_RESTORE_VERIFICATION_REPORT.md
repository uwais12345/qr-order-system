# ServeQR — Backup & Disaster Recovery Verification Report

## 1. Executed Backup & Restore Verification
- **Strategy in Repo:** Manual `pg_dump -Fc` / `pg_restore` runbook in `backend/README.md`; **no automated backup cron, retention policy, or off-site encrypted storage exists in the repository**.
- **Isolated Drill Executed (`serveqr` → `serveqr_restore_test`):**
  1. `pg_dump -U postgres -Fc serveqr`: **`536 ms`**, **`101,899 bytes`**.
  2. `pg_restore -U postgres -d serveqr_restore_test --no-owner`: **`936 ms`**.
  3. **Row Parity (`restaurants,users,menu_items,customer_orders,payments`):** `2,6,5,25,25` = `2,6,5,25,25`.
  4. **Prisma Queries Against Restored DB (`scratch/crash_and_restore_drill.mjs`):** `customerOrder.findMany({ take: 10, include: { items: true, taxLines: true, payments: true } })` returned **`queriedOrders: 10, orphanPayments: 0, orphanItems: 0`**.
  5. Temporary `serveqr_restore_test` DB dropped cleanly afterward (`serveqr` untouched).

## 2. RPO / RTO & Missing Automation Plan
- **Measured Local Restore RTO:** `< 2s` (`936 ms` on test dataset); realistic production RTO with managed snapshots: **10–30 minutes**.
- **Current RPO:** **Manual / Unbounded** until automated backups are scheduled.
- **Recommended Implementation Plan:** Enable managed PostgreSQL daily encrypted snapshots (30-day retention) + continuous WAL PITR (`RPO ≤ 5 minutes`), plus an off-site encrypted S3/GCS bucket for logical `pg_dump` backups.
