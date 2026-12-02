# ADR 0036: Two-level food hierarchy; Parent Foods carry no nutrition and match through Hierarchy Match

## Status
Accepted (2026-12-01, #353). Supersedes the child-to-parent half of #353 decision 3. Supersedes ADR-0014's name format (not its LLM approach).

## Context
Recipes name foods at different levels of detail: one author writes "chicken", another "chicken thighs". Pantry matching compares exact food ids, so a user holding chicken breasts never meets a recipe that asks for "chicken". Steve mapped ~8,300 Foods under 153 groupings and simplified every name in `data/foods_v2.csv`.

## Decision
- `foods` gains `parent_food_id` (self reference, `on delete set null`), `is_parent boolean not null default false` and `default_child_food_id` (self reference, set null). Nutrition columns become nullable. Check constraints: a parent row has no `parent_food_id`; nutrition may be null only when `is_parent`. Two levels (a parent's parent is null, a child's parent `is_parent`) and "default child is one of my children" are enforced in `src/lib/foods.ts` and covered by integration tests (Postgres checks can't see other rows).
- Hierarchy Match: a Parent Food Ingredient is met by any Child Food stock (direct or via a Product's Linked Food); every other Ingredient only by the exact Food. Siblings never match. It lives in one place, `getPantryStockByFood` (#495), used by the suggestion email, Meal Preparation Deduction and Pantry-Gap Fill.
- Parent Foods may be Ingredients only. Pantry Items, Food Log Entries and Products' Linked Food refuse them (400), and their pickers hide them. The product linker considers only Child and Standalone Foods.
- A Parent Food Ingredient uses its Default Child's nutrition, labelled estimated. With no Default Child it contributes nothing and the recipe isn't Nutrition Complete.
- Hierarchy edits (create a parent, set a parent or default child) are admin-only. Deleting a Parent Food with live children returns 409. Other Food edits stay global (ADR-0028); delete is admin-only and soft (ADR-0034).
- New USDA imports keep LLM normalization (ADR-0014) with the prompt retuned to the simple style, and arrive as Standalone Foods.
- The one-off load of `data/foods_v2.csv` is a guarded script (`apply:foods-v2`, `--dry-run`, `.env.local` by default, `:prod` deliberate), not a migration, per ADR-0033's rule for long data loads. In the sheet's source database it matches rows by id plus a source/USDA-id (or date-added) check. In the other database it matches by USDA id. Parent Foods are resolved by name, and the sheet's parent ids are never written as-is. Rows that fail a check are skipped and reported.

## Considered Options
- **Parents are existing foods with nutrition:** rejected. "Chicken" would carry one cut's macros.
- **Siblings match each other:** rejected. A thigh recipe would be suggested for breasts.
- **Parent Foods in the pantry, with a "likely match" confirm step:** rejected. It needs nutrition and units on parents for little gain.
- **Parent nutrition as the average of its children:** rejected. It mixes raw and cooked, and is unexplainable.
- **Deeper nesting:** rejected (Steve, decision 2).
- **Load as a migration:** rejected. It is too long for the build transaction (ADR-0033), and ids differ between databases.

## Consequences
- Every place that reads Food nutrition must handle null for Parent Foods. The shared mapper (#491) is where that is done once.
- Broad parents (Beef, 951 children) make "beef" recipe lines easy to meet. Accepted.
- Duplicate Food names (174) remain after the load and are listed for later admin merging.
- Bulk renames keep slugs, so a Food's slug may no longer match its name (#338 carries the stored slug).
