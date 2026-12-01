WITH ordered AS (
  SELECT "id", ROW_NUMBER() OVER (ORDER BY "created_at" ASC, "id" ASC) AS seq
  FROM "inventory_movements"
)
UPDATE "inventory_movements" AS m
SET "sequence" = o.seq
FROM ordered AS o
WHERE m."id" = o."id";--> statement-breakpoint
SELECT setval(
  pg_get_serial_sequence('inventory_movements', 'sequence'),
  COALESCE((SELECT MAX("sequence") FROM "inventory_movements"), 1),
  EXISTS (SELECT 1 FROM "inventory_movements")
);--> statement-breakpoint
DROP INDEX "idx_movements_product_created";--> statement-breakpoint
DROP INDEX "idx_movements_type_created";--> statement-breakpoint
CREATE INDEX "idx_movements_sequence" ON "inventory_movements" USING btree ("sequence");--> statement-breakpoint
CREATE INDEX "idx_movements_product_sequence" ON "inventory_movements" USING btree ("product_id","sequence");