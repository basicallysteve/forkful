# ADR 0041: Pantries and Shopping Lists are owned by a User or shared by a Household

## Status
Accepted (2026-12-08, #59). Amends ADR-0007. Respects ADR-0032, ADR-0038, ADR-0025 and ADR-0040.

## Context
Until now each User had one implicit pantry (`pantry_items.user_id`) and one active Shopping List (unique index on `shopping_lists.user_id` where active). Steve wants people who live or work together to share stock and shopping, while keeping private stock, and a User may be in several groups (family, workmates). The App beta (ADR-0039) ships on Jan 29 against today's `/api/pantry` and `/api/shopping-list`, and households are built in February, so the change must not break that client.

## Decision
1. **Households.** New tables: `households` (name, owner), `household_members` (household, user, joined at) and `household_join_links` (hashed token, created by, expires at, used at, used by, cancelled at). A User is in 0 to 5 Households, and a Household has 1 to 6 members. There is no "Household of 1" and no `users.household_id`.
2. **Pantries.** New table `pantries`: name, `owner_user_id` or `household_id` (a CHECK requires exactly one), `shared_by_user_id`, soft delete. A partial unique index allows one live Pantry per Household. `pantry_items.pantry_id` is added, backfilled and then made NOT NULL. `pantry_items.user_id` stays and now means Added By: it becomes nullable with ON DELETE SET NULL, so deleting an account no longer cascades into shared stock. `users.last_pantry_id` (SET NULL) records the default for writes with no Pantry.
3. **Shopping Lists.** A new container table `shopping_list_containers` (name, owner user or household, target Pantry, soft delete) is the domain Shopping List. The existing `shopping_lists` rows become its Shopping Trips (`container_id` is added, and the active-trip unique index moves from user to container). The table names don't match the terms, on purpose: renaming `shopping_lists` would break the deploy that is still live while the migration runs (ADR-0033). `shopping_list_items.added_by_user_id` is added (SET NULL).
4. **Access in one place.** A server module answers "which Pantries and Lists can this User access" (owned, plus the shared one of each Household they belong to). Every read and write in pantry, shopping list, food log (Take from Pantry), products and email jobs goes through it, and every request checks it (as ADR-0032 does for access), so removal takes effect immediately. Contract types live in the portable core.
5. **Additive API.** Existing routes keep their shapes. Pantry and List items gain `pantryId`/`pantryName` and `listId`. Writes take an optional `pantryId`/`listId` and fall back to the last used one. New routes: `/api/pantries`, `/api/shopping-lists`, `/api/households` (and its members, links, owner and leave), and `/api/households/join/[token]`.
6. **Stale Edits.** `pantry_items.version` (integer). PUT carries `version`. A mismatch returns 409 with the current item, and a missing `version` means the last write wins, for older clients. Relative deductions (`GREATEST(0, current - x)`) and the Fill Level suggestion stay as they are (ADR-0038).
7. **Lifecycle.** Unsharing returns the Pantry or List to `shared_by_user_id`, or to the Owner if that member has left. When the last member leaves, the Household is deleted and its shared Pantry and List become theirs. When the Owner leaves or is deleted, ownership passes to the longest-standing member. Deleting a Pantry that is a Shopping List's target prompts the user to pick a new target Pantry for those Lists.
8. **Join Links never grant app access.** Accepting requires an Invited User (ADR-0032). No email is sent.

## Considered Options
- **`users.household_id`, exactly one Household (the first answer to Q2):** rejected when Steve asked for several Households per User.
- **One pantry with items marked private:** rejected. Steve wants separate named Pantries.
- **Realtime sync between members:** rejected for now. Refresh on focus plus Stale Edit refusal prevent silent overwrites without new infrastructure.
- **Renaming `shopping_lists` to `shopping_trips`:** rejected. It isn't additive under ADR-0033.
- **Household invite by email:** rejected. It would send email, and searching by email would reveal whether an account exists.

## Consequences
- Five call sites (`src/lib/pantry.ts`, `shoppingList.ts`, `foodLog.ts`, `emailJobs.ts`, `products.ts`) move from `user_id` scoping to the access module.
- Two-step migration for `pantry_id` (add plus backfill, then NOT NULL) and for the containers.
- A shared Prepared Meal may reference a Recipe some members can't open. They see its snapshot name only (ADR-0019 orphan behaviour).
- The App adopts Pantries, Lists and Households later without any route breaking.
- Recipe sharing with groups (#283) can use a Household as one audience later. It is not designed here.


## Amendment (2026-12, #526)
Up to 10 private Pantries and Lists applies to the Paid Plan. On the Free Plan one of each is Main and the rest are View-Only. Turning on sharing needs a Covered Household, and a shared Pantry or List becomes View-Only for everyone when its Household stops being covered. The access module returns "full" or "view-only" for each Pantry and List.
