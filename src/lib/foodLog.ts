import { eq, and, isNull, isNotNull, asc, desc, ilike, sql, gte, lte } from 'drizzle-orm'
import { db } from '@/db'
import { foodLogEntries, foods, products, pantryItems } from '@/db/schema'
import type { Food } from '@/types/Food'
import type { Product } from '@/types/Product'
import type { DailyLog, FoodLogEntry, LoggableSearchResult, Macros } from '@/types/FoodLogEntry'
import { mapFood, mapProduct } from '@/lib/foodMappers'
import { buildWordAndCondition, buildRelevanceOrderBy } from '@/lib/foods'
import { allowedUnitsForFood, convertUnit } from '@/utils/unitConversion'
import { macrosFor } from '@/utils/foodNutrition'
import { ZERO_MACROS, sumMacros } from '@/utils/macros'
import { round2 } from '@/utils/number'

function mapEntry(row: typeof foodLogEntries.$inferSelect, food: Food | null, product: Product | null = null): FoodLogEntry {
  return {
    id: row.id,
    sourceType: row.sourceType,
    foodId: row.foodId ?? null,
    food,
    productId: row.productId ?? null,
    product,
    nutritionStatus: row.nutritionStatus,
    amount: Number(row.amount),
    unit: row.unit ?? null,
    calories: Number(row.calories),
    protein: Number(row.protein),
    carbs: Number(row.carbs),
    fat: Number(row.fat),
    fiber: Number(row.fiber),
    logDate: row.logDate,
    mealSlot: row.mealSlot ?? null,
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
  // Optional Meal Slot label snapshot; null/omitted logs the entry with no slot.
  mealSlot?: string | null
  // Optional Pantry Item to take from (D2/D11, ADR-0025 amendment). The converted amount is deducted in
  // the same transaction as the insert; nothing about the deduction is stored on the entry.
  pantryItemId?: number
}

export async function createFoodLogEntry(data: CreateFoodLogEntryData): Promise<FoodLogEntry> {
  // Resolve the source: a live Food or a live Product (both carry the Serving Definition, ADR-0028).
  let food: Food | null = null
  let product: Product | null = null
  if (data.productId != null) {
    const [productRow] = await db
      .select()
      .from(products)
      .where(and(eq(products.id, data.productId), isNull(products.dateDeleted)))
    if (!productRow) throw new Error('Product not found')
    product = mapProduct(productRow)
  } else {
    const [foodRow] = await db
      .select()
      .from(foods)
      .where(and(eq(foods.id, data.foodId!), isNull(foods.dateDeleted)))
    if (!foodRow) throw new Error('Food not found')
    food = mapFood(foodRow)
  }
  const source = (product ?? food)!

  // Reject a unit the source doesn't offer. An offered-but-uncalibrated custom unit still logs (zero
  // macros, per ADR-0025 — logging is never a dead end); an entirely unknown unit is a bad request.
  const allowed = allowedUnitsForFood(source)
  if (allowed.length > 0 && !allowed.includes(data.unit)) {
    throw new Error('Invalid unit')
  }

  const macros = computeFrozenMacros(source, data.amount, data.unit)

  const row = await db.transaction(async (tx) => {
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
      if (!item) throw new Error('Pantry item not found')
      const matches = product ? item.productId === product.id : item.foodId === food!.id
      if (!matches) throw new Error('Pantry item does not match')
      const converted = item.currentSizeUnit
        ? convertUnit({ value: data.amount, fromUnit: data.unit, toUnit: item.currentSizeUnit, density: source.density })
        : null
      if (converted === null) throw new Error('Unit not convertible to pantry item')
      // Atomic floor at 0: a short pantry is allowed and is not recorded (ADR-0025 amendment).
      await tx
        .update(pantryItems)
        .set({ currentSizeAmount: sql`GREATEST(0, ${pantryItems.currentSizeAmount} - ${String(Math.round(converted * 1e6) / 1e6)})` })
        .where(eq(pantryItems.id, item.id))
    }

    const [inserted] = await tx
      .insert(foodLogEntries)
      .values({
        pantryItemId: data.pantryItemId ?? null,
        userId: data.userId,
        sourceType: product ? 'product' : 'food',
        foodId: food ? food.id : null,
        productId: product ? product.id : null,
        amount: String(data.amount),
        unit: data.unit,
        calories: String(macros.calories),
        protein: String(macros.protein),
        carbs: String(macros.carbs),
        fat: String(macros.fat),
        fiber: String(macros.fiber),
        logDate: data.logDate,
        mealSlot: data.mealSlot ?? null,
      })
      .returning()
    return inserted
  })

  return mapEntry(row, food, product)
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

/**
 * Soft-delete one of the user's log entries (sets `dateDeleted`). Returns false when there is no such
 * live entry for this user, so a missing id and someone else's id are indistinguishable (404).
 * Pantry stock is never touched: the ledger is decoupled from the pantry (ADR-0025).
 */
export async function deleteFoodLogEntry(id: number, userId: number): Promise<boolean> {
  const rows = await db
    .update(foodLogEntries)
    .set({ dateDeleted: new Date() })
    .where(and(eq(foodLogEntries.id, id), eq(foodLogEntries.userId, userId), isNull(foodLogEntries.dateDeleted)))
    .returning({ id: foodLogEntries.id })
  return rows.length > 0
}

/** Undo a soft-delete (clears `dateDeleted`). Returns the entry, or null when the user has no deleted entry with this id. */
export async function restoreFoodLogEntry(id: number, userId: number): Promise<FoodLogEntry | null> {
  const rows = await db
    .update(foodLogEntries)
    .set({ dateDeleted: null })
    .where(and(eq(foodLogEntries.id, id), eq(foodLogEntries.userId, userId), isNotNull(foodLogEntries.dateDeleted)))
    .returning()
  if (rows.length === 0) return null
  const [foodRow] = rows[0].foodId
    ? await db.select().from(foods).where(and(eq(foods.id, rows[0].foodId), isNull(foods.dateDeleted)))
    : []
  const [productRow] = rows[0].productId
    ? await db.select().from(products).where(and(eq(products.id, rows[0].productId), isNull(products.dateDeleted)))
    : []
  return mapEntry(rows[0], foodRow ? mapFood(foodRow) : null, productRow ? mapProduct(productRow) : null)
}

const SEARCH_LIMIT = 20

/**
 * The Log food search: Foods and Products matching `q`, each flagged `inPantry` when the user has a live
 * pantry item with stock left (quantity > 0) of that exact Food or Product. A Product in the pantry does
 * not lift its linked Food. Expired and frozen items count. In-pantry rows sort first within each group,
 * then the Foods relevance order (Products: name). An empty query lists only what is in the pantry (Foods
 * and Products, by name), and nothing when the pantry has no stock.
 */
export async function searchLoggables(userId: number, q: string): Promise<LoggableSearchResult> {
  const phrase = q.trim()
  // Columns are written qualified: drizzle drops the table name in a single-table query, which would make
  // the outer "id" resolve to pantry_items.id inside the subquery.
  const stocked = (pantryColumn: 'food_id' | 'product_id', outerTable: 'foods' | 'products') =>
    sql<boolean>`EXISTS (
      SELECT 1 FROM pantry_items pi
      WHERE pi.user_id = ${userId}
        AND ${sql.raw(`pi.${pantryColumn}`)} = ${sql.raw(`"${outerTable}"."id"`)}
        AND pi.date_deleted IS NULL
        AND pi.current_size_amount > 0
    )`
  const foodInPantry = stocked('food_id', 'foods')
  const productInPantry = stocked('product_id', 'products')

  const foodWhere = phrase
    ? and(isNull(foods.dateDeleted), buildWordAndCondition(phrase) ?? undefined)
    : and(isNull(foods.dateDeleted), foodInPantry)
  const productWhere = phrase
    ? and(isNull(products.dateDeleted), ilike(products.name, `%${phrase}%`))
    : and(isNull(products.dateDeleted), productInPantry)

  const [foodRows, productRows] = await Promise.all([
    db
      .select({ row: foods, inPantry: foodInPantry })
      .from(foods)
      .where(foodWhere)
      .orderBy(desc(foodInPantry), ...(phrase ? buildRelevanceOrderBy(phrase) : [asc(foods.name)]))
      .limit(SEARCH_LIMIT),
    db
      .select({ row: products, inPantry: productInPantry })
      .from(products)
      .where(productWhere)
      .orderBy(desc(productInPantry), asc(products.name))
      .limit(SEARCH_LIMIT),
  ])

  return {
    foods: foodRows.map(({ row, inPantry }) => ({ ...mapFood(row), inPantry })),
    products: productRows.map(({ row, inPantry }) => ({ ...mapProduct(row), inPantry })),
  }
}
