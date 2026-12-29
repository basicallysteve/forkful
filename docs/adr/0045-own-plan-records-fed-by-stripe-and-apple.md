# ADR 0045: Our own records decide who has the Paid Plan; Stripe and RevenueCat report purchases

## Status
Proposed (2026-12-29, #526). Respects ADR-0031, ADR-0032, ADR-0033, ADR-0039 and ADR-0040.

## Context
Apple lets an app unlock a plan bought elsewhere only if it is also sold in the app (guideline 3.1.3(b)), so both must exist before anyone is charged. Other third-party keys have been shared between dev and production.

## Decision
- One server module answers "does this User have the Paid Plan, why, and until when". True for a running Trial or Complimentary Plan, or a Subscription inside its paid period or Payment Grace Period. No route asks Stripe or RevenueCat.
- Tables: `plan_grants` (Trials, Complimentary Plans), `subscriptions` (source stripe or apple, external id, price, period end, grace end), `billing_events` (source and event id, unique), `trial_fingerprints`.
- Website: Stripe Checkout and Customer Portal with Managed Payments (Stripe is seller of record and handles sales tax). App: Apple in-app purchase through RevenueCat.
- Webhooks are the source of truth: verified, processed once per event id, safe out of order. The return page after checkout grants nothing.
- Providers get a random billing reference, never the numeric User id.
- No double purchase: neither place offers the plan to a User with a live Subscription; if two still occur, both are kept and the Admin is alerted.
- A Vercel flag `paid-plans` can be on for named accounts; off or unreadable means everyone has full access. Non-production refuses a live Stripe key.

## Considered options
- Our own Apple integration: rejected. RevenueCat is free up to $2,500/month tracked revenue, then 1%.
- RevenueCat as source of truth for both: rejected. Trials, Complimentary Plans and Household coverage are ours.
- Stripe Elements: rejected. More code, and Managed Payments doesn't support them.
- Stripe Tax with our own filings: rejected. 3.5% costs less than the time.
- Failing closed like ADR-0032: rejected. An unreadable flag would lock out paying people.

## Consequences
- Stripe can refund within 60 days in some cases, and without asking us if we don't reply within 48 hours, so someone must watch those messages.
- A late webhook delays access briefly, so the return page must say so.
- `docs/erd.md` and a new `docs/flows/billing.md` are required.
- RevenueCat becomes a processor named in the privacy policy.
