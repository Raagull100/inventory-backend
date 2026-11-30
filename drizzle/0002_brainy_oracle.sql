DROP INDEX "idx_sale_items_sale_id";--> statement-breakpoint
CREATE INDEX "idx_sale_items_product_id" ON "sale_items" USING btree ("product_id");