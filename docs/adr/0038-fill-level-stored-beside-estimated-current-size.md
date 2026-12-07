# ADR 0038: Fill Level stored beside an estimated current size

## Status
Accepted (#347, Steve 2026-11-19 and 2026-12-06)

## Context
Users rarely know how much of a jar or bag is left, only roughly how full it is. Seven features already read a Pantry Item's exact current size: Take from Pantry ("N left" and the deduction), Meal Preparation Deduction, Hierarchy Match stock, Pantry-Gap Fill, Recipe Suggestion Emails, projected nutrition (#580) and the pantry list.

## Decision
1. A nullable enum column `fill_level` (`full`, `partially_used`, `almost_empty`) sits next to `current_size_amount`. Null means Exact Tracking. Empty is an action (use the item up and remove it, #555), never a stored value. A CHECK keeps the column null for `source_type = 'recipe'`.
2. `current_size_amount` stays NOT NULL and holds the **Fill Level Estimate**: original size × 100% / 50% / 15% when a level is chosen, minus later uses. Every amount reader keeps working unchanged; only display code branches on the level.
3. After a use, Full drops to Partially used. Partially used and Almost empty get a suggested level from the remaining share (over 25% Partially used, 0-25% Almost empty, 0 Empty). The suggestion is applied in the same transaction and can be changed in a Level Check. Choosing a level resets the estimate to that level's share.
4. Pantry-Gap Fill credits Exact and Full stock only. Partially used and Almost empty stock credit nothing, and their ingredients are offered in a Gap-Fill Check, ticked, with the amount still needed.
5. Items created by Shopping Trip Completion start Full.
6. Recipe Suggestion Emails count any live Fill Level item, Almost empty included, as "in your pantry".

## Considered Options
- **Derive the level from current/original size, with no column.** This can't tell "unused" from "unknown", and every level the user picks would overwrite a real amount.
- **Fill Level with no amount ("amount unknown").** Every amount reader would need its own unknown branch, and gap-fill couldn't decide coverage.
- **Show the estimate, e.g. "about 8 oz".** It looks like a fact the user entered.

## Consequences
- The percentages are fixed product rules. Changing them later changes estimates only for future level picks.
- Gap-fill becomes two-phase when a Gap-Fill Check is needed, which is an API contract change.
- Undoing Empty depends on #555's restore path.
