# ServeQR — Database Index Optimization Review

## 1. Benchmark Method (No Schema Changes Applied)
- **Tooling:** PostgreSQL 16 `EXPLAIN (ANALYZE, BUFFERS)` executed via Prisma `$queryRawUnsafe`.
- **Baseline Data:** `37` `CustomerOrder` rows, `37` `Payment` rows, `4` `RestaurantSubscription` rows.
- **Scaled Simulation (Rolled-Back Transaction):** Inserted `20,000` synthetic `customer_orders` + `20,000` `payments` + `2,000` `restaurant_subscriptions`, ran `ANALYZE`, measured **BEFORE** and **AFTER** `CREATE INDEX`, and rolled back cleanly (`customer_orders.count()` confirmed unchanged at `37`).

---

## 2. Candidate Index Measurements & Decisions

### A. `Payment.providerOrderRef` (`payments(provider_order_ref)`)
- **Prisma Query ([`payment.service.ts#L305`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/src/modules/payment/payment.service.ts#L305)):** Webhook lookup `prisma.payment.findFirst({ where: { providerOrderRef } })`.
- **BEFORE (20k rows, no index):** `Seq Scan on payments`, `Rows Removed by Filter: 15468`, **344 shared buffers**, Execution Time: **`1.332 ms`**.
- **AFTER (with B-tree index):** `Index Scan using idx_tmp_payments_provider_order_ref on payments`, **3 buffers**, Execution Time: **`0.052 ms`** (**~25× faster, ~115× fewer buffer reads**).
- **Recommendation:** **JUSTIFIED — APPROVE MIGRATION.** Unindexed webhooks scan the entire `payments` table linearly.

### B. `CustomerOrder(restaurantId, status, createdAt)` (`customer_orders(restaurant_id, status, created_at)`)
- **Prisma Query ([`order.service.ts#L25-L42`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/src/modules/order/order.service.ts#L25-L42)):** KDS queue (`restaurantId` + active `status` + `ORDER BY createdAt ASC LIMIT 50`) and order history.
- **BEFORE (20k rows):** Planner used existing single-column `customer_orders_status_idx` (`0.100–0.526 ms`, `6–21` buffers) or `customer_orders_created_at_idx` (`0.071 ms`, `34` buffers).
- **AFTER (with composite index):** On single-tenant-dominated seed (`10k–20k` rows), planner continued picking `customer_orders_status_idx` (`0.125–0.139 ms`) and `customer_orders_created_at_idx` (`0.044 ms`), because global active statuses were narrow.
- **Recommendation:** **JUSTIFIED FOR MULTI-TENANT SCALE — INCLUDE IN APPROVED INDEX MIGRATION.** As multiple active restaurants accumulate concurrent `PENDING`/`SERVED` volume, single-column `status` or `created_at` indexes force cross-tenant heap filtering; composite `(restaurant_id, status, created_at)` keeps per-tenant scans isolated.

### C. `RestaurantSubscription(restaurantId, createdAt)` (`restaurant_subscriptions(restaurant_id, created_at)`)
- **Prisma Query ([`restaurant.service.ts#L96`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/src/modules/restaurant/restaurant.service.ts#L96), [`table.service.ts#L52`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/src/modules/table/table.service.ts#L52)):** `findFirst({ where: { restaurantId }, orderBy: { createdAt: 'desc' } })`.
- **Current Data (4 rows):** `Bitmap Index Scan` using existing `restaurant_subscriptions_restaurant_id_idx` (`Heap Blocks: exact=1`, `0.388 ms`).
- **Synthetic 2,000 rows for 1 restaurant:** `Seq Scan + Top-N Sort` (`45` buffers, `0.401 ms`) → `Index Scan Backward` (`3` buffers, `0.048 ms`).
- **Recommendation:** **DEFER / NOT JUSTIFIED CURRENTLY.** Real tenants hold `1–5` historical subscriptions, already satisfied in a single heap block via `restaurant_subscriptions_restaurant_id_idx`.

---

## 3. Prepared Migration (Unapplied — Awaiting Approval)
- Prepared SQL saved outside `prisma/migrations/` at [`backend/prisma/migrations_proposed/20261128_add_recommended_indexes.sql`](file:///C:/Users/Mohamed/Documents/Project/qr-order-system/backend/prisma/migrations_proposed/20261128_add_recommended_indexes.sql) so current `npx prisma migrate status` remains `Database schema is up to date!`.
- After approval, add `@@index([providerOrderRef])` to `model Payment` and `@@index([restaurantId, status, createdAt])` to `model CustomerOrder` in `schema.prisma` and run `npx prisma migrate dev --name add_recommended_indexes`.
