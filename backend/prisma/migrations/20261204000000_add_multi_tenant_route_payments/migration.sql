-- CreateEnum
CREATE TYPE "PaymentGatewayProvider" AS ENUM ('RAZORPAY');

-- CreateEnum
CREATE TYPE "MerchantOnboardingStatus" AS ENUM ('NOT_CONFIGURED', 'ONBOARDING_PENDING', 'UNDER_REVIEW', 'ACTIVE', 'RESTRICTED', 'SUSPENDED', 'DISCONNECTED');

-- CreateEnum
CREATE TYPE "RouteTransferStatus" AS ENUM ('NOT_APPLICABLE', 'PENDING', 'PROCESSED', 'FAILED', 'REVERSED', 'PARTIALLY_REVERSED');

-- CreateEnum
CREATE TYPE "RouteSettlementStatus" AS ENUM ('PENDING', 'ON_HOLD', 'SETTLED');

-- AlterEnum
ALTER TYPE "OrderStatus" ADD VALUE 'AWAITING_PAYMENT';

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "failure_reason" TEXT,
ADD COLUMN     "linked_account_id" TEXT,
ADD COLUMN     "payment_config_id" TEXT,
ADD COLUMN     "platform_fee_amount" DECIMAL(10,2),
ADD COLUMN     "provider_settlement_id" TEXT,
ADD COLUMN     "provider_transfer_ref" TEXT,
ADD COLUMN     "restaurant_id" TEXT,
ADD COLUMN     "settled_at" TIMESTAMP(3),
ADD COLUMN     "settlement_status" "RouteSettlementStatus",
ADD COLUMN     "transfer_amount" DECIMAL(10,2),
ADD COLUMN     "transfer_failure_reason" TEXT,
ADD COLUMN     "transfer_status" "RouteTransferStatus" NOT NULL DEFAULT 'NOT_APPLICABLE',
ADD COLUMN     "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateTable
CREATE TABLE "restaurant_payment_configs" (
    "id" TEXT NOT NULL,
    "restaurant_id" TEXT NOT NULL,
    "provider" "PaymentGatewayProvider" NOT NULL DEFAULT 'RAZORPAY',
    "linked_account_id" TEXT,
    "stakeholder_id" TEXT,
    "product_config_id" TEXT,
    "onboarding_status" "MerchantOnboardingStatus" NOT NULL DEFAULT 'NOT_CONFIGURED',
    "online_payment_enabled" BOOLEAN NOT NULL DEFAULT false,
    "platform_suspended" BOOLEAN NOT NULL DEFAULT false,
    "suspension_reason" TEXT,
    "suspended_at" TIMESTAMP(3),
    "suspended_by_user_id" TEXT,
    "legal_business_name" TEXT,
    "business_type" TEXT,
    "pan_last4" TEXT,
    "gstin" TEXT,
    "contact_email" TEXT,
    "contact_phone" TEXT,
    "bank_beneficiary_name" TEXT,
    "bank_account_last4" TEXT,
    "bank_ifsc" TEXT,
    "pending_requirements" JSONB,
    "connection_error" TEXT,
    "tnc_accepted" BOOLEAN NOT NULL DEFAULT false,
    "tnc_accepted_at" TIMESTAMP(3),
    "tnc_accepted_ip" TEXT,
    "platform_fee_bps" INTEGER NOT NULL DEFAULT 0,
    "settlement_hold_hours" INTEGER NOT NULL DEFAULT 0,
    "last_verified_at" TIMESTAMP(3),
    "last_payment_success_at" TIMESTAMP(3),
    "disconnected_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "restaurant_payment_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_audit_logs" (
    "id" TEXT NOT NULL,
    "restaurant_id" TEXT NOT NULL,
    "actor_id" TEXT,
    "action" TEXT NOT NULL,
    "previous_value" JSONB,
    "new_value" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "restaurant_payment_configs_restaurant_id_key" ON "restaurant_payment_configs"("restaurant_id");

-- CreateIndex
CREATE UNIQUE INDEX "restaurant_payment_configs_linked_account_id_key" ON "restaurant_payment_configs"("linked_account_id");

-- CreateIndex
CREATE INDEX "restaurant_payment_configs_onboarding_status_idx" ON "restaurant_payment_configs"("onboarding_status");

-- CreateIndex
CREATE INDEX "restaurant_payment_configs_platform_suspended_idx" ON "restaurant_payment_configs"("platform_suspended");

-- CreateIndex
CREATE INDEX "payment_audit_logs_restaurant_id_created_at_idx" ON "payment_audit_logs"("restaurant_id", "created_at");

-- CreateIndex
CREATE INDEX "payment_audit_logs_actor_id_idx" ON "payment_audit_logs"("actor_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_provider_transfer_ref_key" ON "payments"("provider_transfer_ref");

-- CreateIndex
CREATE INDEX "payments_restaurant_id_status_idx" ON "payments"("restaurant_id", "status");

-- CreateIndex
CREATE INDEX "payments_payment_config_id_idx" ON "payments"("payment_config_id");

-- CreateIndex
CREATE INDEX "payments_transfer_status_idx" ON "payments"("transfer_status");

-- AddForeignKey
ALTER TABLE "restaurant_payment_configs" ADD CONSTRAINT "restaurant_payment_configs_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_payment_config_id_fkey" FOREIGN KEY ("payment_config_id") REFERENCES "restaurant_payment_configs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_audit_logs" ADD CONSTRAINT "payment_audit_logs_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_audit_logs" ADD CONSTRAINT "payment_audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Safe backward-compatible backfill for existing payment records
UPDATE "payments" p
SET "restaurant_id" = o."restaurant_id"
FROM "customer_orders" o
WHERE p."order_id" = o."id"
  AND p."restaurant_id" IS NULL;
