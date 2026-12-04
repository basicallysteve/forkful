CREATE INDEX IF NOT EXISTS "products_name_trgm_gist_idx" ON "products" USING gist ("name" gist_trgm_ops);
