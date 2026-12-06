CREATE TYPE "public"."pantry_fill_level" AS ENUM('full', 'partially_used', 'almost_empty');--> statement-breakpoint
ALTER TABLE "pantry_items" ADD COLUMN "fill_level" "pantry_fill_level";--> statement-breakpoint
ALTER TABLE "pantry_items" ADD CONSTRAINT "pantry_items_fill_level_not_for_recipe" CHECK ("pantry_items"."fill_level" IS NULL OR "pantry_items"."source_type" <> 'recipe');