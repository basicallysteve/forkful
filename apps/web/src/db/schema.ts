import { sql } from 'drizzle-orm';
import { pgTable, uuid, serial, varchar, text, integer, numeric, timestamp, date, jsonb, boolean, pgEnum, unique, index, uniqueIndex, check, type AnyPgColumn } from 'drizzle-orm/pg-core';
import type { Measurement } from '@forkful/core/types/Food'

export const foodSourceEnum = pgEnum('food_source', ['manual', 'open_food_facts', 'usda']);
export const foodAlternativeNameSourceEnum = pgEnum('food_alternative_name_source', ['sheet', 'rename', 'import']);
export const productSourceEnum = pgEnum('product_source', ['manual', 'open_food_facts', 'usda_branded']);
export const recipeSuggestionFrequencyEnum = pgEnum('recipe_suggestion_frequency', ['never', 'weekly', 'monthly']);
export const pantryExpirationFrequencyEnum = pgEnum('pantry_expiration_frequency', ['never', 'daily', 'weekly']);
export const accountClosureActionEnum = pgEnum('account_closure_action', ['deactivated', 'deleted']);
// How full a Pantry Item is when tracked by eye (#347, ADR-0038). Empty is never stored: it removes the item.
export const pantryFillLevelEnum = pgEnum('pantry_fill_level', ['full', 'partially_used', 'almost_empty']);
export const shoppingListStatusEnum = pgEnum('shopping_list_status', ['active', 'archived']);
export const shoppingListItemSourceTypeEnum = pgEnum('shopping_list_item_source_type', ['food', 'product', 'freeform']);
export const shoppingListItemStatusEnum = pgEnum('shopping_list_item_status', ['to_buy', 'bought', 'unavailable']);
// Referent discriminator for a Food Log Entry (see ADR-0025). Only 'food' is written in the current
// slice; 'product' / 'prepared_meal' are seeded now so later slices need no enum migration.
export const foodLogSourceTypeEnum = pgEnum('food_log_source_type', ['food', 'product', 'prepared_meal']);
export const foodLogNutritionStatusEnum = pgEnum('food_log_nutrition_status', ['complete', 'estimated', 'incomplete']);

export const foods = pgTable('foods', {
  id: serial('id').primaryKey(),
  name: varchar('name', { length: 255 }).notNull(),
  slug: varchar('slug', { length: 255 }).unique(),
  // Nutrition is null only on a Parent Food (ADR-0036); a check constraint below enforces it.
  calories: integer('calories'),
  protein: numeric('protein', { precision: 10, scale: 2 }).default('0'),
  carbs: numeric('carbs', { precision: 10, scale: 2 }).default('0'),
  fat: numeric('fat', { precision: 10, scale: 2 }).default('0'),
  fiber: numeric('fiber', { precision: 10, scale: 2 }).default('0'),
  servingSize: numeric('serving_size', { precision: 10, scale: 2 }).notNull().default('1'),
  servingUnit: varchar('serving_unit', { length: 50 }),
  measurements: jsonb('measurements').$type<Measurement[]>().default([]),
  density: numeric('density', { precision: 10, scale: 4 }),
  saturatedFat: numeric('saturated_fat', { precision: 10, scale: 2 }),
  sugar: numeric('sugar', { precision: 10, scale: 2 }),
  sodium: numeric('sodium', { precision: 10, scale: 1 }),
  externalId: varchar('external_id', { length: 100 }),
  // Two-level hierarchy (ADR-0036). A Parent Food has is_parent and no parent; a Child Food points at one.
  parentFoodId: integer('parent_food_id').references((): AnyPgColumn => foods.id, { onDelete: 'set null' }),
  isParent: boolean('is_parent').notNull().default(false),
  defaultChildFoodId: integer('default_child_food_id').references((): AnyPgColumn => foods.id, { onDelete: 'set null' }),
  source: foodSourceEnum('source').notNull().default('manual'),
  dateAdded: timestamp('date_added').defaultNow(),
  dateUpdated: timestamp('date_updated'),
  dateDeleted: timestamp('date_deleted'),
}, (t) => ({
  parentHasNoParent: check('foods_parent_has_no_parent', sql`NOT ${t.isParent} OR ${t.parentFoodId} IS NULL`),
  nutritionNullOnlyForParent: check(
    'foods_nutrition_null_only_for_parent',
    sql`${t.isParent} OR (${t.calories} IS NOT NULL AND ${t.protein} IS NOT NULL AND ${t.carbs} IS NOT NULL AND ${t.fat} IS NOT NULL AND ${t.fiber} IS NOT NULL)`,
  ),
}));

// Other names a Food is found by (ADR-0037). Shared by all users; edited by admins.
export const foodAlternativeNames = pgTable('food_alternative_names', {
  id: serial('id').primaryKey(),
  foodId: integer('food_id').notNull().references(() => foods.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 100 }).notNull(),
  source: foodAlternativeNameSourceEnum('source').notNull(),
  dateAdded: timestamp('date_added').defaultNow(),
}, (t) => ({
  foodNameUnique: uniqueIndex('food_alternative_names_food_name_lower_unique').on(t.foodId, sql`lower(${t.name})`),
}));

export const products = pgTable('products', {
  id: serial('id').primaryKey(),
  name: varchar('name', { length: 255 }).notNull(),
  slug: varchar('slug', { length: 255 }).unique(),
  barcode: varchar('barcode', { length: 50 }),
  externalId: varchar('external_id', { length: 100 }),
  parentFoodId: integer('parent_food_id').references(() => foods.id, { onDelete: 'set null' }),
  calories: integer('calories').notNull(),
  protein: numeric('protein', { precision: 10, scale: 2 }).notNull().default('0'),
  carbs: numeric('carbs', { precision: 10, scale: 2 }).notNull().default('0'),
  fat: numeric('fat', { precision: 10, scale: 2 }).notNull().default('0'),
  fiber: numeric('fiber', { precision: 10, scale: 2 }).notNull().default('0'),
  servingSize: numeric('serving_size', { precision: 10, scale: 2 }).notNull().default('1'),
  servingUnit: varchar('serving_unit', { length: 50 }),
  measurements: jsonb('measurements').$type<Measurement[]>().default([]),
  density: numeric('density', { precision: 10, scale: 4 }),
  saturatedFat: numeric('saturated_fat', { precision: 10, scale: 2 }),
  sugar: numeric('sugar', { precision: 10, scale: 2 }),
  sodium: numeric('sodium', { precision: 10, scale: 1 }),
  source: productSourceEnum('source').notNull().default('manual'),
  dateAdded: timestamp('date_added').defaultNow(),
  dateUpdated: timestamp('date_updated'),
  dateDeleted: timestamp('date_deleted'),
}, (t) => ({
  // Serves the Log search's ILIKE '%phrase%' match (#554); a btree cannot, so it was a full scan.
  nameTrgmIdx: index('products_name_trgm_idx').using('gin', t.name.op('gin_trgm_ops')),
  // Serves ORDER BY name, id LIMIT n (the search's candidate pool): a common term walks this index and stops early (#574).
  nameIdx: index('products_name_idx').on(t.name),
  // Serves the barcode lookup (#821): WHERE barcode = $1 was a sequential scan over every product.
  // Serves the starts-with pass of the search (#823): lower(name) LIKE 'q%' walks this btree.
  nameLowerPatternIdx: index('products_name_lower_pattern_idx').using('btree', sql`lower(${t.name}) text_pattern_ops`),
  barcodeIdx: index('products_barcode_idx').on(t.barcode).where(sql`${t.barcode} IS NOT NULL`),
}));

export const recipes = pgTable('recipes', {
  id: serial('id').primaryKey(),
  name: varchar('name', { length: 255 }).notNull(),
  shortId: varchar('short_id', { length: 8 }).notNull().unique(),
  slug: varchar('slug', { length: 255 }),
  meal: varchar('meal', { length: 50 }),
  description: text('description'),
  prepTime: integer('prep_time'),
  cookTime: integer('cook_time'),
  totalTime: integer('total_time'),
  cuisineType: varchar('cuisine_type', { length: 100 }),
  dietaryTags: jsonb('dietary_tags').$type<string[]>().default([]),
  isPublic: integer('is_public').notNull().default(0),
  serves: integer('serves'),
  sourceUrl: text('source_url'),
  sourceName: varchar('source_name', { length: 255 }),
  nutritionComplete: boolean('nutrition_complete').notNull().default(true),
  viewCount: integer('view_count').notNull().default(0),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  dateAdded: timestamp('date_added').defaultNow(),
  datePublished: timestamp('date_published'),
  dateDeleted: timestamp('date_deleted'),
});

export const ingredients = pgTable('ingredients', {
  id: serial('id').primaryKey(),
  recipeId: integer('recipe_id')
    .notNull()
    .references(() => recipes.id, { onDelete: 'cascade' }),
  foodId: integer('food_id')
    .notNull()
    .references(() => foods.id, { onDelete: 'cascade' }),
  quantity: numeric('quantity', { precision: 10, scale: 2 }).notNull(),
  servingUnit: varchar('serving_unit', { length: 50 }),
  dateAdded: timestamp('date_added').defaultNow(),
  dateUpdated: timestamp('date_updated'),
  dateDeleted: timestamp('date_deleted'),
});

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  username: varchar('username', { length: 255 }).notNull().unique(),
  password: varchar('password', { length: 255 }),
  email: varchar('email', { length: 255 }).notNull().unique(),
  cuisinePreferences: jsonb('cuisine_preferences').$type<string[]>().default([]),
  dietaryRestrictions: jsonb('dietary_restrictions').$type<string[]>().default([]),
  // Ordered, user-defined Meal Slots — seeded with the four defaults; editable in profile.
  mealSlots: jsonb('meal_slots').$type<string[]>().default(['Breakfast', 'Lunch', 'Dinner', 'Snack']),
  avatarUrl: varchar('avatar_url', { length: 500 }),
  onboardingCompletedAt: timestamp('onboarding_completed_at'),
  passwordChangedAt: timestamp('password_changed_at'),
  // ADR-0043: the only reason to force a password reset. PW2 stores and exposes it; PW3 enforces it.
  passwordResetRequired: boolean('password_reset_required').notNull().default(false),
  // Cookie sessions that started before this instant are signed out (set by revokeSessions).
  sessionsRevokedAt: timestamp('sessions_revoked_at'),
  marketingEmailOptIn: boolean('marketing_email_opt_in').notNull().default(false),
  recipeSuggestionFrequency: recipeSuggestionFrequencyEnum('recipe_suggestion_frequency').notNull().default('weekly'),
  pantryExpirationFrequency: pantryExpirationFrequencyEnum('pantry_expiration_frequency').notNull().default('weekly'),
  // When off, the shopping list stops prompting for (and hides manual entry of) Line Price & expiration.
  enableShoppingListPricingCollection: boolean('enable_shopping_list_pricing_collection').notNull().default(true),
  // Nutrition Goal (see CONTEXT.md): a manually-set daily calorie target plus optional per-macro
  // targets. Every column is nullable — null means that field has no target. No goal is ever computed
  // from biometrics/activity. Calories are whole numbers; macros mirror the numeric(10,2) macro columns.
  calorieGoal: integer('calorie_goal'),
  proteinGoal: numeric('protein_goal', { precision: 10, scale: 2 }),
  carbsGoal: numeric('carbs_goal', { precision: 10, scale: 2 }),
  fatGoal: numeric('fat_goal', { precision: 10, scale: 2 }),
  fiberGoal: numeric('fiber_goal', { precision: 10, scale: 2 }),
  dateAdded: timestamp('date_added').defaultNow(),
  dateDeleted: timestamp('date_deleted'),
  deactivationWarningEmailSentAt: timestamp('deactivation_warning_email_sent_at'),
  // When the one-time "you're on the waitlist" notice (#329) went to this User; null = not yet.
  waitlistNoticeSentAt: timestamp('waitlist_notice_sent_at'),
});

export const pantryItems = pgTable('pantry_items', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  sourceType: varchar('source_type', { length: 20 }).notNull().default('food'),
  foodId: integer('food_id')
    .references(() => foods.id, { onDelete: 'cascade' }),
  productId: integer('product_id')
    .references(() => products.id, { onDelete: 'cascade' }),
  recipeId: integer('recipe_id')
    .references(() => recipes.id, { onDelete: 'set null' }),
  recipeNameSnapshot: varchar('recipe_name_snapshot', { length: 255 }),
  // Provenance back to the Shopping List Item that produced this Pantry Item on Shopping Trip
  // Completion (see CONTEXT.md). Null for items created any other way (manual add, Prepared Meal).
  // `set null` so archiving/removing the source line never deletes the resulting stock.
  shoppingListItemId: integer('shopping_list_item_id')
    .references(() => shoppingListItems.id, { onDelete: 'set null' }),
  expirationDate: timestamp('expiration_date'),
  originalSizeAmount: numeric('original_size_amount', { precision: 10, scale: 2 }).notNull(),
  originalSizeUnit: varchar('original_size_unit', { length: 50 }),
  currentSizeAmount: numeric('current_size_amount', { precision: 10, scale: 2 }).notNull(),
  currentSizeUnit: varchar('current_size_unit', { length: 50 }),
  // Null = Exact Tracking. When set, currentSizeAmount holds the Fill Level Estimate (ADR-0038).
  fillLevel: pantryFillLevelEnum('fill_level'),
  addedDate: timestamp('added_date').defaultNow().notNull(),
  frozenDate: timestamp('frozen_date'),
  dateDeleted: timestamp('date_deleted'),
}, (t) => ({
  // Prepared Meals (source_type 'recipe') are never tracked by Fill Level (ADR-0019, ADR-0038).
  fillLevelNotForRecipe: check('pantry_items_fill_level_not_for_recipe', sql`${t.fillLevel} IS NULL OR ${t.sourceType} <> 'recipe'`),
  // The Log search reads a user's live pantry rows once to get their stocked food/product ids (#554, #550).
  userLiveIdx: index('pantry_items_user_live_idx').on(t.userId).where(sql`${t.dateDeleted} IS NULL`),
}));

export const shoppingLists = pgTable('shopping_lists', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  status: shoppingListStatusEnum('status').notNull().default('active'),
  dateAdded: timestamp('date_added').defaultNow().notNull(),
}, (t) => ({
  activeListPerUserUnique: uniqueIndex('shopping_lists_user_active_unique').on(t.userId).where(sql`${t.status} = 'active'`),
}));

export const shoppingListItems = pgTable('shopping_list_items', {
  id: serial('id').primaryKey(),
  shoppingListId: integer('shopping_list_id')
    .notNull()
    .references(() => shoppingLists.id, { onDelete: 'cascade' }),
  sourceType: shoppingListItemSourceTypeEnum('source_type').notNull().default('food'),
  // A line links to at most one of food/product; a freeform line links to neither and carries its
  // own `name`. Which column is populated is governed by `sourceType`.
  foodId: integer('food_id')
    .references(() => foods.id, { onDelete: 'cascade' }),
  productId: integer('product_id')
    .references(() => products.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 255 }),
  amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
  // Null for freeform lines that omit a unit; always set for food/product lines.
  unit: varchar('unit', { length: 50 }),
  status: shoppingListItemStatusEnum('status').notNull().default('to_buy'),
  // Total paid for the whole line (not per-unit), in the app's single currency. Optionally recorded
  // at check-off; per-unit cost is derived as line_price / amount when needed. Null until entered.
  linePrice: numeric('line_price', { precision: 10, scale: 2 }),
  // Optionally recorded at check-off; transfers to the resulting Pantry Item's expirationDate on Trip
  // Completion. Null when the user leaves it blank.
  expirationDate: timestamp('expiration_date'),
  dateAdded: timestamp('date_added').defaultNow().notNull(),
}, (t) => ({
  shoppingListIdIdx: index('shopping_list_items_shopping_list_id_idx').on(t.shoppingListId),
}));

export const oauthAccounts = pgTable('oauth_accounts', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  provider: varchar('provider', { length: 50 }).notNull(),
  providerAccountId: varchar('provider_account_id', { length: 255 }).notNull(),
  dateAdded: timestamp('date_added').defaultNow().notNull(),
}, (t) => ({
  providerAccountUnique: unique('oauth_accounts_provider_account_unique').on(t.provider, t.providerAccountId),
}));

export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: varchar('token_hash', { length: 64 }).notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  usedAt: timestamp('used_at'),
  dateAdded: timestamp('date_added').defaultNow().notNull(),
}, (t) => ({
  tokenHashUnique: unique('password_reset_tokens_token_hash_unique').on(t.tokenHash),
}));

// One row per issued Access Token (ADR-0040). The JWT carries this id as `jti`; no secret is stored.
// Revoked or expired rows stay for audit; they go only when the user is hard-deleted.
export const accessTokens = pgTable('access_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  dateAdded: timestamp('date_added').defaultNow().notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  lastUsedAt: timestamp('last_used_at'),
  revokedAt: timestamp('revoked_at'),
}, (t) => ({
  userIdx: index('access_tokens_user_id_idx').on(t.userId),
}));

export const login_attempts = pgTable('login_attempts', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' }),
  ipAddress: varchar('ip_address', { length: 45 }).notNull(),
  successful: integer('successful').notNull().default(0), // 0 = false, 1 = true
  dateAdded: timestamp('date_added').defaultNow().notNull(),
});

export const recipeSteps = pgTable('recipe_steps', {
  id: serial('id').primaryKey(),
  recipeId: integer('recipe_id')
    .notNull()
    .references(() => recipes.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  title: varchar('title', { length: 255 }),
  content: text('content').notNull().default(''),
  dateAdded: timestamp('date_added').defaultNow(),
  dateDeleted: timestamp('date_deleted'),
}, (t) => ({
  recipeStepsLookupIdx: index('recipe_steps_recipe_id_deleted_position_idx').on(t.recipeId, t.dateDeleted, t.position),
}));

export const accountFeedback = pgTable('account_feedback', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').notNull(),
  action: accountClosureActionEnum('action').notNull(),
  reasons: jsonb('reasons').$type<string[]>().notNull().default([]),
  comment: text('comment'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const savedRecipes = pgTable('saved_recipes', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  recipeId: integer('recipe_id')
    .notNull()
    .references(() => recipes.id, { onDelete: 'cascade' }),
  dateSaved: timestamp('date_saved').defaultNow().notNull(),
  dateDeleted: timestamp('date_deleted'),
}, (t) => ({
  userRecipeUnique: unique('saved_recipes_user_recipe_unique').on(t.userId, t.recipeId),
}));

export const reviewReportReasonEnum = pgEnum('review_report_reason', ['spam', 'offensive_language', 'harassment', 'off_topic']);

export const reviews = pgTable('reviews', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'set null' }),
  recipeId: integer('recipe_id')
    .notNull()
    .references(() => recipes.id, { onDelete: 'cascade' }),
  rating: integer('rating').notNull(),
  body: text('body'),
  dateAdded: timestamp('date_added').defaultNow().notNull(),
  dateUpdated: timestamp('date_updated'),
}, (t) => ({
  userRecipeUnique: unique('reviews_user_recipe_unique').on(t.userId, t.recipeId),
  recipeIdIdx: index('reviews_recipe_id_idx').on(t.recipeId),
}));

export const reviewLikes = pgTable('review_likes', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'set null' }),
  reviewId: integer('review_id')
    .notNull()
    .references(() => reviews.id, { onDelete: 'cascade' }),
  dateAdded: timestamp('date_added').defaultNow().notNull(),
}, (t) => ({
  userReviewUnique: unique('review_likes_user_review_unique').on(t.userId, t.reviewId),
  reviewIdIdx: index('review_likes_review_id_idx').on(t.reviewId),
}));

// A Food Log Entry: an independent nutrition ledger row (see ADR-0025 and CONTEXT.md). The five macros
// are snapshotted (frozen) at create time — never recomputed from the referent on read — so daily
// totals are stable and survive edits or deletion of the referent Food. `logDate` is the user-local
// calendar day, derived on the client and sent with the write; UTC is never used for day bucketing.
export const foodLogEntries = pgTable('food_log_entries', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  sourceType: foodLogSourceTypeEnum('source_type').notNull().default('food'),
  // Nullable + `set null` so an entry outlives soft/hard deletion of its referent Food, surviving on
  // its frozen macro snapshot (the same orphan behaviour as a Prepared Meal's recipeNameSnapshot).
  foodId: integer('food_id').references(() => foods.id, { onDelete: 'set null' }),
  // Other referents the entry may have been logged from (ADR-0025); each is cleared, never cascaded.
  productId: integer('product_id').references(() => products.id, { onDelete: 'set null' }),
  recipeId: integer('recipe_id').references(() => recipes.id, { onDelete: 'set null' }),
  pantryItemId: integer('pantry_item_id').references(() => pantryItems.id, { onDelete: 'set null' }),
  // The referent's name at log time (#544), so a rename or soft-delete of the Food/Product never changes
  // the logged row. Null on rows logged before this column existed (they fall back to the live join).
  nameSnapshot: varchar('name_snapshot'),
  // How trustworthy the frozen macros are; entries logged from a Food or Product are 'complete'.
  nutritionStatus: foodLogNutritionStatusEnum('nutrition_status').notNull().default('complete'),
  // Resolved amount + unit at log time, retained for provenance and display. Unit is constrained to
  // the referent Food's Measurements by the write path.
  amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
  unit: varchar('unit', { length: 50 }),
  // What the entry actually took from its Pantry Item, in that item's unit, after flooring at 0 (#565,
  // ADR-0025 amendment). Null when it took nothing, or on rows logged before this column existed.
  pantryDeductedAmount: numeric('pantry_deducted_amount', { precision: 10, scale: 2 }),
  // Frozen macros — facts of record, computed once at create time via caloriesFor / macrosFor.
  calories: numeric('calories', { precision: 10, scale: 2 }).notNull().default('0'),
  protein: numeric('protein', { precision: 10, scale: 2 }).notNull().default('0'),
  carbs: numeric('carbs', { precision: 10, scale: 2 }).notNull().default('0'),
  fat: numeric('fat', { precision: 10, scale: 2 }).notNull().default('0'),
  fiber: numeric('fiber', { precision: 10, scale: 2 }).notNull().default('0'),
  // The user-local calendar day this entry is filed under (a plain date, no time-of-day).
  logDate: date('log_date').notNull(),
  // Meal Slot label snapshot (required string, NOT NULL since migration 0046; not a FK) — see CONTEXT.md, Meal Slot.
  mealSlot: varchar('meal_slot', { length: 50 }).notNull(),
  dateAdded: timestamp('date_added').defaultNow().notNull(),
  dateDeleted: timestamp('date_deleted'),
}, (t) => ({
  userLogDateIdx: index('food_log_entries_user_log_date_idx').on(t.userId, t.logDate, t.dateDeleted),
}));

export const reviewReports = pgTable('review_reports', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'set null' }),
  reviewId: integer('review_id')
    .notNull()
    .references(() => reviews.id, { onDelete: 'cascade' }),
  reason: reviewReportReasonEnum('reason').notNull(),
  comment: text('comment'),
  dateAdded: timestamp('date_added').defaultNow().notNull(),
}, (t) => ({
  userReviewUnique: unique('review_reports_user_review_unique').on(t.userId, t.reviewId),
  reviewIdIdx: index('review_reports_review_id_idx').on(t.reviewId),
  dateAddedIdx: index('review_reports_date_added_idx').on(t.dateAdded),
}));

// Invite-only access (ADR-0032). Creating a Waitlist Entry never creates a User.
export const waitlistEntries = pgTable('waitlist_entries', {
  id: serial('id').primaryKey(),
  // Stored trimmed and lowercased; the unique index also guards raw inserts.
  email: varchar('email', { length: 254 }).notNull(),
  name: varchar('name', { length: 100 }),
  marketingEmailOptIn: boolean('marketing_email_opt_in').notNull().default(false),
  dateAdded: timestamp('date_added').defaultNow().notNull(),
}, (t) => ({
  emailUnique: uniqueIndex('waitlist_entries_email_lower_unique').on(sql`lower(${t.email})`),
}));

// Permission for one email address to use account features. Never expires; revoking deletes the row.
export const invites = pgTable('invites', {
  id: serial('id').primaryKey(),
  email: varchar('email', { length: 254 }).notNull(),
  // SHA-256 hex of the single-use code for email/password sign-up. Never store the raw code.
  codeHash: varchar('code_hash', { length: 64 }).notNull(),
  codeUsedAt: timestamp('code_used_at'),
  dateAdded: timestamp('date_added').defaultNow().notNull(),
}, (t) => ({
  emailUnique: uniqueIndex('invites_email_lower_unique').on(sql`lower(${t.email})`),
  codeHashUnique: unique('invites_code_hash_unique').on(t.codeHash),
}));

// Things that happened and need handling later (#416). Admin emails are the first use. Generic on purpose:
// `type` says what happened, `payload` is optional extra data (never secrets or text a user wrote), and
// `user_id` is who it is about (nullable; set null if that user is hard-deleted).
// Delivery bookkeeping: `status` is pending until sent. A failed attempt bumps `attempts`, stores
// `last_error` and sets `next_attempt_at` (backoff); after the last allowed attempt it is failed for good.
// `sent_at` is when the email carrying it went out; the newest value is when the last email was sent.
export const events = pgTable('events', {
  id: serial('id').primaryKey(),
  type: varchar('type', { length: 40 }).notNull(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  payload: jsonb('payload'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  status: varchar('status', { length: 10, enum: ['pending', 'sent', 'failed'] }).notNull().default('pending'),
  attempts: integer('attempts').notNull().default(0),
  lastError: text('last_error'),
  nextAttemptAt: timestamp('next_attempt_at'),
  sentAt: timestamp('sent_at'),
}, (t) => ({
  dueIdx: index('events_status_next_attempt_idx').on(t.status, t.nextAttemptAt),
}));
