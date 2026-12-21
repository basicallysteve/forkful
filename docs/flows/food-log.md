# Food log flow

How a User logs a Food they ate and how the Daily Log for a day is read back. Covers `food_log_entries`, logged from a Food or a Product. Decision record: ADR-0025 (the log is a decoupled nutrition ledger with frozen macros and a client-derived local day). Terms (Food Log Entry, Daily Log, Log Date, Meal Slot) are in `CONTEXT.md`.

Last verified: 2026-12-03, against 556706e plus #132 (take from pantry)

Key code: `src/views/Log/Index.tsx`, `src/views/Log/LogFoodDialog.tsx`, `src/lib/api/foodLog.ts`, `app/api/log/route.ts`, `app/api/log/search/route.ts` (`searchLoggables` in `src/lib/foodLog.ts`), `src/lib/foodLog.ts` (`createFoodLogEntry`, `computeFrozenMacros`, `getDailyLog`), `src/utils/foodNutrition.ts` (`macrosFor`, `unitResolvesForFood`), `src/utils/mealSlots.ts` (`groupEntriesBySlot`).

```mermaid
flowchart TD
    Open(["User opens /log"]) --> Page["Server page loads the User's Meal Slots<br/>(defaults for a signed-out visitor)"]
    Page --> SignedIn{"Signed in?"}
    SignedIn -->|"No"| Prompt["View shows a sign-in prompt"]
    SignedIn -->|"Yes"| Today["Client computes today's local date<br/>YYYY-MM-DD (never UTC)"]
    Today --> Read["GET /api/log?date=YYYY-MM-DD"]
    Read --> DateOk{"Real calendar date?"}
    DateOk -->|"No"| R400a["400 A valid date is required"]
    DateOk -->|"Yes"| Daily["getDailyLog(userId, date)"]
    Daily --> Query["Entries for that user and log_date<br/>where date_deleted is null,<br/>oldest first, left join foods"]
    Query --> Orphan{"Food row missing or soft-deleted?"}
    Orphan -->|"Yes"| NoFood["Entry returned with food null,<br/>still counted from its frozen macros"]
    Orphan -->|"No"| WithFood["Entry returned with its Food"]
    NoFood --> Total
    WithFood --> Total["total = sum of the entries' frozen macros<br/>(no daily_logs table)"]
    Total --> Group["Client groups entries by Meal Slot:<br/>one section per slot, then Other<br/>(label no longer in the set); no Unsorted group"]

    Group --> Add["User picks a Food, amount, unit and slot<br/>in LogFoodDialog (slot defaults to the launch<br/>slot, else the User's first slot)"]
    Add --> Warn{"Unit resolves to the Food's serving?"}
    Warn -->|"No"| Notice["Dialog warns that calories cannot be calculated;<br/>logging is still allowed"]
    Warn -->|"Yes"| Submit
    Notice --> Submit["POST /api/log<br/>foodId, amount, unit, logDate, mealSlot"]
    Submit --> Auth{"Signed in?"}
    Auth -->|"No"| R401["401 Unauthorized"]
    Auth -->|"Yes"| Valid{"foodId positive integer, amount above 0,<br/>unit non-empty, logDate real date,<br/>mealSlot present, 1 to 50 chars<br/>(missing, null or blank is a 400)?"}
    Valid -->|"No"| R400b["400 with the field message"]
    Valid -->|"Yes"| Create["createFoodLogEntry (inside taskRunner)"]
    Create --> FoodRow{"Food exists and is not soft-deleted?"}
    FoodRow -->|"No"| R404["404 Food not found"]
    FoodRow -->|"Yes"| UnitOk{"Unit is one the Food offers?"}
    UnitOk -->|"No"| R400c["400 unit is not one of the food's measurements"]
    UnitOk -->|"Yes"| Freeze["computeFrozenMacros: scale the Food's<br/>calories, protein, carbs, fat, fiber, rounded to 2 places<br/>(all zero when the unit cannot resolve)"]
    Freeze --> Insert["Insert food_log_entries:<br/>source_type food, food_id, amount, unit,<br/>frozen macros, log_date, meal_slot snapshot"]
    Insert --> InsertOk{"Insert succeeded?"}
    InsertOk -->|"user_id FK error 23503"| R401b["401 session out of date"]
    InsertOk -->|"Other error"| R500["500 generic message, logged to Sentry"]
    InsertOk -->|"Yes"| R201["201 entry shown in its slot"]
    R201 --> Read
```

## Logging a Product

A Product entry uses the same route. The body carries `sourceType: product` and `productId` instead of `foodId`; sending both is a 400. Nutrition comes from the Product's Serving Definition (anchor, Density and Measurements, ADR-0028) through the same `computeFrozenMacros`.

```mermaid
flowchart TD
    Submit["POST /api/log<br/>sourceType product, productId, amount, unit, logDate"] --> Both{"foodId and productId both sent?"}
    Both -->|"Yes"| R400a["400 send either foodId or productId"]
    Both -->|"No"| Pid{"productId a positive integer?"}
    Pid -->|"No"| R400b["400 productId must be a positive integer"]
    Pid -->|"Yes"| Create["createFoodLogEntry (inside taskRunner)"]
    Create --> Row{"Product exists and is not soft-deleted?"}
    Row -->|"No"| R404["404 Product not found"]
    Row -->|"Yes"| Unit{"Unit is one the Product offers?"}
    Unit -->|"No"| R400c["400 Invalid unit"]
    Unit -->|"Yes"| Freeze["computeFrozenMacros from the Product<br/>(e.g. 340 g of a 100 kcal per 170 g Product = 200 kcal)"]
    Freeze --> Insert["Insert food_log_entries:<br/>source_type product, product_id, frozen macros,<br/>nutrition_status complete (default)"]
    Insert --> R201["201 entry"]
    R201 --> Read["GET /api/log?date=...<br/>left joins foods and products,<br/>entry shows the Product's name"]
```

## Taking from the pantry

`POST /api/log` also takes an optional `pantryItemId` (one source id plus an optional pantry link; ADR-0025 amendment, #301). The deduction and the insert run in one transaction. The entry stores `pantry_item_id` and `pantry_deducted_amount` (what was really taken, after the floor at 0; #565). When the log is more than the item holds, the Log dialog asks "I used it all up" or "I still have some left: [amount]" (#565): the request then carries `pantryRemainingAmount` (0 up to the item's size, in its unit), the server sets the stock to it and stores the real difference as `pantry_deducted_amount`. Deleting the entry gives that amount back, see below.

```mermaid
flowchart TD
    Submit["POST /api/log with pantryItemId"] --> Pid{"pantryItemId a positive integer?"}
    Pid -->|"No"| R400a["400 pantryItemId must be a positive integer"]
    Pid -->|"Yes"| Tx["createFoodLogEntry opens a transaction<br/>(source and unit checks as above)"]
    Tx --> Item{"Pantry Item is the User's and not soft-deleted?"}
    Item -->|"No"| R404["404 Pantry item not found<br/>(nothing written)"]
    Item -->|"Yes"| Match{"Item's food_id or product_id<br/>equals the logged source?"}
    Match -->|"No"| R400b["400 pantry item is not the source<br/>(rolled back)"]
    Match -->|"Yes"| Conv{"Logged unit converts to the item's unit?<br/>(same category, or mass to volume with Density, ADR-0009)"}
    Conv -->|"No"| R400c["400 unit cannot convert<br/>(rolled back)"]
    Conv -->|"Yes"| Deduct["current_size_amount =<br/>GREATEST(0, current - converted)<br/>frozen and expired items included,<br/>frozen_date untouched"]
    Deduct --> Insert["Insert the entry with pantry_item_id<br/>and full frozen macros, even if stock was short"]
    Insert --> R201["201 entry"]
```

### Deleting and undoing an entry that took from the pantry (#565)

`DELETE /api/log/[id]` and `POST /api/log/[id]/restore` each run in one transaction with the pantry change.

```mermaid
flowchart TD
    Del["DELETE /api/log/id"] --> Live{"User's live entry?"}
    Live -->|"No"| R404["404, nothing changed"]
    Live -->|"Yes"| Soft["Soft delete the entry"]
    Soft --> Link{"Entry has a pantry_item_id<br/>of the User's, Exact stock?"}
    Link -->|"No"| R204a["204, no pantry row changed"]
    Link -->|"Yes"| Gone{"Item removed with stock left<br/>(deleted by hand)?"}
    Gone -->|"Yes"| R204b["204, item stays deleted"]
    Gone -->|"No"| Amt{"pantry_deducted_amount stored?"}
    Amt -->|"Yes"| AddBack["current = current + stored"]
    Amt -->|"No, logged before #565"| Recompute["Convert entry amount and unit to the item's unit,<br/>current = min(current + converted, original size),<br/>store what was added on the entry for Undo"]
    AddBack --> Undelete["If the item was removed at 0 (#555),<br/>clear date_deleted"]
    Recompute --> Undelete
    Undelete --> R204c["204"]
```

```mermaid
flowchart TD
    Undo["POST /api/log/id/restore"] --> Del{"User's deleted entry?"}
    Del -->|"No"| R404["404"]
    Del -->|"Yes"| Clear["Clear date_deleted on the entry"]
    Clear --> Item{"Live Exact pantry item?"}
    Item -->|"No"| R200a["200 entry, pantry untouched"]
    Item -->|"Yes"| Take["current = GREATEST(0, current - stored or recomputed amount)"]
    Take --> Used{"current is 0?"}
    Used -->|"Yes"| Remove["Remove the item (#555)"]
    Used -->|"No"| R200b["200 entry"]
    Remove --> R200b
```

## Searching in the dialog

The Log food dialog makes one request per query, `GET /api/log/search?q=&slot=&today=` (the slot is the one being logged; `today` is the user's local day, which the 30-day window counts back from). The answer has four groups: **Suggested for Lunch** (the slot being logged) (#525), then **In your pantry** (one row per Pantry Item with stock left, soonest-expiring first, with what is left and an expiry note), then Foods and Products. A Food or Product the user has in stock appears only in the pantry group, and a suggested one only in Suggested; a suggested one that is also in stock shows once, in Suggested, with what is left ("3 cups in pantry"), and picking it ticks Take from pantry (soonest-expiring item) and prefills the last amount, converted into the pantry unit when needed. Each Suggested row reads "Last entered: 2 cups · yesterday" (hidden for a zero amount). With an empty query it lists Suggested and the pantry group, and shows nothing (no message) when both are empty. Typing filters Suggested by name first (matching ones stay on top), then the grouped search runs as before.

```mermaid
flowchart TD
    Type["User opens the dialog or types<br/>(typing waits 300 ms; an empty query runs at once)"] --> Req["GET /api/log/search?q="]
    Req --> Auth{"Signed in?"}
    Auth -->|"No"| R401["401 Unauthorized"]
    Auth -->|"Yes"| Search["searchLoggables(userId, q, slot)"]
    Search --> Sugg["Suggestions (needs a slot): one aggregate query over this user's<br/>live entries for the slot in the last 30 days, grouped per Food or Product,<br/>most often logged first, ties most recent, max 8.<br/>Window counts from the client's local today.<br/>Soft-deleted entries and items and Parent Foods left out;<br/>a query keeps only name matches"]
    Sugg --> Stock["One read: the user's stocked Food and Product ids<br/>(live pantry items, quantity above 0)"]
    Stock --> Pantry["Pantry read joined to Food or Product, matching q:<br/>soonest-expiring first, no date last, max 20.<br/>Expired and frozen items are included"]
    Pantry --> Q{"Empty query, or 1-2 characters?"}
    Q -->|"Yes"| PantryOnly["foods and products: empty"]
    Q -->|"No"| Catalog["Foods: every word matches, relevance order.<br/>Products: name contains the phrase.<br/>Stocked and suggested ids excluded, each max 20"]
    PantryOnly --> Res
    Catalog --> Res["200 { suggested, pantry, foods, products }"]
    Res --> Stale{"Still the latest query?"}
    Stale -->|"No"| Drop["Result dropped"]
    Stale -->|"Yes"| Show["Suggested, In your pantry, Foods, Products.<br/>Empty query and empty lists: nothing shown.<br/>Picking a suggestion prefills its last amount and unit;<br/>a stocked one also ticks Take from pantry"]
    Req -->|"Network or server error"| Err["One error with one Retry<br/>(Retry repeats the same single request)"]
```

## Taking from the pantry in the dialog

Picking a row from **In your pantry** opens the confirm step with **Take from pantry** ticked, and only units convertible to the Pantry Item's unit are offered. Picking from Foods or Products shows no checkbox (the user has no stock of it). Saving with it ticked sends `pantryItemId`; the write path is the one from #132.

```mermaid
flowchart TD
    Pick{"Picked from"} -->|"In your pantry"| Ticked["Take from pantry ticked:<br/>Yogurt, 2 cups left.<br/>Units limited to those convertible to the item's unit"]
    Pick -->|"Foods or Products"| NoBox["No checkbox, all units"]
    Ticked --> Untick{"User unticks?"}
    Untick -->|"Yes"| All["All units offered, no pantryItemId sent"]
    Untick -->|"No"| Save
    All --> Save["POST /api/log"]
    NoBox --> Save
    Save --> Ok{"Saved?"}
    Ok -->|"Yes, with pantryItemId"| Deduct["Server deducts the converted amount, floored at 0.<br/>The entry keeps pantry_item_id: its Daily Log row reads From pantry"]
    Ok -->|"Offline or 500"| Keep["Dialog stays open with its values and shows an error"]
```

## Logging a Prepared Meal

A Prepared Meal row in **In your pantry** (a Pantry Item with `sourceType: 'recipe'`, matched by its Recipe name) opens a servings-only confirm step with the computed calories. One serving is the Recipe's total nutrition divided by the servings the User said they made (the Pantry Item's original size), not by Serves (ADR-0025 amendment, D4). The body is `sourceType: prepared_meal`, `pantryItemId`, `unit: serving`; any other unit, or a `foodId`/`productId`, is a 400.

```mermaid
flowchart TD
    Pick["User picks a Prepared Meal in In your pantry"] --> Show["Confirm step: servings input,<br/>kcal = Recipe total / servings made x servings"]
    Show --> Complete{"Recipe Nutrition Complete?"}
    Complete -->|"No"| Partial["Shows a partial-count note"]
    Complete -->|"Yes"| Save
    Partial --> Save["POST /api/log<br/>sourceType prepared_meal, pantryItemId, amount, unit serving"]
    Save --> Unit{"unit is serving?"}
    Unit -->|"No"| R400["400 Invalid unit"]
    Unit -->|"Yes"| Find{"Live pantry item of this user,<br/>sourceType recipe, Recipe row exists?"}
    Find -->|"No"| R404["404"]
    Find -->|"Yes"| Made{"servings made > 0?"}
    Made -->|"No"| R400b["400 no servings made, nothing logged"]
    Made -->|"Yes"| Total["loadRecipeTotals: sum the Ingredients' macros<br/>(a soft-deleted Recipe still counts)"]
    Total --> Tx["One transaction: deduct servings floored at 0,<br/>remove the item if it reached 0 (Undo toast),<br/>insert entry with recipe_id, pantry_item_id,<br/>nutrition_status complete or incomplete"]
    Tx --> R201["201 entry plus clearedPantryItems.<br/>Raw ingredient Pantry Items are never touched"]
```

## Estimating nutrition

When an entry's nutrition cannot be fully computed, the confirm step offers **Estimate nutrition** (ADR-0025 amendment, D7/D9). That is a Prepared Meal whose Recipe is not Nutrition Complete, or a Food or Product logged in a unit with no weight or volume. The five macros are prefilled with what could be computed; calories are required, the others are optional (blank is 0), and none may be negative. The estimate is for the whole amount logged, applies to that entry only, and is never written back to the Recipe, Food or Product. Remaining-budget sums count every entry's frozen macros whatever its status (ADR-0026).

```mermaid
flowchart TD
    Pick["Confirm step knows nutrition is incomplete"] --> Offer["Estimate nutrition button"]
    Offer -->|"Skip, or never opened"| Plain["POST /api/log without estimatedMacros"]
    Offer -->|"Opened: five macros prefilled,<br/>Log disabled while calories blank"| Typed["POST /api/log with estimatedMacros"]
    Plain --> Inc["Entry saved with nutrition_status incomplete<br/>and the partial macros"]
    Typed --> Valid{"calories present, no negatives?"}
    Valid -->|"No"| R400["400, nothing logged"]
    Valid -->|"Yes"| Comp{"Source's macros can be computed?"}
    Comp -->|"Yes (Complete source)"| R400b["400, nothing logged"]
    Comp -->|"No"| Est["Entry saved with nutrition_status estimated<br/>and the typed macros; Recipe, Food and Product unchanged"]
    Inc --> Rows["Daily Log row tagged Nutrition incomplete;<br/>day total says incomplete"]
    Est --> Rows2["Daily Log row tagged Est.;<br/>day total says includes estimates"]
```

## Notes

- The macros are frozen when the entry is created and never recomputed on read, so editing a Food later does not change past totals (ADR-0025, Decision 2).
- The table has columns for `source_type` (`food`, `product`, `prepared_meal`) and `date_deleted`, but the code writes `source_type = food`, `product` or `prepared_meal` (the last also writes `recipe_id`; #133), and entries can be edited (`PATCH /api/log/[id]`), deleted (`DELETE /api/log/[id]`) and restored (`POST /api/log/[id]/restore`). `recipe_id`, `pantry_item_id` and `nutrition_status` (`complete`, `estimated`, `incomplete`; default `complete`) exist in the schema, but only `pantry_item_id` is written today (when the request carries `pantryItemId`) and, with it, `pantry_deducted_amount` (#565). All three are `ON DELETE SET NULL` or defaulted. This diagram shows what runs today.
- `food_id` is `ON DELETE SET NULL` and the entry survives on its frozen macros; `user_id` cascades, so deleting an account removes its log.
- `meal_slot` is required (NOT NULL, #637) and a text snapshot, not a foreign key: renaming or removing a slot in the profile never rewrites past entries, which then show under Other. Migration 0046 backfilled older slot-less rows to the owner's first slot (Breakfast when the User had none).
