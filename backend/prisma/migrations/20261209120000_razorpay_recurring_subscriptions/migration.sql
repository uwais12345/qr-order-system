-- Razorpay Recurring Subscriptions & Mandate Tracking (Additive, Zero Data Loss)

ALTER TABLE "subscription_plans"
  ADD COLUMN IF NOT EXISTS "provider_monthly_plan_id" TEXT,
  ADD COLUMN IF NOT EXISTS "provider_annual_plan_id" TEXT;

ALTER TABLE "restaurant_subscriptions"
  ADD COLUMN IF NOT EXISTS "provider_subscription_id" TEXT,
  ADD COLUMN IF NOT EXISTS "mandate_status" TEXT,
  ADD COLUMN IF NOT EXISTS "short_url" TEXT;

ALTER TABLE "subscription_payments"
  ADD COLUMN IF NOT EXISTS "provider_invoice_ref" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "restaurant_subscriptions_provider_subscription_id_key"
  ON "restaurant_subscriptions" ("provider_subscription_id");

CREATE INDEX IF NOT EXISTS "restaurant_subscriptions_provider_subscription_id_idx"
  ON "restaurant_subscriptions" ("provider_subscription_id");

CREATE UNIQUE INDEX IF NOT EXISTS "subscription_payments_provider_invoice_ref_key"
  ON "subscription_payments" ("provider_invoice_ref");
