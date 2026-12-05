CREATE INDEX IF NOT EXISTS "products_name_idx" ON "products" USING btree ("name");--> statement-breakpoint
DROP INDEX IF EXISTS "products_name_trgm_gist_idx";