# ADR 0037: Alternative Names in their own table, shared by all users

## Status
Accepted (2026-12-01, #353). Used by #251 later.

## Context
The foods sheet adds about 1,200 Foods' worth of Alternative Names, and every renamed Food keeps its old name so old searches still work. #251 wants to add names learned from Recipe Import links.

## Decision
- Table `food_alternative_names`: `id`, `food_id` (FK, cascade), `name varchar(100)`, `source` enum (`sheet`, `rename`, `import`), `date_added`, with a unique index on `(food_id, lower(name))`.
- Matching is case-insensitive with no stemming. Results rank below a match on the Food's own name in `getFoods`, `getFoodsByNames` (Ingredient Resolution) and the product linker's candidate search. Each Food appears once in results.
- Admin-only edits. Names are shared by all Users.

## Considered Options
- **jsonb array on `foods`:** rejected. It can't be indexed for lookup, made unique or given a source, and #251 would have to rewrite the Food row.
- **Per-user names:** rejected. Search and import matching are shared.

## Consequences
- One extra join in search.
- The same name may belong to several Foods (e.g. "honey"). Both are returned, ranked by the normal rules.
