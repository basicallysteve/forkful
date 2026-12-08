# Pantry flow

How Pantry Items are added, edited, frozen and deleted (with the Undo window), how their expiration status is worked out, and which features read the pantry. Covers `pantry_items`; domain terms are in `CONTEXT.md`.

Last verified: 2026-11-30, against bf3973b

Key code: `src/views/Pantry/Index.tsx` (`scheduleDelete`, `sendDelete`, `handleUndo`, `flushUnsentDeletes`), `src/views/Pantry/Store.tsx`, `src/lib/api/pantry.ts`, `src/stores/pantry.ts`, `src/utils/pantryStatus.ts`, `app/api/pantry/route.ts`, `app/api/pantry/[id]/route.ts`, `app/api/pantry/prepare/route.ts`, `src/lib/pantry.ts`, `src/lib/shoppingList.ts`, `src/lib/emailJobs.ts`, `vercel.json` (crons).

## Add, edit, freeze and delete

```mermaid
flowchart TD
    Add(["Store view or Prepare Meal dialog"]) --> Src{"Where does the item come from?"}
    Src -->|"Food or Product"| Post["POST /api/pantry (taskRunner.run)"]
    Src -->|"Prepared Meal"| Prep["POST /api/pantry/prepare"]
    Trip(["Shopping Trip Completion"]) --> TripIns["completeShoppingTrip inserts one item per<br/>bought Food or Product line (see shopping-list.md)"]

    Post --> Valid{"Exactly one of foodId or productId,<br/>originalSizeAmount greater than 0,<br/>currentSizeAmount 0 or more,<br/>expirationDate parses?"}
    Valid -->|"No"| E400["400, the view shows the error"]
    Valid -->|"Yes"| Create["createPantryItem: insert row, 201<br/>(expirationDate may be null)"]
    Prep --> PValid{"Recipe visible to the user,<br/>servings 1 or more?"}
    PValid -->|"No"| E4["400 or 404"]
    PValid -->|"Yes"| PCreate["createPreparedMeal: insert a recipe item<br/>(unit serving), then subtract each deduction<br/>from the ingredient items, floored at 0"]
    Create --> Store["Zustand addItem: status computed<br/>from expirationDate"]
    PCreate --> Store
    TripIns -.->|"server-side insert: the store updates on the next load"| Store

    Store --> Edit["PUT /api/pantry/id: expirationDate, sizes,<br/>frozenDate (freeze sets now, thaw sets null)"]
    Edit --> Upd["updatePantryItem: UPDATE scoped to id and user"]
    Upd --> Reread["Re-read with getPantryItemById<br/>(hides soft-deleted rows and rows of deleted Foods or Products)"]
    Reread --> Owned{"Row found?"}
    Owned -->|"No"| E404["404"]
    Owned -->|"Yes"| Upd2["Store updateItem recomputes status"]
```

```mermaid
flowchart TD
    Click(["User deletes one row or a selection"]) --> Sched["scheduleDelete: rows hidden in the view,<br/>sticky Undo toast, 6 s timer (UNDO_WINDOW_MS)"]
    Sched --> Outcome{"What happens first?"}
    Outcome -->|"Undo clicked"| Undo["handleUndo: timer cleared,<br/>rows reappear, nothing was sent"]
    Outcome -->|"6 s pass"| Send["sendDelete"]
    Outcome -->|"Page hidden or view unmounted"| Flush["flushUnsentDeletes: send now with keepalive,<br/>fire and forget"]
    Send --> Count{"One id or many?"}
    Flush --> Count
    Count -->|"One"| Del1["DELETE /api/pantry/id"]
    Count -->|"Many"| DelN["DELETE /api/pantry with ids<br/>(array of integers, 1 to 500)"]
    Del1 --> Soft["Soft delete: dateDeleted = now,<br/>scoped to the user"]
    DelN --> Soft
    Soft --> Done{"Succeeded?"}
    Done -->|"Yes: 204 or deletedIds"| Drop["Store deleteItem removes the rows"]
    Done -->|"No or partly"| Err["Rows reappear, error message shown<br/>(a failed flush shows the row on next load)"]
```

## Status, expiration and who reads the pantry

```mermaid
flowchart TD
    Exp["expirationDate (nullable)"] --> Calc["calculatePantryStatus<br/>(days left = ceil of the difference to now)"]
    Calc --> S1["No date: good"]
    Calc --> S2["Below 0 days: expired"]
    Calc --> S3["0 to 7 days: expiring-soon"]
    Calc --> S4["More than 7 days: good"]

    List["GET /api/pantry: search, status, sortBy, sortDir"] --> Filter["getPantryItems filters in SQL with a 7 day cutoff<br/>(expired is expirationDate at or before now, which can differ<br/>from the client day count by up to a day); hides dateDeleted rows and rows whose<br/>Food or Product is soft-deleted; null dates sort last"]
    Home["Home page: getExpiringPantryItems<br/>(expired or expiring within 7 days, soonest first, limit 5)"]

    Pantry[("pantry_items, dateDeleted is null")] --> Gap["Pantry-Gap Fill (fillPantryGapFromRecipe):<br/>stock per Food or Product is credited against<br/>recipe ingredients before lines are added to the shopping list"]
    Pantry --> Match["GET /api/pantry/prepare: getIngredientPantryMatches<br/>lists matching items, soonest expiring first"]
    Pantry --> Daily["Cron daily 08:00 and weekly Mon 08:00:<br/>processPantryReminders emails users whose<br/>pantryExpirationFrequency matches, for Food items<br/>expiring within 1 or 7 days, 20 per user,<br/>skipped when the account has no access"]
    Pantry --> Sugg["Cron weekly Sun 09:00 and monthly 1st 09:00:<br/>processRecipeSuggestions: dietary restrictions are a hard filter,<br/>score +2 for a cuisine match and +1 per Food ingredient in the pantry,<br/>top 5 emailed; skipped when the account has no access"]
```

## Planned: Pantries, the access module and Stale Edits (#59, February 2027)

Not built yet; see ADR-0041 and `households.md`. Every Pantry Item will live in one Pantry, a User can access several, and two members can edit the same item.

```mermaid
flowchart TD
    Add(["Add item"]) --> Pick{"Pantry picker: a Pantry chosen?"}
    Pick -->|"Yes"| Use["Create in that Pantry"]
    Pick -->|"No"| Last["Create in users.last_pantry_id<br/>(the last used Pantry)"]
    Use --> Acc
    Last --> Acc

    Read(["Every feature that reads stock:<br/>pantry list, Take from Pantry, Meal Preparation Deduction,<br/>Pantry-Gap Fill, projected nutrition, pantry emails"]) --> Acc["Access module: owned Pantries<br/>plus the Shared Pantry of each Household the User belongs to,<br/>checked on every request"]
    Acc --> Rows[("pantry_items in those Pantries, labelled by Pantry name")]

    Put(["PUT /api/pantry/id with version"]) --> Ver{"version sent?"}
    Ver -->|"No (older client)"| LWW["Last write wins"]
    Ver -->|"Yes, equals stored"| Ok["Update, version + 1"]
    Ver -->|"Yes, differs from stored"| C409["409 with the current item:<br/>Stale Edit refused, screen shows the latest"]
    Sub(["Take from Pantry or Meal Preparation Deduction"]) --> Rel["Relative subtract GREATEST(0, current - x):<br/>never stale"]

    Del(["Delete a Pantry"]) --> Mv{"Move or delete its items?"}
    Mv -->|"Move"| ToOther["Items move to another accessible Pantry"]
    Mv -->|"Delete"| SoftDel["Items soft-deleted"]
    ToOther --> Tgt
    SoftDel --> Tgt{"Is it the target Pantry of any Shopping List?"}
    Tgt -->|"Yes"| NewTgt["User picks a new target Pantry for those Lists"]
    Tgt -->|"No"| Gone
    NewTgt --> Gone
    Gone["Pantry soft-deleted (at least one private Pantry always remains)"]
```

## Notes

- Delete is always a soft delete (`dateDeleted`), including the bulk route; both routes return only rows owned by the session user. Hard deletion happens only through `deleteAccount` (FK cascade), see `account-closure.md`.
- A Product cannot be deleted while an active pantry item references it (`src/lib/products.ts`).
- `currentSizeAmount` is only changed by an edit or a Prepared Meal deduction; there is no status column, status is derived from `expirationDate` on read.
- Reminders only consider items with a Food link and an expiration date inside the window; expired items are not included (`gte(expirationDate, now)`).
