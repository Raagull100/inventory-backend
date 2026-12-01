DROP INDEX "idx_movements_sequence";--> statement-breakpoint
CREATE UNIQUE INDEX "uq_movements_sequence" ON "inventory_movements" USING btree ("sequence");