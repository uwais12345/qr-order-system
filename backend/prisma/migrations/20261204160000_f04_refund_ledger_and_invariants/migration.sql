-- F-04 Controlled Correction Pass:
-- 1. Refund ledger (partial + full refund tracking per payment)
-- 2. Trigger hardening: include order_id in UPDATE OF list + net collected after refunds
-- 3. Protect customer_orders.grand_total from being lowered below authoritative collected payments

ALTER TABLE "payments"
ADD COLUMN IF NOT EXISTS "refunded_amount" DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
ADD COLUMN IF NOT EXISTS "refunded_at" TIMESTAMP(3);

-- Normalize any pre-existing full-refunded payments so refunded_amount matches amount
UPDATE "payments"
SET "refunded_amount" = "amount",
    "refunded_at" = COALESCE("refunded_at", "updated_at")
WHERE "status" = 'REFUNDED'
  AND "refunded_amount" = 0.00;

CREATE TABLE IF NOT EXISTS "payment_refunds" (
  "id" TEXT NOT NULL,
  "payment_id" TEXT NOT NULL,
  "provider_refund_ref" TEXT NOT NULL,
  "amount" DECIMAL(10, 2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "status" TEXT NOT NULL DEFAULT 'PROCESSED',
  "reason" TEXT,
  "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_refunds_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "payment_refunds_provider_refund_ref_key"
ON "payment_refunds" ("provider_refund_ref");

CREATE INDEX IF NOT EXISTS "payment_refunds_payment_id_idx"
ON "payment_refunds" ("payment_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'payment_refunds_payment_id_fkey'
  ) THEN
    ALTER TABLE "payment_refunds"
      ADD CONSTRAINT "payment_refunds_payment_id_fkey"
      FOREIGN KEY ("payment_id") REFERENCES "payments"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION "enforce_order_payment_sum_invariant"()
RETURNS TRIGGER AS $$
DECLARE
  v_grand_total NUMERIC(10, 2);
  v_existing_paid NUMERIC(10, 2);
  v_new_net NUMERIC(10, 2);
  v_refunded NUMERIC(10, 2);
BEGIN
  v_refunded := COALESCE(NEW."refunded_amount", 0.00);

  IF NEW."status" IN ('SUCCEEDED', 'REFUNDED') THEN
    IF NEW."amount" IS NULL OR NEW."amount" <= 0 THEN
      RAISE EXCEPTION 'Payment amount must be positive (got %)', NEW."amount"
        USING ERRCODE = '23514';
    END IF;

    IF v_refunded < 0 OR v_refunded > NEW."amount" THEN
      RAISE EXCEPTION 'Refunded amount (%) cannot be negative or exceed payment amount (%)',
        v_refunded, NEW."amount"
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF NEW."status" = 'SUCCEEDED' AND COALESCE(NEW."is_reconciliation_excess", false) = false THEN
    SELECT "grand_total" INTO v_grand_total
    FROM "customer_orders"
    WHERE "id" = NEW."order_id"
    FOR UPDATE;

    IF v_grand_total IS NULL THEN
      RAISE EXCEPTION 'Order % not found for payment %', NEW."order_id", NEW."id"
        USING ERRCODE = '23503';
    END IF;

    v_new_net := GREATEST(0.00, NEW."amount" - v_refunded);

    SELECT COALESCE(SUM(GREATEST(0.00, "amount" - COALESCE("refunded_amount", 0.00))), 0.00)
    INTO v_existing_paid
    FROM "payments"
    WHERE "order_id" = NEW."order_id"
      AND "status" = 'SUCCEEDED'
      AND COALESCE("is_reconciliation_excess", false) = false
      AND "id" <> NEW."id";

    IF (v_existing_paid + v_new_net) > v_grand_total THEN
      RAISE EXCEPTION 'Order payment total exceeds grand_total (% + % > %)',
        v_existing_paid, v_new_net, v_grand_total
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_payments_enforce_order_sum" ON "payments";
CREATE TRIGGER "trg_payments_enforce_order_sum"
BEFORE INSERT OR UPDATE OF "order_id", "status", "amount", "refunded_amount", "is_reconciliation_excess" ON "payments"
FOR EACH ROW
EXECUTE FUNCTION "enforce_order_payment_sum_invariant"();

CREATE OR REPLACE FUNCTION "protect_customer_order_grand_total"()
RETURNS TRIGGER AS $$
DECLARE
  v_collected_paid NUMERIC(10, 2);
BEGIN
  IF NEW."grand_total" < OLD."grand_total" THEN
    SELECT COALESCE(SUM(GREATEST(0.00, "amount" - COALESCE("refunded_amount", 0.00))), 0.00)
    INTO v_collected_paid
    FROM "payments"
    WHERE "order_id" = NEW."id"
      AND "status" = 'SUCCEEDED'
      AND COALESCE("is_reconciliation_excess", false) = false;

    IF NEW."grand_total" < v_collected_paid THEN
      RAISE EXCEPTION 'Cannot reduce order grand_total below collected payments (% < %)',
        NEW."grand_total", v_collected_paid
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_customer_orders_protect_grand_total" ON "customer_orders";
CREATE TRIGGER "trg_customer_orders_protect_grand_total"
BEFORE UPDATE OF "grand_total" ON "customer_orders"
FOR EACH ROW
EXECUTE FUNCTION "protect_customer_order_grand_total"();
