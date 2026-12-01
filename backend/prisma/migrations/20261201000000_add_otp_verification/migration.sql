-- ServeQR Migration: OTP Verification Challenges & Restaurant / GuestSession OTP State

CREATE TYPE "OtpPurpose" AS ENUM (
  'CUSTOMER_PHONE_CHECKOUT',
  'OWNER_ONBOARDING_EMAIL',
  'AUTH_PASSWORD_RESET'
);

CREATE TYPE "OtpStatus" AS ENUM (
  'PENDING',
  'VERIFIED',
  'EXPIRED',
  'LOCKED',
  'SUPERSEDED'
);

ALTER TABLE "restaurants"
  ADD COLUMN "otp_verification_enabled" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "guest_sessions"
  ADD COLUMN "verified_phone" TEXT,
  ADD COLUMN "phone_verified_at" TIMESTAMP(3);

CREATE TABLE "otp_challenges" (
  "id" TEXT NOT NULL,
  "purpose" "OtpPurpose" NOT NULL,
  "channel" TEXT NOT NULL,
  "target" TEXT NOT NULL,
  "code_hash" TEXT NOT NULL,
  "status" "OtpStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "max_attempts" INTEGER NOT NULL DEFAULT 5,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "verified_at" TIMESTAMP(3),
  "consumed_at" TIMESTAMP(3),
  "last_sent_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "guest_session_id" TEXT,
  "user_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "otp_challenges_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "otp_challenges_attempts_non_negative" CHECK ("attempts" >= 0),
  CONSTRAINT "otp_challenges_max_attempts_positive" CHECK ("max_attempts" >= 1)
);

CREATE INDEX "otp_challenges_purpose_target_status_idx"
  ON "otp_challenges"("purpose", "target", "status");
CREATE INDEX "otp_challenges_guest_session_id_purpose_idx"
  ON "otp_challenges"("guest_session_id", "purpose");
CREATE INDEX "otp_challenges_user_id_purpose_idx"
  ON "otp_challenges"("user_id", "purpose");

ALTER TABLE "otp_challenges"
  ADD CONSTRAINT "otp_challenges_guest_session_id_fkey"
  FOREIGN KEY ("guest_session_id") REFERENCES "guest_sessions"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "otp_challenges"
  ADD CONSTRAINT "otp_challenges_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
