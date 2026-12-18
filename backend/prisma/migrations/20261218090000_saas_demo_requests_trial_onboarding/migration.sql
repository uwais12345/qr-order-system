-- SaaS onboarding: public demo requests, transactional email log, expiring owner
-- activation links, and the internal FREE_TRIAL subscription plan.

-- Human-readable demo request reference (DR00001, DR00002, ...)
CREATE SEQUENCE IF NOT EXISTS "demo_request_reference_seq"
  START WITH 1
  INCREMENT BY 1
  NO MINVALUE
  NO MAXVALUE
  CACHE 1;

-- CreateEnum
CREATE TYPE "DemoRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "EmailDeliveryStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'SKIPPED');

-- AlterTable
ALTER TABLE "restaurants" ADD COLUMN     "invite_token_expires_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "demo_requests" (
    "id" TEXT NOT NULL,
    "reference_code" TEXT NOT NULL DEFAULT ('DR'::text || lpad((nextval('demo_request_reference_seq'::regclass))::text, 5, '0')),
    "business_name" TEXT NOT NULL,
    "owner_name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "branch_count" INTEGER NOT NULL DEFAULT 1,
    "restaurant_type" TEXT NOT NULL,
    "requirements" TEXT,
    "status" "DemoRequestStatus" NOT NULL DEFAULT 'PENDING',
    "internal_notes" TEXT,
    "decision_reason" TEXT,
    "reviewed_by_user_id" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "restaurant_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "demo_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_notifications" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "status" "EmailDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "provider" TEXT,
    "provider_message_id" TEXT,
    "error_message" TEXT,
    "dedupe_key" TEXT,
    "restaurant_id" TEXT,
    "demo_request_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMP(3),

    CONSTRAINT "email_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "demo_requests_reference_code_key" ON "demo_requests"("reference_code");

-- CreateIndex
CREATE UNIQUE INDEX "demo_requests_restaurant_id_key" ON "demo_requests"("restaurant_id");

-- CreateIndex
CREATE INDEX "demo_requests_status_created_at_idx" ON "demo_requests"("status", "created_at");

-- CreateIndex
CREATE INDEX "demo_requests_email_idx" ON "demo_requests"("email");

-- CreateIndex
CREATE UNIQUE INDEX "email_notifications_dedupe_key_key" ON "email_notifications"("dedupe_key");

-- CreateIndex
CREATE INDEX "email_notifications_type_created_at_idx" ON "email_notifications"("type", "created_at");

-- CreateIndex
CREATE INDEX "email_notifications_restaurant_id_idx" ON "email_notifications"("restaurant_id");

-- CreateIndex
CREATE INDEX "email_notifications_demo_request_id_idx" ON "email_notifications"("demo_request_id");

-- AddForeignKey
ALTER TABLE "demo_requests" ADD CONSTRAINT "demo_requests_reviewed_by_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "demo_requests" ADD CONSTRAINT "demo_requests_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_notifications" ADD CONSTRAINT "email_notifications_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_notifications" ADD CONSTRAINT "email_notifications_demo_request_id_fkey" FOREIGN KEY ("demo_request_id") REFERENCES "demo_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Internal 30-day FREE_TRIAL plan assigned when a Super Admin approves a demo request.
-- status = 'INTERNAL' keeps it out of the public/self-service plan catalog (which lists ACTIVE plans only).
INSERT INTO "subscription_plans" ("id", "name", "code", "price", "annual_price", "billing_period", "feature_config", "status", "created_at")
VALUES (
  gen_random_uuid()::text,
  'Free Trial',
  'FREE_TRIAL',
  0.00,
  0.00,
  'MONTHLY',
  '{"trial": true, "trialDays": 30, "maxTables": 30, "kdsAccess": true, "analytics": "advanced"}'::jsonb,
  'INTERNAL',
  CURRENT_TIMESTAMP
)
ON CONFLICT ("code") DO NOTHING;
