import { eq, isNull, and, or, ilike, asc, desc, sql } from 'drizzle-orm'
import { db } from '@/db'
import { foods } from '@/db/schema'
import type { Food } from '@forkful/core/types/Food'
import { toSlug } from '@forkful/core/utils/slug'
import { mapFood } from '@/lib/foodMappers'
import { wholeCalories } from '@/lib/calories'
import { FoodValidationError } from '@/lib/foodErrors'

/** A food hierarchy rule was broken (ADR-0036). `kind` matches the API's `invalid` error kind (a 400). */
export class FoodHierarchyError extends FoodValidationError {
  constructor(message: string) {
    super(message)
    this.name = 'FoodHierarchyError'
  }
}

type HierarchyFields = { isParent: boolean; parentFoodId: number | null; defaultChildFoodId: number | null }

// The rules Postgres checks can't see because they span rows: two levels only, and a Default Child
// must be one of the Parent Food's own children. `selfId` is null when the Food is being created.
async function assertHierarchy(selfId: number | null, next: HierarchyFields): Promise<void> {
  if (next.isParent && next.parentFoodId != null) {
    throw new FoodHierarchyError('A Parent Food cannot have a parent.')
  }
  if (next.parentFoodId != null) {
    if (next.parentFoodId === selfId) throw new FoodHierarchyError('A food cannot be its own parent.')
    const [parent] = await db.select({ isParent: foods.isParent }).from(foods)
      .where(and(eq(foods.id, next.parentFoodId), isNull(foods.dateDeleted)))
    if (!parent?.isParent) throw new FoodHierarchyError('A food\'s parent must be a Parent Food (two levels only).')
  }
  if (next.defaultChildFoodId != null) {
    const [child] = selfId == null ? [] : await db.select({ id: foods.id }).from(foods)
      .where(and(eq(foods.id, next.defaultChildFoodId), eq(foods.parentFoodId, selfId), isNull(foods.dateDeleted)))
    if (!next.isParent || !child) {
      throw new FoodHierarchyError('The default child must be one of the Parent Food\'s own children.')
    }
  }
}

// Rules about what an edit leaves behind on other rows: a Parent Food can't be demoted while it still
// has live children, and a child can't leave a parent that names it as Default Child.
async function assertNothingLeftDangling(
  existing: typeof foods.$inferSelect,
  next: HierarchyFields,
): Promise<void> {
  if (existing.isParent && !next.isParent) {
    const [child] = await db.select({ id: foods.id }).from(foods)
      .where(and(eq(foods.parentFoodId, existing.id), isNull(foods.dateDeleted))).limit(1)
    if (child) throw new FoodHierarchyError('Move or remove this Parent Food\'s children before making it a regular food.')
  }
  if (existing.parentFoodId != null && next.parentFoodId !== existing.parentFoodId) {
    const [parent] = await db.select({ defaultChildFoodId: foods.defaultChildFoodId }).from(foods)
      .where(and(eq(foods.id, existing.parentFoodId), isNull(foods.dateDeleted)))
    if (parent?.defaultChildFoodId === existing.id) {
      throw new FoodHierarchyError('This food is its parent\'s Default Child. Clear or reassign the default first.')
    }
  }
}

export type FoodQueryOptions = {
  search?: string
  sortBy?: 'name' | 'calories' | 'protein'
  sortDir?: 'asc' | 'desc'
}

// Builds a WHERE condition for a single search phrase: every word must appear (AND, order-independent)
export function buildWordAndCondition(search: string) {
  const words = search.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return null
  if (words.length === 1) return ilike(foods.name, `%${words[0]}%`)
  return and(...words.map((w) => ilike(foods.name, `%${w}%`)))
}

// Builds ORDER BY for relevance ranking against a phrase:
// tier 0 exact · 1 primary-name-starts · 2 name-starts · 3 contains-phrase · 4 scattered words
// Within each tier: shorter names first, then alphabetical
export function buildRelevanceOrderBy(phrase: string) {
  return [
    sql`CASE
      WHEN ${foods.name} ILIKE ${phrase}                           THEN 0
      WHEN SPLIT_PART(${foods.name}, ',', 1) ILIKE ${phrase + '%'} THEN 1
      WHEN ${foods.name} ILIKE ${phrase + '%'}                     THEN 2
      WHEN ${foods.name} ILIKE ${'%' + phrase + '%'}               THEN 3
      ELSE 4
    END`,
    sql`LENGTH(${foods.name})`,
    asc(foods.name),
  ]
}

export async function getFoods(options: FoodQueryOptions = {}): Promise<Food[]> {
  try {
    const phrase = options.search?.trim() ?? ''
    const searchCond = buildWordAndCondition(phrase)

    const where = searchCond
      ? and(isNull(foods.dateDeleted), searchCond)
      : isNull(foods.dateDeleted)

    const orderBy = searchCond
      ? buildRelevanceOrderBy(phrase)
      : options.sortBy === 'calories'
        ? [options.sortDir === 'desc' ? desc(foods.calories) : asc(foods.calories)]
        : options.sortBy === 'protein'
          ? [options.sortDir === 'desc' ? desc(foods.protein) : asc(foods.protein)]
          : [options.sortDir === 'desc' ? desc(foods.name) : asc(foods.name)]

    const rows = await db.select().from(foods).where(where).orderBy(...orderBy)
    return rows.map(mapFood)
  } catch {
    return []
  }
}

export async function getFoodsByNames(names: string[]): Promise<Food[]> {
  if (names.length === 0) return []
  try {
    const conditions = names.map(buildWordAndCondition).filter((c): c is NonNullable<typeof c> => c != null)
    if (conditions.length === 0) return []
    const rows = await db
      .select()
      .from(foods)
      .where(and(isNull(foods.dateDeleted), or(...conditions)))
      .orderBy(sql`LENGTH(${foods.name})`, asc(foods.name))
    return rows.map(mapFood)
  } catch {
    return []
  }
}

export async function getFoodBySlug(slug: string): Promise<Food | null> {
  const [row] = await db.select().from(foods).where(and(eq(foods.slug, slug), isNull(foods.dateDeleted)))
  return row ? mapFood(row) : null
}

export async function getFoodById(id: number): Promise<Food | null> {
  const [row] = await db.select().from(foods).where(and(eq(foods.id, id), isNull(foods.dateDeleted)))
  return row ? mapFood(row) : null
}

export async function getFoodByExternalId(externalId: string): Promise<Food | null> {
  const [row] = await db.select().from(foods).where(and(eq(foods.externalId, externalId), isNull(foods.dateDeleted)))
  return row ? mapFood(row) : null
}

// Nutrition is null only on a Parent Food. An absent value on any other food stays 0, as before.
function macro(value: number | null | undefined): string | null {
  return value === null ? null : String(value ?? 0)
}

export async function createFood(data: Omit<Food, 'id'>): Promise<Food> {
  await assertHierarchy(null, {
    isParent: data.isParent ?? false,
    parentFoodId: data.parentFoodId ?? null,
    defaultChildFoodId: data.defaultChildFoodId ?? null,
  })
  const [row] = await db.insert(foods).values({
    name: data.name,
    slug: toSlug(data.name),
    calories: data.calories == null ? null : wholeCalories(data.calories),
    protein: macro(data.protein),
    carbs: macro(data.carbs),
    fat: macro(data.fat),
    fiber: macro(data.fiber),
    isParent: data.isParent ?? false,
    parentFoodId: data.parentFoodId ?? null,
    defaultChildFoodId: data.defaultChildFoodId ?? null,
    servingSize: String(data.servingSize ?? 1),
    servingUnit: data.servingUnit,
    measurements: data.measurements ?? [],
    density: data.density != null ? String(data.density) : null,
    saturatedFat: data.saturatedFat != null ? String(data.saturatedFat) : null,
    sugar: data.sugar != null ? String(data.sugar) : null,
    sodium: data.sodium != null ? String(data.sodium) : null,
    externalId: data.externalId ?? null,
    source: data.source ?? 'manual',
  }).returning()
  return mapFood(row)
}

const NUTRITIONAL_FIELDS = ['calories', 'protein', 'carbs', 'fat', 'fiber', 'saturatedFat', 'sugar', 'sodium'] as const

export async function updateFood(id: number, data: Partial<Omit<Food, 'id'>>): Promise<Food | null> {
  const [existing] = await db.select().from(foods).where(and(eq(foods.id, id), isNull(foods.dateDeleted)))

  const updates: Partial<typeof foods.$inferInsert> = {}
  if (data.name !== undefined) {
    updates.name = data.name
    updates.slug = toSlug(data.name)
  }
  if (data.calories !== undefined) updates.calories = data.calories == null ? null : wholeCalories(data.calories)
  if (data.protein !== undefined) updates.protein = macro(data.protein)
  if (data.carbs !== undefined) updates.carbs = macro(data.carbs)
  if (data.fat !== undefined) updates.fat = macro(data.fat)
  if (data.fiber !== undefined) updates.fiber = macro(data.fiber)
  if (data.isParent !== undefined) updates.isParent = data.isParent
  if (data.parentFoodId !== undefined) updates.parentFoodId = data.parentFoodId
  if (data.defaultChildFoodId !== undefined) updates.defaultChildFoodId = data.defaultChildFoodId
  if (data.servingSize !== undefined) updates.servingSize = String(data.servingSize)
  if (data.servingUnit !== undefined) updates.servingUnit = data.servingUnit
  if (data.measurements !== undefined) updates.measurements = data.measurements
  if (data.density !== undefined) updates.density = data.density != null ? String(data.density) : null
  if (data.saturatedFat !== undefined) updates.saturatedFat = data.saturatedFat != null ? String(data.saturatedFat) : null
  if (data.sugar !== undefined) updates.sugar = data.sugar != null ? String(data.sugar) : null
  if (data.sodium !== undefined) updates.sodium = data.sodium != null ? String(data.sodium) : null
  if (data.externalId !== undefined) updates.externalId = data.externalId ?? null

  if (existing && (data.isParent !== undefined || data.parentFoodId !== undefined || data.defaultChildFoodId !== undefined)) {
    await assertHierarchy(id, {
      isParent: updates.isParent ?? existing.isParent,
      parentFoodId: updates.parentFoodId !== undefined ? updates.parentFoodId : existing.parentFoodId,
      defaultChildFoodId: updates.defaultChildFoodId !== undefined ? updates.defaultChildFoodId : existing.defaultChildFoodId,
    })
    await assertNothingLeftDangling(existing, {
      isParent: updates.isParent ?? existing.isParent,
      parentFoodId: updates.parentFoodId !== undefined ? updates.parentFoodId : existing.parentFoodId,
      defaultChildFoodId: updates.defaultChildFoodId !== undefined ? updates.defaultChildFoodId : existing.defaultChildFoodId,
    })
  }

  if (existing?.source === 'open_food_facts') {
    const current = mapFood(existing)
    const nutritionChanged = NUTRITIONAL_FIELDS.some(
      (field) => field in data && data[field] !== current[field]
    )
    if (nutritionChanged) updates.source = 'manual'
  }

  const [row] = await db.update(foods).set(updates).where(and(eq(foods.id, id), isNull(foods.dateDeleted))).returning()
  return row ? mapFood(row) : null
}

export async function deleteFood(id: number): Promise<boolean> {
  // Soft delete (ADR-0034): a hard delete would cascade into other users' recipes, pantry and
  // shopping lists. Every Food read filters on `dateDeleted`.
  const deleted = await db
    .update(foods)
    .set({ dateDeleted: new Date() })
    .where(and(eq(foods.id, id), isNull(foods.dateDeleted)))
    .returning({ id: foods.id })
  return deleted.length > 0
}
