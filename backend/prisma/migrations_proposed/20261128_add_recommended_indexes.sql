-- PROPOSED Prisma Migration (DO NOT APPLY WITHOUT APPROVAL)
-- Verified via EXPLAIN (ANALYZE, BUFFERS) on 20,000 synthetic rows in ServeQR PostgreSQL 16:
-- 1. payments(provider_order_ref): Reduces webhook lookup from full Seq Scan (344 buffers, 1.332 ms)
--    to Index Scan (3 buffers, 0.052 ms, ~25x faster).
-- 2. customer_orders(restaurant_id, status, created_at): Composite KDS/order-board index
--    for multi-tenant isolation once many active restaurants accumulate high order volume.

-- Corresponding schema.prisma additions:
--   model Payment        { ... @@index([providerOrderRef]) }
--   model CustomerOrder  { ... @@index([restaurantId, status, createdAt]) }

CREATE INDEX IF NOT EXISTS "payments_provider_order_ref_idx"
  ON "payments"("provider_order_ref");

CREATE INDEX IF NOT EXISTS "customer_orders_restaurant_id_status_created_at_idx"
  ON "customer_orders"("restaurant_id", "status", "created_at");
