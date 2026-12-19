-- Unified SaaS Subscription Billing & Super Admin Razorpay Receiver Gateway

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'SubscriptionChargeStatus') THEN
    CREATE TYPE "SubscriptionChargeStatus" AS ENUM ('INITIATED', 'PENDING', 'SUCCEEDED', 'FAILED', 'REFUNDED');
  END IF;
END $$;

ALTER TABLE "restaurant_subscriptions"
  ADD COLUMN IF NOT EXISTS "next_billing_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "auto_renew" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "cancel_at_period_end" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "cancelled_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "cancellation_reason" TEXT,
  ADD COLUMN IF NOT EXISTS "payment_method_label" TEXT;

UPDATE "restaurant_subscriptions"
SET "next_billing_at" = "ends_at"
WHERE "next_billing_at" IS NULL AND "ends_at" IS NOT NULL;

ALTER TABLE "platform_settings"
  ADD COLUMN IF NOT EXISTS "billing_receiver_name" TEXT NOT NULL DEFAULT 'ServeQR Platform Billing',
  ADD COLUMN IF NOT EXISTS "billing_support_email" TEXT NOT NULL DEFAULT 'billing@serveqr.io',
  ADD COLUMN IF NOT EXISTS "billing_gstin" TEXT,
  ADD COLUMN IF NOT EXISTS "billing_razorpay_key_id" TEXT,
  ADD COLUMN IF NOT EXISTS "billing_razorpay_key_secret_enc" TEXT,
  ADD COLUMN IF NOT EXISTS "billing_razorpay_webhook_secret_enc" TEXT,
  ADD COLUMN IF NOT EXISTS "billing_razorpay_verified_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "allow_restaurant_self_cancel" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "allow_restaurant_online_pay" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS "subscription_payments" (
  "id" TEXT NOT NULL,
  "invoice_number" TEXT NOT NULL,
  "restaurant_id" TEXT NOT NULL,
  "subscription_id" TEXT,
  "plan_id" TEXT NOT NULL,
  "amount" DECIMAL(10, 2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "billing_cycle" TEXT NOT NULL DEFAULT 'MONTHLY',
  "status" "SubscriptionChargeStatus" NOT NULL DEFAULT 'INITIATED',
  "payment_method" TEXT,
  "method_summary" TEXT,
  "provider" TEXT NOT NULL DEFAULT 'RAZORPAY',
  "provider_order_ref" TEXT,
  "provider_payment_ref" TEXT,
  "failure_reason" TEXT,
  "failure_code" TEXT,
  "period_start" TIMESTAMP(3),
  "period_end" TIMESTAMP(3),
  "paid_at" TIMESTAMP(3),
  "failed_at" TIMESTAMP(3),
  "initiated_by_user_id" TEXT,
  "idempotency_key" TEXT NOT NULL,
  "metadata" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "subscription_payments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "subscription_payments_restaurant_id_fkey"
    FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "subscription_payments_subscription_id_fkey"
    FOREIGN KEY ("subscription_id") REFERENCES "restaurant_subscriptions"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "subscription_payments_plan_id_fkey"
    FOREIGN KEY ("plan_id") REFERENCES "subscription_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "subscription_payments_invoice_number_key"
  ON "subscription_payments"("invoice_number");
CREATE UNIQUE INDEX IF NOT EXISTS "subscription_payments_provider_order_ref_key"
  ON "subscription_payments"("provider_order_ref");
CREATE UNIQUE INDEX IF NOT EXISTS "subscription_payments_provider_payment_ref_key"
  ON "subscription_payments"("provider_payment_ref");
CREATE UNIQUE INDEX IF NOT EXISTS "subscription_payments_idempotency_key_key"
  ON "subscription_payments"("idempotency_key");
CREATE INDEX IF NOT EXISTS "subscription_payments_restaurant_id_created_at_idx"
  ON "subscription_payments"("restaurant_id", "created_at");
CREATE INDEX IF NOT EXISTS "subscription_payments_status_created_at_idx"
  ON "subscription_payments"("status", "created_at");
CREATE INDEX IF NOT EXISTS "subscription_payments_subscription_id_idx"
  ON "subscription_payments"("subscription_id");

CREATE TABLE IF NOT EXISTS "subscription_webhook_events" (
  "id" TEXT NOT NULL,
  "subscription_payment_id" TEXT,
  "provider_event_id" TEXT NOT NULL,
  "event_type" TEXT NOT NULL,
  "signature_verified" BOOLEAN NOT NULL DEFAULT false,
  "payload_reference" JSONB,
  "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processed_at" TIMESTAMP(3),

  CONSTRAINT "subscription_webhook_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "subscription_webhook_events_subscription_payment_id_fkey"
    FOREIGN KEY ("subscription_payment_id") REFERENCES "subscription_payments"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "subscription_webhook_events_provider_event_id_key"
  ON "subscription_webhook_events"("provider_event_id");

-- Backfill existing subscriptions into the shared billing payment ledger
WITH existing_subs AS (
  SELECT
    rs."id" AS sub_id,
    rs."restaurant_id",
    rs."plan_id",
    r."public_id",
    rs."billing_cycle",
    rs."payment_status",
    rs."starts_at",
    rs."ends_at",
    rs."created_at",
    CASE
      WHEN UPPER(COALESCE(rs."billing_cycle", 'MONTHLY')) = 'ANNUAL'
        THEN COALESCE(rs."custom_annual_price", sp."annual_price", sp."price" * 10)
      ELSE COALESCE(rs."custom_monthly_price", sp."price")
    END AS resolved_amount,
    ROW_NUMBER() OVER (PARTITION BY rs."restaurant_id" ORDER BY rs."created_at" ASC, rs."id" ASC) AS seq_no
  FROM "restaurant_subscriptions" rs
  JOIN "restaurants" r ON r."id" = rs."restaurant_id"
  JOIN "subscription_plans" sp ON sp."id" = rs."plan_id"
  WHERE NOT EXISTS (
    SELECT 1 FROM "subscription_payments" spay WHERE spay."subscription_id" = rs."id"
  )
)
INSERT INTO "subscription_payments" (
  "id",
  "invoice_number",
  "restaurant_id",
  "subscription_id",
  "plan_id",
  "amount",
  "currency",
  "billing_cycle",
  "status",
  "payment_method",
  "method_summary",
  "provider",
  "period_start",
  "period_end",
  "paid_at",
  "failed_at",
  "idempotency_key",
  "created_at",
  "updated_at"
)
SELECT
  es."sub_id",
  'INV-' || es."public_id" || '-' || LPAD(es.seq_no::text, 3, '0'),
  es."restaurant_id",
  es."sub_id",
  es."plan_id",
  es."resolved_amount",
  'INR',
  COALESCE(UPPER(es."billing_cycle"), 'MONTHLY'),
  CASE
    WHEN UPPER(COALESCE(es."payment_status", 'PAID')) = 'OVERDUE' THEN 'FAILED'::"SubscriptionChargeStatus"
    WHEN UPPER(COALESCE(es."payment_status", 'PAID')) = 'PENDING' THEN 'PENDING'::"SubscriptionChargeStatus"
    ELSE 'SUCCEEDED'::"SubscriptionChargeStatus"
  END,
  'MANUAL_SUPER_ADMIN',
  CASE
    WHEN UPPER(COALESCE(es."payment_status", 'PAID')) = 'OVERDUE' THEN 'Overdue / Unpaid'
    WHEN UPPER(COALESCE(es."payment_status", 'PAID')) = 'PENDING' THEN 'Awaiting Settlement'
    ELSE 'Platform Billed'
  END,
  'RAZORPAY',
  es."starts_at",
  es."ends_at",
  CASE WHEN UPPER(COALESCE(es."payment_status", 'PAID')) = 'PAID' THEN es."created_at" ELSE NULL END,
  CASE WHEN UPPER(COALESCE(es."payment_status", 'PAID')) = 'OVERDUE' THEN es."created_at" ELSE NULL END,
  'backfill-sub-' || es."sub_id",
  es."created_at",
  es."created_at"
FROM existing_subs es
ON CONFLICT ("idempotency_key") DO NOTHING;
