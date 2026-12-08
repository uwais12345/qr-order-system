-- Custom sequential human-readable Restaurant public identifier (SR001, SR002, ...)
-- Safe against concurrent inserts via PostgreSQL SEQUENCE + UNIQUE constraint.

CREATE SEQUENCE IF NOT EXISTS "restaurant_public_id_seq"
  START WITH 1
  INCREMENT BY 1
  NO MINVALUE
  NO MAXVALUE
  CACHE 1;

ALTER TABLE "restaurants"
  ADD COLUMN IF NOT EXISTS "public_id" TEXT;

WITH numbered AS (
  SELECT "id", ROW_NUMBER() OVER (ORDER BY "created_at" ASC, "id" ASC) AS seq_num
  FROM "restaurants"
  WHERE "public_id" IS NULL
)
UPDATE "restaurants" r
SET "public_id" = 'SR' || LPAD(n.seq_num::text, 3, '0')
FROM numbered n
WHERE r."id" = n."id";

SELECT setval(
  'restaurant_public_id_seq',
  GREATEST(COALESCE((
    SELECT MAX(NULLIF(regexp_replace("public_id", '[^0-9]', '', 'g'), '')::bigint)
    FROM "restaurants"
  ), 0), 1),
  (SELECT EXISTS (SELECT 1 FROM "restaurants"))
);

ALTER TABLE "restaurants"
  ALTER COLUMN "public_id" SET DEFAULT ('SR' || LPAD(nextval('restaurant_public_id_seq')::text, 3, '0')),
  ALTER COLUMN "public_id" SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "restaurants_public_id_key"
ON "restaurants" ("public_id");
