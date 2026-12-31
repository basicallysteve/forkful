import { describe, it, expect, vi, beforeEach, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { POST } from '../../app/api/log/route'
import { getSessionUser } from '@/lib/auth'
import { signUp } from './users'
import { createFood } from './foods'
import { createRecipe, deleteRecipe } from './recipes'
import { createPantryItem, createPreparedMeal } from './pantry'
import { getDailyLog, searchLoggables } from './foodLog'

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
    username: `itestlogpm${suffix}`,
    email: `itestlogpm${suffix}@test.com`,
    password: 'password123',
    cuisinePreferences: [],
    dietaryRestrictions: [],
  })
  const userId = Number(user.id)
  vi.mocked(getSessionUser).mockResolvedValue({ userId, username: `itestlogpm${suffix}`, avatarUrl: null, needsOnboarding: false, passwordResetRequired: false })
  return userId
}

// 500 kcal, 20 g protein per cup.
function makeFood(name = 'ITestLogPM Stew') {
  return createFood({
    name,
    calories: 500, protein: 20, carbs: 40, fat: 10, fiber: 4,
    servingSize: 1, servingUnit: 'cup',
    measurements: [{ unit: 'cup' }],
  })
}

// 4 cups of the food = 2,000 kcal total; Serves 4. A second ingredient in an uncalibrated custom unit
// makes the recipe not Nutrition Complete.
async function makeRecipe(userId: number, opts: { incomplete?: boolean } = {}) {
  const food = await makeFood()
  const ingredients = [{ food, quantity: 4, calories: 0, servingUnit: 'cup' }]
  if (opts.incomplete) {
    const pinch = await createFood({
      name: 'ITestLogPM Pinch', calories: 10, protein: 0, carbs: 0, fat: 0, fiber: 0,
      servingSize: 1, servingUnit: 'g', measurements: [{ unit: 'g' }, { unit: 'pinch' }],
    })
    ingredients.push({ food: pinch, quantity: 1, calories: 0, servingUnit: 'pinch' })
  }
  const recipe = await createRecipe({
    name: 'ITestLogPM Stew Recipe', meal: 'Dinner', description: '', serves: 4,
    ingredients, date_published: null, isPublic: false, userId,
  })
  return { recipe, food }
}

async function currentAmount(pantryItemId: number) {
  const { rows } = await pool.query('SELECT current_size_amount FROM pantry_items WHERE id = $1', [pantryItemId])
  return Number(rows[0].current_size_amount)
}

async function cleanup() {
  await pool.query(`DELETE FROM food_log_entries WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestlogpm%')`)
  await pool.query(`DELETE FROM pantry_items WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestlogpm%')`)
  await pool.query(`DELETE FROM recipes WHERE name LIKE 'ITestLogPM%'`)
  await pool.query(`DELETE FROM users WHERE username LIKE 'itestlogpm%'`)
  await pool.query(`DELETE FROM foods WHERE name LIKE 'ITestLogPM%'`)
}

afterAll(async () => {
  await pool.end()
})

describe('POST /api/log with a Prepared Meal (integration)', () => {
  beforeEach(() => {
    vi.mocked(getSessionUser).mockReset()
  })

  beforeEach(cleanup)
  afterEach(cleanup)

  it('divides the total by the servings made (8, not Serves 4): 2 servings is 500 kcal, and the meal goes 8 to 6', async () => {
    const userId = await signedInUser('a')
    const { recipe } = await makeRecipe(userId)
    const meal = await createPreparedMeal({ userId, recipeShortId: recipe.shortId, servings: 8, deductions: [] })

    const res = await POST(postRequest({ sourceType: 'prepared_meal', pantryItemId: meal.id, amount: 2, unit: 'serving', logDate: LOG_DATE }))

    expect(res.status).toBe(201)
    const entry = await res.json()
    expect(entry.calories).toBe(500)
    expect(entry.protein).toBe(20)
    expect(entry.sourceType).toBe('prepared_meal')
    expect(entry.nutritionStatus).toBe('complete')
    expect(entry.recipeId).toBe(recipe.id)
    expect(entry.pantryItemId).toBe(meal.id)
    expect(await currentAmount(meal.id)).toBe(6)
    const { entries } = await getDailyLog(userId, LOG_DATE)
    expect(entries.map((e) => [e.nameSnapshot, e.amount, e.unit, e.calories])).toEqual([['ITestLogPM Stew Recipe', 2, 'serving', 500]])
  })

  it('leaves the raw-ingredient Pantry Items unchanged', async () => {
    const userId = await signedInUser('b')
    const { recipe, food } = await makeRecipe(userId)
    const raw = await createPantryItem({ userId, foodId: food.id, originalSizeAmount: 10, currentSizeAmount: 10, currentSizeUnit: 'cup' })
    const meal = await createPreparedMeal({ userId, recipeShortId: recipe.shortId, servings: 8, deductions: [] })

    await POST(postRequest({ sourceType: 'prepared_meal', pantryItemId: meal.id, amount: 1, unit: 'serving', logDate: LOG_DATE }))

    expect(await currentAmount(raw.id)).toBe(10)
  })

  it('gives the same numbers when the Recipe has been soft-deleted', async () => {
    const userId = await signedInUser('c')
    const { recipe } = await makeRecipe(userId)
    const meal = await createPreparedMeal({ userId, recipeShortId: recipe.shortId, servings: 8, deductions: [] })
    await deleteRecipe(recipe.id)

    const res = await POST(postRequest({ sourceType: 'prepared_meal', pantryItemId: meal.id, amount: 2, unit: 'serving', logDate: LOG_DATE }))

    expect(res.status).toBe(201)
    expect((await res.json()).calories).toBe(500)
  })

  it('accepts servings only: a request in g is a 400 and changes nothing', async () => {
    const userId = await signedInUser('d')
    const { recipe } = await makeRecipe(userId)
    const meal = await createPreparedMeal({ userId, recipeShortId: recipe.shortId, servings: 8, deductions: [] })

    const res = await POST(postRequest({ sourceType: 'prepared_meal', pantryItemId: meal.id, amount: 100, unit: 'g', logDate: LOG_DATE }))

    expect(res.status).toBe(400)
    expect(await currentAmount(meal.id)).toBe(8)
    expect((await getDailyLog(userId, LOG_DATE)).entries).toHaveLength(0)
  })

  it('rejects a Prepared Meal whose servings made is 0 with a 400, instead of logging 0 kcal', async () => {
    const userId = await signedInUser('g')
    const { recipe } = await makeRecipe(userId)
    const meal = await createPreparedMeal({ userId, recipeShortId: recipe.shortId, servings: 8, deductions: [] })
    await pool.query('UPDATE pantry_items SET original_size_amount = 0 WHERE id = $1', [meal.id])

    const res = await POST(postRequest({ sourceType: 'prepared_meal', pantryItemId: meal.id, amount: 1, unit: 'serving', logDate: LOG_DATE }))

    expect(res.status).toBe(400)
    expect((await res.json()).error).toContain('servings made')
    expect(await currentAmount(meal.id)).toBe(8)
    expect((await getDailyLog(userId, LOG_DATE)).entries).toHaveLength(0)
  })

  it('logs a Recipe that is not Nutrition Complete as incomplete, with the partial macros', async () => {
    const userId = await signedInUser('e')
    const { recipe } = await makeRecipe(userId, { incomplete: true })
    const meal = await createPreparedMeal({ userId, recipeShortId: recipe.shortId, servings: 8, deductions: [] })

    const res = await POST(postRequest({ sourceType: 'prepared_meal', pantryItemId: meal.id, amount: 2, unit: 'serving', logDate: LOG_DATE }))

    expect(res.status).toBe(201)
    const entry = await res.json()
    expect(entry.nutritionStatus).toBe('incomplete')
    // The 4 cups still count; the uncalibrated pinch adds nothing.
    expect(entry.calories).toBe(500)
  })

  it('floors the meal at 0 and removes it when the last servings are logged', async () => {
    const userId = await signedInUser('f')
    const { recipe } = await makeRecipe(userId)
    const meal = await createPreparedMeal({ userId, recipeShortId: recipe.shortId, servings: 2, deductions: [] })

    const res = await POST(postRequest({ sourceType: 'prepared_meal', pantryItemId: meal.id, amount: 3, unit: 'serving', logDate: LOG_DATE }))

    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.calories).toBe(3000)
    expect(body.clearedPantryItems).toEqual([{ id: meal.id, name: 'ITestLogPM Stew Recipe', logEntryId: body.id }])
    expect(await currentAmount(meal.id)).toBe(0)
  })

  it("404s for another user's Prepared Meal and for a pantry item that is not a Prepared Meal", async () => {
    const userId = await signedInUser('g')
    const { recipe, food } = await makeRecipe(userId)
    const meal = await createPreparedMeal({ userId, recipeShortId: recipe.shortId, servings: 8, deductions: [] })
    const raw = await createPantryItem({ userId, foodId: food.id, originalSizeAmount: 10, currentSizeAmount: 10, currentSizeUnit: 'cup' })

    const notAMeal = await POST(postRequest({ sourceType: 'prepared_meal', pantryItemId: raw.id, amount: 1, unit: 'serving', logDate: LOG_DATE }))
    await signedInUser('h')
    const someoneElses = await POST(postRequest({ sourceType: 'prepared_meal', pantryItemId: meal.id, amount: 1, unit: 'serving', logDate: LOG_DATE }))

    expect(notAMeal.status).toBe(404)
    expect(someoneElses.status).toBe(404)
    expect(await currentAmount(meal.id)).toBe(8)
  })

  it('requires a pantryItemId for a prepared_meal and rejects a food id beside it', async () => {
    await signedInUser('i')

    const missing = await POST(postRequest({ sourceType: 'prepared_meal', amount: 1, unit: 'serving', logDate: LOG_DATE }))
    const mixed = await POST(postRequest({ sourceType: 'prepared_meal', pantryItemId: 1, foodId: 1, amount: 1, unit: 'serving', logDate: LOG_DATE }))

    expect(missing.status).toBe(400)
    expect(mixed.status).toBe(400)
  })
})

describe('searchLoggables with a Prepared Meal (integration)', () => {
  beforeEach(cleanup)
  afterEach(cleanup)

  it('lists the Prepared Meal in the pantry group with its per-serving macros, matched by recipe name', async () => {
    const userId = await signedInUser('s')
    const { recipe } = await makeRecipe(userId)
    const meal = await createPreparedMeal({ userId, recipeShortId: recipe.shortId, servings: 8, deductions: [] })

    const found = await searchLoggables(userId, 'ITestLogPM Stew Rec')

    expect(found.pantry).toHaveLength(1)
    const row = found.pantry[0]
    expect(row.pantryItemId).toBe(meal.id)
    expect(row.name).toBe('ITestLogPM Stew Recipe')
    expect(row.food).toBeNull()
    expect(row.product).toBeNull()
    expect(row.amountLeft).toBe(8)
    expect(row.unit).toBe('serving')
    expect(row.preparedMeal?.perServing.calories).toBe(250)
    expect(row.preparedMeal?.nutritionStatus).toBe('complete')
  })

  it('lists it for an empty query too, and marks a not-Nutrition-Complete Recipe incomplete', async () => {
    const userId = await signedInUser('t')
    const { recipe } = await makeRecipe(userId, { incomplete: true })
    await createPreparedMeal({ userId, recipeShortId: recipe.shortId, servings: 8, deductions: [] })

    const found = await searchLoggables(userId, '')

    expect(found.pantry[0].preparedMeal?.nutritionStatus).toBe('incomplete')
    expect(found.pantry[0].preparedMeal?.perServing.calories).toBe(250)
  })
})
