-- F-04 P1 Correction:
-- Persist canonical idempotency key bindings per (restaurant_id, operation, idempotency_key)
-- so replays validate full normalized request payloads (409 on mismatch) and return persisted responses.

CREATE TABLE IF NOT EXISTS "payment_idempotency_records" (
  "id" TEXT NOT NULL,
  "restaurant_id" TEXT NOT NULL,
  "operation" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "request_hash" TEXT NOT NULL,
  "response_payload" JSONB NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_idempotency_records_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "payment_idempotency_records_restaurant_id_operation_idempotency_key_key"
ON "payment_idempotency_records" ("restaurant_id", "operation", "idempotency_key");

CREATE INDEX IF NOT EXISTS "payment_idempotency_records_restaurant_id_idx"
ON "payment_idempotency_records" ("restaurant_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'payment_idempotency_records_restaurant_id_fkey'
  ) THEN
    ALTER TABLE "payment_idempotency_records"
      ADD CONSTRAINT "payment_idempotency_records_restaurant_id_fkey"
      FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
