import { eq, isNull, isNotNull, and, or, exists, asc, desc, ilike, count, inArray, not, sql, avg } from 'drizzle-orm'
import { db } from '@/db'
import type { SQL } from 'drizzle-orm'
import { recipes, reviews, ingredients, foods, savedRecipes, recipeSteps } from '@/db/schema'
import type { Recipe } from '@forkful/core/types/Recipe'
import type { RecipeStep } from '@forkful/core/types/RecipeStep'
import type { Ingredient } from '@forkful/core/types/Ingredient'
import { toSlug } from '@forkful/core/utils/slug'
import { nanoid } from 'nanoid'
import type { CreateRecipeInput } from '@forkful/core/types/Recipe'
import { sanitizeRichText } from '@/lib/sanitize'
import { caloriesFor, isNutritionComplete } from '@forkful/core/utils/foodNutrition'
import { scrapeRecipe } from "recipe-scrapers"
import { mapScrapedRecipe } from '@/lib/recipeScrapeMapper'
import { assertFetchableUrl, FETCH_TIMEOUT_MS, MAX_RESPONSE_BYTES, MAX_REDIRECTS } from '@/lib/urlFetchGuard'
import type { ParsedRecipe } from '@forkful/core/utils/recipeMarkdownParser'
import { mapFood } from '@/lib/foodMappers'

export type RecipeQueryOptions = {
  user_id?: number
  ingredient?: string
  published?: boolean
  sortBy?: 'date_published'
  sortDir?: 'asc' | 'desc'
  viewerId?: number
  cuisinePreferences?: string[]
  excludeForYouFeed?: boolean // internal flag to exclude from For You feed when ingredient filter is applied, since it doesn't support that filter
}

// An ingredient keeps its (soft-deleted) Food: existing references survive a catalog delete (ADR-0034).
async function buildIngredients(recipeId: number): Promise<Ingredient[]> {
  const rows = await db
    .select()
    .from(ingredients)
    .innerJoin(foods, eq(ingredients.foodId, foods.id))
    .where(
      and(
        eq(ingredients.recipeId, recipeId),
        isNull(ingredients.dateDeleted)
      )
    )
  return rows.map((row) => {
    const food = mapFood(row.foods)
    const servingUnit = row.ingredients.servingUnit ?? food.servingUnit
    const quantity = Number(row.ingredients.quantity)
    const calories = caloriesFor(food, quantity, servingUnit) ?? 0
    return { food, quantity, calories, servingUnit }
  })
}

function mapStep(row: typeof recipeSteps.$inferSelect): RecipeStep {
  return {
    id: row.id,
    recipeId: row.recipeId,
    position: row.position,
    title: row.title ?? null,
    content: row.content,
    dateAdded: row.dateAdded ?? undefined,
  }
}

async function buildSteps(recipeId: number): Promise<RecipeStep[]> {
  const rows = await db
    .select()
    .from(recipeSteps)
    .where(and(eq(recipeSteps.recipeId, recipeId), isNull(recipeSteps.dateDeleted)))
    .orderBy(asc(recipeSteps.position))
  return rows.map(mapStep)
}

function mapRecipeRow(
  row: typeof recipes.$inferSelect,
  ingredientList: Ingredient[],
  stepList: RecipeStep[],
  ingredientCount?: number,
): Recipe {
  return {
    id: row.id,
    shortId: row.shortId,
    name: row.name,
    meal: row.meal as Recipe['meal'] | undefined,
    description: row.description ?? '',
    ingredients: ingredientList,
    ingredientCount: ingredientCount ?? ingredientList.length,
    steps: stepList,
    prepTime: row.prepTime ?? null,
    cookTime: row.cookTime ?? null,
    totalTime: row.totalTime ?? null,
    cuisineType: row.cuisineType ?? null,
    dietaryTags: (row.dietaryTags as string[] | null) ?? [],
    date_added: row.dateAdded ?? undefined,
    date_published: row.datePublished ?? null,
    userId: row.userId ?? null,
    serves: row.serves ?? null,
    sourceUrl: row.sourceUrl ?? null,
    sourceName: row.sourceName ?? null,
    isPublic: row.isPublic === 1,
    nutritionComplete: row.nutritionComplete ?? true,
    viewCount: row.viewCount ?? 0,
  }
}

async function buildRecipe(row: typeof recipes.$inferSelect): Promise<Recipe> {
  const [ingredientList, stepList] = await Promise.all([
    buildIngredients(row.id),
    buildSteps(row.id),
  ])
  return mapRecipeRow(row, ingredientList, stepList)
}

// Fetch ingredient counts for multiple recipes in 1 query instead of N.
// Steps and full ingredient objects are only needed on the detail page (buildRecipe).
async function buildRecipesBatch(rows: (typeof recipes.$inferSelect)[]): Promise<Recipe[]> {
  if (rows.length === 0) return []
  const ids = rows.map((r) => r.id)

  const countRows = await db
    .select({ recipeId: ingredients.recipeId, total: count() })
    .from(ingredients)
    .where(and(inArray(ingredients.recipeId, ids), isNull(ingredients.dateDeleted)))
    .groupBy(ingredients.recipeId)

  const countByRecipe = new Map<number, number>(ids.map((id) => [id, 0]))
  for (const row of countRows) {
    countByRecipe.set(row.recipeId, Number(row.total))
  }

  return rows.map((row) => mapRecipeRow(row, [], [], countByRecipe.get(row.id) ?? 0))
}

/** What an Anonymous Visitor may see: public AND published. The one place this rule lives. */
const publicPublishedFilter = and(eq(recipes.isPublic, 1), isNotNull(recipes.datePublished))

export async function getRecipes(options: RecipeQueryOptions = {}): Promise<Recipe[]> {
  try {
    // Others' recipes are only visible when public AND published.
    // Own recipes are always visible regardless of published status.
    const othersFilter = publicPublishedFilter
    const visibilityFilter = options.viewerId !== undefined
      ? or(othersFilter, eq(recipes.userId, options.viewerId))
      : othersFilter

    const ingredientFilter = options.ingredient
      ? exists(
          db.select({ one: eq(ingredients.recipeId, recipes.id) })
            .from(ingredients)
            .innerJoin(foods, eq(ingredients.foodId, foods.id))
            .where(and(
              eq(ingredients.recipeId, recipes.id),
              isNull(ingredients.dateDeleted),
              ilike(foods.name, `%${options.ingredient}%`)
            ) /* exclude from For You feed which doesn't support ingredient filter */)
        )
      : undefined

    // When published filter is set with a viewerId, scope it to own recipes only —
    // others' recipes are already constrained to published via othersFilter.
    const publishedFilter = options.published !== undefined
      ? (options.viewerId !== undefined
          ? or(
              othersFilter,
              and(
                eq(recipes.userId, options.viewerId),
                options.published ? isNotNull(recipes.datePublished) : isNull(recipes.datePublished)
              )
            )
          : (options.published ? isNotNull(recipes.datePublished) : isNull(recipes.datePublished)))
      : undefined
    
    const excludeForYouFilter = options.cuisinePreferences !== undefined && options.excludeForYouFeed === true ? not(getForYouRecipesQuery(options.cuisinePreferences || [])) : undefined
    const baseQuery = db.select().from(recipes).where(
      and(isNull(recipes.dateDeleted), publishedFilter ?? visibilityFilter, ingredientFilter, excludeForYouFilter)
    )

    const orderedQuery = options.sortBy === 'date_published'
      ? baseQuery.orderBy(options.sortDir === 'desc' ? desc(recipes.datePublished) : asc(recipes.datePublished))
      : baseQuery

    const rows = await orderedQuery
    return buildRecipesBatch(rows)
  } catch {
    return []
  }
}

const sitemapFilter = and(publicPublishedFilter, isNull(recipes.dateDeleted))

/** How many recipes belong in the sitemap (public, published, not deleted). */
export async function countPublicRecipes(): Promise<number> {
  const [row] = await db.select({ value: count() }).from(recipes).where(sitemapFilter)
  return Number(row?.value ?? 0)
}

/** One page of sitemap rows, in a stable order so pages never overlap. */
export async function getPublicRecipeSitemapRows(
  offset: number,
  limit: number,
): Promise<{ shortId: string; name: string; datePublished: Date | null }[]> {
  return db
    .select({ shortId: recipes.shortId, name: recipes.name, datePublished: recipes.datePublished })
    .from(recipes)
    .where(sitemapFilter)
    .orderBy(asc(recipes.id))
    .offset(offset)
    .limit(limit)
}

export async function getRecipeByShortId(shortId: string, viewerId?: number): Promise<Recipe | null> {
  const visibilityFilter = viewerId !== undefined
    ? or(eq(recipes.isPublic, 1), eq(recipes.userId, viewerId))
    : eq(recipes.isPublic, 1)
  const [row] = await db.select().from(recipes).where(
    and(eq(recipes.shortId, shortId), isNull(recipes.dateDeleted), visibilityFilter)
  )
  return row ? buildRecipe(row) : null
}

export type OwnedRecipeResult =
  | { recipe: Recipe }
  | { status: 401 | 403 | 404; error: string }

/**
 * The one write-access check for a Recipe addressed by Short ID (ADR-0011). 401 without a
 * session (`getSessionUser()` is null for a Waitlisted User too, ADR-0032), 404 when the
 * Recipe is missing or not visible to them, 403 unless they own it. An owner-less Recipe
 * (userId null) may only be changed by the admin.
 */
export async function loadOwnedRecipe(
  shortId: string,
  session: { userId: number } | null,
): Promise<OwnedRecipeResult> {
  if (!session) return { status: 401, error: 'Unauthorized' }
  const recipe = await getRecipeByShortId(shortId, session.userId)
  if (!recipe) return { status: 404, error: 'Not found' }
  // Imported lazily so the data layer (and its integration tests) only loads next-auth when an
  // owner-less Recipe needs the admin check.
  const allowed = recipe.userId === null
    ? (await import('@/lib/auth')).isAdmin(session.userId)
    : recipe.userId === session.userId
  if (!allowed) return { status: 403, error: 'Forbidden' }
  return { recipe }
}

/**
 * Increment a public Recipe's view count (Recipe View Count). No-op unless the
 * Recipe is public, published, and undeleted. When `viewerId` is provided, the
 * Recipe's own author is excluded (`IS DISTINCT FROM` handles anonymised/null
 * authors). The published guard matches `getTopRecipes`: an unpublished draft
 * that is still public (Unpublish and privacy are independent toggles) must not
 * accrue public views. See ADR-0020: this is intentionally decoupled from the
 * metering middleware.
 */
export async function incrementRecipeView(shortId: string, viewerId?: number): Promise<void> {
  const authorFilter = viewerId !== undefined
    ? sql`${recipes.userId} IS DISTINCT FROM ${viewerId}`
    : undefined
  await db
    .update(recipes)
    .set({ viewCount: sql`${recipes.viewCount} + 1` })
    .where(and(
      eq(recipes.shortId, shortId),
      eq(recipes.isPublic, 1),
      isNotNull(recipes.datePublished),
      isNull(recipes.dateDeleted),
      authorFilter,
    ))
}

/**
 * Summary-only fetch for the Signup Wall: returns the Recipe with its Ingredient
 * list and Recipe Steps deliberately withheld (empty arrays), but with
 * `ingredientCount` populated for the summary header. The heavy ingredient/step
 * sub-queries are skipped entirely — the withheld content never enters the
 * payload. See ADR-0020.
 */
export async function getRecipeSummaryByShortId(shortId: string, viewerId?: number): Promise<Recipe | null> {
  const visibilityFilter = viewerId !== undefined
    ? or(eq(recipes.isPublic, 1), eq(recipes.userId, viewerId))
    : eq(recipes.isPublic, 1)
  const [row] = await db.select().from(recipes).where(
    and(eq(recipes.shortId, shortId), isNull(recipes.dateDeleted), visibilityFilter)
  )
  if (!row) return null

  const [ingredientRows] = await db.select({ total: count() }).from(ingredients)
    .where(and(eq(ingredients.recipeId, row.id), isNull(ingredients.dateDeleted)))

  return mapRecipeRow(row, [], [], Number(ingredientRows?.total ?? 0))
}

export async function getRecipeById(id: number): Promise<Recipe | null> {
  const [row] = await db.select().from(recipes).where(and(eq(recipes.id, id), isNull(recipes.dateDeleted)))
  return row ? buildRecipe(row) : null
}

type DbClient = Pick<typeof db, 'select'>

// Derives Nutrition Complete from the Food rows (one query), ignoring the calories the client sent.
async function computeNutritionComplete(client: DbClient, ingredientList: Ingredient[]): Promise<boolean> {
  if (ingredientList.length === 0) return true
  const foodIds = [...new Set(ingredientList.map((ing) => ing.food.id))]
  const rows = await client.select().from(foods).where(inArray(foods.id, foodIds))
  const foodsById = new Map(rows.map((r) => [r.id, mapFood(r)]))
  return isNutritionComplete(
    ingredientList.map((ing) => ({ foodId: ing.food.id, quantity: ing.quantity, servingUnit: ing.servingUnit })),
    foodsById,
  )
}

export async function createRecipe(data: CreateRecipeInput): Promise<Recipe> {
  // One transaction: if the ingredient insert fails (e.g. unknown food id) the recipe row rolls back too.
  const row = await db.transaction(async (tx) => {
    const nutritionComplete = await computeNutritionComplete(tx, data.ingredients ?? [])
    const [created] = await tx.insert(recipes).values({
      name: data.name,
      shortId: nanoid(8),
      slug: toSlug(data.name),
      meal: data.meal,
      description: data.description,
      prepTime: data.prepTime ?? null,
      cookTime: data.cookTime ?? null,
      totalTime: data.totalTime ?? null,
      cuisineType: data.cuisineType ?? null,
      dietaryTags: data.dietaryTags ?? [],
      serves: data.serves ?? null,
      sourceUrl: data.sourceUrl ?? null,
      sourceName: data.sourceName ?? null,
      isPublic: data.isPublic ? 1 : 0,
      nutritionComplete,
      userId: data.userId ?? null,
      dateAdded: data.date_added ? new Date(data.date_added) : new Date(),
      datePublished: data.date_published ? new Date(data.date_published) : null,
    }).returning()
    if (data.ingredients && data.ingredients.length > 0) {
      await tx.insert(ingredients).values(
        data.ingredients.map((ing) => ({
          recipeId: created.id,
          foodId: ing.food.id,
          quantity: String(ing.quantity),
          servingUnit: ing.servingUnit,
        }))
      )
    }
    return created
  })
  return buildRecipe(row)
}

export async function updateRecipe(id: number, data: Partial<Omit<Recipe, 'id'>>): Promise<Recipe | null> {
  const updates: Partial<typeof recipes.$inferInsert> = {}
  if (data.name !== undefined) {
    updates.name = data.name
    updates.slug = toSlug(data.name)
  }
  if (data.meal !== undefined) updates.meal = data.meal
  if (data.description !== undefined) updates.description = data.description
  if (data.prepTime !== undefined) updates.prepTime = data.prepTime
  if (data.cookTime !== undefined) updates.cookTime = data.cookTime
  if (data.totalTime !== undefined) updates.totalTime = data.totalTime
  if (data.cuisineType !== undefined) updates.cuisineType = data.cuisineType
  if (data.dietaryTags !== undefined) updates.dietaryTags = data.dietaryTags
  if (data.date_published !== undefined) updates.datePublished = data.date_published ? new Date(data.date_published) : null
  if (data.serves !== undefined) updates.serves = data.serves ?? null
  if (data.isPublic !== undefined) updates.isPublic = data.isPublic ? 1 : 0

  // One transaction so a failed ingredient replace doesn't leave the recipe without its old ingredients.
  const row = await db.transaction(async (tx) => {
    const [updated] = await tx.update(recipes).set(updates).where(eq(recipes.id, id)).returning()
    if (!updated) return null

    // Revoke saved bookmarks when recipe is made private
    if (data.isPublic === false) {
      await tx.update(savedRecipes)
        .set({ dateDeleted: new Date() })
        .where(and(eq(savedRecipes.recipeId, id), isNull(savedRecipes.dateDeleted)))
    }

    let nutritionComplete: boolean | undefined
    if (data.ingredients !== undefined) {
      nutritionComplete = await computeNutritionComplete(tx, data.ingredients)
      await tx.update(recipes).set({ nutritionComplete }).where(eq(recipes.id, id))
      await tx.delete(ingredients).where(eq(ingredients.recipeId, id))
      if (data.ingredients.length > 0) {
        await tx.insert(ingredients).values(
          data.ingredients.map((ing) => ({
            recipeId: id,
            foodId: ing.food.id,
            quantity: String(ing.quantity),
            servingUnit: ing.servingUnit,
          }))
        )
      }
    }
    return nutritionComplete === undefined ? updated : { ...updated, nutritionComplete }
  })
  return row ? buildRecipe(row) : null
}

export async function deleteRecipe(id: number): Promise<boolean> {
  const updated = await db.update(recipes).set({ dateDeleted: new Date() }).where(eq(recipes.id, id)).returning()
  return updated.length > 0
}

export async function saveRecipe(userId: number, recipeId: number): Promise<void> {
  await db.insert(savedRecipes)
    .values({ userId, recipeId })
    .onConflictDoUpdate({
      target: [savedRecipes.userId, savedRecipes.recipeId],
      set: { dateDeleted: null, dateSaved: new Date() },
    })
}

export async function unsaveRecipe(userId: number, recipeId: number): Promise<void> {
  await db.update(savedRecipes)
    .set({ dateDeleted: new Date() })
    .where(and(eq(savedRecipes.userId, userId), eq(savedRecipes.recipeId, recipeId), isNull(savedRecipes.dateDeleted)))
}

export async function getSavedRecipes(userId: number, limit?: number): Promise<Recipe[]> {
  let query = db.select({ recipe: recipes }).from(savedRecipes)
    .innerJoin(recipes, eq(savedRecipes.recipeId, recipes.id))
    .where(
      and(
        eq(savedRecipes.userId, userId),
        isNull(savedRecipes.dateDeleted),
        isNull(recipes.dateDeleted),
        eq(recipes.isPublic, 1), // defense-in-depth: exclude if recipe was made private without going through updateRecipe
      )
    )
    .orderBy(desc(savedRecipes.dateSaved))
  if (limit !== undefined) query = query.limit(limit) as typeof query
  const rows = await query
  return buildRecipesBatch(rows.map((r) => r.recipe))
}

export async function getTopRecipes(limit = 3): Promise<Recipe[]> {
  try {
    const rows = await db
      .select({ recipe: recipes, saveCount: count(savedRecipes.id) })
      .from(recipes)
      .leftJoin(savedRecipes, and(eq(savedRecipes.recipeId, recipes.id), isNull(savedRecipes.dateDeleted)))
      .leftJoin(reviews, and(eq(reviews.recipeId, recipes.id)))
      .where(and(isNull(recipes.dateDeleted), eq(recipes.isPublic, 1), isNotNull(recipes.datePublished)))
      .groupBy(recipes.id)
      .orderBy(desc(recipes.viewCount), desc(avg(reviews.rating)), desc(count(savedRecipes.id)), desc(recipes.datePublished))
      .limit(limit)
    return buildRecipesBatch(rows.map((r) => r.recipe))
  } catch {
    return []
  }
}

export async function isSaved(userId: number, recipeId: number): Promise<boolean> {
  const [row] = await db.select().from(savedRecipes).where(
    and(eq(savedRecipes.userId, userId), eq(savedRecipes.recipeId, recipeId), isNull(savedRecipes.dateDeleted))
  )
  return !!row
}

export async function getRecipeSteps(recipeId: number): Promise<RecipeStep[]> {
  const rows = await db
    .select()
    .from(recipeSteps)
    .where(and(eq(recipeSteps.recipeId, recipeId), isNull(recipeSteps.dateDeleted)))
    .orderBy(asc(recipeSteps.position))
  return rows.map(mapStep)
}

type NewStep = { title?: string; content: string }

// Appends steps in array order in one transaction. The recipe row is locked FOR UPDATE so concurrent
// callers queue up instead of reading the same max position (#583). Positions are 0-based.
export async function createRecipeSteps(recipeId: number, data: NewStep[]): Promise<RecipeStep[]> {
  if (data.length === 0) return []
  const rows = await db.transaction(async (tx) => {
    await tx.select({ id: recipes.id }).from(recipes).where(eq(recipes.id, recipeId)).for('update')
    const [maxRow] = await tx
      .select({ maxPos: recipeSteps.position })
      .from(recipeSteps)
      .where(and(eq(recipeSteps.recipeId, recipeId), isNull(recipeSteps.dateDeleted)))
      .orderBy(desc(recipeSteps.position))
      .limit(1)
    const start = maxRow ? maxRow.maxPos + 1 : 0
    return tx.insert(recipeSteps).values(
      data.map((step, i) => ({
        recipeId,
        position: start + i,
        title: step.title ?? null,
        content: sanitizeRichText(step.content),
      })),
    ).returning()
  })
  return rows.sort((x, y) => x.position - y.position).map(mapStep)
}

export async function createRecipeStep(recipeId: number, data: NewStep): Promise<RecipeStep> {
  const [step] = await createRecipeSteps(recipeId, [data])
  return step
}

export async function updateRecipeStep({ stepId, recipeId, data }: { stepId: number; recipeId: number; data: { title?: string | null; content?: string } }): Promise<RecipeStep | null> {
  const updates: Partial<typeof recipeSteps.$inferInsert> = {}
  if (data.title !== undefined) updates.title = data.title
  if (data.content !== undefined) updates.content = sanitizeRichText(data.content)
  const [row] = await db
    .update(recipeSteps)
    .set(updates)
    .where(and(eq(recipeSteps.id, stepId), eq(recipeSteps.recipeId, recipeId), isNull(recipeSteps.dateDeleted)))
    .returning()
  return row ? mapStep(row) : null
}

export async function deleteRecipeStep(stepId: number, recipeId: number): Promise<boolean> {
  const updated = await db
    .update(recipeSteps)
    .set({ dateDeleted: new Date() })
    .where(and(eq(recipeSteps.id, stepId), eq(recipeSteps.recipeId, recipeId), isNull(recipeSteps.dateDeleted)))
    .returning()
  return updated.length > 0
}

export async function reorderRecipeSteps(recipeId: number, orderedIds: number[]): Promise<void> {
  if (orderedIds.length === 0) return
  await db.transaction(async (tx) => {
    // Same recipe-row lock as createRecipeSteps so a reorder can't interleave with an add (#583).
    await tx.select({ id: recipes.id }).from(recipes).where(eq(recipes.id, recipeId)).for('update')
    for (let i = 0; i < orderedIds.length; i++) {
      await tx
        .update(recipeSteps)
        .set({ position: i })
        .where(and(eq(recipeSteps.id, orderedIds[i]), eq(recipeSteps.recipeId, recipeId), isNull(recipeSteps.dateDeleted)))
    }
  })
}

function getForYouRecipesQuery(cuisinePreferences: string[]): SQL<unknown> {
  return and(
    isNull(recipes.dateDeleted),
    eq(recipes.isPublic, 1),
    isNotNull(recipes.datePublished),
    inArray(recipes.cuisineType, cuisinePreferences)
  )!
}

export async function getForYouRecipes(cuisinePreferences: string[], limit = 5): Promise<Recipe[]> {
  if (cuisinePreferences.length === 0) return []
  try {
    const query =  db
      .select()
      .from(recipes)
      .where(
        getForYouRecipesQuery(cuisinePreferences)
      )
      .orderBy(desc(recipes.datePublished))
      .limit(limit)
    const rows = await query
    return buildRecipesBatch(rows)
  } catch {
    return []
  }
}

// Follow redirects manually, re-running the SSRF guard on every hop. `fetch`'s built-in
// `redirect: 'follow'` would re-validate nothing, so a public page could 302 us onto an
// internal target (e.g. the cloud metadata endpoint). See ADR-0023.
async function guardedFetch(startUrl: URL, signal: AbortSignal): Promise<Response> {
  let url = startUrl

  const BLACKLISTED_HOSTS = process.env.BLACKLISTED_HOSTS?.split(',').map((h) => h.trim().toLowerCase()).filter(Boolean) ?? []
  if (BLACKLISTED_HOSTS.includes(url.hostname.toLowerCase())) {
    throw new Error(`Blocked host: ${url.hostname}`)
  }
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    // SSRF: `url` is validated by assertFetchableUrl (scheme + host denylist) before this
    // call and re-validated on every redirect hop below. Residual DNS-rebinding risk is an
    // accepted trade-off — see ADR-0023. (CodeQL flags this user-derived fetch regardless;
    // the alert is dismissed in code scanning with that justification.)
    const res = await fetch(url, { signal, redirect: 'manual' })
    if (res.status >= 300 && res.status < 400 && res.headers.has('location')) {
      const location = res.headers.get('location')!
      // Resolve relative redirects against the current URL, then re-validate scheme + host.
      url = assertFetchableUrl(new URL(location, url).toString())
      continue
    }
    return res
  }
  throw new Error('Too many redirects')
}

// Read a response body, aborting as soon as it exceeds MAX_RESPONSE_BYTES so a hostile
// server cannot force us to buffer an unbounded payload into memory.
async function readCappedBody(res: Response): Promise<string> {
  const declaredLength = Number(res.headers.get('content-length'))
  if (Number.isFinite(declaredLength) && declaredLength > MAX_RESPONSE_BYTES) {
    throw new Error('Response too large')
  }

  const reader = res.body?.getReader()
  if (!reader) return ''

  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_RESPONSE_BYTES) {
      await reader.cancel()
      throw new Error('Response too large')
    }
    chunks.push(value)
  }

  // Decode with the charset the server declares (older recipe sites still serve latin-1 /
  // windows-1252), falling back to UTF-8 when it's absent or unsupported by TextDecoder.
  const charset = res.headers.get('content-type')?.match(/charset=([^;\s]+)/i)?.[1]
  const body = Buffer.concat(chunks)
  if (charset) {
    try {
      return new TextDecoder(charset).decode(body)
    } catch {
      // Unknown/invalid charset label — fall through to UTF-8.
    }
  }
  return new TextDecoder().decode(body)
}

export async function scrapeRecipeFromUrl(url: string): Promise<ParsedRecipe | null> {
  try {
    const safeUrl = assertFetchableUrl(url)

    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
    let html: string
    try {
      const res = await guardedFetch(safeUrl, controller.signal)
      html = await readCappedBody(res)
    } finally {
      clearTimeout(timeout)
    }

    const rawRecipe = await scrapeRecipe(html, safeUrl.toString())
    return mapScrapedRecipe(rawRecipe, safeUrl.toString())
  } catch (error) {
    console.error('Error scraping recipe:', error)
    return null
  }
}