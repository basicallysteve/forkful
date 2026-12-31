import { eq, and, isNull, isNotNull, asc, desc, ilike, sql, gte, lte, notInArray, or } from 'drizzle-orm'
import { db } from '@/db'
import { MIN_CATALOG_SEARCH_LENGTH } from '@forkful/core/utils/logSearch'
import { foodLogEntries, foods, products, pantryItems } from '@/db/schema'
import { loadRecipeTotals } from '@/lib/recipeTotals'
import type { Food } from '@forkful/core/types/Food'
import type { Product } from '@forkful/core/types/Product'
import type { DailyLog, FoodLogEntry, LoggableSearchResult, LoggableSuggestion, Macros } from '@forkful/core/types/FoodLogEntry'
import { mapFood, mapProduct } from '@/lib/foodMappers'
import { searchProductGroups } from '@/lib/products'
import { clearUsedUpPantryItems, readFillLevelItems, applyFillLevelChanges, type DbOrTx } from '@/lib/pantry'
import type { ClearedPantryItem, FillLevel, FillLevelChange } from '@forkful/core/types/PantryItem'
import { dbSpan } from '@/lib/sentry/dbSpan'
import { buildWordAndCondition, buildRelevanceOrderBy } from '@/lib/foods'
import { allowedUnitsForFood } from '@forkful/core/utils/unitConversion'
import { convertFoodAmount, unitsForPantryItem } from '@forkful/core/utils/convertFoodAmount'
import { macrosFor } from '@forkful/core/utils/foodNutrition'
import { isValidRemainingAmount } from '@forkful/core/utils/pantryRemaining'
import { planPantryChange, planPantryRestore, roundedMacrosFor } from '@forkful/core/utils/logEntryEdit'
import { ZERO_MACROS, sumMacros } from '@forkful/core/utils/macros'
import { round2 } from '@forkful/core/utils/number'
import { preparedMealServingMacros } from '@forkful/core/utils/preparedMealNutrition'
import { DomainError } from '@/lib/http/domainError'

function mapEntry(row: typeof foodLogEntries.$inferSelect, food: Food | null, product: Product | null = null): FoodLogEntry {
  return {
    id: row.id,
    sourceType: row.sourceType,
    foodId: row.foodId ?? null,
    food,
    productId: row.productId ?? null,
    product,
    nameSnapshot: row.nameSnapshot ?? null,
    nutritionStatus: row.nutritionStatus,
    amount: Number(row.amount),
    unit: row.unit ?? null,
    calories: Number(row.calories),
    protein: Number(row.protein),
    carbs: Number(row.carbs),
    fat: Number(row.fat),
    fiber: Number(row.fiber),
    logDate: row.logDate,
    mealSlot: row.mealSlot,
    pantryItemId: row.pantryItemId ?? null,
    recipeId: row.recipeId ?? null,
    dateAdded: row.dateAdded,
  }
}

/**
 * Compute the five frozen macros for logging `amount` of `unit` of a Food, by scaling the Food's
 * per-serving nutrition uniformly (see ADR-0025 Decision 2). Returns all-zero macros when the amount
 * can't be resolved to the Food's serving unit — logging never blocks on an uncalibrated unit, it
 * records zero (the flow is expected to offer calibration before reaching this point).
 */
export function computeFrozenMacros(food: Food | Product, amount: number, unit: string): Macros {
  const macros = macrosFor(food, amount, unit)
  if (macros === null) return { ...ZERO_MACROS }
  return {
    calories: round2(macros.calories),
    protein: round2(macros.protein),
    carbs: round2(macros.carbs),
    fat: round2(macros.fat),
    fiber: round2(macros.fiber),
  }
}

export type CreateFoodLogEntryData = {
  userId: number
  // Exactly one source: a Food or a Product.
  foodId?: number
  productId?: number
  amount: number
  unit: string
  // The user-local calendar day (YYYY-MM-DD), derived on the client and sent with the write.
  logDate: string
  // Required Meal Slot label snapshot (#637); a label no longer in the User's set is still accepted.
  mealSlot: string
  // Optional Pantry Item to take from (D2/D11, ADR-0025 amendment). The converted amount is deducted in
  // the same transaction as the insert; the amount really taken is stored on the entry so deleting it can give it back.
  pantryItemId?: number
  // The user's answer to the over-amount prompt (#565): what is still left in the Pantry Item, in its unit.
  // Only for a log that takes more than the item holds; omitted means they used it all up (floor at 0).
  pantryRemainingAmount?: number
  // Estimated Nutrition typed for this entry only (D7/D9); valid only when the macros cannot be computed.
  estimatedMacros?: Macros
}

/**
 * The stock a Pantry Item is set to after a log: the stated remaining amount (validated against what the item
 * holds and that the log really is over it), or null to deduct as usual and floor at 0.
 */
function statedRemaining(remaining: number | undefined, current: number, taken: number, fillLevel: unknown): number | null {
  if (remaining === undefined) return null
  if (fillLevel != null) throw new DomainError('invalid', 'A level item has no amount to set', { message: 'Remaining amount not allowed' })
  if (!(taken > current)) throw new DomainError('invalid', 'The amount left only applies when you log more than the pantry has', { message: 'Remaining amount not allowed' })
  if (!isValidRemainingAmount(remaining, current)) throw new DomainError('invalid', 'The amount left must be from 0 up to what the pantry item holds', { message: 'Remaining amount out of range' })
  return round2(remaining)
}

export async function createFoodLogEntry(data: CreateFoodLogEntryData): Promise<FoodLogEntry & { clearedPantryItems: ClearedPantryItem[]; levelChanges: FillLevelChange[] }> {
  // Resolve the source: a live Food or a live Product (both carry the Serving Definition, ADR-0028).
  let food: Food | null = null
  let product: Product | null = null
  if (data.productId != null) {
    const [productRow] = await db
      .select()
      .from(products)
      .where(and(eq(products.id, data.productId), isNull(products.dateDeleted)))
    if (!productRow) throw new DomainError('not_found', 'Product not found')
    product = mapProduct(productRow)
  } else {
    const [foodRow] = await db
      .select()
      .from(foods)
      .where(and(eq(foods.id, data.foodId!), isNull(foods.dateDeleted)))
    if (!foodRow) throw new DomainError('not_found', 'Food not found')
    food = mapFood(foodRow)
  }
  const source = (product ?? food)!

  // Reject a unit the source doesn't offer. An offered-but-uncalibrated custom unit still logs (zero
  // macros, per ADR-0025 — logging is never a dead end); an entirely unknown unit is a bad request.
  const allowed = allowedUnitsForFood(source)
  // Taking from a Pantry Item also accepts the units that convert to its unit; that is checked below.
  if (data.pantryItemId == null && allowed.length > 0 && !allowed.includes(data.unit)) {
    throw new DomainError('invalid', 'Invalid unit')
  }

  // Complete when the amount resolves to the source's serving unit; an estimate is only for the rest.
  const computable = macrosFor(source, data.amount, data.unit) !== null
  if (data.estimatedMacros && computable) throw new DomainError('invalid', 'Its nutrition is already computed, so it cannot be estimated', { message: 'Estimate not allowed' })
  const macros = data.estimatedMacros ?? computeFrozenMacros(source, data.amount, data.unit)
  const nutritionStatus = computable ? 'complete' : data.estimatedMacros ? 'estimated' : 'incomplete'

  let clearedPantryItems: ClearedPantryItem[] = []
  let levelChanges: FillLevelChange[] = []
  let exactItem = false
  const row = await db.transaction(async (tx) => {
    let deducted: number | null = null
    if (data.pantryItemId != null) {
      // Ownership and liveness first (404), then the source match (400), then unit conversion (400).
      // Frozen and expired items are deducted like any other; frozenDate is never touched.
      const [item] = await tx
        .select()
        .from(pantryItems)
        .where(and(
          eq(pantryItems.id, data.pantryItemId),
          eq(pantryItems.userId, data.userId),
          isNull(pantryItems.dateDeleted),
        ))
        .for('update')
      if (!item) throw new DomainError('not_found', 'Pantry item not found')
      const matches = product ? item.productId === product.id : item.foodId === food!.id
      if (!matches) throw new DomainError('invalid', 'That pantry item is not the food or product being logged', { message: 'Pantry item does not match' })
      if (!allowed.includes(data.unit) && !(item.currentSizeUnit && unitsForPantryItem(source, item.currentSizeUnit).includes(data.unit))) {
        throw new DomainError('invalid', 'Invalid unit')
      }
      const converted = item.currentSizeUnit
        ? convertFoodAmount(source, data.amount, data.unit, item.currentSizeUnit)
        : null
      if (converted === null) throw new DomainError('invalid', "That unit cannot be converted to the pantry item's unit", { message: 'Unit not convertible to pantry item' })
      const before = await readFillLevelItems(tx, data.userId, [item.id])
      exactItem = item.fillLevel == null
      const stated = statedRemaining(data.pantryRemainingAmount, Number(item.currentSizeAmount), converted, item.fillLevel)
      // Atomic floor at 0 when the user said they used it all up; a stated remaining amount sets the stock and
      // the entry keeps the real difference (ADR-0025 amendment, #565).
      const [after] = await tx
        .update(pantryItems)
        .set({ currentSizeAmount: stated !== null ? String(stated) : sql`GREATEST(0, ${pantryItems.currentSizeAmount} - ${String(Math.round(converted * 1e6) / 1e6)})` })
        .where(eq(pantryItems.id, item.id))
        .returning({ current: pantryItems.currentSizeAmount })
      deducted = round2(Number(item.currentSizeAmount) - Number(after.current))
      // A Fill Level item moves to its new level (ADR-0038); an Exact item is not in `before`.
      levelChanges = await applyFillLevelChanges(tx, before)
      // Taking the rest uses the item up: remove it in this transaction (#555). The entry keeps its
      // pantryItemId, so the ledger is unchanged (ADR-0025).
      clearedPantryItems = await clearUsedUpPantryItems(tx, data.userId, [item.id])
    }

    const [inserted] = await tx
      .insert(foodLogEntries)
      .values({
        pantryItemId: data.pantryItemId ?? null,
        pantryDeductedAmount: deducted === null ? null : String(deducted),
        userId: data.userId,
        sourceType: product ? 'product' : 'food',
        foodId: food ? food.id : null,
        productId: product ? product.id : null,
        nameSnapshot: source.name,
        nutritionStatus,
        amount: String(data.amount),
        unit: data.unit,
        calories: String(macros.calories),
        protein: String(macros.protein),
        carbs: String(macros.carbs),
        fat: String(macros.fat),
        fiber: String(macros.fiber),
        logDate: data.logDate,
        mealSlot: data.mealSlot,
      })
      .returning()
    return inserted
  })

  return { ...mapEntry(row, food, product), clearedPantryItems: exactItem ? withLogEntry(clearedPantryItems, row.id) : clearedPantryItems, levelChanges }
}

// Names the entry that used the items up, so the client's Undo can delete it (#844). Only Exact items: deleting an
// entry gives back stock to those alone (exactPantryItemOf), so a Fill Level item keeps the removal-only Undo.
function withLogEntry(cleared: ClearedPantryItem[], logEntryId: number): ClearedPantryItem[] {
  return cleared.map((c) => ({ ...c, logEntryId }))
}

export type CreatePreparedMealLogEntryData = {
  userId: number
  // The Prepared Meal: a live pantry item of this user with sourceType 'recipe'.
  pantryItemId: number
  amount: number
  unit: string
  logDate: string
  mealSlot: string
  // Servings still left when more than the meal holds was logged (#565); omitted means used up.
  pantryRemainingAmount?: number
  // Estimated Nutrition for the whole amount logged; valid only for a Recipe that is not Nutrition Complete.
  estimatedMacros?: Macros
}

/**
 * Log servings of a Prepared Meal (#133, ADR-0025 amendment). One serving is the source Recipe's total
 * nutrition divided by the servings the User said they made (the item's original size), not by Serves. The
 * Recipe may be soft-deleted. A Recipe that is not Nutrition Complete logs its partial total as
 * 'incomplete'. The servings are deducted (floored at 0) in the same transaction; raw ingredients are never
 * touched, and the amount really taken is stored on the entry.
 */
export async function createPreparedMealLogEntry(data: CreatePreparedMealLogEntryData): Promise<FoodLogEntry & { clearedPantryItems: ClearedPantryItem[]; levelChanges: FillLevelChange[] }> {
  if (data.unit !== 'serving') throw new DomainError('invalid', 'Invalid unit')
  let clearedPantryItems: ClearedPantryItem[] = []
  const row = await db.transaction(async (tx) => {
    const [item] = await tx
      .select()
      .from(pantryItems)
      .where(and(
        eq(pantryItems.id, data.pantryItemId),
        eq(pantryItems.userId, data.userId),
        eq(pantryItems.sourceType, 'recipe'),
        isNull(pantryItems.dateDeleted),
      ))
      .for('update')
    if (!item) throw new DomainError('not_found', 'Pantry item not found')
    if (item.recipeId == null) throw new DomainError('not_found', 'Recipe not found')
    // Without a positive servings made there is no per-serving size: refuse rather than log 0 kcal.
    if (!(Number(item.originalSizeAmount) > 0)) throw new DomainError('invalid', 'This prepared meal has no servings made. Edit it in your pantry before logging it.', { message: 'Prepared meal has no servings made' })
    const totals = await loadRecipeTotals([item.recipeId])
    const recipeTotal = totals.get(item.recipeId)
    if (!recipeTotal) throw new DomainError('not_found', 'Recipe not found')
    if (data.estimatedMacros && recipeTotal.nutritionComplete) throw new DomainError('invalid', 'Its nutrition is already computed, so it cannot be estimated', { message: 'Estimate not allowed' })
    const macros = data.estimatedMacros ?? preparedMealServingMacros(recipeTotal.total, Number(item.originalSizeAmount), data.amount)

    const stated = statedRemaining(data.pantryRemainingAmount, Number(item.currentSizeAmount), data.amount, item.fillLevel)
    const [after] = await tx
      .update(pantryItems)
      .set({ currentSizeAmount: stated !== null ? String(stated) : sql`GREATEST(0, ${pantryItems.currentSizeAmount} - ${String(data.amount)})` })
      .where(eq(pantryItems.id, item.id))
      .returning({ current: pantryItems.currentSizeAmount })
    clearedPantryItems = await clearUsedUpPantryItems(tx, data.userId, [item.id])

    const [inserted] = await tx
      .insert(foodLogEntries)
      .values({
        userId: data.userId,
        sourceType: 'prepared_meal',
        recipeId: item.recipeId,
        pantryItemId: item.id,
        pantryDeductedAmount: String(round2(Number(item.currentSizeAmount) - Number(after.current))),
        nameSnapshot: item.recipeNameSnapshot,
        nutritionStatus: recipeTotal.nutritionComplete ? 'complete' : data.estimatedMacros ? 'estimated' : 'incomplete',
        amount: String(data.amount),
        unit: 'serving',
        calories: String(macros.calories),
        protein: String(macros.protein),
        carbs: String(macros.carbs),
        fat: String(macros.fat),
        fiber: String(macros.fiber),
        logDate: data.logDate,
        mealSlot: data.mealSlot,
      })
      .returning()
    return inserted
  })
  // A Prepared Meal never has a Fill Level (ADR-0038), so there is nothing to change.
  return { ...mapEntry(row, null), clearedPantryItems: withLogEntry(clearedPantryItems, row.id), levelChanges: [] }
}

/**
 * The Daily Log for a single user-local day — a derived view (no daily_logs table). Returns the day's
 * live (non-deleted) entries oldest-first plus their summed macro total, computed on the fly from each
 * entry's frozen macros.
 */
export async function getDailyLog(userId: number, logDate: string): Promise<DailyLog> {
  const rows = await db
    .select()
    .from(foodLogEntries)
    .leftJoin(foods, eq(foodLogEntries.foodId, foods.id))
    .leftJoin(products, eq(foodLogEntries.productId, products.id))
    .where(and(
      eq(foodLogEntries.userId, userId),
      eq(foodLogEntries.logDate, logDate),
      isNull(foodLogEntries.dateDeleted),
    ))
    .orderBy(asc(foodLogEntries.dateAdded), asc(foodLogEntries.id))

  // A soft-deleted referent (dateDeleted set) is treated as absent: the entry stands on its frozen
  // macros with food = null, per the FoodLogEntry contract — never leak a hidden Food into the UI.
  const entries = rows.map((r) =>
    mapEntry(
      r.food_log_entries,
      r.foods && !r.foods.dateDeleted ? mapFood(r.foods) : null,
      r.products && !r.products.dateDeleted ? mapProduct(r.products) : null,
    )
  )
  return { logDate, entries, total: sumMacros(entries) }
}

/**
 * The distinct days in [from, to] (YYYY-MM-DD, inclusive) on which the user has at least one live entry,
 * oldest first. Drives the Daily Log calendar's dots; uses the (user_id, log_date, date_deleted) index.
 */
export async function getLoggedDates(userId: number, from: string, to: string): Promise<string[]> {
  const rows = await db
    .selectDistinct({ logDate: foodLogEntries.logDate })
    .from(foodLogEntries)
    .where(and(
      eq(foodLogEntries.userId, userId),
      gte(foodLogEntries.logDate, from),
      lte(foodLogEntries.logDate, to),
      isNull(foodLogEntries.dateDeleted),
    ))
    .orderBy(asc(foodLogEntries.logDate))
  return rows.map((r) => r.logDate)
}

export type UpdateFoodLogEntryData = {
  id: number
  userId: number
  amount?: number
  unit?: string
  mealSlot?: string
  logDate?: string
  // Also move the stock of the Pantry Item the entry took from, by the change in amount (option C, #261).
  updatePantry?: boolean
}

/**
 * Edit one of the user's log entries (#261). Meal Slot and Log Date change on their own and never touch the
 * macros. A changed amount or unit recomputes the five macros from the referent's current nutrition (the
 * ADR-0025 amendment: the dialog showed the diff first) and, with `updatePantry`, takes the difference from
 * the entry's Pantry Item or puts it back, in the pantry's unit. A missing, deleted or other user's pantry
 * item changes nothing there, and neither does a Fill Level item (no amount to apply). A soft-deleted
 * referent keeps the snapshot: amount and unit are refused, slot and date still move. The same unit rule as
 * logging applies. Throws not_found when the user has no such live entry.
 */
export async function updateFoodLogEntry(data: UpdateFoodLogEntryData): Promise<FoodLogEntry & { clearedPantryItems: ClearedPantryItem[]; levelChanges: FillLevelChange[] }> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(foodLogEntries)
      .where(and(eq(foodLogEntries.id, data.id), eq(foodLogEntries.userId, data.userId), isNull(foodLogEntries.dateDeleted)))
      // Lock the entry first, as delete and Undo do, then the pantry row: one lock order, no deadlock.
      .for('update')
    if (!row) throw new DomainError('not_found', 'Log entry not found')

    // A soft-deleted referent counts as absent: the entry stands on its snapshot.
    let food: Food | null = null
    let product: Product | null = null
    if (row.productId != null) {
      const [p] = await tx.select().from(products).where(and(eq(products.id, row.productId), isNull(products.dateDeleted)))
      if (p) product = mapProduct(p)
    } else if (row.foodId != null) {
      const [f] = await tx.select().from(foods).where(and(eq(foods.id, row.foodId), isNull(foods.dateDeleted)))
      if (f) food = mapFood(f)
    }
    const source = product ?? food

    const updates: Partial<typeof foodLogEntries.$inferInsert> = {}
    if (data.mealSlot !== undefined) updates.mealSlot = data.mealSlot
    if (data.logDate !== undefined) updates.logDate = data.logDate

    let clearedPantryItems: ClearedPantryItem[] = []
    const amount = data.amount ?? Number(row.amount)
    const unit = data.unit ?? row.unit ?? ''
    if (amount !== Number(row.amount) || unit !== (row.unit ?? '')) {
      if (!source) {
        throw new DomainError('invalid', row.sourceType === 'prepared_meal'
          ? "Amount can't be changed on a prepared meal entry. Slot, date and delete still work."
          : "Amount can't be changed because this food was deleted. Slot, date and delete still work.")
      }
      const [item] = row.pantryItemId == null ? [] : await tx
        .select()
        .from(pantryItems)
        .where(and(eq(pantryItems.id, row.pantryItemId), eq(pantryItems.userId, data.userId), isNull(pantryItems.dateDeleted)))
        .for('update')
      const allowed = allowedUnitsForFood(source)
      if (allowed.length > 0 && !allowed.includes(unit) && !(item?.currentSizeUnit && unitsForPantryItem(source, item.currentSizeUnit).includes(unit))) {
        throw new DomainError('invalid', 'Invalid unit')
      }
      const macros = roundedMacrosFor(source, amount, unit)
      if (macros === null) throw new DomainError('invalid', "That unit can't be worked out for this food", { message: 'Unit not resolvable' })
      // numeric(10,2) holds up to 99,999,999.99; a big amount in a big unit can pass the amount cap and still overflow a macro.
      if (Object.values(macros).some((m) => Math.abs(m) >= 1e8)) throw new DomainError('invalid', 'That amount is too large', { message: 'Macros overflow the column' })
      Object.assign(updates, {
        amount: String(amount),
        unit,
        nutritionStatus: 'complete' as const,
        calories: String(macros.calories),
        protein: String(macros.protein),
        carbs: String(macros.carbs),
        fat: String(macros.fat),
        fiber: String(macros.fiber),
      })

      if (data.updatePantry && item && item.fillLevel == null && item.currentSizeUnit) {
        const plan = planPantryChange(source, { amount: Number(row.amount), unit: row.unit ?? '' }, { amount, unit }, { amount: Number(item.currentSizeAmount), unit: item.currentSizeUnit })
        if (plan === null) throw new DomainError('invalid', "That unit cannot be converted to the pantry item's unit", { message: 'Unit not convertible to pantry item' })
        const change = String(Math.abs(plan.delta))
        const [after] = await tx
          .update(pantryItems)
          .set({ currentSizeAmount: plan.delta >= 0 ? sql`GREATEST(0, ${pantryItems.currentSizeAmount} - ${change})` : sql`${pantryItems.currentSizeAmount} + ${change}` })
          .where(eq(pantryItems.id, item.id))
          .returning({ current: pantryItems.currentSizeAmount })
        // Keep the stored deduction equal to what the entry now holds out of the pantry (old entries stay null).
        if (row.pantryDeductedAmount !== null) {
          updates.pantryDeductedAmount = String(Math.max(0, round2(Number(row.pantryDeductedAmount) + Number(item.currentSizeAmount) - Number(after.current))))
        }
        clearedPantryItems = await clearUsedUpPantryItems(tx, data.userId, [item.id])
      }
    }

    const [saved] = Object.keys(updates).length === 0
      ? [row]
      : await tx.update(foodLogEntries).set(updates).where(eq(foodLogEntries.id, row.id)).returning()
    return { ...mapEntry(saved, food, product), clearedPantryItems, levelChanges: [] }
  })
}

/**
 * The Pantry Item amount an entry took, in the item's unit: the stored deduction, else (an entry logged
 * before it was stored) the entry's own amount converted to the item's unit, null when that is not possible.
 */
async function legacyDeduction(tx: DbOrTx, entry: typeof foodLogEntries.$inferSelect, itemUnit: string | null): Promise<number | null> {
  if (entry.sourceType === 'prepared_meal') return itemUnit === 'serving' ? Number(entry.amount) : null
  if (!itemUnit) return null
  const sourceId = entry.productId ?? entry.foodId
  if (sourceId == null) return null
  const [row] = entry.productId != null
    ? await tx.select().from(products).where(eq(products.id, entry.productId))
    : await tx.select().from(foods).where(eq(foods.id, entry.foodId!))
  if (!row) return null
  const source = entry.productId != null ? mapProduct(row as typeof products.$inferSelect) : mapFood(row as typeof foods.$inferSelect)
  return convertFoodAmount(source, Number(entry.amount), entry.unit ?? '', itemUnit)
}

/** The entry's Pantry Item (the user's own, live or removed), row-locked for the transaction, when it holds Exact stock; otherwise null. */
async function exactPantryItemOf(tx: DbOrTx, entry: typeof foodLogEntries.$inferSelect) {
  if (entry.pantryItemId == null) return null
  const [item] = await tx
    .select()
    .from(pantryItems)
    .where(and(eq(pantryItems.id, entry.pantryItemId), eq(pantryItems.userId, entry.userId)))
    .for('update')
  return item && item.fillLevel == null ? item : null
}

/**
 * Soft-delete one of the user's log entries (sets `dateDeleted`). Returns false when there is no such
 * live entry for this user, so a missing id and someone else's id are indistinguishable (404).
 * The stock the entry took from its Pantry Item goes back in the same transaction (#565, ADR-0025
 * amendment). An item removed at 0 (#555) comes back; one the user deleted with stock left stays deleted.
 */
export async function deleteFoodLogEntry(id: number, userId: number): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [entry] = await tx
      .update(foodLogEntries)
      .set({ dateDeleted: new Date() })
      .where(and(eq(foodLogEntries.id, id), eq(foodLogEntries.userId, userId), isNull(foodLogEntries.dateDeleted)))
      .returning()
    if (!entry) return false
    const item = await exactPantryItemOf(tx, entry)
    if (!item) return true
    const wasUsedUp = item.dateDeleted !== null
    const current = Number(item.currentSizeAmount)
    if (wasUsedUp && current > 0) return true
    const revive = wasUsedUp ? { dateDeleted: null } : {}
    if (entry.pantryDeductedAmount !== null) {
      // Atomic add: the row is locked, and the SQL never works from a stale read.
      await tx.update(pantryItems).set({ currentSizeAmount: sql`${pantryItems.currentSizeAmount} + ${entry.pantryDeductedAmount}`, ...revive }).where(eq(pantryItems.id, item.id))
      return true
    }
    // Logged before the amount was stored: recompute, capped at the original size, and store what was
    // really added so Undo takes back exactly that.
    const next = planPantryRestore({
      deducted: null,
      legacyAmount: await legacyDeduction(tx, entry, item.currentSizeUnit),
      current,
      original: Number(item.originalSizeAmount),
    })
    await tx.update(foodLogEntries).set({ pantryDeductedAmount: String(round2(next - current)) }).where(eq(foodLogEntries.id, entry.id))
    if (next !== current) await tx.update(pantryItems).set({ currentSizeAmount: String(next), ...revive }).where(eq(pantryItems.id, item.id))
    return true
  })
}

/** Undo a soft-delete (clears `dateDeleted`) and takes the entry's stock out of its live Pantry Item again. Returns the entry, or null when the user has no deleted entry with this id. */
export async function restoreFoodLogEntry(id: number, userId: number): Promise<FoodLogEntry | null> {
  return db.transaction(async (tx) => {
    const rows = await tx
      .update(foodLogEntries)
      .set({ dateDeleted: null })
      .where(and(eq(foodLogEntries.id, id), eq(foodLogEntries.userId, userId), isNotNull(foodLogEntries.dateDeleted)))
      .returning()
    if (rows.length === 0) return null
    const entry = rows[0]
    const item = await exactPantryItemOf(tx, entry)
    if (item && item.dateDeleted === null) {
      const deducted = entry.pantryDeductedAmount !== null ? Number(entry.pantryDeductedAmount) : await legacyDeduction(tx, entry, item.currentSizeUnit)
      if (deducted !== null && deducted > 0) {
        await tx
          .update(pantryItems)
          .set({ currentSizeAmount: sql`GREATEST(0, ${pantryItems.currentSizeAmount} - ${String(deducted)})` })
          .where(eq(pantryItems.id, item.id))
        await clearUsedUpPantryItems(tx, userId, [item.id])
      }
    }
    const [foodRow] = entry.foodId
      ? await tx.select().from(foods).where(and(eq(foods.id, entry.foodId), isNull(foods.dateDeleted)))
      : []
    const [productRow] = entry.productId
      ? await tx.select().from(products).where(and(eq(products.id, entry.productId), isNull(products.dateDeleted)))
      : []
    return mapEntry(entry, foodRow ? mapFood(foodRow) : null, productRow ? mapProduct(productRow) : null)
  })
}

const SEARCH_LIMIT = 20

// Suggestions (#525): the most often logged items for a Meal Slot over the last 30 days, at most 8.
export const SUGGESTION_WINDOW_DAYS = 30
export const MAX_SUGGESTIONS = 8

/**
 * The user's suggested Foods and Products for one Meal Slot, most often logged first and, on a tie, the
 * most recently logged first. One aggregate query over this user's live entries in the window (it uses the
 * (user_id, log_date, date_deleted) index), grouped per item, with LIMIT. `last*` come from the item's
 * newest entry. Soft-deleted entries and items and Parent Foods are left out. A non-empty `phrase` keeps
 * only the items whose name matches, before the cap. No slot, no suggestions.
 * The window starts SUGGESTION_WINDOW_DAYS before the user's local `today` (YYYY-MM-DD, sent by the client),
 * the same day basis as `log_date`; without a valid one it falls back to the server's UTC date.
 */
async function getSuggestions(userId: number, slot: string | undefined, phrase: string, today?: string): Promise<LoggableSuggestion[]> {
  if (!slot) return []
  const base = today && /^\d{4}-\d{2}-\d{2}$/.test(today) && !Number.isNaN(Date.parse(today)) ? new Date(`${today}T00:00:00Z`) : new Date()
  base.setUTCDate(base.getUTCDate() - SUGGESTION_WINDOW_DAYS)
  const since = base.toISOString().slice(0, 10)
  const newestFirst = sql`ORDER BY ${foodLogEntries.dateAdded} DESC, ${foodLogEntries.id} DESC`
  const times = sql<number>`count(*)`
  const lastLogged = sql`max(${foodLogEntries.dateAdded})`
  const rows = await db
    .select({
      food: foods,
      product: products,
      lastAmount: sql<string>`(array_agg(${foodLogEntries.amount} ${newestFirst}))[1]`,
      lastUnit: sql<string | null>`(array_agg(${foodLogEntries.unit} ${newestFirst}))[1]`,
      lastLogDate: sql<string>`(array_agg(${foodLogEntries.logDate}::text ${newestFirst}))[1]`,
    })
    .from(foodLogEntries)
    .leftJoin(foods, eq(foodLogEntries.foodId, foods.id))
    .leftJoin(products, eq(foodLogEntries.productId, products.id))
    .where(and(
      eq(foodLogEntries.userId, userId),
      gte(foodLogEntries.logDate, since),
      isNull(foodLogEntries.dateDeleted),
      eq(foodLogEntries.mealSlot, slot),
      or(
        and(isNotNull(foodLogEntries.foodId), isNull(foods.dateDeleted), eq(foods.isParent, false), phrase ? buildWordAndCondition(phrase) ?? undefined : undefined),
        and(isNotNull(foodLogEntries.productId), isNull(products.dateDeleted), phrase ? ilike(products.name, `%${phrase}%`) : undefined),
      ),
    ))
    .groupBy(foods.id, products.id)
    .orderBy(desc(times), desc(lastLogged))
    .limit(MAX_SUGGESTIONS)
  return rows.map((r) => {
    const product = r.product ? mapProduct(r.product) : null
    const food = product == null && r.food ? mapFood(r.food) : null
    return { name: (product ?? food)!.name, food, product, lastAmount: Number(r.lastAmount), lastUnit: r.lastUnit, lastLogDate: r.lastLogDate, pantry: null, pantryTotal: null }
  })
}

type StockRow = { id: number; foodId: number | null; productId: number | null; amount: string | number; unit: string | null; fillLevel: FillLevel | null; expirationDate: Date | null; frozenDate: Date | null }

/**
 * Gives each suggestion its soonest-expiring stocked Pantry Item (no date last, then lowest id; the order
 * #539 uses), from the stock read searchLoggables already did, plus `pantryTotal`: the amount across all
 * its stocked batches, summed in the soonest batch's unit. A batch in another unit is converted with
 * convertFoodAmount; one that cannot convert (no Density or calibration) is left out, so the total is the
 * convertible amount only. A Product matches its own items; a Food the items with no Product.
 */
function attachStock(suggested: LoggableSuggestion[], stockRows: StockRow[]): LoggableSuggestion[] {
  const order = [...stockRows].sort((a, b) =>
    (a.expirationDate?.getTime() ?? Infinity) - (b.expirationDate?.getTime() ?? Infinity) || a.id - b.id)
  return suggested.map((s) => {
    const matches = order.filter((r) => (s.product ? r.productId === s.product.id : r.productId == null && r.foodId === s.food!.id))
    const item = matches[0]
    if (!item) return s
    const unit = item.unit ?? null
    const source = s.product ?? s.food!
    const pantryTotal = round2(matches.reduce((sum, r) => {
      const amount = Number(r.amount)
      if ((r.unit ?? null) === unit) return sum + amount
      if (!unit || !r.unit) return sum
      const converted = convertFoodAmount(source, amount, r.unit, unit)
      return converted === null ? sum : sum + converted
    }, 0))
    return {
      ...s,
      pantryTotal,
      pantry: {
        pantryItemId: item.id,
        name: s.name,
        food: s.food,
        product: s.product,
        amountLeft: Number(item.amount),
        unit: item.unit ?? null,
        fillLevel: item.fillLevel ?? null,
        expirationDate: item.expirationDate ? item.expirationDate.toISOString() : null,
        frozen: item.frozenDate != null,
      },
    }
  })
}

/**
 * The Log food search, in three groups (#539). `pantry`: one row per live Pantry Item of this user with
 * stock left (quantity > 0) whose Food or Product matches `q`, soonest-expiring first (no date last);
 * expired and frozen items are listed. `foods` and `products`: the other matches, so a Food or Product
 * the user has in stock appears only in `pantry` (a Product in the pantry does not lift its linked Food).
 * `suggested` (#525) comes first: see getSuggestions; it needs a `slot`.
 * An empty query returns only `suggested` and `pantry` (all stocked items), and nothing when both are empty.
 * A query of 1 or 2 characters (trimmed) returns only the pantry matches: the catalog is not searched
 * (a trigram index cannot serve it).
 *
 * Shape (#554): one uncorrelated read of the user's stocked ids, one pantry read joined to its Food or
 * Product, and the catalog reads with a LIMIT. No per-row correlated subquery.
 */
export async function searchLoggables(userId: number, q: string, slot?: string, today?: string): Promise<LoggableSearchResult> {
  const phrase = q.trim()
  // The suggestions run beside the stock read; they need nothing from it.
  const suggestedPromise = dbSpan('log.search.suggestions', () => getSuggestions(userId, slot, phrase, today))

  const stockWhere = and(
    eq(pantryItems.userId, userId),
    isNull(pantryItems.dateDeleted),
    sql`${pantryItems.currentSizeAmount} > 0`,
  )
  const stockRows = await dbSpan('log.search.stock', () => db
    .select({ id: pantryItems.id, foodId: pantryItems.foodId, productId: pantryItems.productId, amount: pantryItems.currentSizeAmount, unit: pantryItems.currentSizeUnit, fillLevel: pantryItems.fillLevel, expirationDate: pantryItems.expirationDate, frozenDate: pantryItems.frozenDate })
    .from(pantryItems)
    .where(stockWhere))
  const suggested = attachStock(await suggestedPromise, stockRows)
  const stockedFoodIds = [...new Set(stockRows.flatMap((r) => (r.foodId == null ? [] : [r.foodId])))]
  const stockedProductIds = [...new Set(stockRows.flatMap((r) => (r.productId == null ? [] : [r.productId])))]
  if (stockRows.length === 0 && !phrase) return { suggested, pantry: [], foods: [], products: [] }

  // 1-2 characters search the pantry only (see MIN_CATALOG_SEARCH_LENGTH).
  const searchCatalog = phrase.length >= MIN_CATALOG_SEARCH_LENGTH

  const foodMatch = phrase ? buildWordAndCondition(phrase) ?? undefined : undefined
  const productMatch = phrase ? ilike(products.name, `%${phrase}%`) : undefined
  const foodOrder = phrase ? buildRelevanceOrderBy(phrase) : [asc(foods.name)]

  const pantryRows = stockRows.length === 0 ? [] : await dbSpan('log.search.pantry', () => db
    .select({ item: pantryItems, food: foods, product: products })
    .from(pantryItems)
    .leftJoin(foods, eq(pantryItems.foodId, foods.id))
    .leftJoin(products, eq(pantryItems.productId, products.id))
    .where(and(
      stockWhere,
      or(
        and(isNotNull(pantryItems.productId), isNull(products.dateDeleted), productMatch),
        and(isNull(pantryItems.productId), isNotNull(pantryItems.foodId), isNull(foods.dateDeleted), foodMatch),
        // A Prepared Meal has no Food or Product: it matches by the Recipe name it was made under.
        and(eq(pantryItems.sourceType, 'recipe'), phrase ? ilike(pantryItems.recipeNameSnapshot, `%${phrase}%`) : undefined),
      ),
    ))
    .orderBy(sql`${pantryItems.expirationDate} ASC NULLS LAST`, asc(pantryItems.id))
    .limit(SEARCH_LIMIT))

  // Per-serving nutrition for each Prepared Meal row, from its Recipe's total (one batch read).
  const mealRecipeIds = [...new Set(pantryRows.flatMap(({ item }) => (item.sourceType === 'recipe' && item.recipeId != null ? [item.recipeId] : [])))]
  const recipeTotals = await dbSpan('log.search.recipeTotals', () => loadRecipeTotals(mealRecipeIds))

  // A name already shown under Suggested or In your pantry hides its whole group from Products (#574).
  const shownProductNames = new Set([
    ...suggested.flatMap((s) => (s.product ? [s.product.name.toLowerCase()] : [])),
    ...pantryRows.flatMap(({ item, product }) => (item.productId != null && product ? [product.name.toLowerCase()] : [])),
  ])

  const [foodRows, productRows] = searchCatalog
    ? await Promise.all([
        dbSpan('log.search.foods', () => db.select().from(foods)
          .where(and(isNull(foods.dateDeleted), foodMatch, stockedFoodIds.length ? notInArray(foods.id, stockedFoodIds) : undefined))
          .orderBy(...foodOrder).limit(SEARCH_LIMIT)),
        searchProductGroups(phrase, { userId, excludeIds: stockedProductIds, hiddenNames: shownProductNames }),
      ])
    : [[], []]

  // A suggested Food or Product is listed once, in the suggestions (a stocked one with its stock).
  const suggestedFoodIds = new Set(suggested.flatMap((s) => (s.food ? [s.food.id] : [])))
  const suggestedProductIds = new Set(suggested.flatMap((s) => (s.product ? [s.product.id] : [])))
  const inSuggested = (item: { productId: number | null; foodId: number | null }) =>
    item.productId != null ? suggestedProductIds.has(item.productId) : item.foodId != null && suggestedFoodIds.has(item.foodId)

  return {
    suggested,
    pantry: pantryRows.filter(({ item }) => !inSuggested(item)).map(({ item, food, product }) => {
      const mappedProduct = item.productId != null && product ? mapProduct(product) : null
      const mappedFood = mappedProduct == null && food ? mapFood(food) : null
      const recipeTotal = item.sourceType === 'recipe' && item.recipeId != null ? recipeTotals.get(item.recipeId) : undefined
      const preparedMeal = item.sourceType === 'recipe'
        ? {
            recipeId: item.recipeId!,
            perServing: preparedMealServingMacros(recipeTotal?.total ?? ZERO_MACROS, Number(item.originalSizeAmount), 1),
            nutritionStatus: recipeTotal?.nutritionComplete === true ? ('complete' as const) : ('incomplete' as const),
          }
        : null
      return {
        pantryItemId: item.id,
        name: item.sourceType === 'recipe' ? (item.recipeNameSnapshot ?? 'Prepared meal') : (mappedProduct ?? mappedFood)!.name,
        food: mappedFood,
        product: mappedProduct,
        amountLeft: Number(item.currentSizeAmount),
        unit: item.currentSizeUnit ?? null,
        fillLevel: item.fillLevel ?? null,
        expirationDate: item.expirationDate ? item.expirationDate.toISOString() : null,
        frozen: item.frozenDate != null,
        ...(preparedMeal ? { preparedMeal } : {}),
      }
    }),
    foods: foodRows.filter((f) => !suggestedFoodIds.has(f.id)).map(mapFood),
    products: productRows,
  }
}
