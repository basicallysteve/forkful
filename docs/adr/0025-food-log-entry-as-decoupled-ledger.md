# ADR-0025: Food Log Entry is a decoupled nutrition ledger

**Status:** Accepted

## Context

Food logging lets a User record what they consumed each day and track calorie/macro intake, optionally drawing the item out of their pantry. The obvious implementation — a log entry that is just "a pantry deduction with a date" — was rejected in favour of an independent nutrition ledger. Three of the structural choices behind that are surprising when read against the rest of the codebase (which computes ingredient calories live, keeps stock deductions balanced with a live UI, and stores every timestamp in UTC), so they are recorded here. See the Food Log Entry, Daily Log, and Log Date terms in `CONTEXT.md`.

## Decision 1: The log is an independent ledger with an *optional* pantry link, not a pantry operation

A Food Log Entry references a Food, Product, or Prepared Meal for its nutrition and carries a **nullable** link to a Pantry Item. When the link is present, creating the entry also deducts stock; when absent, the entry records nutrition only.

**Rationale:** A calorie tracker that can only record food that passed through the user's pantry cannot log a restaurant meal, a coworker's cake, or a coffee — half the point of tracking intake. Making the pantry link optional subsumes the pantry-sourced case (link present) without excluding the eaten-out case (link absent). It mirrors the existing optional `shoppingListItemId` provenance link on Pantry Item — provenance without hard coupling.

**Alternative considered:** Every log entry *must* reference a Pantry Item (logging = "deduct and record"). Rejected because it makes anything eaten outside the home untrackable, gutting the feature's stated purpose.

## Decision 2: Macros are snapshotted (frozen) at log time, not computed live

The five core macros (calories, protein, carbs, fat, fiber) are computed once — reusing `calculateCalories` / `convertUnit` — and frozen onto the entry. The referent FK and resolved amount + unit are retained for provenance and display, but the macro numbers are facts of record. An explicit *edit* of the entry's amount scales its frozen macros; adopting the referent's current nutrition needs the User's confirmation (see the Amendment below). Ambient changes to the referent Food do not touch the entry.

**Rationale:** A log is a historical record of what a User actually ate on a date. If a Food's calories are corrected next month, an August 19th intake total must not silently change. This deliberately diverges from Ingredient calories, which are computed live because a recipe should always reflect a Food's *current* nutrition — a recipe is a living definition; a log entry is a past event. Snapshotting also keeps daily totals cheap to sum and lets an entry survive soft-deletion of its referent (the same orphan instinct as a Prepared Meal's `recipeNameSnapshot`).

**Alternative considered:** Compute macros live from the referent at read time, matching Ingredients. Rejected because it rewrites history on every Food edit and breaks entirely when the referent is deleted.

## Decision 3: Pantry deduction is fire-and-forget — no stock restoration, ever

When a pantry-linked entry is created, stock is deducted once (`GREATEST(0, current - amount)`). Editing or deleting the entry changes the ledger only; it never restores or re-trues pantry stock. A mis-logged deduction is corrected by editing the Pantry Item directly.

**Rationale:** This matches the app's existing one-directional stock model — Meal Preparation Deduction subtracts and never reverses, and no stock-restoring path exists anywhere. Making the log reversible would introduce the *first* such path, with all its edge cases: the item may have since been consumed to zero, frozen, or deleted, and an edit would need to re-run unit conversion to compute a delta. Keeping the ledger and the pantry as two records written together (not a transaction that must stay balanced forever) is simpler and honest about what each represents.

**Alternative considered:** Fully reversible deductions (delete restores stock, edit adjusts the delta). Rejected as disproportionate complexity for a rare mistake, and inconsistent with Meal Preparation Deduction.

## Decision 4: The day bucket is a client-derived local `logDate`; UTC is never used for bucketing

The instant is not stored; only a `logDate` (`date`) is, derived on the client from the browser's local day (`Intl` / `toLocaleDateString`) and sent with each write. There is no `users.timezone` column and no geolocation.

**Rationale:** "What day did I eat this" is a user-local question. Bucketing by UTC date misfiles every evening meal for users west of UTC (7pm Tuesday local is 03:00 Wednesday UTC). The browser is the only party that already knows the user's local day, for free and with no permission prompt — geolocation would add a prompt, a lat/long→IANA mapping, and offline failure for no gain. Storing only the date sidesteps the "11:58pm — today or tomorrow?" fuzz because the client has already resolved it. The Daily Log itself is a derived view (no `daily_logs` table): a day has no lifecycle or status, so nothing to store.

**Alternative considered:** Add a `users.timezone` column and bucket server-side; or store a UTC `consumedAt` and bucket by its UTC date. Rejected — the first adds a column and migration to recover information the client already has; the second reintroduces the misfiled-evening-meal bug.

## Consequences

- A new `food_log_entries` table: referent discriminator `sourceType ('food' | 'product' | 'prepared_meal')`, nullable referent FKs (`foodId`, `productId`, `recipeId`), a nullable `pantryItemId` link, a `nutritionStatus`, frozen macro columns, resolved amount + unit, nullable `mealSlot` (string snapshot), `logDate`, and `dateDeleted` (soft-delete, per the content-entity convention).
- Two mechanisms now change pantry stock — Meal Preparation Deduction and Food Log Entry. No double-counting: preparing a recipe deducts raw ingredients and yields a Prepared Meal (servings); logging deducts the thing eaten (a Food/Product's stock, or a Prepared Meal's servings), never the raw ingredients again.
- Logging in an Uncalibrated Custom Unit would compute zero macros; the flow offers inline calibration of the referent Food/Product, and on decline offers Estimate nutrition (see Amendment 2026-12); if the User skips that too, logs zero with `nutritionStatus = 'incomplete'`, rather than blocking (logging is never a dead end).
- Correcting a mistake is an entry edit, not a Food edit; editing the amount scales the frozen macros, adopting current nutrition needs the User's confirmation (see the Amendment below), and editing is disabled when the referent has been soft-deleted (the entry survives on its snapshot).

## Amendment (2026-11, #156): editing an entry needs the User's consent to adopt current nutrition

Replaces "An explicit *edit* of the entry re-computes and re-freezes" in Decision 2, and the Consequences bullet "Correcting a mistake is an entry edit, not a Food edit; editing amount/unit re-freezes from current nutrition, ...". Serving Definitions (ADR-0028) can change a Food's calibration, so an entry edit must not silently pick up new nutrition. Changing only the amount scales the entry's frozen macros. If current nutrition differs from what was frozen (detected by recomputing the entry's amount and unit against the referent and comparing), the editor offers **Use current nutrition**, which first shows a GitHub-style diff of every changed value (old in red, new in green) and recomputes only on confirmation. A unit change requires this path. It is implemented under #136, with a pure, test-first `diffLogEntryNutrition`. The disabled-when-referent-soft-deleted rule is unchanged.

## Amendment (2026-12, #301): pantry-linked logging, Prepared Meal servings, and Estimated Nutrition

**Deducted amount is not stored.** When an entry is pantry-linked, the logged amount is converted to the Pantry Item's unit and subtracted once (`GREATEST(0, current - converted)`). The entry keeps only `pantryItemId`; it does not store a deducted amount or unit. Nothing reads one: deletion and undo never restore stock (Decision 3), edits never re-true it, and the Daily Log row shows the logged amount with a "From pantry" caption. A short pantry (less stock than the logged amount) is not recorded.

**Units while taking from the pantry.** While "Take from pantry" is on, only units convertible to the Pantry Item's unit are offered, defaulting to it, so the logged amount is always the deducted amount (one physical quantity).

**Prepared Meal servings.** A logged Prepared Meal serving is the source Recipe's total nutrition divided by the Prepared Meal's original serving count (what the User said they made), not by the Recipe's Serves; Meal Preparation does not scale ingredients when the count is overridden. The entry stores `recipeId` (nutrition provenance) and `pantryItemId` (the Prepared Meal). A soft-deleted Recipe still supplies nutrition.

**Estimated Nutrition is per entry and never written back.** When an entry's macros can't be fully computed (a Recipe that is not Nutrition Complete, or a declined calibration of an Uncalibrated Custom Unit), the User may type an estimate. It is frozen onto that entry only (`nutritionStatus = 'estimated'`) and never edits the Recipe, Food or Product, because a guess about one meal is not a correction to the catalog. Skipping the estimate logs what could be computed with `nutritionStatus = 'incomplete'`. Logging stays never a dead end and never silently wrong.

**Alternative considered:** storing the deducted amount for display or audit (rejected: no reader, and the ledger never reconciles stock); writing estimates back to the Recipe (rejected: pollutes shared nutrition with a one-off guess, and Recipe edits belong to the Recipe's owner).

## Amendment (2026-12, #565): the deducted amount is stored, and deleting an entry gives it back

Replaces "Decision 3: Pantry deduction is fire-and-forget" and "Deducted amount is not stored" in the 2026-12 (#301) amendment above. A reader now exists: deleting an entry that took from a Pantry Item put nothing back, so the pantry drifted from what the User really had.

- `food_log_entries.pantry_deducted_amount numeric(10,2)`, nullable, holds what the entry actually took from its Pantry Item, in that item's unit, after the floor at 0. It is written in the same transaction as the deduction (a short pantry stores the shortened amount). Editing an entry with "update pantry" moves it by the same change.
- **Over-amount prompt (#565 slice B).** When a log takes more than the Pantry Item holds, the Log dialog asks "I used it all up" or "I still have some left: [amount]" instead of only warning. `POST /api/log` takes an optional `pantryRemainingAmount` (0 up to the item's current size, in the item's unit, only when the log is more than the item holds); the server sets the stock to it and stores the real difference as `pantry_deducted_amount`. Omitted means used up (floor at 0, as before).
- Deleting the entry adds the amount back to the Pantry Item in the same transaction as the soft delete; Undo takes it out again. An entry with no pantry item changes no pantry row, and another User's pantry is never touched.
- A Pantry Item removed at 0 (the #555 used-up removal) comes back with the restored amount. One the User deleted with stock left stays deleted. Fill Level items are not restored (their amount is an estimate behind a level, ADR-0038).
- Entries logged before the column existed (null) recompute the amount from the entry's amount and unit, and the stock is capped at the item's original size.
- Editing an entry never re-trues stock on its own; only the explicit "update pantry" edit does. Meal Preparation Deduction still never reverses.

**Alternative considered:** keep deletes ledger-only (the old decision), rejected because the User then had to fix every mis-logged or removed entry in the pantry by hand.

## Amendment (2026-12, #902): entries logged offline

The App can log offline and send later (ADR-0048).

- Macros are computed and frozen when the server receives the entry, so they may differ slightly from the preview the User saw.
- `logDate` is the day the User logged it, not the day it arrives.
- Each create may carry a `client_key`, unique per User. A repeat returns the first entry and deducts nothing.
- If the Pantry Item is gone when the entry arrives and the request allows it, the entry is saved, no stock changes, and the User is told.
