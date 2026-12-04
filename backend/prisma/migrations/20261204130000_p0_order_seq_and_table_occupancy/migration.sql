-- F-07 (Option B): Global PostgreSQL sequence for globally unique SQ-1001, SQ-1002, ... order numbers
CREATE SEQUENCE IF NOT EXISTS "customer_order_seq"
START WITH 1001
INCREMENT BY 1
NO MINVALUE
NO MAXVALUE
CACHE 1;

SELECT setval(
  'customer_order_seq',
  GREATEST(
    1000,
    COALESCE(
      (
        SELECT MAX(CAST(SUBSTRING("order_number" FROM '^SQ-([0-9]+)$') AS BIGINT))
        FROM "customer_orders"
        WHERE "order_number" ~ '^SQ-[0-9]+$'
      ),
      1000
    )
  ),
  true
);

-- F-08: Separate customer occupancy state (AVAILABLE/OCCUPIED/RESERVED) from operational TableStatus (ACTIVE/INACTIVE)
CREATE TYPE "TableOccupancyStatus" AS ENUM ('AVAILABLE', 'OCCUPIED', 'RESERVED');

ALTER TABLE "dining_tables"
ADD COLUMN "occupancy_status" "TableOccupancyStatus" NOT NULL DEFAULT 'AVAILABLE';
