import { describe, it, expect, vi, beforeEach, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { POST } from '../../app/api/log/route'
import { getSessionUser } from '@/lib/auth'
import { signUp } from './users'
import { createFood } from './foods'
import { createRecipe, getRecipeByShortId } from './recipes'
import { createPreparedMeal } from './pantry'
import { deleteFoodLogEntry, restoreFoodLogEntry } from './foodLog'

vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn() }))

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`,
})

const LOG_DATE = '2026-12-07'

function postRequest(body: unknown) {
  return new Request('http://localhost/api/log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mealSlot: 'Breakfast', ...(body as object) }),
  })
}

async function signedInUser(suffix: string) {
  const user = await signUp({
    username: `itestlogest${suffix}`,
    email: `itestlogest${suffix}@test.com`,
    password: 'password123',
    cuisinePreferences: [],
    dietaryRestrictions: [],
  })
  const userId = Number(user.id)
  vi.mocked(getSessionUser).mockResolvedValue({ userId, username: `itestlogest${suffix}`, avatarUrl: null, needsOnboarding: false, passwordResetRequired: false })
  return userId
}

// 4 cups at 500 kcal = 2,000 kcal; an uncalibrated pinch makes it not Nutrition Complete when `incomplete`.
async function makeRecipe(userId: number, opts: { incomplete?: boolean } = {}) {
  const food = await createFood({
    name: 'ITestLogEst Stew', calories: 500, protein: 20, carbs: 40, fat: 10, fiber: 4,
    servingSize: 1, servingUnit: 'cup', measurements: [{ unit: 'cup' }],
  })
  const ingredients = [{ food, quantity: 4, calories: 0, servingUnit: 'cup' }]
  if (opts.incomplete) {
    const pinch = await createFood({
      name: 'ITestLogEst Pinch', calories: 10, protein: 0, carbs: 0, fat: 0, fiber: 0,
      servingSize: 1, servingUnit: 'g', measurements: [{ unit: 'g' }, { unit: 'pinch' }],
    })
    ingredients.push({ food: pinch, quantity: 1, calories: 0, servingUnit: 'pinch' })
  }
  return createRecipe({
    name: 'ITestLogEst Stew Recipe', meal: 'Dinner', description: '', serves: 4,
    ingredients, date_published: null, isPublic: false, userId,
  })
}

async function cleanup() {
  await pool.query(`DELETE FROM food_log_entries WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestlogest%')`)
  await pool.query(`DELETE FROM pantry_items WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestlogest%')`)
  await pool.query(`DELETE FROM recipes WHERE name LIKE 'ITestLogEst%'`)
  await pool.query(`DELETE FROM users WHERE username LIKE 'itestlogest%'`)
  await pool.query(`DELETE FROM foods WHERE name LIKE 'ITestLogEst%'`)
}

afterAll(async () => {
  await pool.end()
})

describe('POST /api/log with estimatedMacros (integration)', () => {
  beforeEach(() => {
    vi.mocked(getSessionUser).mockReset()
  })
  beforeEach(cleanup)
  afterEach(cleanup)

  it('logs an incomplete Prepared Meal as estimated with the typed 450 kcal, and leaves the Recipe unchanged', async () => {
    const userId = await signedInUser('a')
    const recipe = await makeRecipe(userId, { incomplete: true })
    const before = await getRecipeByShortId(recipe.shortId, userId)
    const meal = await createPreparedMeal({ userId, recipeShortId: recipe.shortId, servings: 8, deductions: [] })

    const res = await POST(postRequest({
      sourceType: 'prepared_meal', pantryItemId: meal.id, amount: 1, unit: 'serving', logDate: LOG_DATE,
      estimatedMacros: { calories: 450, protein: 20 },
    }))

    expect(res.status).toBe(201)
    const entry = await res.json()
    expect(entry.nutritionStatus).toBe('estimated')
    expect([entry.calories, entry.protein, entry.carbs, entry.fat, entry.fiber]).toEqual([450, 20, 0, 0, 0])
    const after = await getRecipeByShortId(recipe.shortId, userId)
    expect(after).toEqual(before)
  })

  it('rejects estimatedMacros for a Prepared Meal that is Nutrition Complete with a 400', async () => {
    const userId = await signedInUser('b')
    const recipe = await makeRecipe(userId)
    const meal = await createPreparedMeal({ userId, recipeShortId: recipe.shortId, servings: 8, deductions: [] })

    const res = await POST(postRequest({
      sourceType: 'prepared_meal', pantryItemId: meal.id, amount: 1, unit: 'serving', logDate: LOG_DATE,
      estimatedMacros: { calories: 450 },
    }))

    expect(res.status).toBe(400)
    const { rows } = await pool.query(`SELECT 1 FROM food_log_entries WHERE user_id = $1`, [userId])
    expect(rows).toHaveLength(0)
  })

  it('rejects estimatedMacros for a Food whose calories compute (Complete) with a 400', async () => {
    await signedInUser('c')
    const food = await createFood({
      name: 'ITestLogEst Rice', calories: 200, protein: 4, carbs: 40, fat: 1, fiber: 1,
      servingSize: 1, servingUnit: 'cup', measurements: [{ unit: 'cup' }],
    })

    const res = await POST(postRequest({ foodId: food.id, amount: 1, unit: 'cup', logDate: LOG_DATE, estimatedMacros: { calories: 10 } }))

    expect(res.status).toBe(400)
  })

  it.each([
    ['a negative calories value', { calories: -5 }],
    ['a negative protein value', { calories: 100, protein: -1 }],
    ['missing calories', { protein: 5 }],
    ['a non-numeric value', { calories: 'lots' }],
    ['calories just above the cap', { calories: 100000 }],
    ['calories of 1e9', { calories: 1e9 }],
    ['calories of 1e30', { calories: 1e30 }],
    ['protein just above the cap', { calories: 100, protein: 10000 }],
  ])('returns 400 for %s', async (_name, estimatedMacros) => {
    const userId = await signedInUser('d')
    const recipe = await makeRecipe(userId, { incomplete: true })
    const meal = await createPreparedMeal({ userId, recipeShortId: recipe.shortId, servings: 8, deductions: [] })

    const res = await POST(postRequest({
      sourceType: 'prepared_meal', pantryItemId: meal.id, amount: 1, unit: 'serving', logDate: LOG_DATE, estimatedMacros,
    }))

    expect(res.status).toBe(400)
  })

  it('estimates a Food in an uncalibrated unit; skipping it logs incomplete with zero macros', async () => {
    await signedInUser('e')
    const food = await createFood({
      name: 'ITestLogEst Salt', calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0,
      servingSize: 1, servingUnit: 'g', measurements: [{ unit: 'g' }, { unit: 'pinch' }],
    })

    const estimated = await (await POST(postRequest({ foodId: food.id, amount: 1, unit: 'pinch', logDate: LOG_DATE, estimatedMacros: { calories: 5 } }))).json()
    expect([estimated.nutritionStatus, estimated.calories]).toEqual(['estimated', 5])

    const skipped = await (await POST(postRequest({ foodId: food.id, amount: 1, unit: 'pinch', logDate: LOG_DATE }))).json()
    expect([skipped.nutritionStatus, skipped.calories]).toEqual(['incomplete', 0])
  })

  it('logs the largest allowed estimate (99,999 kcal, 9,999 g macros) with a 201', async () => {
    const userId = await signedInUser('f')
    const recipe = await makeRecipe(userId, { incomplete: true })
    const meal = await createPreparedMeal({ userId, recipeShortId: recipe.shortId, servings: 8, deductions: [] })

    const res = await POST(postRequest({
      sourceType: 'prepared_meal', pantryItemId: meal.id, amount: 1, unit: 'serving', logDate: LOG_DATE,
      estimatedMacros: { calories: 99999, protein: 9999, carbs: 9999, fat: 9999, fiber: 9999 },
    }))

    expect(res.status).toBe(201)
  })

  it('keeps the estimated status and macros after delete and Undo', async () => {
    const userId = await signedInUser('g')
    const recipe = await makeRecipe(userId, { incomplete: true })
    const meal = await createPreparedMeal({ userId, recipeShortId: recipe.shortId, servings: 8, deductions: [] })
    const res = await POST(postRequest({
      sourceType: 'prepared_meal', pantryItemId: meal.id, amount: 1, unit: 'serving', logDate: LOG_DATE,
      estimatedMacros: { calories: 450, protein: 20 },
    }))
    const entry = await res.json()

    expect(await deleteFoodLogEntry(entry.id, userId)).toBe(true)
    const restored = await restoreFoodLogEntry(entry.id, userId)

    expect(restored?.nutritionStatus).toBe('estimated')
    expect([restored?.calories, restored?.protein, restored?.carbs, restored?.fat, restored?.fiber]).toEqual([450, 20, 0, 0, 0])
  })
})
