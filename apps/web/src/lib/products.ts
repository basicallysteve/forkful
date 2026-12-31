import { eq, isNull, and, ilike, like, or, ne, asc, desc, inArray, notInArray, sql } from 'drizzle-orm'
import { db } from '@/db'
import { products, pantryItems, foodLogEntries } from '@/db/schema'
import type { Product } from '@forkful/core/types/Product'
import { toSlug } from '@forkful/core/utils/slug'
import { mapProduct } from '@/lib/foodMappers'
import { dbSpan } from '@/lib/sentry/dbSpan'
import { collapseProductVariants, PRODUCT_POOL_CAP } from '@/lib/productVariants'
import { wholeCalories } from '@/lib/calories'
import { DomainError } from '@/lib/http/domainError'

export type ProductQueryOptions = {
  search?: string
  sortBy?: 'name' | 'calories'
  sortDir?: 'asc' | 'desc'
}

/** Rows a product listing (no search) returns (#574). */
export const PRODUCT_LIST_LIMIT = 20

/** Escapes LIKE wildcards so a typed % or _ matches itself. */
function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, '\\$&')
}

/**
 * Product search (#574, #822, #823). The pool is built in two MATERIALIZED CTEs, each capped at
 * PRODUCT_POOL_CAP so the planner cannot walk products_name_idx instead:
 * 1. names that start with the term (products_name_lower_pattern_idx), which rank first; no ORDER BY, so the
 *    LIMIT stops after the cap and an arbitrary PRODUCT_POOL_CAP of a very common prefix is kept;
 * 2. names that contain it (products_name_trgm_idx), filling the rest of the cap without repeating step 1.
 * The pool is then sorted by rank, name and id, read as id, name and external id only, and collapsed to one
 * row per name with a variant count. Only the winners (at most PRODUCT_GROUP_LIMIT) are read in full.
 * A variant the user has used (pantry or log) represents its group; without `userId` the newest does.
 * `excludeIds` drops products (the user's stocked ones) from the pool.
 * `hiddenNames` (lower-cased) hides whole name groups already shown elsewhere.
 */
export async function searchProductGroups(
  term: string,
  opts: { userId?: number; excludeIds?: number[]; hiddenNames?: ReadonlySet<string> } = {},
): Promise<Product[]> {
  const lowered = escapeLike(term.toLowerCase())
  const startsWith = `${lowered}%`
  const live = and(
    isNull(products.dateDeleted),
    opts.excludeIds?.length ? notInArray(products.id, opts.excludeIds) : undefined,
  )
  // Names that start with the term come first (#823, served by products_name_lower_pattern_idx); the
  // contains pool (products_name_trgm_idx) fills the rest of the cap without repeating them.
  const rows = await dbSpan('products.search', () => db.execute<{ id: number; name: string; external_id: string | null }>(sql`
    WITH starts AS MATERIALIZED (
      SELECT ${products.id}, ${products.name}, ${products.externalId} FROM ${products}
      WHERE ${live} AND lower(${products.name}) LIKE ${startsWith} ESCAPE '\\'
      LIMIT ${PRODUCT_POOL_CAP}
    ), contains AS MATERIALIZED (
      SELECT ${products.id}, ${products.name}, ${products.externalId} FROM ${products}
      WHERE ${live} AND ${ilike(products.name, `%${lowered}%`)}
        AND NOT (lower(${products.name}) LIKE ${startsWith} ESCAPE '\\')
      LIMIT ${PRODUCT_POOL_CAP}
    ), pool AS (
      SELECT id, name, external_id, 0 AS rank FROM starts
      UNION ALL
      (SELECT id, name, external_id, 1 AS rank FROM contains
        LIMIT GREATEST(${PRODUCT_POOL_CAP} - (SELECT count(*) FROM starts), 0))
    )
    SELECT id, name, external_id FROM pool ORDER BY rank, name, id`))
  const pool = rows.map((r) => ({ id: r.id, name: r.name, externalId: r.external_id ?? undefined }))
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
  const winners = collapseProductVariants(pool, used, undefined, opts.hiddenNames)
  if (winners.length === 0) return []
  const full = await dbSpan('products.search.winners', () =>
    db.select().from(products).where(inArray(products.id, winners.map((w) => w.id))))
  const byId = new Map(full.map((r) => [r.id, mapProduct(r)]))
  return winners.flatMap((w) => {
    const p = byId.get(w.id)
    return p ? [{ ...p, variantCount: w.variantCount }] : []
  })
}

export async function getProducts(options: ProductQueryOptions & { userId?: number } = {}): Promise<Product[]> {
  // A database error is not an empty list (#579): let it surface so the route answers 5xx.
  if (options.search) return searchProductGroups(options.search, { userId: options.userId })

  const orderByCol = options.sortBy === 'calories' ? products.calories : products.name
  const orderBy = options.sortDir === 'desc' ? desc(orderByCol) : asc(orderByCol)
  const rows = await dbSpan('products.list', () =>
    db.select().from(products).where(isNull(products.dateDeleted)).orderBy(orderBy).limit(PRODUCT_LIST_LIMIT))
  return rows.map(mapProduct)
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
  const [row] = await dbSpan('products.barcode', () =>
    db.select().from(products).where(and(eq(products.barcode, barcode), isNull(products.dateDeleted))))
  return row ? mapProduct(row) : null
}

export async function getProductByExternalId(externalId: string): Promise<Product | null> {
  const [row] = await db.select().from(products).where(and(eq(products.externalId, externalId), isNull(products.dateDeleted)))
  return row ? mapProduct(row) : null
}

const SLUG_RETRIES = 5

function isUniqueViolation(err: unknown): boolean {
  const code = (e: unknown) => (e as { code?: string } | null)?.code
  return code(err) === '23505' || code((err as { cause?: unknown } | null)?.cause) === '23505'
}

// Names are not unique, but the slug is (products_slug_unique, which covers soft-deleted rows too), so the
// first free of `base`, `base-2`, `base-3`, … is taken. `excludeId` lets a rename keep its own slug.
async function nextFreeSlug(name: string, excludeId?: number): Promise<string> {
  const base = toSlug(name)
  const rows = await db
    .select({ slug: products.slug })
    .from(products)
    .where(and(or(eq(products.slug, base), like(products.slug, `${base}-%`)), excludeId != null ? ne(products.id, excludeId) : undefined))
  const taken = new Set(rows.map(r => r.slug))
  if (!taken.has(base)) return base
  let n = 2
  while (taken.has(`${base}-${n}`)) n++
  return `${base}-${n}`
}

// Retries the whole pick-and-write when a concurrent insert grabs the same slug between the lookup and the write.
async function withFreeSlug<T>(name: string, write: (slug: string) => Promise<T>, excludeId?: number): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await write(await nextFreeSlug(name, excludeId))
    } catch (err) {
      if (!isUniqueViolation(err) || attempt >= SLUG_RETRIES) throw err
    }
  }
}

export async function createProduct(data: Omit<Product, 'id'>): Promise<Product> {
  return withFreeSlug(data.name, slug => insertProduct(data, slug))
}

async function insertProduct(data: Omit<Product, 'id'>, slug: string): Promise<Product> {
  const [row] = await db.insert(products).values({
    name: data.name,
    slug,
    barcode: data.barcode ?? null,
    externalId: data.externalId ?? null,
    parentFoodId: data.parentFoodId ?? null,
    calories: wholeCalories(data.calories ?? 0),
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
  }
  if (data.barcode !== undefined) updates.barcode = data.barcode ?? null
  if (data.externalId !== undefined) updates.externalId = data.externalId ?? null
  if (data.parentFoodId !== undefined) updates.parentFoodId = data.parentFoodId ?? null
  // The products columns are NOT NULL, so a null nutrient is stored as 0 (as createProduct does).
  if (data.calories !== undefined) updates.calories = wholeCalories(data.calories ?? 0)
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

  const write = async (slug?: string) => {
    const [row] = await db.update(products).set(slug ? { ...updates, slug } : updates).where(eq(products.id, id)).returning()
    return row ? mapProduct(row) : null
  }
  return data.name !== undefined ? withFreeSlug(data.name, write, id) : write()
}

export async function deleteProduct(id: number): Promise<boolean> {
  const [active] = await db
    .select({ id: pantryItems.id })
    .from(pantryItems)
    .where(and(eq(pantryItems.productId, id), isNull(pantryItems.dateDeleted)))
    .limit(1)
  if (active) throw new DomainError('conflict', 'Cannot delete a product that is currently in the pantry')

  const [row] = await db.update(products)
    .set({ dateDeleted: new Date() })
    .where(eq(products.id, id))
    .returning()
  return !!row
}
