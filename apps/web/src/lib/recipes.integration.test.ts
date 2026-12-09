import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { getRecipes, getRecipeByShortId, createRecipe, updateRecipe, deleteRecipe, saveRecipe, unsaveRecipe, getSavedRecipes, isSaved, getTopRecipes, incrementRecipeView } from './recipes'
import { createFood } from './foods'
import { signUp } from './users'
import type { Food } from '@forkful/core/types/Food'
import type { User } from '@forkful/core/types/User'

const connectionString = process.env.DATABASE_URL ||
  `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`

const pool = new Pool({ connectionString })

let testFood: Food
let testUser: User

async function cleanupRecipes() {
  await pool.query(`DELETE FROM "saved_recipes" WHERE recipe_id IN (SELECT id FROM "recipes" WHERE name LIKE 'ITest%')`)
  await pool.query(`DELETE FROM "recipes" WHERE name LIKE 'ITest%'`)
}

async function cleanupUsers() {
  await pool.query(`DELETE FROM "users" WHERE username LIKE 'itestuser_%'`)
}

describe('recipes data layer (integration)', () => {
  beforeAll(async () => {
    testFood = await createFood({
      name: 'ITest Ingredient Food',
      calories: 100,
      protein: 5,
      carbs: 10,
      fat: 2,
      fiber: 1,
      servingSize: 100,
      servingUnit: 'g',
      measurements: [{ unit: 'g' }],
    })
    testUser = await signUp({
      username: `itestuser_${Date.now()}`,
      email: `itestuser_${Date.now()}@example.com`,
      password: 'Password1!',
      cuisinePreferences: [],
      dietaryRestrictions: [],
    })
  })

  afterEach(async () => {
    await cleanupRecipes()
  })

  afterAll(async () => {
    await pool.query(`DELETE FROM "foods" WHERE name LIKE 'ITest%'`)
    await cleanupUsers()
    await pool.end()
  })

  it('createRecipe with a nonexistent food id fails and leaves no recipe row (atomic)', async () => {
    const missingFood = { ...testFood, id: 2147483000 }
    await expect(createRecipe({
      name: 'ITest Atomic Ghost',
      meal: 'Dinner',
      description: 'must not persist',
      ingredients: [{ food: missingFood, quantity: 1, calories: 1, servingUnit: 'g' }],
      date_published: null,
      isPublic: false,
    })).rejects.toBeDefined()
    const { rows } = await pool.query(`SELECT id FROM "recipes" WHERE name = 'ITest Atomic Ghost'`)
    expect(rows).toHaveLength(0)
  })

  it('creates and retrieves a recipe', async () => {
    const created = await createRecipe({
      name: 'ITest Pasta',
      meal: 'Dinner',
      description: 'A test pasta dish',
      ingredients: [{ food: testFood, quantity: 200, calories: 200, servingUnit: 'g' }],
      date_published: null,
      isPublic: true,
    })
    expect(created.id).toBeDefined()
    expect(created.name).toBe('ITest Pasta')
    expect(created.ingredients).toHaveLength(1)
    expect(created.ingredients[0].food.name).toBe('ITest Ingredient Food')

    const fetched = await getRecipeByShortId(created.shortId)
    expect(fetched).not.toBeNull()
    expect(fetched!.name).toBe('ITest Pasta')
  })

  it('derives nutritionComplete from the Food rows, not client calories (createRecipe and updateRecipe)', async () => {
    const sliceFood = await createFood({
      name: 'ITest Calibrated Slice Food',
      calories: 100,
      protein: 1,
      carbs: 10,
      fat: 1,
      fiber: 0,
      servingSize: 100,
      servingUnit: 'g',
      measurements: [{ unit: 'g' }, { unit: 'slice', gramsPerUnit: 30 }],
    })
    try {
      const created = await createRecipe({
        name: 'ITest Nutrition Complete',
        meal: 'Dinner',
        description: '',
        ingredients: [{ food: sliceFood, quantity: 2, calories: 0, servingUnit: 'slice' }],
        date_published: null,
        isPublic: true,
      })
      expect(created.nutritionComplete).toBe(true)

      const uncalibrated = await updateRecipe(created.id!, {
        name: 'ITest Nutrition Complete',
        ingredients: [{ food: sliceFood, quantity: 1, calories: 500, servingUnit: 'cup' }],
      })
      expect(uncalibrated!.nutritionComplete).toBe(false)

      const fixed = await updateRecipe(created.id!, {
        name: 'ITest Nutrition Complete',
        ingredients: [{ food: sliceFood, quantity: 2, calories: 0, servingUnit: 'slice' }],
      })
      expect(fixed!.nutritionComplete).toBe(true)
    } finally {
      await cleanupRecipes()
      await pool.query(`DELETE FROM "foods" WHERE id = $1`, [sliceFood.id])
    }
  })

  it('lists public recipes without a viewer', async () => {
    await createRecipe({ name: 'ITest Public Salad', meal: 'Lunch', description: '', ingredients: [], date_published: new Date(), isPublic: true })
    await createRecipe({ name: 'ITest Private Soup', meal: 'Dinner', description: '', ingredients: [], date_published: null, isPublic: false })

    const all = await getRecipes()
    const testResults = all.filter(r => r.name.startsWith('ITest'))
    expect(testResults.some(r => r.name === 'ITest Public Salad')).toBe(true)
    expect(testResults.some(r => r.name === 'ITest Private Soup')).toBe(false)
  })

  it('lists own private recipes when viewerId is provided', async () => {
    const userId = Number(testUser.id)
    await createRecipe({ name: 'ITest Owner Private', meal: 'Lunch', description: '', ingredients: [], date_published: null, isPublic: false, userId })
    await createRecipe({ name: 'ITest Other Private', meal: 'Dinner', description: '', ingredients: [], date_published: null, isPublic: false })

    const results = await getRecipes({ viewerId: userId })
    const testResults = results.filter(r => r.name.startsWith('ITest'))
    expect(testResults.some(r => r.name === 'ITest Owner Private')).toBe(true)
    expect(testResults.some(r => r.name === 'ITest Other Private')).toBe(false)
  })

  it('filters recipes by published status', async () => {
    const now = new Date()
    await createRecipe({ name: 'ITest Published', meal: 'Lunch', description: '', ingredients: [], date_published: now, isPublic: true })
    await createRecipe({ name: 'ITest Draft', meal: 'Dinner', description: '', ingredients: [], date_published: null, isPublic: true })

    const published = await getRecipes({ published: true })
    const testPublished = published.filter(r => r.name.startsWith('ITest'))
    expect(testPublished.every(r => r.date_published !== null)).toBe(true)

    const drafts = await getRecipes({ published: false })
    const testDrafts = drafts.filter(r => r.name.startsWith('ITest'))
    expect(testDrafts.every(r => r.date_published === null)).toBe(true)
  })

  it('filters recipes by ingredient', async () => {
    await createRecipe({
      name: 'ITest With Ingredient',
      meal: 'Dinner',
      description: '',
      ingredients: [{ food: testFood, quantity: 100, calories: 100, servingUnit: 'g' }],
      date_published: new Date(),
      isPublic: true,
    })
    await createRecipe({ name: 'ITest Without Ingredient', meal: 'Lunch', description: '', ingredients: [], date_published: new Date(), isPublic: true })

    const results = await getRecipes({ ingredient: 'test ingredient food' })
    const testResults = results.filter(r => r.name.startsWith('ITest'))
    expect(testResults.length).toBeGreaterThanOrEqual(1)
    expect(testResults.some(r => r.name === 'ITest With Ingredient')).toBe(true)
    expect(testResults.some(r => r.name === 'ITest Without Ingredient')).toBe(false)
  })

  it('updates a recipe', async () => {
    const created = await createRecipe({ name: 'ITest UpdateMe', meal: 'Lunch', description: 'old', ingredients: [], date_published: null, isPublic: true })
    const updated = await updateRecipe(created.id, { description: 'new description' })
    expect(updated?.description).toBe('new description')
    expect(updated?.name).toBe('ITest UpdateMe')
  })

  it('updating only date_published keeps the recipe ingredients (#336)', async () => {
    const created = await createRecipe({
      name: 'ITest KeepIngredients',
      meal: 'Lunch',
      description: '',
      ingredients: [{ food: testFood, quantity: 100, calories: 100, servingUnit: 'g' }],
      date_published: new Date(),
      isPublic: true,
    })
    const updated = await updateRecipe(created.id, { date_published: null })
    expect(updated?.date_published).toBeNull()
    const reloaded = await getRecipeByShortId(created.shortId)
    expect(reloaded?.ingredients).toHaveLength(1)
    expect(reloaded?.ingredients[0].food.id).toBe(testFood.id)
  })

  it('soft-deletes a recipe', async () => {
    const created = await createRecipe({ name: 'ITest DeleteMe', meal: 'Snack', description: '', ingredients: [], date_published: null, isPublic: true })
    const deleted = await deleteRecipe(created.id)
    expect(deleted).toBe(true)

    const fetched = await getRecipeByShortId(created.shortId)
    expect(fetched).toBeNull()
  })

  describe('saved recipes', () => {
    it('saves and retrieves a public recipe', async () => {
      const recipe = await createRecipe({ name: 'ITest Saveable', meal: 'Lunch', description: '', ingredients: [], date_published: null, isPublic: true })
      const userId = Number(testUser.id)

      await saveRecipe(userId, recipe.id)
      expect(await isSaved(userId, recipe.id)).toBe(true)

      const saved = await getSavedRecipes(userId)
      expect(saved.some(r => r.id === recipe.id)).toBe(true)
    })

    it('unsaves a recipe', async () => {
      const recipe = await createRecipe({ name: 'ITest UnsaveMe', meal: 'Lunch', description: '', ingredients: [], date_published: null, isPublic: true })
      const userId = Number(testUser.id)

      await saveRecipe(userId, recipe.id)
      expect(await isSaved(userId, recipe.id)).toBe(true)

      await unsaveRecipe(userId, recipe.id)
      expect(await isSaved(userId, recipe.id)).toBe(false)

      const saved = await getSavedRecipes(userId)
      expect(saved.some(r => r.id === recipe.id)).toBe(false)
    })

    it('re-saving a previously unsaved recipe works', async () => {
      const recipe = await createRecipe({ name: 'ITest ResaveMe', meal: 'Lunch', description: '', ingredients: [], date_published: null, isPublic: true })
      const userId = Number(testUser.id)

      await saveRecipe(userId, recipe.id)
      await unsaveRecipe(userId, recipe.id)
      await saveRecipe(userId, recipe.id)

      expect(await isSaved(userId, recipe.id)).toBe(true)
    })

    it('revokes saved bookmarks when recipe is made private via updateRecipe', async () => {
      const recipe = await createRecipe({ name: 'ITest RevokeMe', meal: 'Lunch', description: '', ingredients: [], date_published: null, isPublic: true })
      const userId = Number(testUser.id)

      await saveRecipe(userId, recipe.id)
      expect(await isSaved(userId, recipe.id)).toBe(true)

      await updateRecipe(recipe.id, { isPublic: false })
      expect(await isSaved(userId, recipe.id)).toBe(false)

      const saved = await getSavedRecipes(userId)
      expect(saved.some(r => r.id === recipe.id)).toBe(false)
    })

    it('getSavedRecipes excludes private recipes as defense-in-depth', async () => {
      const recipe = await createRecipe({ name: 'ITest DefenseRecipe', meal: 'Dinner', description: '', ingredients: [], date_published: null, isPublic: true })
      const userId = Number(testUser.id)

      await saveRecipe(userId, recipe.id)
      // Directly flip isPublic in DB, bypassing updateRecipe's revocation logic
      await pool.query(`UPDATE "recipes" SET "is_public" = 0 WHERE id = $1`, [recipe.id])

      const saved = await getSavedRecipes(userId)
      expect(saved.some(r => r.id === recipe.id)).toBe(false)
    })
  })

  describe('getTopRecipes', () => {
    it('returns public published recipes ordered by save count descending', async () => {
      const userId = Number(testUser.id)
      const published = new Date()

      const [r1, r2, r3] = await Promise.all([
        createRecipe({ name: 'ITest Top One', meal: 'Lunch', description: '', ingredients: [], date_published: published, isPublic: true }),
        createRecipe({ name: 'ITest Top Two', meal: 'Lunch', description: '', ingredients: [], date_published: published, isPublic: true }),
        createRecipe({ name: 'ITest Top Three', meal: 'Lunch', description: '', ingredients: [], date_published: published, isPublic: true }),
      ])

      // r2 saved twice, r1 once, r3 zero times
      await saveRecipe(userId, r2.id)
      const userId2 = Number((await signUp({ username: `itestuser_top_${Date.now()}`, email: `itestuser_top_${Date.now()}@example.com`, password: 'Password1!', cuisinePreferences: [], dietaryRestrictions: [] })).id)
      await saveRecipe(userId2, r2.id)
      await saveRecipe(userId, r1.id)

      const top = await getTopRecipes(3)
      const topIds = top.map(r => r.id)
      expect(topIds.indexOf(r2.id)).toBeLessThan(topIds.indexOf(r1.id))
      expect(topIds.indexOf(r1.id)).toBeLessThan(topIds.indexOf(r3.id))
    })

    it('respects the limit parameter', async () => {
      const published = new Date()
      await Promise.all([
        createRecipe({ name: 'ITest Limit A', meal: 'Lunch', description: '', ingredients: [], date_published: published, isPublic: true }),
        createRecipe({ name: 'ITest Limit B', meal: 'Lunch', description: '', ingredients: [], date_published: published, isPublic: true }),
        createRecipe({ name: 'ITest Limit C', meal: 'Lunch', description: '', ingredients: [], date_published: published, isPublic: true }),
      ])

      const top = await getTopRecipes(2)
      expect(top.length).toBeLessThanOrEqual(2)
    })

    it('excludes unpublished and private recipes', async () => {
      await Promise.all([
        createRecipe({ name: 'ITest Unpublished', meal: 'Lunch', description: '', ingredients: [], date_published: null, isPublic: true }),
        createRecipe({ name: 'ITest Private', meal: 'Lunch', description: '', ingredients: [], date_published: new Date(), isPublic: false }),
      ])

      const top = await getTopRecipes(10)
      expect(top.some(r => r.name === 'ITest Unpublished')).toBe(false)
      expect(top.some(r => r.name === 'ITest Private')).toBe(false)
    })
  })

  describe('getSavedRecipes with limit', () => {
    it('returns only the most recently saved recipes up to the limit', async () => {
      const userId = Number(testUser.id)
      const published = new Date()

      const [r1, r2, r3] = await Promise.all([
        createRecipe({ name: 'ITest SavedOrder A', meal: 'Lunch', description: '', ingredients: [], date_published: published, isPublic: true }),
        createRecipe({ name: 'ITest SavedOrder B', meal: 'Lunch', description: '', ingredients: [], date_published: published, isPublic: true }),
        createRecipe({ name: 'ITest SavedOrder C', meal: 'Lunch', description: '', ingredients: [], date_published: published, isPublic: true }),
      ])

      await saveRecipe(userId, r1.id)
      await saveRecipe(userId, r2.id)
      await saveRecipe(userId, r3.id)

      const saved = await getSavedRecipes(userId, 2)
      expect(saved).toHaveLength(2)
      // Most recently saved (r3, r2) should appear; r1 should be excluded
      expect(saved.some(r => r.id === r3.id)).toBe(true)
      expect(saved.some(r => r.id === r2.id)).toBe(true)
      expect(saved.some(r => r.id === r1.id)).toBe(false)
    })
  })

  describe('incrementRecipeView', () => {
    async function readViewCount(recipeId: number): Promise<number> {
      const { rows } = await pool.query(`SELECT "view_count" FROM "recipes" WHERE id = $1`, [recipeId])
      return Number(rows[0].view_count)
    }

    it('increments an anonymous view on a public recipe', async () => {
      const recipe = await createRecipe({ name: 'ITest ViewAnon', meal: 'Lunch', description: '', ingredients: [], date_published: new Date(), isPublic: true })
      expect(await readViewCount(recipe.id)).toBe(0)

      await incrementRecipeView(recipe.shortId)

      expect(await readViewCount(recipe.id)).toBe(1)
    })

    it('increments a view from a non-author viewer', async () => {
      const authorId = Number(testUser.id)
      const recipe = await createRecipe({ name: 'ITest ViewNonAuthor', meal: 'Lunch', description: '', ingredients: [], date_published: new Date(), isPublic: true, userId: authorId })

      await incrementRecipeView(recipe.shortId, authorId + 1)

      expect(await readViewCount(recipe.id)).toBe(1)
    })

    it("excludes the author's own view", async () => {
      const authorId = Number(testUser.id)
      const recipe = await createRecipe({ name: 'ITest ViewAuthor', meal: 'Lunch', description: '', ingredients: [], date_published: new Date(), isPublic: true, userId: authorId })

      await incrementRecipeView(recipe.shortId, authorId)

      expect(await readViewCount(recipe.id)).toBe(0)
    })

    it('is a no-op for a private recipe', async () => {
      const recipe = await createRecipe({ name: 'ITest ViewPrivate', meal: 'Lunch', description: '', ingredients: [], date_published: null, isPublic: false })

      await incrementRecipeView(recipe.shortId)

      expect(await readViewCount(recipe.id)).toBe(0)
    })

    it('is a no-op for a public but unpublished (draft) recipe', async () => {
      const recipe = await createRecipe({ name: 'ITest ViewPublicDraft', meal: 'Lunch', description: '', ingredients: [], date_published: null, isPublic: true })

      await incrementRecipeView(recipe.shortId)

      expect(await readViewCount(recipe.id)).toBe(0)
    })

    it('is a no-op for a soft-deleted recipe', async () => {
      const recipe = await createRecipe({ name: 'ITest ViewDeleted', meal: 'Lunch', description: '', ingredients: [], date_published: new Date(), isPublic: true })
      await deleteRecipe(recipe.id)

      await incrementRecipeView(recipe.shortId)

      expect(await readViewCount(recipe.id)).toBe(0)
    })
  })
})
