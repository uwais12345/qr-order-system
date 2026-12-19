-- F-04: Enforce at most one SUCCEEDED payment per order across concurrent online/offline settlement races
CREATE UNIQUE INDEX IF NOT EXISTS "payments_one_succeeded_per_order_idx"
ON "payments" ("order_id")
WHERE "status" = 'SUCCEEDED';
