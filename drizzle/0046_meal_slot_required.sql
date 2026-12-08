UPDATE "food_log_entries" SET "meal_slot" = COALESCE(NULLIF((SELECT "users"."meal_slots"->>0 FROM "users" WHERE "users"."id" = "food_log_entries"."user_id"), ''), 'Breakfast') WHERE "meal_slot" IS NULL;--> statement-breakpoint
ALTER TABLE "food_log_entries" ALTER COLUMN "meal_slot" SET NOT NULL;
