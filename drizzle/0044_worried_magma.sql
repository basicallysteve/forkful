ALTER TABLE "food_log_entries" ADD COLUMN "name_snapshot" varchar;
--> statement-breakpoint
UPDATE "food_log_entries" SET "name_snapshot" = COALESCE((SELECT "name" FROM "products" WHERE "products"."id" = "food_log_entries"."product_id"), (SELECT "name" FROM "foods" WHERE "foods"."id" = "food_log_entries"."food_id")) WHERE "name_snapshot" IS NULL;