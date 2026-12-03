CREATE TYPE "public"."food_log_nutrition_status" AS ENUM('complete', 'estimated', 'incomplete');--> statement-breakpoint
ALTER TABLE "food_log_entries" ADD COLUMN "product_id" integer;--> statement-breakpoint
ALTER TABLE "food_log_entries" ADD COLUMN "recipe_id" integer;--> statement-breakpoint
ALTER TABLE "food_log_entries" ADD COLUMN "pantry_item_id" integer;--> statement-breakpoint
ALTER TABLE "food_log_entries" ADD COLUMN "nutrition_status" "food_log_nutrition_status" DEFAULT 'complete' NOT NULL;--> statement-breakpoint
ALTER TABLE "food_log_entries" ADD CONSTRAINT "food_log_entries_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_log_entries" ADD CONSTRAINT "food_log_entries_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_log_entries" ADD CONSTRAINT "food_log_entries_pantry_item_id_pantry_items_id_fk" FOREIGN KEY ("pantry_item_id") REFERENCES "public"."pantry_items"("id") ON DELETE set null ON UPDATE no action;