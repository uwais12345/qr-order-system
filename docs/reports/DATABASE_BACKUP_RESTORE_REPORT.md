# ServeQR — Database Migration, Backup & Restore Certification Report

**Database Engine:** PostgreSQL 16 (`postgres:16-alpine` in Docker container `serveqr-postgres`)
**ORM / Migrations:** Prisma `5.22.0`, migration `20261127000000_init`

---

## 1. Migration Verification
- **Defect Caught & Fixed (`BUG-001`):** `20261127000000_init/migration.sql` initially failed (`P3018` / `42601`) due to a leading 3-byte UTF-8 BOM (`EF BB BF`). Stripped BOM, marked rolled back, deployed cleanly, and verified with `npx prisma migrate status` (`Database schema is up to date!`).
- **Seed Idempotency:** Verified `npx prisma db seed` creates `Basic`, `Professional`, `Enterprise` plans, `SUPER_ADMIN`, `ABC Restaurant`, and `Spice Courtyard` safely without duplicating existing rows.

---

## 2. Isolated Backup & Restore Drill (Actually Executed)
- **Dump Command:** `docker exec serveqr-postgres pg_dump -U postgres -Fc serveqr -f /tmp/serveqr_drill.dump`
  - **Measured Duration:** **`536 ms`**
  - **Dump File Size:** **`101,899 bytes`**
- **Restore Command:** `CREATE DATABASE serveqr_restore_test;` → `pg_restore -U postgres -d serveqr_restore_test --no-owner /tmp/serveqr_drill.dump`
  - **Measured Restore Duration:** **`936 ms`**
- **Row-Count & Integrity Parity Check (`restaurants,users,menu_items,customer_orders,payments`):**
  - Source `serveqr`: **`2,6,5,25,25`**
  - Restored `serveqr_restore_test`: **`2,6,5,25,25`** (100% match; foreign keys & constraints restored cleanly; temporary `serveqr_restore_test` DB dropped afterward).

---

## 3. RPO & RTO Assessment
- **Measured Local RTO (small DB restore):** `< 2 seconds` (`936 ms` restore + app reconnect). In production with automated daily/hourly `pg_dump` or managed RDS snapshots, realistic **RTO is 10–30 minutes** depending on DB size.
- **RPO:** **Not automated in repo** (only a manual `pg_dump` runbook exists in `backend/README.md`). Until scheduled automated backups + WAL archiving/PITR are enabled in production hosting, **RPO equals your manual backup interval** (recommendation: enable automated daily snapshots + PITR for `RPO ≤ 5 minutes`).
