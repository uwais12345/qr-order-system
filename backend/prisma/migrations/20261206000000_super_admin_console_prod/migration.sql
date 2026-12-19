-- Production Super Admin Console Persistence
-- Adds full onboarding metadata, custom subscription pricing/cycle ledger,
-- plan annual pricing, and global platform_settings configuration.

ALTER TABLE "restaurants"
  ADD COLUMN IF NOT EXISTS "business_type" TEXT,
  ADD COLUMN IF NOT EXISTS "contact_email" TEXT,
  ADD COLUMN IF NOT EXISTS "contact_phone" TEXT,
  ADD COLUMN IF NOT EXISTS "owner_phone" TEXT,
  ADD COLUMN IF NOT EXISTS "account_status" TEXT NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN IF NOT EXISTS "currency_code" TEXT NOT NULL DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS "currency_symbol" TEXT NOT NULL DEFAULT '₹',
  ADD COLUMN IF NOT EXISTS "invite_token" TEXT,
  ADD COLUMN IF NOT EXISTS "invite_setup_completed" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "must_change_password" BOOLEAN NOT NULL DEFAULT false;

UPDATE "restaurants"
SET "account_status" = CASE WHEN "status" = 'ACTIVE' THEN 'ACTIVE' ELSE 'INACTIVE' END;

CREATE UNIQUE INDEX IF NOT EXISTS "restaurants_invite_token_key"
ON "restaurants" ("invite_token");

ALTER TABLE "subscription_plans"
  ADD COLUMN IF NOT EXISTS "annual_price" DECIMAL(10, 2);

UPDATE "subscription_plans"
SET "annual_price" = "price" * 10
WHERE "annual_price" IS NULL;

ALTER TABLE "restaurant_subscriptions"
  ADD COLUMN IF NOT EXISTS "billing_cycle" TEXT NOT NULL DEFAULT 'MONTHLY',
  ADD COLUMN IF NOT EXISTS "custom_monthly_price" DECIMAL(10, 2),
  ADD COLUMN IF NOT EXISTS "custom_annual_price" DECIMAL(10, 2),
  ADD COLUMN IF NOT EXISTS "payment_status" TEXT NOT NULL DEFAULT 'PAID';

CREATE TABLE IF NOT EXISTS "platform_settings" (
  "id" TEXT NOT NULL,
  "default_currency_code" TEXT NOT NULL DEFAULT 'INR',
  "default_currency_symbol" TEXT NOT NULL DEFAULT '₹',
  "default_tax_rate" DECIMAL(5, 2) NOT NULL DEFAULT 5.00,
  "updated_by_user_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_settings_pkey" PRIMARY KEY ("id")
);

INSERT INTO "platform_settings" ("id", "default_currency_code", "default_currency_symbol", "default_tax_rate")
VALUES ('default', 'INR', '₹', 5.00)
ON CONFLICT ("id") DO NOTHING;
