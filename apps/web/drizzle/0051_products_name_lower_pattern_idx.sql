CREATE INDEX IF NOT EXISTS "products_name_lower_pattern_idx" ON "products" USING btree (lower("name") text_pattern_ops);
