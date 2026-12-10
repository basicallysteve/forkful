import { alias } from 'drizzle-orm/pg-core'
import { eq, isNull, isNotNull, and, or, inArray, lte, gt, asc, desc, sql, ilike } from 'drizzle-orm'
import { db } from '@/db'
import { pantryItems, foods, products, recipes, ingredients, shoppingListItems } from '@/db/schema'
import type { ClearedPantryItem, FillLevel, FillLevelChange, IngredientMatch, PantryItem, PantryMatchOption, PantryQueryOptions, PreparedMealDeduction } from '@forkful/core/types/PantryItem'
import type { Food } from '@forkful/core/types/Food'
import type { Product } from '@forkful/core/types/Product'
import { calculatePantryStatus } from '@forkful/core/utils/pantryStatus'
import { suggestPantryDeduction } from '@forkful/core/utils/pantryDeduction'
import { mapFood, mapProduct, parseMeasurements } from '@/lib/foodMappers'
import type { PantryGapStock } from '@forkful/core/utils/pantryGap'
import { estimateForLevel, FillLevelRequestError, levelChangeAfterUse, levelOneDown } from '@forkful/core/utils/fillLevel'
import { DomainError } from '@/lib/http/domainError'

const EXPIRING_SOON_THRESHOLD_DAYS = 7

function mapPantryItem(
  row: typeof pantryItems.$inferSelect,
  food?: Food,
  product?: Product,
  recipeShortId?: string | null,
  // The source Shopping List Item's Line Price, read through the provenance FK. numeric → string on read.
  purchaseLinePrice?: string | null
): PantryItem {
  const expirationDate = row.expirationDate ? new Date(row.expirationDate) : null
  const sourceType = (row.sourceType as 'food' | 'product' | 'recipe') ?? 'food'
  return {
    id: row.id,
    sourceType,
    food,
    product,
    recipeId: row.recipeId ?? null,
    recipeNameSnapshot: row.recipeNameSnapshot ?? null,
    recipeShortId: recipeShortId ?? null,
    shoppingListItemId: row.shoppingListItemId ?? null,
    // Surfaced by reading through shoppingListItemId, not stored on the pantry row.
    purchasePrice: purchaseLinePrice != null ? Number(purchaseLinePrice) : null,
    expirationDate,
    originalSize: {
      size: Number(row.originalSizeAmount),
      unit: row.originalSizeUnit ?? undefined,
    },
    currentSize: {
      size: Number(row.currentSizeAmount),
      unit: row.currentSizeUnit ?? undefined,
    },
    addedDate: row.addedDate ? new Date(row.addedDate) : new Date(),
    status: calculatePantryStatus(expirationDate),
    frozenDate: row.frozenDate ? new Date(row.frozenDate) : null,
    fillLevel: row.fillLevel ?? null,
  }
}


export async function getPantryItems(userId: number, options: PantryQueryOptions = {}): Promise<PantryItem[]> {
  try {
    const now = new Date()
    const cutoff = new Date(now)
    cutoff.setDate(cutoff.getDate() + EXPIRING_SOON_THRESHOLD_DAYS)

    const statusFilter = (() => {
      switch (options.status) {
        case 'expired':
          return and(isNotNull(pantryItems.expirationDate), lte(pantryItems.expirationDate, now))
        case 'expiring-soon':
          return and(
            isNotNull(pantryItems.expirationDate),
            gt(pantryItems.expirationDate, now),
            lte(pantryItems.expirationDate, cutoff)
          )
        case 'good':
          return or(isNull(pantryItems.expirationDate), gt(pantryItems.expirationDate, cutoff))
        default:
          return undefined
      }
    })()

    const dir = options.sortDir === 'desc' ? 'DESC' : 'ASC'
    const orderBy = (() => {
      switch (options.sortBy) {
        case 'name':
          return sql`COALESCE(${foods.name}, ${products.name}) ${sql.raw(dir)}`
        case 'addedDate':
          return options.sortDir === 'desc' ? desc(pantryItems.addedDate) : asc(pantryItems.addedDate)
        case 'expirationDate':
        case 'status':
        default:
          return sql`${pantryItems.expirationDate} ${sql.raw(dir)} NULLS LAST`
      }
    })()

    const rows = await db
      .select()
      .from(pantryItems)
      .leftJoin(foods, eq(pantryItems.foodId, foods.id))
      .leftJoin(products, eq(pantryItems.productId, products.id))
      .leftJoin(recipes, and(eq(pantryItems.recipeId, recipes.id), isNull(recipes.dateDeleted), or(eq(recipes.isPublic, 1), eq(recipes.userId, userId))))
      // Provenance link to the source Shopping List Item, so purchase price surfaces through the FK.
      .leftJoin(shoppingListItems, eq(pantryItems.shoppingListItemId, shoppingListItems.id))
      .where(
        and(
          eq(pantryItems.userId, userId),
          isNull(pantryItems.dateDeleted),
          or(isNull(pantryItems.productId), isNull(products.dateDeleted)),
          statusFilter,
          options.search
            ? or(ilike(foods.name, `%${options.search}%`), ilike(products.name, `%${options.search}%`))
            : undefined,
        )
      )
      .orderBy(orderBy)

    return rows.map(row => mapPantryItem(
      row.pantry_items,
      row.foods ? mapFood(row.foods) : undefined,
      row.products ? mapProduct(row.products) : undefined,
      row.recipes?.shortId ?? null,
      row.shopping_list_items?.linePrice ?? null
    ))
  } catch (err) {
    console.error('getPantryItems failed:', err)
    return []
  }
}

export async function getExpiringPantryItems(userId: number, limit = 5): Promise<PantryItem[]> {
  try {
    const cutoff = new Date()
    cutoff.setDate(cutoff.getDate() + EXPIRING_SOON_THRESHOLD_DAYS)
    const rows = await db
      .select()
      .from(pantryItems)
      .leftJoin(foods, eq(pantryItems.foodId, foods.id))
      .leftJoin(products, eq(pantryItems.productId, products.id))
      .leftJoin(recipes, and(eq(pantryItems.recipeId, recipes.id), isNull(recipes.dateDeleted), or(eq(recipes.isPublic, 1), eq(recipes.userId, userId))))
      // Provenance link to the source Shopping List Item, so purchase price surfaces through the FK.
      .leftJoin(shoppingListItems, eq(pantryItems.shoppingListItemId, shoppingListItems.id))
      .where(
        and(
          eq(pantryItems.userId, userId),
          isNull(pantryItems.dateDeleted),
          or(isNull(pantryItems.productId), isNull(products.dateDeleted)),
          lte(pantryItems.expirationDate, cutoff)
        )
      )
      .orderBy(asc(pantryItems.expirationDate))
      .limit(limit)
    return rows.map(row => mapPantryItem(
      row.pantry_items,
      row.foods ? mapFood(row.foods) : undefined,
      row.products ? mapProduct(row.products) : undefined,
      row.recipes?.shortId ?? null,
      row.shopping_list_items?.linePrice ?? null
    ))
  } catch {
    return []
  }
}

export async function getPantryItemById(id: number, userId: number, opts: { includeDeleted?: boolean } = {}): Promise<PantryItem | null> {
  try {
    const [row] = await db
      .select()
      .from(pantryItems)
      .leftJoin(foods, eq(pantryItems.foodId, foods.id))
      .leftJoin(products, eq(pantryItems.productId, products.id))
      .leftJoin(recipes, and(eq(pantryItems.recipeId, recipes.id), isNull(recipes.dateDeleted), or(eq(recipes.isPublic, 1), eq(recipes.userId, userId))))
      // Provenance link to the source Shopping List Item, so purchase price surfaces through the FK.
      .leftJoin(shoppingListItems, eq(pantryItems.shoppingListItemId, shoppingListItems.id))
      .where(
        and(
          eq(pantryItems.id, id),
          eq(pantryItems.userId, userId),
          opts.includeDeleted ? undefined : isNull(pantryItems.dateDeleted),
          or(isNull(pantryItems.productId), isNull(products.dateDeleted)),
        )
      )
    if (!row) return null
    return mapPantryItem(
      row.pantry_items,
      row.foods ? mapFood(row.foods) : undefined,
      row.products ? mapProduct(row.products) : undefined,
      row.recipes?.shortId ?? null,
      row.shopping_list_items?.linePrice ?? null
    )
  } catch (err) {
    console.error('getPantryItemById failed:', err)
    return null
  }
}

export type CreatePantryItemData = {
  userId: number
  sourceType?: 'food' | 'product' | 'recipe'
  foodId?: number
  productId?: number
  recipeId?: number
  recipeNameSnapshot?: string
  expirationDate?: Date | null
  originalSizeAmount: number
  originalSizeUnit?: string
  // Optional only with a fillLevel, where it defaults to the level's estimate (ADR-0038).
  currentSizeAmount?: number
  currentSizeUnit?: string
  fillLevel?: FillLevel | null
}

export async function createPantryItem(data: CreatePantryItemData): Promise<PantryItem> {
  const sourceType = data.sourceType ?? (data.recipeId ? 'recipe' : data.foodId ? 'food' : 'product')
  const fillLevel = data.fillLevel ?? null
  if (fillLevel && sourceType === 'recipe') throw new FillLevelRequestError('A Prepared Meal has no Fill Level')
  const currentSizeAmount = data.currentSizeAmount ?? (fillLevel ? estimateForLevel(data.originalSizeAmount, fillLevel) : undefined)
  if (currentSizeAmount === undefined) throw new FillLevelRequestError('currentSizeAmount is required')
  const [row] = await db.insert(pantryItems).values({
    userId: data.userId,
    sourceType,
    foodId: data.foodId ?? null,
    productId: data.productId ?? null,
    recipeId: data.recipeId ?? null,
    recipeNameSnapshot: data.recipeNameSnapshot ?? null,
    expirationDate: data.expirationDate ?? null,
    originalSizeAmount: String(data.originalSizeAmount),
    originalSizeUnit: data.originalSizeUnit,
    currentSizeAmount: String(currentSizeAmount),
    currentSizeUnit: data.currentSizeUnit,
    fillLevel,
  }).returning()
  const item = await getPantryItemById(row.id, data.userId)
  if (!item) throw new Error('Failed to create pantry item')
  return item
}

export type UpdatePantryItemData = Partial<Omit<CreatePantryItemData, 'userId' | 'foodId' | 'productId' | 'sourceType' | 'fillLevel'>> & {
  frozenDate?: Date | null
  // 'empty' uses the item up and removes it (#555); null is back to Exact and needs currentSizeAmount.
  fillLevel?: FillLevel | 'empty' | null
}

export type DbOrTx = Pick<typeof db, 'select' | 'update'>

// A Pantry Item whose size has reached 0 is used up: soft-delete it in the same transaction as the write
// that emptied it (#555). Only live items at or below 0 are touched, so a partial decrement never deletes.
// Returns the removed items (id and display name) for the API response; CONTEXT.md, Pantry Item.
export async function clearUsedUpPantryItems(tx: DbOrTx, userId: number, ids: number[]): Promise<ClearedPantryItem[]> {
  if (ids.length === 0) return []
  const usedUp = and(
    inArray(pantryItems.id, ids),
    eq(pantryItems.userId, userId),
    isNull(pantryItems.dateDeleted),
    lte(pantryItems.currentSizeAmount, '0'),
  )
  const rows = await tx
    .select({ id: pantryItems.id, recipeName: pantryItems.recipeNameSnapshot, foodName: foods.name, productName: products.name })
    .from(pantryItems)
    .leftJoin(foods, eq(pantryItems.foodId, foods.id))
    .leftJoin(products, eq(pantryItems.productId, products.id))
    .where(usedUp)
  if (rows.length === 0) return []
  await tx.update(pantryItems).set({ dateDeleted: new Date() }).where(usedUp)
  return rows.map((r) => ({ id: r.id, name: r.recipeName ?? r.foodName ?? r.productName ?? 'item' }))
}

// What a Fill Level item looked like before a deduction: read it first, apply the deduction, then hand
// the result to applyFillLevelChanges. Exact items are not included (they never change level).
export type FillLevelBefore = { id: number; name: string; level: FillLevel; original: number }

export async function readFillLevelItems(tx: DbOrTx, userId: number, ids: number[]): Promise<FillLevelBefore[]> {
  if (ids.length === 0) return []
  const rows = await tx
    .select({ id: pantryItems.id, level: pantryItems.fillLevel, original: pantryItems.originalSizeAmount, recipeName: pantryItems.recipeNameSnapshot, foodName: foods.name, productName: products.name })
    .from(pantryItems)
    .leftJoin(foods, eq(pantryItems.foodId, foods.id))
    .leftJoin(products, eq(pantryItems.productId, products.id))
    .where(and(inArray(pantryItems.id, ids), eq(pantryItems.userId, userId), isNull(pantryItems.dateDeleted), isNotNull(pantryItems.fillLevel)))
    .orderBy(asc(pantryItems.id))
  return rows.map((r) => ({ id: r.id, name: r.recipeName ?? r.foodName ?? r.productName ?? 'item', level: r.level!, original: Number(r.original) }))
}

// After the deduction ran: move each Fill Level item to its new level (ADR-0038) and report the changes.
// An item with nothing left is skipped; clearUsedUpPantryItems removes it (#555).
export async function applyFillLevelChanges(tx: DbOrTx, before: FillLevelBefore[]): Promise<FillLevelChange[]> {
  const changes: FillLevelChange[] = []
  for (const item of before) {
    const [{ current }] = await tx.select({ current: pantryItems.currentSizeAmount }).from(pantryItems).where(eq(pantryItems.id, item.id))
    const change = levelChangeAfterUse(item.level, Number(current), item.original)
    if (!change) continue
    await tx.update(pantryItems).set({ fillLevel: change.to }).where(eq(pantryItems.id, item.id))
    changes.push({ pantryItemId: item.id, name: item.name, from: item.level, ...change })
  }
  return changes
}

// Fill Level items whose unit doesn't convert to the recipe's: nothing is subtracted, the level takes the
// one-down suggestion and the User confirms it in the Level Check (#611). Exact items are ignored.
export async function applyLevelOnlyChanges(tx: DbOrTx, before: FillLevelBefore[]): Promise<FillLevelChange[]> {
  const changes: FillLevelChange[] = []
  for (const item of before) {
    const to = levelOneDown(item.level)
    await tx.update(pantryItems).set({ fillLevel: to }).where(eq(pantryItems.id, item.id))
    changes.push({ pantryItemId: item.id, name: item.name, from: item.level, to, needsCheck: true })
  }
  return changes
}

export async function updatePantryItem({ id, userId, data }: { id: number; userId: number; data: UpdatePantryItemData }): Promise<(PantryItem & { clearedPantryItems: ClearedPantryItem[] }) | null> {
  const updates: Partial<typeof pantryItems.$inferInsert> = {}
  if (data.expirationDate !== undefined) updates.expirationDate = data.expirationDate ?? null
  if (data.originalSizeAmount !== undefined) updates.originalSizeAmount = String(data.originalSizeAmount)
  if (data.originalSizeUnit !== undefined) updates.originalSizeUnit = data.originalSizeUnit
  if (data.currentSizeAmount !== undefined) updates.currentSizeAmount = String(data.currentSizeAmount)
  if (data.currentSizeUnit !== undefined) updates.currentSizeUnit = data.currentSizeUnit
  if (data.frozenDate !== undefined) updates.frozenDate = data.frozenDate ?? null
  if (data.fillLevel === null) {
    if (data.currentSizeAmount === undefined) throw new FillLevelRequestError('currentSizeAmount is required to go back to Exact')
    updates.fillLevel = null
  } else if (data.fillLevel) {
    const [row] = await db
      .select({ sourceType: pantryItems.sourceType, originalSizeAmount: pantryItems.originalSizeAmount })
      .from(pantryItems)
      .where(and(eq(pantryItems.id, id), eq(pantryItems.userId, userId), isNull(pantryItems.dateDeleted)))
    if (!row) return null
    if (row.sourceType === 'recipe') throw new FillLevelRequestError('A Prepared Meal has no Fill Level')
    if (data.fillLevel === 'empty') {
      updates.currentSizeAmount = '0'
    } else {
      updates.fillLevel = data.fillLevel
      // A level change resets the estimate unless the request brings its own amount (switching from Exact).
      if (data.currentSizeAmount === undefined) {
        updates.currentSizeAmount = String(estimateForLevel(data.originalSizeAmount ?? Number(row.originalSizeAmount), data.fillLevel))
      }
    }
  }
  if (Object.keys(updates).length === 0) {
    const item = await getPantryItemById(id, userId)
    return item && { ...item, clearedPantryItems: [] }
  }
  const cleared = await db.transaction(async (tx) => {
    const updated = await tx.update(pantryItems).set(updates).where(
      and(eq(pantryItems.id, id), eq(pantryItems.userId, userId), isNull(pantryItems.dateDeleted))
    ).returning({ id: pantryItems.id })
    return updates.currentSizeAmount !== undefined ? clearUsedUpPantryItems(tx, userId, updated.map((r) => r.id)) : []
  })
  const item = await getPantryItemById(id, userId, { includeDeleted: cleared.length > 0 })
  return item && { ...item, clearedPantryItems: cleared }
}

// Undo for a used-up removal: clears dateDeleted on the user's own item, keeping its size (0) as it was.
export async function restorePantryItem(id: number, userId: number): Promise<PantryItem | null> {
  const restored = await db
    .update(pantryItems)
    .set({ dateDeleted: null })
    .where(and(eq(pantryItems.id, id), eq(pantryItems.userId, userId), isNotNull(pantryItems.dateDeleted)))
    .returning({ id: pantryItems.id })
  return restored.length > 0 ? getPantryItemById(id, userId) : null
}

export async function deletePantryItem(id: number, userId: number): Promise<boolean> {
  const updated = await db
    .update(pantryItems)
    .set({ dateDeleted: new Date() })
    .where(and(eq(pantryItems.id, id), eq(pantryItems.userId, userId)))
    .returning()
  return updated.length > 0
}

export async function deletePantryItems(ids: number[], userId: number): Promise<number[]> {
  if (ids.length === 0) return []
  const updated = await db
    .update(pantryItems)
    .set({ dateDeleted: new Date() })
    .where(and(inArray(pantryItems.id, ids), eq(pantryItems.userId, userId)))
    .returning()
  return updated.map(item => item.id)
}

// One Pantry Item's stock that covers a Food: either the Food itself or a Product whose parentFoodId
// is that Food (ADR-0027). Extends PantryGapStock so the shopping-list gap-fill can consume it directly.
export type StockEntry = PantryGapStock & {
  pantryItemId: number
  userId: number
  name: string
  expirationDate: Date | null
  fillLevel: FillLevel | null
}

// The one lookup of Pantry stock by Food: food-sourced stock first, then product-sourced stock via
// products.parentFoodId, for every given user. Soft-deleted pantry items and products are skipped.
// Hierarchy Match (CONTEXT.md, #508) lives only here: a requested Parent Food is also met by stock of
// its live Child Foods; a Child or Standalone Food matches only itself, so siblings never match.
// Results stay keyed by the REQUESTED food id, and each entry keeps its own name and unit. A stock item
// that meets several requested ids (e.g. "Chicken" and "Chicken Thigh" in one recipe) appears under each.
export async function getPantryStockByFood(
  userIds: number[],
  foodIds: number[],
): Promise<Map<number, StockEntry[]>> {
  const stockByFood = new Map<number, StockEntry[]>()
  if (userIds.length === 0 || foodIds.length === 0) return stockByFood

  const addStock = (foodId: number, entry: StockEntry) => {
    const existing = stockByFood.get(foodId)
    if (existing) existing.push(entry)
    else stockByFood.set(foodId, [entry])
  }

  // stock Food id -> the requested ids it meets: itself, plus each requested Parent Food it is a Child of
  const parent = alias(foods, 'parent_food')
  const childRows = await db
    .select({ id: foods.id, parentId: foods.parentFoodId })
    .from(foods)
    .innerJoin(parent, eq(foods.parentFoodId, parent.id))
    .where(and(
      inArray(foods.parentFoodId, foodIds),
      isNull(foods.dateDeleted),
      eq(parent.isParent, true),
      isNull(parent.dateDeleted),
    ))
  const requested = new Map<number, number[]>()
  const meet = (stockFoodId: number, requestedId: number) => {
    const list = requested.get(stockFoodId)
    if (!list) requested.set(stockFoodId, [requestedId])
    else if (!list.includes(requestedId)) list.push(requestedId)
  }
  for (const id of foodIds) meet(id, id)
  for (const c of childRows) if (c.parentId != null) meet(c.id, c.parentId)
  const stockFoodIds = [...requested.keys()]

  const foodRows = await db
    .select()
    .from(pantryItems)
    .innerJoin(foods, eq(pantryItems.foodId, foods.id))
    .where(and(
      inArray(pantryItems.userId, userIds),
      isNull(pantryItems.dateDeleted),
      isNull(foods.dateDeleted),
      inArray(pantryItems.foodId, stockFoodIds),
    ))

  const productRows = await db
    .select()
    .from(pantryItems)
    .innerJoin(products, eq(pantryItems.productId, products.id))
    .where(and(
      inArray(pantryItems.userId, userIds),
      isNull(pantryItems.dateDeleted),
      isNull(products.dateDeleted),
      inArray(products.parentFoodId, stockFoodIds),
    ))

  for (const r of foodRows) {
    const entry: StockEntry = {
      pantryItemId: r.pantry_items.id,
      userId: r.pantry_items.userId,
      name: r.foods.name,
      expirationDate: r.pantry_items.expirationDate ? new Date(r.pantry_items.expirationDate) : null,
      fillLevel: r.pantry_items.fillLevel,
      amount: Number(r.pantry_items.currentSizeAmount),
      unit: r.pantry_items.currentSizeUnit ?? r.foods.servingUnit ?? 'g',
      density: r.foods.density != null ? Number(r.foods.density) : undefined,
      measurements: parseMeasurements(r.foods.measurements),
    }
    for (const id of requested.get(r.foods.id) ?? []) addStock(id, entry)
  }
  for (const r of productRows) {
    // The query restricts parentFoodId to stockFoodIds, so it is non-null here; guard for the type.
    if (r.products.parentFoodId == null) continue
    const entry: StockEntry = {
      pantryItemId: r.pantry_items.id,
      userId: r.pantry_items.userId,
      name: r.products.name,
      expirationDate: r.pantry_items.expirationDate ? new Date(r.pantry_items.expirationDate) : null,
      fillLevel: r.pantry_items.fillLevel,
      amount: Number(r.pantry_items.currentSizeAmount),
      unit: r.pantry_items.currentSizeUnit ?? r.products.servingUnit ?? 'g',
      density: r.products.density != null ? Number(r.products.density) : undefined,
      measurements: parseMeasurements(r.products.measurements),
    }
    for (const id of requested.get(r.products.parentFoodId) ?? []) addStock(id, entry)
  }

  return stockByFood
}

export async function getIngredientPantryMatches(
  recipeShortId: string,
  userId: number
): Promise<IngredientMatch[] | null> {
  const [recipe] = await db
    .select({ id: recipes.id })
    .from(recipes)
    .where(and(
      eq(recipes.shortId, recipeShortId),
      isNull(recipes.dateDeleted),
      or(eq(recipes.userId, userId), eq(recipes.isPublic, 1)),
    ))

  if (!recipe) return null

  const ingredientRows = await db
    .select()
    .from(ingredients)
    .innerJoin(foods, eq(ingredients.foodId, foods.id))
    .where(and(eq(ingredients.recipeId, recipe.id), isNull(ingredients.dateDeleted)))

  if (ingredientRows.length === 0) return []

  const foodIds = ingredientRows.map(r => r.foods.id)
  const now = new Date()
  const soonCutoff = new Date(now)
  soonCutoff.setDate(soonCutoff.getDate() + EXPIRING_SOON_THRESHOLD_DAYS)

  const stockByFood = await getPantryStockByFood([userId], foodIds)

  const ingredientMatches = ingredientRows.map(({ ingredients: ing, foods: food }) => {
    const ingredientUnit = ing.servingUnit ?? food.servingUnit ?? 'g'
    const ingredientQty = Number(ing.quantity)
    const foodMeasurements = parseMeasurements(food.measurements)

    const buildMatch = (entry: StockEntry): PantryMatchOption => {
      const currentSizeAmount = entry.amount
      const exp = entry.expirationDate
      const isExpiringSoon = exp ? exp > now && exp <= soonCutoff : false

      const { canAutoConvert, suggestedDeductAmount } = suggestPantryDeduction({
        ingredientQuantity: ingredientQty,
        ingredientUnit,
        ingredientMeasurements: foodMeasurements,
        pantryAmount: currentSizeAmount,
        pantryUnit: entry.unit,
        pantryMeasurements: entry.measurements,
        density: entry.density ?? (food.density ? Number(food.density) : undefined),
      })

      return {
        pantryItemId: entry.pantryItemId,
        itemName: entry.name,
        currentSize: { size: currentSizeAmount, unit: entry.unit },
        fillLevel: entry.fillLevel,
        expirationDate: exp,
        isExpiringSoon,
        canAutoConvert,
        suggestedDeductAmount,
      }
    }

    const pantryMatches: PantryMatchOption[] = (stockByFood.get(food.id) ?? []).map(buildMatch)

    // Surface soonest-expiring first; items with no expiry go last
    pantryMatches.sort((a, b) => {
      if (!a.expirationDate && !b.expirationDate) return 0
      if (!a.expirationDate) return 1
      if (!b.expirationDate) return -1
      return a.expirationDate.getTime() - b.expirationDate.getTime()
    })

    return {
      ingredientFoodId: food.id,
      ingredientFoodName: food.name,
      ingredientQuantity: ingredientQty,
      ingredientUnit,
      pantryMatches,
    }
  })

  return ingredientMatches
}

export async function createPreparedMeal({
  userId,
  recipeShortId,
  servings,
  expirationDate,
  deductions,
  levelOnlyPantryItemIds = [],
}: {
  userId: number
  recipeShortId: string
  servings: number
  expirationDate?: Date | null
  deductions: PreparedMealDeduction[]
  levelOnlyPantryItemIds?: number[]
}): Promise<PantryItem & { clearedPantryItems: ClearedPantryItem[]; levelChanges: FillLevelChange[] }> {
  const [recipe] = await db
    .select({ id: recipes.id, name: recipes.name })
    .from(recipes)
    .where(and(
      eq(recipes.shortId, recipeShortId),
      isNull(recipes.dateDeleted),
      or(eq(recipes.userId, userId), eq(recipes.isPublic, 1)),
    ))

  if (!recipe) throw new DomainError('not_found', 'Recipe not found')

  const item = await createPantryItem({
    userId,
    sourceType: 'recipe',
    recipeId: recipe.id,
    recipeNameSnapshot: recipe.name,
    originalSizeAmount: servings,
    originalSizeUnit: 'serving',
    currentSizeAmount: servings,
    currentSizeUnit: 'serving',
    expirationDate: expirationDate ?? null,
  })

  // Apply deductions atomically, each floored at 0, and remove any item the deductions used up (#555).
  const { cleared, levelChanges } = await db.transaction(async (tx) => {
    const touched = [...new Set(deductions.filter((d) => d.amount > 0).map((d) => d.pantryItemId))]
    const before = await readFillLevelItems(tx, userId, touched)
    for (const { pantryItemId, amount } of deductions) {
      if (amount <= 0) continue
      await tx
        .update(pantryItems)
        .set({ currentSizeAmount: sql`GREATEST(0, ${pantryItems.currentSizeAmount} - ${String(amount)})` })
        .where(and(eq(pantryItems.id, pantryItemId), eq(pantryItems.userId, userId), isNull(pantryItems.dateDeleted)))
    }
    const levelChanges = await applyFillLevelChanges(tx, before)
    const levelOnly = await readFillLevelItems(tx, userId, levelOnlyPantryItemIds.filter((id) => !touched.includes(id)))
    levelChanges.push(...await applyLevelOnlyChanges(tx, levelOnly))
    return { cleared: await clearUsedUpPantryItems(tx, userId, touched), levelChanges }
  })

  return { ...item, clearedPantryItems: cleared, levelChanges }
}
