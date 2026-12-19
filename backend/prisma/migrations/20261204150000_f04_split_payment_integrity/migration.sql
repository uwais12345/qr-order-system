-- F-04 Architecture Correction: Allow split billing, partial payments, and mixed online+offline payments
-- while enforcing order-level payment sum <= grand_total under parent row locks.

-- 1. Remove the overly strict single-succeeded-payment-per-order unique index
DROP INDEX IF EXISTS "payments_one_succeeded_per_order_idx";

-- 2. Add gateway reservation expiry and excess-capture reconciliation tracking columns
ALTER TABLE "payments"
ADD COLUMN IF NOT EXISTS "reserved_until" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "is_reconciliation_excess" BOOLEAN NOT NULL DEFAULT false;

-- 3. Supporting indexes for order balance aggregation & active gateway reservation lookups
CREATE INDEX IF NOT EXISTS "payments_order_id_status_idx"
ON "payments" ("order_id", "status");

CREATE INDEX IF NOT EXISTS "payments_order_id_status_reserved_until_idx"
ON "payments" ("order_id", "status", "reserved_until");

-- 4. Database-level invariant: SUM(authoritative SUCCEEDED payment amounts) <= customer_orders.grand_total
-- Uses FOR UPDATE on the parent customer_orders row to serialize all concurrent payment confirmations.
-- Preserves excess/late gateway captures flagged with is_reconciliation_excess = true so real captures
-- are never falsified to FAILED.
CREATE OR REPLACE FUNCTION "enforce_order_payment_sum_invariant"()
RETURNS TRIGGER AS $$
DECLARE
  v_grand_total NUMERIC(10, 2);
  v_existing_paid NUMERIC(10, 2);
BEGIN
  IF NEW."status" = 'SUCCEEDED' AND COALESCE(NEW."is_reconciliation_excess", false) = false THEN
    SELECT "grand_total" INTO v_grand_total
    FROM "customer_orders"
    WHERE "id" = NEW."order_id"
    FOR UPDATE;

    IF v_grand_total IS NULL THEN
      RAISE EXCEPTION 'Order % not found for payment %', NEW."order_id", NEW."id"
        USING ERRCODE = '23503';
    END IF;

    IF NEW."amount" IS NULL OR NEW."amount" <= 0 THEN
      RAISE EXCEPTION 'Succeeded payment amount must be positive (got %)', NEW."amount"
        USING ERRCODE = '23514';
    END IF;

    SELECT COALESCE(SUM("amount"), 0.00) INTO v_existing_paid
    FROM "payments"
    WHERE "order_id" = NEW."order_id"
      AND "status" = 'SUCCEEDED'
      AND COALESCE("is_reconciliation_excess", false) = false
      AND "id" <> NEW."id";

    IF (v_existing_paid + NEW."amount") > v_grand_total THEN
      RAISE EXCEPTION 'Order payment total exceeds grand_total (% + % > %)',
        v_existing_paid, NEW."amount", v_grand_total
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_payments_enforce_order_sum" ON "payments";
CREATE TRIGGER "trg_payments_enforce_order_sum"
BEFORE INSERT OR UPDATE OF "status", "amount", "is_reconciliation_excess" ON "payments"
FOR EACH ROW
EXECUTE FUNCTION "enforce_order_payment_sum_invariant"();
