-- AlterTable: default pay_at_restaurant_enabled to true for new restaurants
ALTER TABLE "restaurants" ALTER COLUMN "pay_at_restaurant_enabled" SET DEFAULT true;
