-- AlterTable
ALTER TABLE "platform_settings" ALTER COLUMN "id" SET DEFAULT 'default',
ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "refresh_sessions" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "restaurants" ALTER COLUMN "public_id" SET DEFAULT ('SR'::text || lpad((nextval('restaurant_public_id_seq'::regclass))::text, 3, '0'));

-- AlterTable
ALTER TABLE "subscription_payments" ALTER COLUMN "updated_at" DROP DEFAULT;

-- RenameIndex
ALTER INDEX "payment_idempotency_records_restaurant_id_operation_idempotency" RENAME TO "payment_idempotency_records_restaurant_id_operation_idempot_key";
