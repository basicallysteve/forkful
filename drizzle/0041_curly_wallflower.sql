CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE INDEX "pantry_items_user_live_idx" ON "pantry_items" USING btree ("user_id") WHERE "pantry_items"."date_deleted" IS NULL;--> statement-breakpoint
CREATE INDEX "products_name_trgm_idx" ON "products" USING gin ("name" gin_trgm_ops);