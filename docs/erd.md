# Database ERD

An entity relationship diagram of the EatForkful database. Entity names are the table names in `src/db/schema.ts` in upper case, and every column is listed with its type, key, nullability and default. The source of truth is `src/db/schema.ts`.

Entities and columns marked **PLANNED (#59, February 2027)** belong to Households (ADR-0041). They are not in `src/db/schema.ts` yet, and each slice of #59 adds its own tables and columns. Everything else matches the schema.

Reading the diagram: types are the Postgres type; lengths and precision are in the comment as `(255)` or `(10,2)`. A column is nullable only when its comment says "Nullable". `serial` is an auto-increment integer. Soft-deleted tables carry a nullable `date_deleted` (see CLAUDE.md). `ON DELETE` behaviour is in each relationship label (`CASCADE` or `SET NULL`).

A PR that changes `src/db/schema.ts` must update this file or say why not.

Last verified: 2026-12-08, against main at `7782146` (Households entities added as planned, #59). Before that, 2026-12-03, against main at `5cedc1d` plus the food log ledger columns (#131). All 22 tables (plus `access_tokens`, #654) in `src/db/schema.ts` were verified at column level (names, types, nullability, defaults, primary keys, foreign keys with ON DELETE, unique constraints). The delivery flow for `EVENTS` is in `docs/flows/admin-signals.md`. Other flows: `INVITES`, `WAITLIST_ENTRIES`, `OAUTH_ACCOUNTS` and `LOGIN_ATTEMPTS` in `docs/flows/invite-waitlist-signup.md`; `PASSWORD_RESET_TOKENS` in `docs/flows/password-reset.md`; `ACCESS_TOKENS` in `docs/flows/access-tokens.md`; `ACCOUNT_FEEDBACK` in `docs/flows/account-closure.md`; `REVIEWS`, `REVIEW_LIKES` and `REVIEW_REPORTS` in `docs/flows/review-moderation.md`; `FOOD_LOG_ENTRIES` in `docs/flows/food-log.md`; the `FOODS` hierarchy and `FOOD_ALTERNATIVE_NAMES` in `docs/flows/food-hierarchy.md`; the planned Households tables in `docs/flows/households.md`.

```mermaid
erDiagram
    %% Foods and products
    FOODS {
        serial id PK
        varchar name "(255)"
        varchar slug UK "(255), Nullable"
        int calories "Nullable, only when is_parent"
        numeric protein "(10,2), default 0, Nullable only when is_parent"
        numeric carbs "(10,2), default 0, Nullable only when is_parent"
        numeric fat "(10,2), default 0, Nullable only when is_parent"
        numeric fiber "(10,2), default 0, Nullable only when is_parent"
        numeric serving_size "(10,2), default 1"
        varchar serving_unit "(50), Nullable"
        jsonb measurements "Measurement[], Nullable, default []"
        numeric density "(10,4), Nullable"
        numeric saturated_fat "(10,2), Nullable"
        numeric sugar "(10,2), Nullable"
        numeric sodium "(10,1), Nullable"
        varchar external_id "(100), Nullable"
        int parent_food_id FK "Nullable, ON DELETE SET NULL, self reference, must point at an is_parent row"
        bool is_parent "default false, a parent row has no parent_food_id"
        int default_child_food_id FK "Nullable, ON DELETE SET NULL, self reference, one of its own children"
        enum source "food_source: manual, open_food_facts, usda. Default manual"
        timestamp date_added "Nullable, default now"
        timestamp date_updated "Nullable"
        timestamp date_deleted "Nullable, soft delete"
    }

    FOOD_ALTERNATIVE_NAMES {
        serial id PK
        int food_id FK "ON DELETE CASCADE"
        varchar name "(100), unique per food ignoring case"
        enum source "food_alternative_name_source: sheet, rename, import"
        timestamp date_added "Nullable, default now"
    }

    PRODUCTS {
        serial id PK
        varchar name "(255), GIN trigram index products_name_trgm_idx (pg_trgm) for the Log search ILIKE"
        varchar slug UK "(255), Nullable"
        varchar barcode "(50), Nullable"
        varchar external_id "(100), Nullable"
        int parent_food_id FK "Nullable, ON DELETE SET NULL"
        int calories
        numeric protein "(10,2), default 0"
        numeric carbs "(10,2), default 0"
        numeric fat "(10,2), default 0"
        numeric fiber "(10,2), default 0"
        numeric serving_size "(10,2), default 1"
        varchar serving_unit "(50), Nullable"
        jsonb measurements "Measurement[], Nullable, default []"
        numeric density "(10,4), Nullable"
        numeric saturated_fat "(10,2), Nullable"
        numeric sugar "(10,2), Nullable"
        numeric sodium "(10,1), Nullable"
        enum source "product_source: manual, open_food_facts, usda_branded. Default manual"
        timestamp date_added "Nullable, default now"
        timestamp date_updated "Nullable"
        timestamp date_deleted "Nullable, soft delete"
    }

    %% Users and account tables
    USERS {
        serial id PK
        varchar username UK "(255)"
        varchar password "(255), Nullable (OAuth-only users)"
        varchar email UK "(255)"
        jsonb cuisine_preferences "string[], Nullable, default []"
        jsonb dietary_restrictions "string[], Nullable, default []"
        jsonb meal_slots "string[], Nullable, default Breakfast/Lunch/Dinner/Snack"
        varchar avatar_url "(500), Nullable"
        timestamp onboarding_completed_at "Nullable"
        timestamp password_changed_at "Nullable"
        boolean password_reset_required "Default false; ADR-0043, enforced by PW3"
        timestamp sessions_revoked_at "Nullable; cookie sessions started before it are signed out"
        boolean marketing_email_opt_in "default false"
        enum recipe_suggestion_frequency "never, weekly, monthly. Default weekly"
        enum pantry_expiration_frequency "never, daily, weekly. Default weekly"
        boolean enable_shopping_list_pricing_collection "default true"
        int calorie_goal "Nullable, Nutrition Goal"
        numeric protein_goal "(10,2), Nullable"
        numeric carbs_goal "(10,2), Nullable"
        numeric fat_goal "(10,2), Nullable"
        numeric fiber_goal "(10,2), Nullable"
        timestamp date_added "Nullable, default now"
        timestamp date_deleted "Nullable, soft delete"
        timestamp deactivation_warning_email_sent_at "Nullable"
        timestamp waitlist_notice_sent_at "Nullable, null = not yet sent"
        int last_pantry_id FK "PLANNED (#59, February 2027), Nullable, ON DELETE SET NULL, default Pantry for writes with none chosen"
    }

    OAUTH_ACCOUNTS {
        serial id PK
        int user_id FK "ON DELETE CASCADE"
        varchar provider "(50), unique with provider_account_id"
        varchar provider_account_id "(255)"
        timestamp date_added "default now"
    }

    PASSWORD_RESET_TOKENS {
        serial id PK
        int user_id FK "ON DELETE CASCADE"
        varchar token_hash UK "(64), SHA-256, never the raw token"
        timestamp expires_at
        timestamp used_at "Nullable"
        timestamp date_added "default now"
    }

    LOGIN_ATTEMPTS {
        serial id PK
        int user_id FK "Nullable, ON DELETE CASCADE"
        varchar ip_address "(45)"
        int successful "0 = false, 1 = true. Default 0"
        timestamp date_added "default now"
    }

    ACCESS_TOKENS {
        uuid id PK "default gen_random_uuid(), the JWT jti"
        int user_id FK "ON DELETE CASCADE, indexed"
        timestamp date_added "default now"
        timestamp expires_at "date_added + 30 days"
        timestamp last_used_at "Nullable, written at most once a minute"
        timestamp revoked_at "Nullable, null = active"
    }

    ACCOUNT_FEEDBACK {
        serial id PK
        int user_id "NOT a foreign key, so it survives account deletion"
        enum action "account_closure_action: deactivated, deleted"
        jsonb reasons "string[], default []"
        text comment "Nullable"
        timestamp created_at "default now"
    }

    WAITLIST_ENTRIES {
        serial id PK
        varchar email "(254), unique on lower(email), no FK to USERS"
        varchar name "(100), Nullable"
        boolean marketing_email_opt_in "default false"
        timestamp date_added "default now"
    }

    INVITES {
        serial id PK
        varchar email "(254), unique on lower(email), no FK to USERS"
        varchar code_hash UK "(64), SHA-256, never the raw code"
        timestamp code_used_at "Nullable"
        timestamp date_added "default now"
    }

    EVENTS {
        serial id PK
        varchar type "(40), Admin kind, e.g. review-report"
        int user_id FK "Nullable, ON DELETE SET NULL"
        jsonb payload "Nullable"
        timestamp created_at "default now"
        varchar status "(10): pending, sent or failed. Default pending"
        int attempts "Failed sends so far. Default 0"
        text last_error "Nullable"
        timestamp next_attempt_at "Nullable, retry backoff"
        timestamp sent_at "Nullable, when the email went out"
    }

    %% Recipes
    RECIPES {
        serial id PK
        varchar name "(255)"
        varchar short_id UK "(8)"
        varchar slug "(255), Nullable, not unique"
        varchar meal "(50), Nullable"
        text description "Nullable"
        int prep_time "Nullable"
        int cook_time "Nullable"
        int total_time "Nullable"
        varchar cuisine_type "(100), Nullable"
        jsonb dietary_tags "string[], Nullable, default []"
        int is_public "0 or 1, an integer not a boolean. Default 0"
        int serves "Nullable"
        text source_url "Nullable"
        varchar source_name "(255), Nullable"
        boolean nutrition_complete "default true"
        int view_count "default 0"
        int user_id FK "Nullable, ON DELETE SET NULL"
        timestamp date_added "Nullable, default now"
        timestamp date_published "Nullable"
        timestamp date_deleted "Nullable, soft delete"
    }

    INGREDIENTS {
        serial id PK
        int recipe_id FK "ON DELETE CASCADE"
        int food_id FK "ON DELETE CASCADE. Food only, no product link"
        numeric quantity "(10,2)"
        varchar serving_unit "(50), Nullable"
        timestamp date_added "Nullable, default now"
        timestamp date_updated "Nullable"
        timestamp date_deleted "Nullable, soft delete"
    }

    RECIPE_STEPS {
        serial id PK
        int recipe_id FK "ON DELETE CASCADE"
        int position
        varchar title "(255), Nullable"
        text content "default empty string"
        timestamp date_added "Nullable, default now"
        timestamp date_deleted "Nullable, soft delete"
    }

    SAVED_RECIPES {
        serial id PK
        int user_id FK "ON DELETE CASCADE, unique with recipe_id"
        int recipe_id FK "ON DELETE CASCADE"
        timestamp date_saved "default now"
        timestamp date_deleted "Nullable, soft delete"
    }

    %% Reviews
    REVIEWS {
        serial id PK
        int user_id FK "Nullable, ON DELETE SET NULL, unique with recipe_id"
        int recipe_id FK "ON DELETE CASCADE, indexed"
        int rating
        text body "Nullable"
        timestamp date_added "default now"
        timestamp date_updated "Nullable"
    }

    REVIEW_LIKES {
        serial id PK
        int user_id FK "Nullable, ON DELETE SET NULL, unique with review_id"
        int review_id FK "ON DELETE CASCADE, indexed"
        timestamp date_added "default now"
    }

    REVIEW_REPORTS {
        serial id PK
        int user_id FK "Nullable, ON DELETE SET NULL, unique with review_id"
        int review_id FK "ON DELETE CASCADE, indexed"
        enum reason "review_report_reason: spam, offensive_language, harassment, off_topic"
        text comment "Nullable"
        timestamp date_added "default now, indexed"
    }

    %% Shopping
    SHOPPING_LISTS {
        serial id PK
        int user_id FK "ON DELETE CASCADE, one active list per user. PLANNED (#59): the rule becomes one active trip per container"
        int container_id FK "PLANNED (#59, February 2027), ON DELETE CASCADE, the active unique index moves from user_id to container_id"
        enum status "shopping_list_status: active, archived. Default active"
        timestamp date_added "default now"
    }

    SHOPPING_LIST_ITEMS {
        serial id PK
        int shopping_list_id FK "ON DELETE CASCADE, indexed"
        int added_by_user_id FK "PLANNED (#59, February 2027), Nullable, ON DELETE SET NULL"
        enum source_type "food, product, freeform. Default food"
        int food_id FK "Nullable, ON DELETE CASCADE"
        int product_id FK "Nullable, ON DELETE CASCADE"
        varchar name "(255), Nullable, used by freeform lines"
        numeric amount "(10,2)"
        varchar unit "(50), Nullable"
        enum status "to_buy, bought, unavailable. Default to_buy"
        numeric line_price "(10,2), Nullable, total for the line"
        timestamp expiration_date "Nullable"
        timestamp date_added "default now"
    }

    %% Pantry and food log
    PANTRY_ITEMS {
        serial id PK
        int user_id FK "ON DELETE CASCADE, partial index pantry_items_user_live_idx WHERE date_deleted IS NULL. PLANNED (#59, February 2027): Nullable, SET NULL, means Added By"
        int pantry_id FK "PLANNED (#59, February 2027), added, backfilled, then NOT NULL"
        int version "PLANNED (#59, February 2027), default 0, Stale Edit check"
        varchar source_type "(20), default food"
        int food_id FK "Nullable, ON DELETE CASCADE"
        int product_id FK "Nullable, ON DELETE CASCADE"
        int recipe_id FK "Nullable, ON DELETE SET NULL, prepared meal"
        varchar recipe_name_snapshot "(255), Nullable"
        int shopping_list_item_id FK "Nullable, ON DELETE SET NULL"
        timestamp expiration_date "Nullable"
        numeric original_size_amount "(10,2)"
        varchar original_size_unit "(50), Nullable"
        numeric current_size_amount "(10,2)"
        varchar current_size_unit "(50), Nullable"
        enum fill_level "pantry_fill_level: full, partially_used, almost_empty. Nullable, null = exact tracking, CHECK null when source_type is recipe"
        timestamp added_date "default now"
        timestamp frozen_date "Nullable"
        timestamp date_deleted "Nullable, soft delete"
    }

    FOOD_LOG_ENTRIES {
        serial id PK
        int user_id FK "ON DELETE CASCADE"
        enum source_type "food_log_source_type: food, product, prepared_meal. Default food"
        int food_id FK "Nullable, ON DELETE SET NULL"
        int product_id FK "Nullable, ON DELETE SET NULL"
        int recipe_id FK "Nullable, ON DELETE SET NULL"
        int pantry_item_id FK "Nullable, ON DELETE SET NULL"
        varchar name_snapshot "Nullable, referent name at log time. Backfilled from live food/product name by migration 0044; null if referent already gone"
        enum nutrition_status "food_log_nutrition_status: complete, estimated, incomplete. Default complete"
        numeric amount "(10,2)"
        varchar unit "(50), Nullable"
        numeric pantry_deducted_amount "(10,2), Nullable, what the entry really took from its pantry item, in that item's unit, after flooring at 0 (#565). Null: no pantry item, or logged before the column existed"
        numeric calories "(10,2), frozen snapshot, default 0"
        numeric protein "(10,2), frozen snapshot, default 0"
        numeric carbs "(10,2), frozen snapshot, default 0"
        numeric fat "(10,2), frozen snapshot, default 0"
        numeric fiber "(10,2), frozen snapshot, default 0"
        date log_date "user-local calendar day"
        varchar meal_slot "(50), NOT NULL, label snapshot not a FK"
        timestamp date_added "default now"
        timestamp date_deleted "Nullable, soft delete"
    }

    %% PLANNED (#59, February 2027): Households, Pantries and Shopping List containers. No tables in src/db/schema.ts yet (ADR-0041)
    HOUSEHOLDS {
        serial id PK "PLANNED (#59, February 2027)"
        varchar name "(40)"
        int owner_user_id FK "Nullable, ON DELETE SET NULL"
        timestamp date_added "default now"
    }

    HOUSEHOLD_MEMBERS {
        int household_id PK, FK "PLANNED (#59, February 2027), ON DELETE CASCADE, PK (household_id, user_id)"
        int user_id PK, FK "ON DELETE CASCADE"
        timestamp joined_at "default now"
    }

    HOUSEHOLD_JOIN_LINKS {
        serial id PK "PLANNED (#59, February 2027)"
        int household_id FK "ON DELETE CASCADE"
        int created_by_user_id FK "Nullable, ON DELETE SET NULL"
        varchar token_hash UK "hashed token"
        timestamp expires_at
        timestamp used_at "Nullable"
        int used_by_user_id FK "Nullable, ON DELETE SET NULL"
        timestamp cancelled_at "Nullable"
    }

    PANTRIES {
        serial id PK "PLANNED (#59, February 2027)"
        varchar name
        int owner_user_id FK "Nullable, ON DELETE CASCADE, CHECK exactly one of owner_user_id and household_id"
        int household_id FK "Nullable, ON DELETE CASCADE, partial unique index (household_id) where live"
        int shared_by_user_id FK "Nullable, ON DELETE SET NULL"
        timestamp date_added "default now"
        timestamp date_deleted "Nullable, soft delete"
    }

    SHOPPING_LIST_CONTAINERS {
        serial id PK "PLANNED (#59, February 2027), the domain Shopping List"
        varchar name
        int owner_user_id FK "Nullable, ON DELETE CASCADE, CHECK exactly one of owner_user_id and household_id"
        int household_id FK "Nullable, ON DELETE CASCADE, partial unique index (household_id) where live"
        int shared_by_user_id FK "Nullable, ON DELETE SET NULL"
        int target_pantry_id FK "Nullable, ON DELETE SET NULL"
        timestamp date_added "default now"
        timestamp date_deleted "Nullable, soft delete"
    }

    %% Relationships (label: what it is, ON DELETE behaviour)
    FOODS |o--o{ PRODUCTS : "parent food, SET NULL"
    FOODS |o--o{ FOODS : "Parent Food of Child Foods, SET NULL"
    FOODS |o--o{ FOODS : "Default Child of a Parent Food, SET NULL"
    FOODS ||--o{ FOOD_ALTERNATIVE_NAMES : "is also found by, CASCADE"
    USERS |o--o{ RECIPES : "creates, SET NULL"
    RECIPES ||--o{ INGREDIENTS : "has many, CASCADE"
    FOODS ||--o{ INGREDIENTS : "types, CASCADE"
    RECIPES ||--o{ RECIPE_STEPS : "has many, CASCADE"

    USERS ||--o{ OAUTH_ACCOUNTS : "links, CASCADE"
    USERS ||--o{ PASSWORD_RESET_TOKENS : "requests, CASCADE"
    USERS ||--o{ ACCESS_TOKENS : "signs in, CASCADE"
    USERS |o--o{ LOGIN_ATTEMPTS : "attempts, CASCADE"
    USERS |o--o{ EVENTS : "optionally the subject of, SET NULL"

    USERS ||--o{ SAVED_RECIPES : "saves, CASCADE"
    RECIPES ||--o{ SAVED_RECIPES : "saved by, CASCADE"

    RECIPES ||--o{ REVIEWS : "has 0 or many, CASCADE"
    USERS |o--o{ REVIEWS : "writes, SET NULL"
    REVIEWS ||--o{ REVIEW_LIKES : "has 0 or many, CASCADE"
    USERS |o--o{ REVIEW_LIKES : "gives, SET NULL"
    REVIEWS ||--o{ REVIEW_REPORTS : "has 0 or many, CASCADE"
    USERS |o--o{ REVIEW_REPORTS : "submits, SET NULL"

    USERS ||--o{ SHOPPING_LISTS : "has, CASCADE"
    SHOPPING_LISTS ||--o{ SHOPPING_LIST_ITEMS : "contains, CASCADE"
    FOODS |o--o{ SHOPPING_LIST_ITEMS : "references, CASCADE"
    PRODUCTS |o--o{ SHOPPING_LIST_ITEMS : "references, CASCADE"

    USERS |o--o{ PANTRY_ITEMS : "PLANNED: added by, SET NULL (today: owns, CASCADE)"
    FOODS |o--o{ PANTRY_ITEMS : "can be, CASCADE"
    PRODUCTS |o--o{ PANTRY_ITEMS : "can be, CASCADE"
    RECIPES |o--o{ PANTRY_ITEMS : "prepared meal, SET NULL"
    SHOPPING_LIST_ITEMS |o--o{ PANTRY_ITEMS : "originates from, SET NULL"

    USERS ||--o{ FOOD_LOG_ENTRIES : "logs, CASCADE"
    FOODS |o--o{ FOOD_LOG_ENTRIES : "eats, SET NULL"
    PRODUCTS |o--o{ FOOD_LOG_ENTRIES : "eats, SET NULL"
    RECIPES |o--o{ FOOD_LOG_ENTRIES : "eats, SET NULL"
    PANTRY_ITEMS |o--o{ FOOD_LOG_ENTRIES : "deducted from, SET NULL"

    %% PLANNED relationships (#59, February 2027)
    USERS ||--o{ HOUSEHOLD_MEMBERS : "PLANNED: belongs to, CASCADE"
    HOUSEHOLDS ||--|{ HOUSEHOLD_MEMBERS : "PLANNED: has members, CASCADE"
    HOUSEHOLDS ||--o{ HOUSEHOLD_JOIN_LINKS : "PLANNED: has, CASCADE"
    USERS |o--o{ PANTRIES : "PLANNED: owns private, CASCADE"
    HOUSEHOLDS |o--o| PANTRIES : "PLANNED: shares, CASCADE"
    PANTRIES ||--o{ PANTRY_ITEMS : "PLANNED: contains"
    USERS |o--o{ SHOPPING_LIST_CONTAINERS : "PLANNED: owns private, CASCADE"
    HOUSEHOLDS |o--o| SHOPPING_LIST_CONTAINERS : "PLANNED: shares, CASCADE"
    SHOPPING_LIST_CONTAINERS ||--o{ SHOPPING_LISTS : "PLANNED: trips, CASCADE"
    PANTRIES |o--o{ SHOPPING_LIST_CONTAINERS : "PLANNED: target, SET NULL"
    USERS |o--o{ HOUSEHOLDS : "PLANNED: owns (owner_user_id), SET NULL"
    USERS |o--o{ HOUSEHOLD_JOIN_LINKS : "PLANNED: created by (created_by_user_id), SET NULL"
    USERS |o--o{ HOUSEHOLD_JOIN_LINKS : "PLANNED: used by (used_by_user_id), SET NULL"
    USERS |o--o{ PANTRIES : "PLANNED: shared by (shared_by_user_id), SET NULL"
    USERS |o--o{ SHOPPING_LIST_CONTAINERS : "PLANNED: shared by (shared_by_user_id), SET NULL"
    PANTRIES |o--o{ USERS : "PLANNED: last used (last_pantry_id), SET NULL"
    USERS |o--o{ SHOPPING_LIST_ITEMS : "PLANNED: added by (added_by_user_id), SET NULL"
```
