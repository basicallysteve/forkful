# Forkful Domain Glossary

## User
A registered person with an account. Identified internally by a numeric `id`. Has a `username` (unique, human-readable), an `email`, and optionally a `password` (null for OAuth-only users). May be an Invited User or a Waitlisted User (see Access Lock).

## Household
A named group of Users who share at most one Pantry and one Shopping List. A User may belong to none or several (up to 5), for example family and workmates. A Household has 1 to 6 Household Members, exactly one of whom is the Household Owner. It is created by a User, who becomes its Owner, and it ends when its last member leaves. Only shared stock and shopping belong to a Household; Food Log Entries, Meal Slots, Nutrition Goals, Recipes and preferences stay personal.
_Avoid_: family, group (reserved for future recipe-sharing audiences), team

## Household Owner
The one Household Member who can rename the Household, remove members, cancel any unused Join Link, turn off the Shared Pantry or Shared Shopping List, and hand ownership to another member. When the Owner leaves or is deleted, ownership passes to the longest-standing remaining member.
_Avoid_: admin (reserved for the app Admin)

## Household Member
A User who belongs to a Household. Every member can use and edit its Shared Pantry and Shared Shopping List equally, create Join Links, and leave at any time. Members see each other's Username and avatar, never email. A deactivated or Waitlisted User remains a member but cannot sign in.

## Join Link
A single-use link, valid for 7 days, that lets a signed-in Invited User join a Household after confirming. Any Household Member creates one and shares it however they like; Forkful sends no email. It never grants access to Forkful itself (see Access Lock). Used, expired or cancelled links do nothing.
_Avoid_: household invite (Invite means app access), invite code

## Credential User
A User who registered via username and password. Can log in with their credentials.

## OAuth User
A User who registered via an external identity provider (Google or Apple). Has no password. Identified by one or more linked OAuth Accounts.

## OAuth Account
A link between a User and an external identity provider. Stores the provider name (`google`, `apple`) and the provider's subject ID (`providerAccountId`). A User may have multiple OAuth Accounts (one per provider).

## Account Linking
When an OAuth sign-in arrives with an email matching an existing User, the OAuth Account is silently linked to that User and the sign-in succeeds. No error is shown to the user.

## Username
A unique, human-readable handle for a User. Derived automatically from the user's email at account creation (e.g. `jane.doe@gmail.com` → `janedoe`). Users may change it later in their profile. Must be 3–30 characters, alphanumeric (upper and lowercase) with hyphens and underscores allowed, no spaces. Never null.

## Account Deactivation
A reversible closure of a User's account. Sets `dateDeleted` on the user row; the user cannot log in while deactivated. All data (recipes, pantry items) is preserved. Reactivation requires an explicit confirmation step — valid credentials alone do not automatically restore access. If a User remains deactivated for 12 months without reactivating, their account is automatically promoted to Account Deletion by a background job. A website Subscription is cancelled; an Apple one must be cancelled by the User.
_Avoid_: suspension, soft delete (that term is reserved for content entities)

## Deactivation Expiry Warning
A transactional email sent to a deactivated User approximately 30 days before their account is eligible for automatic Account Deletion (i.e. at ~11 months of deactivation). Sent regardless of Marketing Email Opt-in status. The email states the scheduled deletion date and provides a link to reactivate.
_Avoid_: deletion warning, expiry notice

## Account Deletion
A permanent, irreversible closure of a User's account. Hard-deletes the user row, all private recipes, private Pantries and private Shopping Lists with their items (Shared Pantries and Shared Shopping Lists stay with their Household, and the User's Added By is cleared), OAuth accounts, password reset tokens, and login attempts. Public recipes are anonymised (author set to null) rather than deleted. No grace period. Preceded by a confirmation modal and Account Closure Feedback collection. A Subscription bought on the website is cancelled. One bought through Apple can only be cancelled by the User, who is told how first. A scrambled code of the User's email is kept, only to prevent a second Trial.
_Avoid_: deactivation, account removal

## Account Closure Feedback
Structured feedback collected in-app immediately before a User completes Account Deactivation or Account Deletion. Consists of one or more predefined reasons (e.g. "Not using it enough", "Missing features", "Privacy concerns", "Switching to another app") plus an optional free-text comment. Stored in the `account_feedback` table. Always optional for the user to provide. The UI is a PrimeReact `Dialog` modal.
_Convention_: all modal dialogs in the app use the PrimeReact `Dialog` component. Custom `modal-overlay` / `modal` DOM structures are not used.

## Goodbye Email
A transactional email sent to a User upon Account Deactivation or Account Deletion. Always sent regardless of the User's Marketing Email Opt-in status. Distinct from marketing or digest emails.

## Resend Sandbox
How email and Resend contacts behave outside production (#600). Only production (`VERCEL_ENV` exactly `production`) uses the live `RESEND_API_KEY`. Everywhere else, emails use `RESEND_SANDBOX_API_KEY`, and contact calls use it only when `RESEND_BASE_URL` also points at the twin (contacts are team-wide); otherwise they are logged and skipped. In dev, `RESEND_BASE_URL` points the SDK at the FetchSandbox Resend twin (`https://resend.fetchsandbox.com/`), so nothing reaches the real Resend account. In production, a `RESEND_BASE_URL` other than `https://api.resend.com` makes Forkful refuse every Resend call and report it to Sentry. The choice lives in `src/lib/resendClient.ts`. Twin keys are minted per sandbox: locally `bun sandbox:resend` provisions one with `FETCHSANDBOX_API_KEY` and writes the three variables into `.env.local` (`--teardown` removes it), and the `test-integration` CI job provisions and deletes its own.
_Avoid_: test mode, dev emails

## Marketing Email Opt-in
A boolean preference on a User indicating whether they consent to receive marketing and news emails. Defaults to false (opt-out). Must be explicitly enabled by the user. Surfaced at four points: the sign-up form (Credential Users), the Welcome Page (OAuth Users), and the profile page (all Users). Also offered as the opt-in on the Waitlist form, where it applies to the Waitlist Entry. Does not gate transactional emails (e.g. Goodbye Email, password reset).
_Avoid_: email subscription, newsletter opt-in

## Recipe Suggestion Email Frequency
A preference on a User controlling how often they receive recipe suggestion digest emails. Values: `never` | `weekly` | `monthly`. Defaults to `weekly`. Sent by the `processRecipeSuggestions` cron job. Suggestions are scored and ranked using three signals: (1) Cuisine Type match against the user's Cuisine Preferences, (2) pantry overlap — recipes that use foods the user currently has in any Pantry the User can access are boosted, with soonest-expiring pantry foods ranked highest, (3) hard dietary restriction filter — recipes are excluded unless their Dietary Tags cover all of the user's Dietary Restrictions.

## Pantry Expiration Email Frequency
A preference on a User controlling how often they receive pantry expiration reminder emails for items in any Pantry the User can access. Values: `never` | `daily` | `weekly`. Defaults to `weekly`. Sent by the `processPantryReminders` cron job. Daily users receive an email for items expiring within 1 day; weekly users receive an email for items expiring within 7 days, sent every Monday. Sent only to Users with the Paid Plan; the preference is kept otherwise.

## First-Time OAuth User
An OAuth User whose `onboardingCompletedAt` is null. Shown the Welcome Page once after their first sign-in. After completing or skipping onboarding, `onboardingCompletedAt` is set and the Welcome Page is never shown again.

## Welcome Page
A one-time setup page shown to First-Time OAuth Users after their first sign-in. Lets the user set Cuisine Preferences and Dietary Restrictions. Can be skipped. Submitting or skipping sets `onboardingCompletedAt`.

## Cuisine Preferences
A list of cuisine types a User is interested in (e.g. Italian, Mexican). Optional. Set during onboarding or on the profile page. Used to surface matching public recipes in the For You section.

## Dietary Restrictions
A list of dietary constraints a User has (e.g. vegan, gluten-free). Optional. Set during onboarding or on the profile page. Applied as a hard filter on the recipes list by default; the user may toggle this filter off for a browsing session.

## Session
An authenticated context identifying the current User. In a browser it is held in a cookie; in the App it is carried by an Access Token. Either way, the Access Lock is checked on every request.

## Anonymous Visitor
A person browsing Forkful without a Session — not logged in. Can view public Recipes, subject to the Recipe View Limit. Contrast with User.
_Avoid_: guest, anonymous user

## Waitlist
The list of people who have asked for access to Forkful while it is invite-only. Contains Waitlist Entries and is managed by the admin.

## Waitlist Entry
A person's request for access: an email address, an optional name, the date they joined, and whether they opted in to Waitlist Updates. Creating one never creates a User. Joining again with the same email changes nothing, and the response never reveals whether the email was already on the Waitlist or belongs to a User. Removing an entry (by its owner via a removal link, or by the admin) deletes it. On the removal link's confirm page, an invited User (leaving will not deactivate them) who currently has Marketing Email Opt-in on sees a checkbox, checked by default, "Also stop marketing emails from EatForkful"; leaving with it checked turns off only that User's opt-in (case-insensitive email match). Unchecked, or no account, changes nothing on a User. Admin removal also turns off the marketing opt-in of the User with that email (case-insensitive), so the Resend sync does not re-add them, and changes nothing else on the User.
_Avoid_: signup, lead, pending user

## Invite
Permission for one email address to use the parts of Forkful that need an account. Created by the admin, either from a Waitlist Entry or by entering an email directly. Never expires; the admin may revoke it. Sending an Invite emails the person an Invite Email.
_Avoid_: approval, allowlist entry, invite code

## Invite Email
A transactional email sent when the admin creates an Invite. Links to account creation or Google/Apple sign-in for the invited email. Sent regardless of Marketing Email Opt-in.

## Invited User
A User whose email has an Invite, or the admin. The only kind of User who can hold a Session.

## Free Plan
What every User has without paying: their own Recipes, browsing and saving public Recipes, one Main Pantry, one Main Shopping List and Recipe Suggestion Emails. Nothing a User made is deleted when they move to the Free Plan.
_Avoid_: basic tier, free trial (that is a Trial)

## Paid Plan
Everything in the Free Plan plus the Daily Log, pantry expiration emails, sharing with a Household, more than one Pantry and Shopping List, URL Recipe Import, Nutrition Goals and Goal Fit. There is one Paid Plan, bought monthly or yearly. A User holds it through a Trial, a Subscription or a Complimentary Plan.
_Avoid_: premium, pro, upgrade (as a noun)

## Trial
Thirty days of the Paid Plan that starts by itself, with no payment details. For Users who exist at launch it starts on launch day; for later Users, when their account is created. One per email address, even after Account Deletion. When it ends without a Subscription, the User moves to the Free Plan.
_Avoid_: free plan, demo

## Subscription
A recurring purchase of the Paid Plan, made on the website or in the App. It gives the Paid Plan everywhere, whichever place it was bought, and is cancelled where it was bought. After cancelling, the User keeps the Paid Plan until the paid period ends.
_Avoid_: membership (reserved for Household Member), email subscription

## Founding Price
A lower Subscription price ($2.99 a month or $24.99 a year; regular $4.99 or $39.99) for people who had an account or a Waitlist Entry on launch day. It can be claimed until 30 days after their Trial ends, and is kept for as long as the Subscription continues.
_Avoid_: discount, coupon, early-bird

## Complimentary Plan
The Paid Plan given free by the Admin, until a date or with no end.
_Avoid_: comp (in user-facing text), gift

## Payment Grace Period
The 16 days after a failed renewal payment during which the User keeps the Paid Plan while payment is retried. If it isn't fixed, the User moves to the Free Plan. It also covers a Subscription set to renew when no renewal event has arrived.

## Main Pantry, Main Shopping List
The one private Pantry and one private Shopping List that a User on the Free Plan can use fully. The User picks them when moving to the Free Plan; until then, their last-used ones apply. The choice holds until they get the Paid Plan again or delete the one chosen.
_Avoid_: default pantry (that is the last-used Pantry)

## View-Only
The state of a Pantry or Shopping List that a User can see and use up, but not add to. Applies to a Free Plan User's private Pantries and Shopping Lists other than their Main ones, and to a Shared Pantry or Shared Shopping List whose Household is not a Covered Household. Amounts can be lowered and items used up, checked off or removed; nothing can be added or increased.
_Avoid_: locked, frozen (a Pantry Item can be frozen food), archived

## Covered Household
A Household with at least one member who holds the Paid Plan. Every member can fully use its Shared Pantry and Shared Shopping List. It gives the other members nothing else from the Paid Plan.
_Avoid_: family plan

## Upgrade Prompt
The message shown when a User on the Free Plan reaches a Paid Plan feature. It says what the feature does and how to get the Paid Plan. Distinct from the Signup Wall, which is for Anonymous Visitors.
_Avoid_: paywall

## Waitlisted User
A User whose email has no Invite. Their data is preserved, but they cannot sign in or use any account feature, and a Session they already hold stops working on its next request. Distinct from Account Deactivation: a Waitlisted User did not close their account and is never moved toward Account Deletion. Becomes an Invited User when the admin creates an Invite for their email.
_Avoid_: locked user, deactivated user, pending user

## Access Lock
The rule that only Invited Users may use the parts of Forkful that need an account. Public pages (marketing pages, blog, legal pages, public Recipes) are outside the Access Lock and stay open to everyone. It applies equally to the App. At launch (not true yet): lifted on launch day, when sign-up opens to everyone. Separate from the Paid Plan: it decides who may sign in, not what they may use.

## Marketing Site
The public face of EatForkful at eatforkful.com: marketing pages, the blog, legal pages, the Waitlist sign-up and public Recipes (with the Signup Wall). Open to everyone and outside the Access Lock. Contrast with App.
_Avoid_: landing site, web app, website (ambiguous once the App also runs on the web)

## App
Where Invited Users use the account features of EatForkful (Daily Log, Pantry, Profile, and later Recipes and Shopping List), on iPhone, Android, and the web at app.eatforkful.com. One App for every User; admin tools are not part of it. At launch (not true yet), this changes to: "Where Users use the account features of EatForkful (Daily Log, Pantry, Recipes, Shopping List and Profile)", replacing "Invited Users" with "Users" and "later Recipes and Shopping List" with the listed screens.
_Avoid_: mobile app (it also runs on the web), Expo app (in user-facing text), dashboard

## Access Token
A credential the App holds to carry a Session without a browser cookie. Valid for up to 30 days, checked against the Access Lock on every use, and ended by signing out or by Account Deactivation.
_Avoid_: API key, bearer, app password

## Ported Screen
A screen whose feature now lives in the App. Its Marketing Site counterpart receives only bug fixes, and once the App's web version reaches parity its old address forwards to the App.
_Avoid_: migrated page, new version

## App Beta
The pre-release App distributed to Invited Users through TestFlight before public store release. Has no sign-up or account closure of its own; those happen on the web.
_Avoid_: test build, preview

## Waitlist Notice
A one-time transactional email telling Waitlisted Users that Forkful is invite-only for now, that they are on the Waitlist, and that their data is kept. Each Waitlisted User receives it at most once.

## Waitlist Update
A "what's coming" email written by the admin and sent by hand to people who opted in: Waitlist Entries that opted in, plus Users with Marketing Email Opt-in. Always carries an unsubscribe link and a link to leave the Waitlist. Unsubscribing in Resend turns off the opt-in of the matching Waitlist Entry and User (webhook, #384); re-subscribing in Resend does not turn it back on.

## Unlimited Recipe Access
An entitlement to view Recipes without being subject to the Recipe View Limit. Held by every User with a Session, on the Free Plan or the Paid Plan, and denied to every Anonymous Visitor. It is not a Paid Plan feature.
_Avoid_: premium access, unlimited views

## Recipe View Limit
The maximum number of distinct public Recipes an Anonymous Visitor may fully view within a rolling 30-day window before the Signup Wall appears. Currently 5. Re-viewing an already-seen Recipe does not consume the allowance again. Holders of Unlimited Recipe Access are exempt.
_Avoid_: view quota, metering, paywall count

## Signup Wall
The gated state of a Recipe detail page shown to an Anonymous Visitor who has reached the Recipe View Limit. The Recipe's summary (name, Description, times, Cuisine Type, Dietary Tags, ingredient count, Review Aggregate) remains visible, but its Ingredient list and Recipe Steps are withheld and replaced by a prompt to join the Waitlist. Known web crawlers are exempt (see Crawler Exemption).
_Avoid_: paywall, registration wall, content gate

## Crawler Exemption
A carve-out whereby requests from recognised search-engine crawlers bypass the Recipe View Limit and always receive the full Recipe, so public Recipes remain indexable despite the Signup Wall.
_Avoid_: bot allowlist, SEO bypass

## Recipe View Count
A running tally of how many times a public Recipe's detail page has been viewed, stored as a single denormalised integer on the Recipe and surfaced as a popularity signal. Counts both Anonymous Visitor and User views — including views that land on the Signup Wall — but excludes views by the Recipe's own author. Distinct from the Recipe View Limit: Recipe View Count measures a *Recipe's* popularity (per-recipe), whereas the Recipe View Limit meters an *Anonymous Visitor's* own consumption (per-visitor).
_Avoid_: view metering, hit count, impressions

## Password Reset Token
A cryptographically random, single-use token issued to a Credential User who has forgotten their password. Stored as a hash in the DB (never the raw value), valid for 1 hour, and marked used on redemption rather than deleted. Sent to the user's email as a link to the Reset Password Page.
_Avoid_: reset link, reset code

## Password Reset Required
A flag on a User (`users.password_reset_required`) that limits every session to the reset screen until a new password is saved. Set at sign-in when the password is known to be unsafe, or by an admin; nothing sets it on a schedule (the 90-day rotation is gone). Enforced on every request: pages redirect to the Reset Password Page and the API answers 403 `password_reset_required`, for cookie sessions and Access Tokens alike. A successful reset clears it and signs out the User's other sessions. Never shown to the user as a breach.
_Avoid_: forced password reset, password expiry, password age

## Reset Password Page
A single page (`/reset-password`) that handles two modes: (1) token mode — an unauthenticated user arriving via a Password Reset Token link; (2) forced mode — a signed-in User with Password Reset Required set. The form is the same in both modes; the copy and the backend call differ (forced mode reads "Time to reset your password").
_Avoid_: forgot password page, change password page

## Recipe Short ID
An opaque, 8-character nanoid assigned to a Recipe at creation time and never changed. Used as the stable lookup key in URLs (`/recipes/[shortId]/[slug]`) and API routes (`/api/recipes/[shortId]`). Not derived from the recipe name. Collision probability is negligible at any realistic recipe count.
_Avoid_: recipe ID (that term refers to the numeric primary key), slug

## Recipe
A user-created cooking instruction set. Has a name, a Description, a Meal type, an optional Cuisine Type, optional Dietary Tags, optional prep/cook/total times, an optional Serves count, an ordered list of Recipe Steps, and an Ingredient list. Can be private (draft) or public+published (visible to all).

## Serves
The number of portions a Recipe yields. Optional and nullable. When set, enables Per-Serving Nutrition display. Minimum value of 1.

## Recipe Nutrition Panel
A panel shown at the bottom of the Ingredients tab summarising the five core macros (calories, protein, carbs, fat, fiber) summed across all ingredients. When Serves is set, defaults to showing Per-Serving Nutrition with a toggle to switch to total. When Serves is not set, shows totals only.

## Per-Serving Nutrition
The total macro values for a Recipe divided by Serves. Shown by default in the Recipe Nutrition Panel when Serves is set. The user may toggle to view totals instead; this preference is not persisted.

## Description
A rich-text (HTML) summary field on a Recipe. Used for preview cards and SEO. Distinct from Recipe Steps — it is not procedural instruction. When rendering in email templates, HTML tags must be stripped to plain text.

## Recipe Steps
An ordered list of discrete instructions belonging to a Recipe. Each step has an optional title, a rich-text body (HTML), and optionally one or more images stored on Vercel Blob. Steps are reordered via up/down controls in the editor.

## Cuisine Type
A single cuisine classification on a Recipe (e.g. "Italian", "Mexican"). Optional. Set manually by the recipe author from a fixed list (`cuisineOptions`). Used to match against a User's Cuisine Preferences in the For You section.

## Dietary Tags
A set of dietary classifications on a Recipe (e.g. `["vegan", "gluten-free"]`). Optional. Set manually by the recipe author from a fixed list (`dietaryOptions`). Used to enforce the Dietary Restriction filter on the recipes list.

## For You Section
A section at the top of the recipes list page, visible to logged-in Users who have at least one Cuisine Preference set **or** a Nutrition Goal set. Shows up to 5 public, published Recipes ranked by two **co-equal** signals — Cuisine Type match against Cuisine Preferences, and Goal Fit (see below) — with the Dietary Restriction filter always applied as a hard filter on top. A candidate qualifies by matching cuisine **or** fitting the goal, so a goals-only User (no cuisine preferences) still gets goal-driven recommendations and a cuisine-only User is unaffected. Cuisine and Goal Fit start as roughly equal contributors, tuned later. Acts as both a discovery feature for other authors' recipes and a nudge toward the User's daily targets.
_Note_: originally cuisine-only; Goal Fit was added as a co-equal driver when Food Log Entry / Nutrition Goal shipped.

## Goal Fit
A live, **remaining-aware** ranking signal that favors Recipes helping a User hit the day's Nutrition Goal, used by the For You Section only (the Recipe Suggestion Emails are deliberately left on their existing signals — "remaining today" is a live concept that does not translate to a point-in-time digest). Computed against **remaining budget** = Nutrition Goal − the day's logged intake (summed from today's Food Log Entries), so it changes through the day. Scoring is **gap-fill with a calorie ceiling**: a Recipe's Per-Serving Nutrition is rewarded for closing the macros the User is short on — **protein weighted highest** (treated as a floor to reach) — and **penalized when per-serving calories exceed remaining calories** (calories treated as a ceiling, not a gap to fill). Deliberately explainable in one sentence so the section can label *why* a Recipe was surfaced (e.g. "High protein · fits your remaining calories"). Only Recipes that are Nutrition Complete **and** have Serves set are eligible (both required for trustworthy Per-Serving Nutrition); ineligible Recipes get no Goal Fit boost but may still appear via cuisine match. When remaining calories are already ≤ 0 (the User has hit their calorie cap), Goal Fit stops boosting and, if anything, favors the lowest-calorie options — it never cheerleads eating more once capped. Inert when the User has no Nutrition Goal, leaving the For You Section cuisine-driven as before. Part of the Paid Plan; without it, the For You Section uses Cuisine Preferences only.
_Avoid_: macro match, goal score, nutrition match, diet fit

## Dietary Restriction Filter
A default hard filter applied to the recipes list for logged-in Users with Dietary Restrictions set. Hides recipes whose Dietary Tags do not cover all of the user's restrictions (recipes with no Dietary Tags are always shown). The user can toggle this filter off for the current browsing session; the toggle does not persist.

## Food
A generic, canonical nutritional item (e.g. "Chicken Breast"). Has a name, macro values (calories, protein, carbs, fat, fiber), a Serving Size, a Serving Unit, an optional Density, and a Measurements list. Can be created manually or imported from USDA FoodData Central (Foundation Foods or SR Legacy). Used exclusively as the basis for Recipe Ingredients. Not brand-specific and has no barcode. Distinct from a Product. Every Food is exactly one of a Parent Food, a Child Food or a Standalone Food (see those entries). _Exception_: a small number of legacy rows imported from Open Food Facts (before the Food/Product split) remain in the foods table with `source = 'open_food_facts'` and are grandfathered as Foods (see ADR-0008).
_Avoid_: generic food, base food, group food. "Parent food" means only a Parent Food, never a Product's link (that is its Linked Food).

## Product
A specific branded, purchasable food item (e.g. "Tyson Boneless Skinless Chicken Breast"). Has a barcode, an optional Density, and a Measurements list. Sourced from Open Food Facts or USDA Branded Foods, or created manually. Optionally linked to a Linked Food (a Child or Standalone Food, never a Parent Food) — the link is not required at the schema level, but the Barcode Creation Modal requires it so the product participates in Meal Preparation Deduction matching. A Product is never used directly as a Recipe Ingredient; only its Linked Food (if any) participates in recipes.
_Avoid_: branded food, food product

## Product Group
Products that share a name, shown once in search with a variant count; the variant a User has stocked or logged represents the group (#574).

## Barcode Creation Modal
A modal dialog shown when a barcode scan returns no matching Product. Lets the user create a new Product inline without leaving the pantry item form. The scanned barcode is pre-attached to the new product silently. Contains a single form with: product name, a Food link field (required — labelled "What type of food is this?", gates saving), a "Scan nutrition label" button that invokes Tesseract.js OCR to populate all nutrition fields (calories, protein, carbs, fat, fiber, saturatedFat, sugar, sodium, servingSize, servingUnit) from a photo of the nutrition facts label, and editable nutrition fields the user reviews and corrects before saving. On save, the new product is auto-selected in the ProductSearch and the pantry item form continues normally. The OCR step is optional — the user may enter nutrition fields manually.
_Avoid_: product creation dialog, new product form

## Density
An optional property on a Food or Product expressing how many grams one millilitre of the item weighs (g/ml). When set, enables cross-category unit conversion between mass and volume Measurements. For USDA-imported Foods and Products, auto-derived at import time from USDA Portion Data: if any portion entry has a volume unit and a gram weight (e.g. "1 cup = 128g"), density is calculated from that pair. If no volume portion exists, density is left null. Users may always override the auto-derived value in the editor. Stored as a nullable numeric column on both the `foods` and `products` tables.
_Avoid_: specific gravity, weight per volume

## Serving Unit
The unit in which a Food's nutrition data is anchored. Defines what the Serving Size number means (e.g. `servingSize: 56, servingUnit: 'g'` means the nutrition values are per 56 g). Belongs to exactly one unit category: mass, volume, or custom. When a Serving Definition includes a weight, the anchor becomes mass; failing that, volume. A custom anchor reaches grams or millilitres only through its own calibration. Changing the Serving Unit within a category recalculates Serving Size to preserve calorie density. Cross-category changes are made only through a Serving Definition edit.

## Serving Size
The quantity of a Food (in its Serving Unit) that the nutrition values correspond to. Required. Always a positive number.

## Measurement
A unit in which a Food can be expressed when added to a Recipe ingredient or tracked in the Pantry. Each Food has an explicit, author-curated list of Measurements stored in the DB. When a Food has a Density set, the full Measurement list presented to the user is expanded at runtime to include Standard Units from the opposite category (mass units for a volume Food, volume units for a mass Food); these cross-category units are derived, not stored. A Measurement is either a Standard Unit or a Calibrated Custom Unit. The Serving Unit is always included in a Food's Measurements. For Foods and Products imported from USDA, Measurements are auto-populated at import time from USDA Portion Data; manually created Foods receive no auto-populated Measurements beyond the Serving Unit. A Measurement carries at most one calibration: a weight per unit or a volume per unit.

## Serving Definition
The set of equal quantities of a Food or Product that all carry the same nutrition: at most one Serving Weight (e.g. 56 g), at most one Serving Volume (e.g. 240 ml), and any number of Serving Amounts in Custom Units (e.g. 2 slices, ½ stick). At least one is required. It is not stored separately: it is a view over the Serving Size and Serving Unit, the Density and the Measurements. A Serving Weight makes mass the anchor; failing that, a Serving Volume makes volume the anchor; otherwise the Custom Unit is the anchor. Weight together with volume defines Density, and each Serving Amount defines its unit's calibration. Editing a Serving Definition keeps the nutrition fixed and changes the equivalents, so Ingredients and Pantry Items recalculate while Food Log Entries keep their frozen macros. Serving Definitions are shared app-wide, not per User.
_Avoid_: custom serving, portion, serving option
_Distinct from_: **Serves** and **Per-Serving Nutrition** (a Recipe's portions), the "serving" unit of a Prepared Meal, and the `serving` Custom Unit.

## AI Completion
A single-turn text-generation call to an LLM: one system prompt (static instructions) plus one user message (dynamic input) in, one string out. All AI Completions go through `complete()` in `src/lib/ai.ts`; no feature imports an LLM SDK directly. The caller selects a named model configuration from `Models` in that module — provider and model name are co-located there, not scattered across features. User-supplied data embedded in the user message must be wrapped in XML tags to defend against prompt injection. Output validation is the caller's responsibility.
_Avoid_: LLM call, Claude call, model call, inference

## USDA Name Normalization
The process of converting a raw USDA food description into a human-readable Food name. Applied at import time for Foundation/SR Legacy Foods (`source = 'usda'`) only — not for Branded Products. The normalized form is the simple style of Steve's foods sheet (e.g. "Ground Beef 80/20"). New imports arrive as Standalone Foods. Performed via a Claude LLM call. If the LLM call fails, the raw USDA description is used as the food name and the failure is logged. The original USDA description is not stored after normalization; `externalId` preserves the link to the source record. A one-time migration script normalizes all existing `source = 'usda'` rows; new imports are normalized inline in `importUSDAFood`.
_Avoid_: name cleaning, name formatting, name sanitization

## USDA Portion Data
Portion descriptions attached to a USDA food record (e.g. "1 slice = 28g", "1 loaf = 567g"), available via the USDA full food detail endpoint (`/fdc/v1/food/{fdcId}`). Fetched during USDA import for both Foundation/SR Legacy Foods and Branded Products, and converted directly into Calibrated Custom Unit Measurements. If no portion data exists for a record, no extra Measurements are added. Not fetched for manually created Foods or Open Food Facts imports.
_Avoid_: serving suggestions, portion sizes

## Standard Unit
A mass unit (g, kg, oz, lb, mg) or volume unit (ml, l, cup, Tbs, tsp, fl-oz). Standard Units within the same category are mutually convertible using fixed conversion factors. When a Food has a Density, Standard Units from the opposite category are also available as Measurements.

## Custom Unit
A Measurement that is not a Standard Unit (e.g. slice, piece, loaf, can). Custom Units are food-specific and not mutually convertible. A Custom Unit becomes a Calibrated Custom Unit when a weight or volume per unit is defined for that Food.

## Calibrated Custom Unit
A Custom Unit on a Food that has a defined weight per unit (e.g. "1 slice = 28 g") or, when the Food has no weight, a volume per unit (e.g. "1 scoop = 30 ml"). It holds one calibration, never both; the weight one is used first. It enables automatic calorie calculation and pantry conversion wherever that unit is used. A weight calibration is valid on any Food whose Serving Unit is mass, or whose Serving Unit is volume and which has a Density set (the weight is bridged to the volume Serving Unit via Density); a volume calibration is valid on any Food whose Serving Unit is volume.

## Uncalibrated Custom Unit
A Custom Unit on a Food that has no weight or volume per unit defined. Calorie calculation returns zero when this unit is used in an ingredient. Flagged with a warning in the Food editor.

## Each Count Unit
A single, app-wide count unit — the literal value `each` — meaning "one item / one package". Serves as the universal default purchase unit for a Food that has no Custom Unit of its own, so shopping lines read as natural counts ("6 each", "1 each") instead of the nutrition anchor ("100 g"). It is **synthetic**: never stored in any Food's Measurements and never persisted on a Food, so it sits outside the usual rule that a unit must be one of the Food's Measurements — the shopping unit picker offers it *in addition to* a Food's Measurements. It is an Uncalibrated Custom Unit (no weight or volume per unit), so stock recorded in `each` does not auto-convert during Meal Preparation Deduction and falls to the manual-entry path until a User assigns a calibrated unit. Invariant in the plural — always "each", never "eaches".
_Avoid_: item, count, bare unit, piece (a `piece` is a distinct, food-specific Custom Unit)

## Ingredient
A Food used in a Recipe, expressed as a quantity in a chosen Measurement. Calories are computed at load time from the Food's current nutrition data and the ingredient's quantity and unit. If the chosen unit is an Uncalibrated Custom Unit, the computed calories are zero. An Ingredient may use a Parent Food; its calories then come from the Parent Food's Default Child and are shown as estimated, and are zero (not Nutrition Complete) when there is no Default Child.

## Nutrition Complete
A Recipe in which every Ingredient's calories can be fully calculated — i.e. no ingredient uses an Uncalibrated Custom Unit or a Parent Food with no Default Child. Stored as a boolean on the Recipe and recomputed whenever the Recipe's ingredients are saved. Nutrition Complete status is used as a binary ranking signal: in public recipe discovery, Nutrition Complete recipes always rank above incomplete ones, regardless of the active sort order.

## Pantry
A named collection of Pantry Items. A User owns one or more private Pantries (up to 10, always at least one), and each Household has at most one Shared Pantry. Every feature that reads stock (Take from Pantry, Meal Preparation Deduction, Pantry-Gap Fill, projected nutrition, pantry emails) reads every Pantry the User can access, labelled by name. Every new Pantry Item is created in one chosen Pantry; when none is chosen it goes to the User's last-used Pantry. Deleting a Pantry first moves its items to another Pantry or deletes them. On the Free Plan only the Main Pantry can be added to; the others are View-Only.

## Shared Pantry
The one Pantry a Household shares, turned on with "Share with household" by any member while the Household has none. While shared it belongs to the Household, not to the member who shared it, so it stays when they leave. When the Owner turns sharing off, it returns as a private Pantry to the member who shared it, or to the Owner if that member has left. When the last member leaves, it becomes their private Pantry. It is View-Only while the Household is not a Covered Household.

## Shared Shopping List
The same as Shared Pantry, for a Shopping List. It is View-Only while the Household is not a Covered Household.

## Added By
The User who created a Pantry Item or Shopping List Item, shown in its details. Recorded for every item; cleared if that User's account is deleted.

## Stale Edit
A direct change to a Pantry Item (amount, Fill Level, expiration, frozen) made against an older version than the one stored, because another member changed it in between. It is refused and the screen shows the latest item ("<username> just updated this"). Uses that subtract stock (Take from Pantry, Meal Preparation Deduction) are never stale; they subtract from whatever is stored.
_Avoid_: conflict, race

## Pantry Item
A unit of physical stock in one Pantry. Has an original size and a current size, each expressed as a quantity in a chosen Measurement. A Pantry Item has a `sourceType` discriminator that determines what it references: `'food'` (a generic Food, e.g. "Banana"), `'product'` (a branded Product, e.g. "Tyson Boneless Chicken Breast"), or `'recipe'` (a Prepared Meal). Exactly one of `foodId`, `productId`, or `recipeId` is set. `foodId` never references a Parent Food. For `'food'` and `'product'` items, units are constrained to the Measurements of the referenced Food or Product. For `'recipe'` items, the unit is always servings — see Prepared Meal. Tracked by Exact Tracking or by a Fill Level. A Pantry Item that is used up (its current size reaches 0, or Empty is chosen) is removed with Undo (#555): the server soft-deletes it in the same transaction as the write that emptied it (editing the size to 0, taking the rest from the Log dialog, or a Meal Preparation Deduction), and the API response lists the removed items as `clearedPantryItems` (`{id, name}`) so the screen can show "<name> used up, removed from pantry. Undo". Undo restores the item at size 0. A partial decrease never removes an item, Food Log Entries keep their `pantryItemId` (ADR-0025), and items already at 0 before this rule are left as they are. A Pantry Item created by Shopping Trip Completion starts at Fill Level Full.

## Fill Level
How full a Pantry Item is, when the User tracks it by eye rather than by amount: **Full** (unused), **Partially used**, **Almost empty** or **Empty**. It is chosen per Pantry Item and applies to Food and Product items, never to a Prepared Meal. Choosing Empty uses the item up (see Pantry Item), so a Pantry Item is never stored at Empty. A use of a Full item drops it to Partially used. A use of a Partially used or Almost empty item suggests a new level, which the User confirms in a Level Check. Switching an untouched Exact item to Fill Level starts it at Full.
_Avoid_: relative amount, partial, remaining level

## Exact Tracking
Tracking a Pantry Item by its current size, as an amount in a Measurement (e.g. "7 each", "250 g"). This is the default for a manually added item. The alternative is a Fill Level, and the User can switch either way without losing what was entered.
_Avoid_: absolute amount, absolute mode

## Fill Level Estimate
The current size the app assumes for a Pantry Item tracked by Fill Level: a fixed share of its original size for the chosen level (Full 100%, Partially used 50%, Almost empty 15%), reduced by later uses. Features that need an amount (Take from Pantry, Meal Preparation Deduction, Pantry-Gap Fill, projected nutrition) work on it. It is never shown to the User as a number; screens show the Fill Level.
_Avoid_: guessed amount, approximate size

## Level Check
The "Check what's left" prompt, shown once after a save that used Fill Level items (Meal Preparation Deduction, Take from Pantry). It lists each used item with its new level. Full items that dropped are shown; Partially used and Almost empty items show a suggested level that the User may change. Skipping keeps the suggestions.
_Avoid_: level prompt, verify dialog

## Gap-Fill Check
The prompt in Pantry-Gap Fill that lists a recipe's ingredients whose matching stock is Partially used or Almost empty. Each shows the recipe amount still needed after Exact and Full stock, which is the full recipe amount when there is none. Each is ticked by default, with Select all / Unselect all, and only ticked ones are added. Skip adds only the clearly missing ingredients; closing the prompt adds nothing.
_Avoid_: almost-empty prompt, confirm missing

## Prepared Meal
A Pantry Item with `sourceType: 'recipe'` representing a cooked recipe stored in the pantry. Tracked in servings (the unit is always "serving"). Created from the recipe detail page or the pantry page when a user logs that they have prepared a recipe. Creating a Prepared Meal triggers Meal Preparation Deduction — the recipe's ingredients are deducted from matching pantry items. The serving count defaults to the recipe's Serves value but may be overridden by the user; if Serves is null, the user must supply a count. Expiration date is optional and defaults to today + 4 days. The recipe name is snapshotted at creation time so the Prepared Meal remains visible even if the source recipe is later soft-deleted (orphan behaviour). If the source recipe is soft-deleted, the Prepared Meal is retained with its snapshotted name and no live link back to the recipe. A Prepared Meal is logged from the Log dialog in servings only (#133): one serving is the Recipe's total nutrition divided by the servings the User said they made (the Pantry Item's original size), not by Serves, so a soft-deleted Recipe gives the same numbers; the servings are deducted (floored at 0) and the raw ingredients are never touched again. A Recipe that is not Nutrition Complete logs its partial total as Nutrition Status Incomplete. In a Shared Pantry, members who cannot open the source Recipe see its snapshotted name without a link; logging it still uses the Recipe's nutrition.
_Avoid_: cooked meal, meal prep, recipe pantry item

## Meal Preparation Deduction
An optional step when creating a Prepared Meal that reduces raw Pantry Item quantities to reflect the ingredients used. The user opts in via a checkbox on the Prepare Meal flow (default: on); if they opt out, no deductions occur and the Prepared Meal is created immediately. When opted in, each recipe ingredient is matched to Pantry Items by Hierarchy Match: an item matches if its Food (or its Product's Linked Food) is the ingredient's Food or, when the ingredient's Food is a Parent Food, one of its Child Foods. Product Pantry Items with no `parentFoodId` are not automatically matched but may be linked inline during the deduction flow (see Deduction-Time Product Link). When multiple pantry items match the same ingredient, the user selects which to deduct from via a picker that surfaces the soonest-expiring item prominently. If a pantry item's unit cannot be automatically converted to the ingredient's unit (e.g. an Uncalibrated Custom Unit), the recipe's required quantity and the pantry item's unit are shown side-by-side and the user enters the deduction amount manually. If the pantry does not have enough stock to cover an ingredient, the user is warned and may proceed anyway; available stock is deducted and the shortfall is not tracked. If no pantry items match any ingredient, the user is warned and may proceed (creating the Prepared Meal with no deductions) or cancel. A Fill Level item is deducted from its Fill Level Estimate and then changes level (see Fill Level), ending in a Level Check. A Fill Level item whose unit can't be converted skips the manual amount and is only re-levelled in the Level Check.
_Avoid_: ingredient consumption, pantry deduction, stock reduction

## Deduction-Time Product Link
An inline action available within the Meal Preparation Deduction flow that permanently sets a Product's `parentFoodId` (its Linked Food), linking it to a Food for all future deduction matching. Triggered per ingredient: each ingredient row exposes a collapsible product picker (see Ingredient Substitution) where unlinked products show a "Link & use" action. Selecting it immediately saves the link via the product API and auto-selects the now-confirmed product as the active deduction choice for that ingredient. No separate confirmation step is shown — the selection itself is the confirmation.
_Avoid_: product linking, food linking, manual match

## Ingredient Substitution
A one-time, per-preparation use of a Product Pantry Item as a stand-in for an ingredient, without establishing any permanent relationship between the Product and the ingredient's Food. Available within the Meal Preparation Deduction flow. Each ingredient row exposes a collapsible product picker showing two groups of Product Pantry Items: unlinked products (those with no Linked Food) and products linked to a different Food. Unlinked products show both "Link & use" (see Deduction-Time Product Link) and "Use once" actions; products linked to a different Food show only "Use once". Selecting "Use once" adds the product as a visually distinct "Substituting with" row beneath the ingredient's normal match options, separate from the radio-button match list. The deduction amount is always entered manually — no auto-calculation is attempted, as the system makes no assumption about substitution ratios. A remove action clears the substitution and returns the ingredient to its prior state. The substitution is submitted as a standard `{ pantryItemId, amount }` deduction — no schema change is required.
_Avoid_: ad-hoc deduction, one-time match, manual substitution

## Review
A star rating (1–5) plus an optional text body left by a User on a public Recipe authored by another User. One Review per User per Recipe, enforced by a unique constraint. Can be edited in place (no revision history); `dateUpdated` tracks when it last changed. On Account Deletion the author is anonymised (userId set to null); on Account Deactivation the Review is preserved and visible. A User cannot review their own Recipe. Reviews can only be submitted on public Recipes, enforced at the API layer.
_Avoid_: comment, feedback, rating

## Review Report
A moderation signal submitted by a User against a Review whose content they consider inappropriate. Consists of a required reason selected from a fixed list ("Spam", "Offensive language", "Harassment", "Off-topic") and an optional free-text comment. One Report per User per Review, enforced by a unique constraint. Reports cascade-delete when the Review is deleted. The Recipe author cannot delete a Review directly; they may only submit a Review Report. Actioned by the Admin.
_Avoid_: flag, complaint

## Admin
The User account designated as the moderation authority, identified by the `ADMIN_USER_ID` environment variable. Reviews a queue of open Review Reports and takes one of two actions: dismiss the report (Review stays) or delete the Review (all reports on it cascade-delete).
_Avoid_: moderator, superuser

## Review Aggregate
The average star rating and total Review count for a Recipe, computed at query time from the `reviews` table. Displayed on the recipe detail page as e.g. "★ 4.2 · 18 reviews". No denormalised column on the Recipe.
_Avoid_: rating score, review summary

## Recipe Import
An umbrella for the recipe creation modes that produce a Recipe from an existing document rather than the Guided Recipe Form. Two sources exist: Markdown Recipe Import (the user pastes a structured markdown document) and URL Recipe Import (the user supplies a web URL to scrape). Both sources converge on a single shared Recipe Import Preview and Ingredient Resolution flow, differing only in how the source is parsed into a canonical parsed-recipe structure (title, metadata, ingredient strings, steps). All modes produce the same Recipe schema; Recipe Import is purely an authoring shortcut.
_Avoid_: paste import, bulk create, template import

## Markdown Recipe Import
A Recipe Import source in which the user writes a single structured markdown document — title, metadata (meal, serves, prep/cook time), ingredient list, and numbered steps — parsed **client-side** into the canonical parsed-recipe structure (see ADR-0017). Distinct from the Guided Recipe Form (the existing two-tab form).

## URL Recipe Import
A Recipe Import source in which the user supplies the URL of a recipe web page. The page is fetched and parsed **server-side** (the `recipe-scrapers` library extracts title, description, category, times, yields, ingredient strings, and instructions), then mapped into the same canonical parsed-recipe structure that Markdown Recipe Import produces, so it feeds the identical Recipe Import Preview. Individual ingredient strings use the scraper's own structured parse (quantity, unit, food name) rather than the markdown ingredient regex, as web recipe strings are messier than hand-written markdown. Ingredient section headers (e.g. "For the sauce") are dropped. The fetched URL is subject to the URL Fetch Guard. Because a server round-trip is unavoidable for scraping, ingredient-line parsing happens server-side here — this does not contradict ADR-0017, whose client-side-parsing rationale is specific to markdown. A URL-imported Recipe carries Recipe Attribution back to its source. Part of the Paid Plan. Markdown Recipe Import is not.
_Avoid_: recipe scraper, link import, web import

## Recipe Attribution
The link back to a Recipe's original source, captured only for URL Recipe Import. Stored as two nullable columns on the Recipe: `sourceUrl` (the scraper's canonical URL, falling back to the URL the user supplied) and `sourceName` (the scraper's site name, e.g. "NYT Cooking"). Rendered on the recipe detail page as a "Source:" link that opens the original in a new tab; when `sourceName` is absent the link text falls back to the URL's hostname. Recipes created via the Guided Recipe Form or Markdown Recipe Import have no attribution (both columns null). Attribution is display-only — it is not editable in the recipe editor.
_Avoid_: credit, citation, provenance (provenance is reserved for the Shopping List Item → Pantry Item link)

## URL Fetch Guard
The set of restrictions applied to a user-supplied URL before the server fetches it for URL Recipe Import, defending against server-side request forgery. Rejects non-http(s) schemes and hostnames resolving to loopback, private, or link-local ranges (`localhost`, `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `::1`), and bounds the fetch with a timeout and a maximum response size. See ADR-0023.
_Avoid_: SSRF filter, URL allowlist, link validation

## Recipe Import Preview
The intermediate state between a Recipe Import (Markdown or URL) and committing the Recipe to the database. Shows the parsed Recipe with each Ingredient either resolved (matched to a Food), substitutable (up to 3 candidate Foods presented for the user to choose from), or skippable (omitted from the Recipe with a warning that Nutrition Complete status may be affected). Metadata fields not present in the source (meal, serves, etc.) are shown as editable fallbacks. A resolved Ingredient's quantity and unit are likewise editable defaults — the unit is reconciled against the matched Food's Measurements rather than committed verbatim from the parse — so a misparsed or uncalibrated unit can be corrected before the Recipe is created. The user must confirm the Preview before the Recipe is created. Shared verbatim across both Recipe Import sources — it takes a parsed-recipe structure and owns everything from Ingredient Resolution through draft creation.
_Avoid_: parse result, import confirmation

## Ingredient Resolution
The process of matching a parsed ingredient string (from any Recipe Import source) to a Food in the database. First tries a case-insensitive substring match on Food names and Alternative Names; if no match is found, returns up to 3 candidate Foods ranked by relevance for the user to choose from in the Recipe Import Preview. An ingredient that cannot be matched may be skipped, in which case it is omitted from the Recipe and the Recipe may not be Nutrition Complete.
_Avoid_: food lookup, ingredient matching

## Review Like
An upvote cast by a User on another User's Review. One Like per User per Review, enforced by a unique constraint. Toggled — clicking again removes the Like. A User cannot Like their own Review. Displayed as a count on the Review ("Liked by X chefs"). On Account Deletion the liker is anonymised (userId set to null) — the count is preserved since only the count is displayed, not who liked it.
_Avoid_: helpful vote, upvote, reaction

## Most Helpful Review
The Review on a Recipe with the highest Like count, pinned to the top of the Reviews tab with a "Most helpful" label. Ties broken by `dateAdded` (older Review wins). Only shown when at least one Like exists across the recipe's reviews.
_Avoid_: top review, featured review

## Shopping List
A named list of items to buy, owned by a User (private, up to 10, always at least one) or shared by a Household (at most one, see Shared Shopping List). It has a target Pantry, which Shopping Trip Completion fills, and a current Shopping Trip plus past ones retained for price history and reuse. Contains Shopping List Items. If its target Pantry is deleted, the user picks a new one. On the Free Plan only the Main Shopping List can be added to; the others are View-Only.
_Avoid_: cart, grocery list (informal), basket

## Shopping Trip
One run of a Shopping List from its start to Shopping Trip Completion. Its lines are the Shopping List Items; completing it archives them as a past trip and starts a new trip on the same list.
_Avoid_: session, run

## Shopping List Item
A single line on a Shopping List: a thing to buy plus a desired quantity. The quantity is a single amount + unit, with the unit constrained to the referenced Food/Product's Measurements (freeform lines take a free-text unit or none) — the same shape as a Pantry Item's size. When a Food is added, the unit is **auto-derived and not chosen by the user** (an "Advanced" affordance exposes an override): it defaults to the Food's first Custom Unit (e.g. `fruit`, `bunch`, `can`) if it has one, falling back to the Each Count Unit otherwise — so every line reads as a natural purchase count ("6 each limes", "1 each flour") rather than the nutrition anchor ("100 g"). The Serving Unit is never used as a shopping default. The Pantry currently still defaults to the Serving Unit; aligning it is a tracked follow-up. Adding a Food that already has an open (`to_buy`) line for the **same Food and same unit** merges into that line by summing the amounts rather than creating a duplicate; a different unit, or a line that is already `bought`, produces a separate line. On completion it maps 1:1 to a single Pantry Item whose `originalSize` is this quantity + unit; there is no separate package-count concept. May optionally carry an **expiration date**, entered at Scan-to-Buy / check-off time; if present it transfers to the resulting Pantry Item's `expirationDate`, otherwise the Pantry Item's expiration is null. The Line Price is never copied to the Pantry Item — it remains on the (archived) Shopping List Item as price-history only. The resulting Pantry Item instead carries a nullable `shoppingListItemId` FK back to the Shopping List Item that produced it (provenance direction; `onDelete: set null`), so the pantry can surface purchase price and origin by reading *through* the link rather than duplicating them. The FK is null for Pantry Items created any other way (manual add, Prepared Meal). Like a Pantry Item it carries a `sourceType` discriminator, but with three variants: `'food'` (a generic Food, e.g. "Milk"), `'product'` (a specific branded Product, e.g. "Tyson Chicken Breast"), or `'freeform'` (an un-catalogued free-text line, e.g. "Trash bags", with no Food/Product link and no nutrition). Freeform items are the only variant that does not transfer to the Pantry when shopping completes. Has a `status`: `'to_buy'` (default), `'bought'` (checked off, manually or via Scan-to-Buy), or `'unavailable'` (the store did not have it — distinct from simply not yet bought). Status is reversible. Un-checking a Scan-to-Buy item does not revert an upgraded Product reference back to a Food. May optionally carry a **Line Price** — the total amount paid for the whole line (not per-unit), a single app-currency `numeric` entered at check-off and editable while the list is active. At entry the user may type either the total or a per-unit price; if they enter per-unit, the total is computed as per-unit × quantity. Only the total is persisted — per-unit cost is derived as Line Price ÷ quantity when needed. The app is single-currency and stores no currency code. Both the Line Price and the expiration capture are subject to the User's Price & Expiration Collection preference.
_Avoid_: list item, cart item, line item

## Price & Expiration Collection
A preference on a User controlling whether the Shopping List captures a Line Price and expiration date for its items. Defaults to on. When on, checking a Shopping List Item off prompts for its Line Price and expiration, which may also be entered manually while the list is active. When off, that prompt is suppressed and manual entry is hidden entirely — the User records neither until they turn it back on. On a Shared Shopping List, the preference of the member checking an item off applies.
_Avoid_: pricing toggle, expiration setting

## Remove Item
A User action that permanently takes a Shopping List Item off the active Shopping List by intent, before Shopping Trip Completion. A hard delete: the row is removed outright (the `shopping_list_items` table has no `dateDeleted`), so it is not recoverable and leaves no price history — distinct from the soft-delete pattern used for content entities. Distinct from the `unavailable` status (which records that the store did not have the item) and from Trip Completion's batch drop of unbought lines (which discards remaining lines only at the end of a trip). Available only while the list is active.
_Avoid_: drop, discard, clear, cancel

## Scan-to-Buy
Checking off a Shopping List Item by scanning its barcode. When the scanned barcode resolves to a Product, the checked-off item is upgraded in place: a `'food'` line is promoted to `'product'`, attaching the actual scanned Product (and its barcode) so the Pantry later receives the specific branded item rather than the generic Food. Scanning a barcode not matching any item on the list adds a new, already-bought `'product'` item (impulse buy). If the scan resolves to no known Product, the existing Barcode Creation Modal creates one inline. Contrast with manual check-off, which marks an item bought without changing its Food/Product reference.
_Avoid_: scan-off, barcode check

## Pantry-Gap Fill
An "add what I'm missing" action that populates the active Shopping List from a Recipe. Each Recipe Ingredient is matched against current Pantry stock using the same Food-matching logic as Meal Preparation Deduction (a `'food'` pantry item matches on `foodId`; a `'product'` pantry item matches on its Product's `parentFoodId`). For any ingredient whose required quantity is not fully covered by matching stock, a `'food'` Shopping List Item referencing that ingredient's Food is added with a quantity equal to the shortfall (in the ingredient's unit). Only stock that can be converted into the ingredient's unit is credited toward coverage; stock in a unit that can't be converted (e.g. an Uncalibrated Custom Unit or an otherwise unconvertible unit) is treated as covering nothing, so a mix credits the convertible part and an ingredient with no convertible stock falls back to its full required quantity. Stock tracked by Fill Level counts only at Full (its Fill Level Estimate). Partially used and Almost empty stock credits nothing; its ingredient goes to the Gap-Fill Check instead of being added automatically. Ingredients already fully in stock are skipped. This is the only recipe-driven input method in v1; whole-recipe explosion (adding every ingredient regardless of stock) is deferred.
_Avoid_: missing-ingredients, restock, recipe explosion

## Shopping Trip Completion
The action of finishing a shopping trip. Archives the Shopping List's current Shopping Trip and creates Pantry Items in the list's target Pantry from every `'bought'` Food or Product line (freeform lines never transfer). Any lines still unbought at completion — whether `'to_buy'` or `'unavailable'` — are handled together as a single group via one batch prompt: "You still have N items on your list — keep them for next time?" (default: keep). Keeping moves all remaining lines onto the list's new trip; dropping discards them with the archive. The two unbought statuses are not distinguished at this step. Created Pantry Items start at Fill Level Full, sized at the amount bought.
_Avoid_: checkout, finish trip, list archival

## Status Legend
A key, shown above a list of cards on narrow viewports, that maps each colour-coded Status Dot to its meaning. Scoped per page: the Recipes, Foods, and Pantry lists each present only the statuses that appear on that page (e.g. Pantry shows Good / Expiring Soon / Expired / Frozen / Prepared; Recipes shows Unpublished; Foods shows In Use). Exists only on small screens, where text status badges collapse into Status Dots to save horizontal room; on wide screens the cards show the full-text badges and no legend is needed. Remains pinned below the header while the card list scrolls, so the key stays available as the user moves through items.
_Avoid_: key, status key, badge legend

## Food Log Entry
A single record of something a User consumed. Primarily a **nutrition ledger entry**, not a pantry operation: it captures what was eaten and its macro contribution, independent of whether the item was ever in stock. It references a Food, Product, or Prepared Meal for its nutrition (a Prepared Meal entry keeps both its Recipe, for nutrition, and its Pantry Item, which it draws from), and **optionally** links to a Pantry Item — when that link is present, logging also deducts stock; when absent (e.g. a restaurant meal), the entry records nutrition only. This mirrors how a Pantry Item optionally links back to a Shopping List Item (provenance without hard coupling). Two mechanisms can therefore change pantry stock — Meal Preparation Deduction and Food Log Entry — and the boundary between them is defined per those terms. A log entry has a `sourceType` discriminator (`'food' | 'product' | 'prepared_meal'`), consistent with the discriminators on Pantry Item and Shopping List Item. Raw-Recipe logging (logging a Recipe never cooked into a Prepared Meal) and freeform text entries are deliberately out of scope for v1. The five core macros (calories, protein, carbs, fat, fiber) are **snapshotted** onto the entry at log time — frozen facts, not recomputed from the referent's current nutrition — so daily totals are stable, cheap to sum, and survive edits or soft-deletion of the referent Food/Product/Recipe. The referent's **name** is also snapshotted (`nameSnapshot`, nullable) so the Daily Log row keeps the logged name after the referent is renamed or soft-deleted; entries logged before the column existed were backfilled by the migration from the live Food or Product name (entries whose referent was already deleted stay null and show "Deleted food"). The referent FK and the resolved amount + unit are retained for provenance and display; correcting a mis-logged entry means editing the entry, not the Food.

A Food Log Entry is expressed as an **amount + unit** (unit constrained to the referent's Measurements; always servings for a Prepared Meal), and its macros are computed by reusing `calculateCalories` / `convertUnit` and applying the same scale factor to all five macros, then frozen. When the entry is pantry-linked, the logged amount **is** the deducted amount — one physical quantity, not two independent numbers. Logging more than the Pantry Item's current stock never blocks (you can eat more than a stale count shows): the entry records the full eaten amount's nutrition and the deduction floors at 0, mirroring Meal Preparation Deduction's "proceed anyway".

If the chosen unit is an Uncalibrated Custom Unit, macros would compute to zero — a silent hole in a calorie tracker. Rather than tolerate that, the log flow offers to **open the referent Food/Product inline and supply the missing calibration** (a weight or volume per unit for that custom unit, or serving size/unit + per-serving macros — by weight, volume, or "serving"), reusing the inline-nutrition-entry instinct of the Barcode Creation Modal; the correction persists on the canonical Food/Product and real macros are then frozen onto the entry. If the User declines to calibrate, the entry is logged anyway with zero macros and given Nutrition Status Incomplete, unless the User enters Estimated Nutrition (a loud signal on the day's total), never silently — logging is never a dead end, but the tracker refuses to be quietly wrong.

When the optional Pantry Item link is present, creating the entry deducts stock **fire-and-forget** (unlike Meal Preparation Deduction, which never reverses): the deduction happens once at create time (`GREATEST(0, current - amount)`) and is not repeated. Deleting the entry gives back what it took, and Undo takes it again. Editing changes stock only when the User chooses to update the pantry. The entry keeps the Pantry Item link and the amount it actually took (`pantry_deducted_amount`, which is what a delete gives back), and the Daily Log row reads 'From pantry' next to the logged amount. While taking from the pantry, only units convertible to the Pantry Item's unit are offered, so the logged amount converts to the deducted amount. Frozen and expired Pantry Items can be logged from (expired ones show a warning), and logging never unfreezes. A Prepared Meal serving is the Recipe's total nutrition divided by the servings the User said they made.

A Food Log Entry is **soft-deleted** (`dateDeleted`), consistent with the content-entity convention (Recipe, Pantry Item, Review) rather than the hard-delete used for Remove Item. Amount, unit, Meal Slot, and Log Date are editable in place; changing the referent is a delete + re-add, not an in-place swap. Editing an entry **never silently adopts the referent's current nutrition**. Changing only the amount scales the entry's own frozen macros (2 slices at 160 kcal, edited to 3, becomes 240 kcal). If the referent's nutrition has changed since the entry was logged, the editor says so, and a **Use current nutrition** action first shows a GitHub-style diff (old values in red, new in green, for each macro and for the amount or unit where relevant). It recomputes only after the User confirms from that diff. Changing the unit requires current nutrition, so it goes through the same diff. Editing a Food's Serving Definition never changes any logged entry. If the referent Food/Product/Recipe was since soft-deleted, amount/unit can no longer recompute and become non-editable (Meal Slot, Log Date, and delete still work); the entry survives on its snapshot, the same orphan behaviour as a Prepared Meal outliving its recipe.

**Boundary with Meal Preparation Deduction** (no double-counting): *preparing* a recipe deducts its raw ingredient Pantry Items and produces a Prepared Meal measured in servings; *logging* consumption deducts the thing actually eaten — a Food/Product Pantry Item's stock, or a Prepared Meal's servings — never the raw ingredients a second time. Eating a raw Food (e.g. a banana) deducts that Food's Pantry Item directly.
_Avoid_: consumption, intake record, diary entry, meal log

## Waiting Entry
A Food Log Entry made in the App that the server hasn't received yet. It shows in its Meal Slot as "Waiting to send" and counts in the day's totals. It can be changed until the App starts sending it; after the first send attempt it is locked until the server answers.
_Avoid_: draft, pending entry, offline entry

## Needs Attention
The state of a Waiting Entry the server refused, or that failed too many times. It stays in its day with Edit and Discard and doesn't count in the day's totals. When the reason is the plan it reads "Needs the Paid Plan" and is sent once the User has the plan.
_Avoid_: failed entry, sync error

## Saved Copy
The last good version of a User's data kept on their phone so the App can show it without a connection. It belongs to one User and is replaced by the next server response.
_Avoid_: cache (in user-facing text), offline mode, backup

## Estimated Nutrition
Macros a User types for one Food Log Entry because they could not be fully computed (a Recipe that is not Nutrition Complete, or an Uncalibrated Custom Unit the User chose not to calibrate). Calories are required; other macros are optional and count as 0 when blank. Prefilled with whatever could be computed. Frozen onto that entry only; never written back to the Recipe, Food or Product.
_Avoid_: guess, manual macros, override

## Nutrition Status
Whether a Food Log Entry's frozen macros are **Complete** (computed from the referent), **Estimated** (Estimated Nutrition) or **Incomplete** (could not be computed and the User skipped estimating). Shown on the Daily Log row ("Est.", "Nutrition incomplete") and flagged on the day's total.
_Avoid_: nutrition-incomplete flag (superseded), complete flag

## Take from Pantry
The choice, when logging, to link a Food Log Entry to one of the User's Pantry Items and deduct the eaten amount from it. Preselected when the item was picked from the pantry; off when picked from catalog search. For a Fill Level item, the dialog shows its level instead of an amount left, and the save ends in a Level Check.
_Avoid_: deduct, consume, use from stock

## Daily Log
A User's Food Log Entries for a single calendar day — a **derived view, not a stored entity** (there is no `daily_logs` table). A day has no lifecycle or status of its own (contrast the Shopping List, which is an entity precisely because it does), so "today's log" is simply the User's entries filtered by `logDate`. Daily totals (calories + the five macros) are summed on the fly from each entry's snapshotted macros; they are never cached in a row. Part of the Paid Plan. On the Free Plan, past days can be read but not changed.

## Log Date
The user-local calendar day a Food Log Entry is filed under, stored as a plain `date` column (`logDate`). Day boundaries are drawn in the **User's local timezone, never UTC** — bucketing by UTC would misfile evening meals into the next day for users west of UTC. The local day is **derived on the client** (`Intl.DateTimeFormat().resolvedOptions().timeZone` / local `toLocaleDateString`) and sent with each write; no `users.timezone` column and no geolocation permission are used — the browser is the only party that already knows the user's day, for free and with no prompt. Only the date is stored (no time-of-day / `consumedAt` timestamp); the row's inherited `dateAdded` timestamp provides audit and within-day ordering. Defaults to the user's today but is editable so past days can be backfilled.
_Avoid_: consumed date, entry date, log timestamp

## Meal Slot
A user-defined, ordered, named bucket for grouping a day's Food Log Entries (e.g. "Breakfast", "Dinner", "Dessert"). **Not a fixed vocabulary** — the set is per-User and adjustable, so someone eating one meal a day and someone eating five each shape their own slots. The set is stored as an ordered `jsonb` string array on the User, seeded at account creation with `["Breakfast", "Lunch", "Dinner", "Snack"]` and editable in profile/settings — the same shape and pattern as Cuisine Preferences and Dietary Restrictions (no `meal_slots` table). A Food Log Entry stores its slot as a **string snapshot** (`mealSlot`, required), not a FK: renaming or deleting a slot never rewrites or orphans past entries, consistent with the snapshot philosophy of Food Log Entry and Prepared Meal. A Daily Log renders its entries grouped by slot in the User's configured order; entries whose label is no longer in the User's current set fall to the end under an "Other" group. A slot is required on every entry (`food_log_entries.meal_slot` is NOT NULL; the API rejects a missing or blank one with a 400), so there is no "Unsorted" group; a label that is not in the User's current set is still accepted, per the snapshot philosophy.
_Avoid_: meal, meal type, meal category, meal section
_Distinct from_: **Meal type** (the `meal` property of a Recipe — what kind of dish it is, e.g. a "dinner recipe"). A Meal Slot is a *when-eaten* grouping chosen by the eater; a leftover dinner-recipe eaten in the morning is a Recipe with Meal type "dinner" logged under the "Breakfast" Meal Slot. Same everyday word, two different concepts.

## Nutrition Goal
A User's daily target for intake: a calorie goal plus optional per-macro goals (protein, carbs, fat, fiber). A per-User preference, **manually set** — the User types the numbers; the app does not compute them from biometrics/activity (a TDEE-style **computed goal** is a deliberately deferred, separate feature). Each field is nullable; with no goal set, a Daily Log shows totals only. When a goal is set, the Daily Log renders progress against it (consumed / goal / remaining) using the summed snapshotted macros of the day's Food Log Entries. The goal is a single standing target, not per-day or per-Meal-Slot. Part of the Paid Plan. On the Free Plan it is kept but switched off.
_Avoid_: calorie target, macro target, TDEE, daily budget

## Status Dot
A small coloured circle standing in for a text status badge on a card when space is constrained (narrow viewports). Represents only categorical or binary statuses — Pantry expiration status, Frozen, Prepared, Unpublished, In Use — never a continuous value such as a calorie count or a free-form label such as a Meal type, which remain as text. Each dot carries an accessible label and reveals that label as a tooltip on tap or hover; the Status Legend provides the shared key. The dots on cards softly pulse to draw the eye (suppressed when the user prefers reduced motion); the reference dots in the legend stay still.
_Avoid_: status pip, indicator, badge dot

## Parent Food
A Food that names a basic grouping of Child Foods (e.g. "Chicken" over Chicken Breast and Chicken Thigh). Carries no nutrition, Serving Definition or Measurements of its own. May be used as a Recipe Ingredient, meaning "any of its Child Foods"; never a Pantry Item, Food Log Entry or a Product's Linked Food. Never has a parent itself. Created and edited by Admins only.
_Avoid_: group food, food group (a nutrition term), category

## Child Food
A Food that sits under exactly one Parent Food (e.g. Chicken Thigh under Chicken). Carries its own nutrition. Two Child Foods of the same Parent Food (siblings) never match each other.
_Avoid_: sub-food, variant

## Standalone Food
A Food with no Parent Food that is not itself a Parent Food (e.g. Salt). New imports start as Standalone Foods until an Admin assigns a parent.

## Default Child
The one Child Food a Parent Food names as its stand-in for nutrition. A Recipe Ingredient on the Parent Food shows the Default Child's nutrition, labelled estimated. Optional; must be one of the Parent Food's own children.
_Avoid_: representative food, default food

## Hierarchy Match
The rule for whether pantry stock meets a recipe Ingredient: an Ingredient on a Parent Food is met by any of its Child Foods; an Ingredient on a Child or Standalone Food is met only by that same Food. Stock counts through a Food Pantry Item's Food or a Product Pantry Item's Linked Food. Used by Recipe Suggestion Emails, Meal Preparation Deduction and Pantry-Gap Fill.
_Avoid_: fuzzy match, family match

## Linked Food
The Food a Product is linked to (stored as the Product's `parent_food_id`). Always a Child or Standalone Food, never a Parent Food.
_Avoid_: parent food (reserved for Parent Food)

## Alternative Name
Another name a Food is found by (e.g. "Hamburger Meat 80/20" for Ground Beef 80/20). Shared by all Users, edited by Admins. Matched case-insensitively and ranked below the Food's own name in search, Ingredient Resolution and product linking. Each records where it came from (the foods sheet, a rename, or later a Recipe Import link).
_Avoid_: alias, synonym, nickname
