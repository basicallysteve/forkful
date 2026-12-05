import { eq, isNull, and, ilike, asc, desc, inArray, notInArray } from 'drizzle-orm'
import { db } from '@/db'
import { products, pantryItems, foodLogEntries } from '@/db/schema'
import type { Product } from '@/types/Product'
import { toSlug } from '@/utils/slug'
import { mapProduct } from '@/lib/foodMappers'
import { dbSpan } from '@/lib/sentry/dbSpan'
import { collapseProductVariants, PRODUCT_POOL_LIMIT } from '@/lib/productVariants'

export type ProductQueryOptions = {
  search?: string
  sortBy?: 'name' | 'calories'
  sortDir?: 'asc' | 'desc'
}

/** Rows a product listing (no search) returns (#574). */
export const PRODUCT_LIST_LIMIT = 20

/**
 * Product search (#574): a pool of the first PRODUCT_POOL_LIMIT live matches in name order (Postgres walks
 * products_name_idx and stops early for a common term), collapsed to one row per name with a variant count.
 * A variant the user has used (pantry or log) represents its group; without `userId` the newest does.
 * `excludeIds` drops products (the user's stocked ones) from the pool.
 * `hiddenNames` (lower-cased) hides whole name groups already shown elsewhere.
 */
export async function searchProductGroups(
  term: string,
  opts: { userId?: number; excludeIds?: number[]; hiddenNames?: ReadonlySet<string> } = {},
): Promise<Product[]> {
  const rows = await dbSpan('products.search', () => db.select().from(products)
    .where(and(
      isNull(products.dateDeleted),
      ilike(products.name, `%${term}%`),
      opts.excludeIds?.length ? notInArray(products.id, opts.excludeIds) : undefined,
    ))
    .orderBy(asc(products.name), asc(products.id))
    .limit(PRODUCT_POOL_LIMIT))
  const pool = rows.map(mapProduct)
  const used = new Set<number>()
  if (opts.userId != null && pool.length > 1) {
    const ids = pool.map((p) => p.id)
    const [pantry, logged] = await Promise.all([
      db.selectDistinct({ id: pantryItems.productId }).from(pantryItems)
        .where(and(eq(pantryItems.userId, opts.userId), isNull(pantryItems.dateDeleted), inArray(pantryItems.productId, ids))),
      db.selectDistinct({ id: foodLogEntries.productId }).from(foodLogEntries)
        .where(and(eq(foodLogEntries.userId, opts.userId), inArray(foodLogEntries.productId, ids))),
    ])
    for (const r of [...pantry, ...logged]) if (r.id != null) used.add(r.id)
  }
  return collapseProductVariants(pool, used, undefined, opts.hiddenNames)
}

export async function getProducts(options: ProductQueryOptions & { userId?: number } = {}): Promise<Product[]> {
  try {
    if (options.search) return await searchProductGroups(options.search, { userId: options.userId })

    const orderByCol = options.sortBy === 'calories' ? products.calories : products.name
    const orderBy = options.sortDir === 'desc' ? desc(orderByCol) : asc(orderByCol)
    const rows = await dbSpan('products.list', () =>
      db.select().from(products).where(isNull(products.dateDeleted)).orderBy(orderBy).limit(PRODUCT_LIST_LIMIT))
    return rows.map(mapProduct)
  } catch {
    return []
  }
}

export async function getProductBySlug(slug: string): Promise<Product | null> {
  const [row] = await db.select().from(products).where(and(eq(products.slug, slug), isNull(products.dateDeleted)))
  return row ? mapProduct(row) : null
}

export async function getProductById(id: number): Promise<Product | null> {
  const [row] = await db.select().from(products).where(and(eq(products.id, id), isNull(products.dateDeleted)))
  return row ? mapProduct(row) : null
}

export async function getProductByBarcode(barcode: string): Promise<Product | null> {
  const [row] = await db.select().from(products).where(and(eq(products.barcode, barcode), isNull(products.dateDeleted)))
  return row ? mapProduct(row) : null
}

export async function getProductByExternalId(externalId: string): Promise<Product | null> {
  const [row] = await db.select().from(products).where(and(eq(products.externalId, externalId), isNull(products.dateDeleted)))
  return row ? mapProduct(row) : null
}

export async function createProduct(data: Omit<Product, 'id'>): Promise<Product> {
  const [row] = await db.insert(products).values({
    name: data.name,
    slug: toSlug(data.name),
    barcode: data.barcode ?? null,
    externalId: data.externalId ?? null,
    parentFoodId: data.parentFoodId ?? null,
    calories: data.calories ?? 0,
    protein: String(data.protein ?? 0),
    carbs: String(data.carbs ?? 0),
    fat: String(data.fat ?? 0),
    fiber: String(data.fiber ?? 0),
    servingSize: String(data.servingSize ?? 1),
    servingUnit: data.servingUnit,
    measurements: data.measurements ?? [],
    density: data.density != null ? String(data.density) : null,
    saturatedFat: data.saturatedFat != null ? String(data.saturatedFat) : null,
    sugar: data.sugar != null ? String(data.sugar) : null,
    sodium: data.sodium != null ? String(data.sodium) : null,
    source: data.source ?? 'manual',
  }).returning()
  return mapProduct(row)
}

export async function updateProduct(id: number, data: Partial<Omit<Product, 'id'>>): Promise<Product | null> {
  const updates: Partial<typeof products.$inferInsert> = {}
  if (data.name !== undefined) {
    updates.name = data.name
    updates.slug = toSlug(data.name)
  }
  if (data.barcode !== undefined) updates.barcode = data.barcode ?? null
  if (data.externalId !== undefined) updates.externalId = data.externalId ?? null
  if (data.parentFoodId !== undefined) updates.parentFoodId = data.parentFoodId ?? null
  // The products columns are NOT NULL, so a null nutrient is stored as 0 (as createProduct does).
  if (data.calories !== undefined) updates.calories = data.calories ?? 0
  if (data.protein !== undefined) updates.protein = String(data.protein ?? 0)
  if (data.carbs !== undefined) updates.carbs = String(data.carbs ?? 0)
  if (data.fat !== undefined) updates.fat = String(data.fat ?? 0)
  if (data.fiber !== undefined) updates.fiber = String(data.fiber ?? 0)
  if (data.servingSize !== undefined) updates.servingSize = String(data.servingSize)
  if (data.servingUnit !== undefined) updates.servingUnit = data.servingUnit
  if (data.measurements !== undefined) updates.measurements = data.measurements
  if (data.density !== undefined) updates.density = data.density != null ? String(data.density) : null
  if (data.saturatedFat !== undefined) updates.saturatedFat = data.saturatedFat != null ? String(data.saturatedFat) : null
  if (data.sugar !== undefined) updates.sugar = data.sugar != null ? String(data.sugar) : null
  if (data.sodium !== undefined) updates.sodium = data.sodium != null ? String(data.sodium) : null

  const [row] = await db.update(products).set(updates).where(eq(products.id, id)).returning()
  return row ? mapProduct(row) : null
}

export async function deleteProduct(id: number): Promise<boolean> {
  const [active] = await db
    .select({ id: pantryItems.id })
    .from(pantryItems)
    .where(and(eq(pantryItems.productId, id), isNull(pantryItems.dateDeleted)))
    .limit(1)
  if (active) throw new Error('Cannot delete a product that is currently in the pantry')

  const [row] = await db.update(products)
    .set({ dateDeleted: new Date() })
    .where(eq(products.id, id))
    .returning()
  return !!row
}
