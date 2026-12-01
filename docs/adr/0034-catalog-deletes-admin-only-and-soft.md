# ADR 0034: Catalog deletes are admin-only, and soft

## Status
Accepted (2026-12-01, #354/#476).

## Context
Foods and Products are a shared catalog with no owner. Their foreign keys cascade into other people's data: `ingredients.food_id`, `pantry_items.food_id` and `shopping_list_items.food_id` are `onDelete: 'cascade'`, so a hard delete of a Food silently removes ingredient rows from other users' recipes, and pantry and shopping lines with them. `DELETE /api/foods/[slug]` required only a session. ADR-0028 makes edits to the catalog global and says nothing about deletes. Products already soft-delete; every Food read already filters `dateDeleted`, but nothing wrote it.

## Decision
- Deleting a Food or a Product is admin-only (`isAdmin`); anyone else gets 403.
- A delete sets `dateDeleted`; it never removes the row. Reads filter it out.
- Edits stay global per ADR-0028.

## Consequences
- No cross-user data loss from a catalog delete. Food Log Entries keep their frozen snapshot (ADR-0025).
- A deleted Food's slug stays reserved, so re-creating the same name conflicts until the 409 handling lands (#338).
- Non-admins see a 403 message from the API, or no Delete action once the session carries `isAdmin`.
- Recipes, pantry items and shopping lines that reference a deleted Food keep their rows.
