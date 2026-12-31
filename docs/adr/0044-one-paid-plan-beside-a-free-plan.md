# ADR 0044: One Paid Plan beside a Free Plan; extras become View-Only, never deleted

## Status
Accepted (2026-12-31, #526). Amends ADR-0020, ADR-0026 and ADR-0041.

## Context
Forkful has been free. The Terms promise Free Users "a defined set of core features at no charge" and advance notice before anything becomes paid-only. The issue named AI import as a possible paid feature, but no user-facing feature calls AI today, so cost does not decide the line.

## Decision
- One Paid Plan, monthly ($4.99) or yearly ($39.99), US only at launch. Founding Price: $2.99 or $24.99.
- Free: own Recipes, public Recipes, one Main Pantry, one Main Shopping List, Recipe Suggestion Emails. Paid: Daily Log, expiration emails, Household sharing, extra Pantries and Lists, URL Recipe Import, Nutrition Goals, Goal Fit.
- Trial: 30 days, no card, held by us and not by Stripe or Apple. One per email.
- Moving to free deletes nothing. Extra Pantries and Lists become View-Only, past log days stay readable, goals are kept but off.
- Households: one member with the Paid Plan (a Trial or Complimentary Plan counts) covers sharing for the whole Household. Personal extras stay with the person who holds the plan.
- Limits are enforced on the server. Screens only explain them.

## Considered options
- Everything paid after the Trial: rejected. It breaks the Terms and locks people out of their data.
- Card up front: rejected. Fewer trials while the product is small.
- One payment covers every Household Member fully: rejected. A User can be in 5 Households of 6, about 25 other people.
- Deleting or hiding extras: rejected. It holds data hostage.
- Keeping the 5-Recipe limit for Free Users: rejected. It is the same as having no account.

## Consequences
- Every new feature must be placed in the Free or Paid Plan.
- View-Only is a new state every Pantry and Shopping List write must respect, on the web and in the App.
- A person with a second email address can get a second Trial (accepted).
