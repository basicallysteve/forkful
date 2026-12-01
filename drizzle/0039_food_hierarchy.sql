CREATE TYPE "public"."food_alternative_name_source" AS ENUM('sheet', 'rename', 'import');--> statement-breakpoint
CREATE TABLE "food_alternative_names" (
	"id" serial PRIMARY KEY NOT NULL,
	"food_id" integer NOT NULL,
	"name" varchar(100) NOT NULL,
	"source" "food_alternative_name_source" NOT NULL,
	"date_added" timestamp DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "foods" ALTER COLUMN "calories" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "foods" ALTER COLUMN "protein" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "foods" ALTER COLUMN "carbs" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "foods" ALTER COLUMN "fat" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "foods" ALTER COLUMN "fiber" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "parent_food_id" integer;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "is_parent" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "default_child_food_id" integer;--> statement-breakpoint
ALTER TABLE "food_alternative_names" ADD CONSTRAINT "food_alternative_names_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "food_alternative_names_food_name_lower_unique" ON "food_alternative_names" USING btree ("food_id",lower("name"));--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_parent_food_id_foods_id_fk" FOREIGN KEY ("parent_food_id") REFERENCES "public"."foods"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_default_child_food_id_foods_id_fk" FOREIGN KEY ("default_child_food_id") REFERENCES "public"."foods"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_parent_has_no_parent" CHECK (NOT "foods"."is_parent" OR "foods"."parent_food_id" IS NULL);--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_nutrition_null_only_for_parent" CHECK ("foods"."is_parent" OR ("foods"."calories" IS NOT NULL AND "foods"."protein" IS NOT NULL AND "foods"."carbs" IS NOT NULL AND "foods"."fat" IS NOT NULL AND "foods"."fiber" IS NOT NULL));