import { describe, it, expect, vi, beforeEach, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { POST } from '../../app/api/log/route'
import { DELETE } from '../../app/api/log/[id]/route'
import { getSessionUser } from '@/lib/auth'
import { signUp } from './users'
import { createFood } from './foods'
import { createRecipe } from './recipes'
import { createPantryItem, createPreparedMeal } from './pantry'

vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn() }))

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`,
})

const LOG_DATE = '2026-12-31'

function postRequest(body: unknown) {
  return new Request('http://localhost/api/log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mealSlot: 'Breakfast', logDate: LOG_DATE, ...(body as object) }),
  })
}

async function signedInUser(suffix: string) {
  const user = await signUp({
    username: `itestundo${suffix}`,
    email: `itestundo${suffix}@test.com`,
    password: 'password123',
    cuisinePreferences: [],
    dietaryRestrictions: [],
  })
  const userId = Number(user.id)
  vi.mocked(getSessionUser).mockResolvedValue({ userId, username: `itestundo${suffix}`, avatarUrl: null, needsOnboarding: false, passwordResetRequired: false })
  return userId
}

function makeFood() {
  return createFood({
    name: 'ITestUndo Yogurt',
    calories: 100, protein: 5, carbs: 10, fat: 2, fiber: 0,
    servingSize: 1, servingUnit: 'cup',
    measurements: [{ unit: 'cup' }],
  })
}

// The whole pantry row, so "exactly as before" compares every column rather than a chosen few.
async function pantryRowOf(id: number) {
  const { rows } = await pool.query('SELECT * FROM pantry_items WHERE id = $1', [id])
  return rows[0]
}

async function entryRow(id: number) {
  const { rows } = await pool.query('SELECT date_deleted FROM food_log_entries WHERE id = $1', [id])
  return rows[0]
}

function deleteRequest(id: number) {
  return DELETE(new Request(`http://localhost/api/log/${id}`, { method: 'DELETE' }), { params: Promise.resolve({ id: String(id) }) })
}

async function cleanup() {
  await pool.query(`DELETE FROM food_log_entries WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestundo%')`)
  await pool.query(`DELETE FROM pantry_items WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestundo%')`)
  await pool.query(`DELETE FROM recipes WHERE name LIKE 'ITestUndo%'`)
  await pool.query(`DELETE FROM users WHERE username LIKE 'itestundo%'`)
  await pool.query(`DELETE FROM foods WHERE name LIKE 'ITestUndo%'`)
}

afterAll(async () => {
  await pool.end()
})

// #844: Undo on the used-up toast undoes the whole log. The response names the entry that used the item up
// (clearedPantryItems[].logEntryId); deleting it deletes the entry and returns the item exactly as before.
describe('Undo of a used-up log (integration, #844)', () => {
  beforeEach(() => {
    vi.mocked(getSessionUser).mockReset()
  })
  beforeEach(cleanup)
  afterEach(cleanup)

  it('names the log entry on the used-up item, and deleting it returns the item exactly as before', async () => {
    const userId = await signedInUser('a')
    const food = await makeFood()
    const item = await createPantryItem({ userId, foodId: food.id, originalSizeAmount: 3, originalSizeUnit: 'cup', currentSizeAmount: 3, currentSizeUnit: 'cup', expirationDate: new Date('2027-03-01') })
    const before = await pantryRowOf(item.id)

    const res = await POST(postRequest({ foodId: food.id, pantryItemId: item.id, amount: 3, unit: 'cup' }))
    const entry = await res.json()
    expect(res.status).toBe(201)
    expect(entry.clearedPantryItems).toEqual([{ id: item.id, name: 'ITestUndo Yogurt', logEntryId: entry.id }])
    expect((await pantryRowOf(item.id)).date_deleted).not.toBeNull()

    expect((await deleteRequest(entry.id)).status).toBe(204)

    expect(await pantryRowOf(item.id)).toEqual(before)
    expect((await entryRow(entry.id)).date_deleted).not.toBeNull()
  })

  it('the "I used it all up" choice: item 2 cups, 3 logged, remaining 0, Undo gives back the 2', async () => {
    const userId = await signedInUser('b')
    const food = await makeFood()
    const item = await createPantryItem({ userId, foodId: food.id, originalSizeAmount: 2, originalSizeUnit: 'cup', currentSizeAmount: 2, currentSizeUnit: 'cup' })
    const before = await pantryRowOf(item.id)

    const res = await POST(postRequest({ foodId: food.id, pantryItemId: item.id, amount: 3, unit: 'cup', pantryRemainingAmount: 0 }))
    const entry = await res.json()
    expect(entry.clearedPantryItems).toEqual([{ id: item.id, name: 'ITestUndo Yogurt', logEntryId: entry.id }])

    expect((await deleteRequest(entry.id)).status).toBe(204)

    expect(await pantryRowOf(item.id)).toEqual(before)
    expect((await entryRow(entry.id)).date_deleted).not.toBeNull()
  })

  it('a Prepared Meal used up by a log comes back whole', async () => {
    const userId = await signedInUser('c')
    const food = await makeFood()
    const recipe = await createRecipe({
      name: 'ITestUndo Stew', meal: 'Dinner', description: '', serves: 4,
      ingredients: [{ food, quantity: 4, calories: 0, servingUnit: 'cup' }],
      date_published: null, isPublic: false, userId,
    })
    const meal = await createPreparedMeal({ userId, recipeShortId: recipe.shortId, servings: 2, deductions: [] })
    const before = await pantryRowOf(meal.id)

    const res = await POST(postRequest({ sourceType: 'prepared_meal', pantryItemId: meal.id, amount: 2, unit: 'serving' }))
    const entry = await res.json()
    expect(res.status).toBe(201)
    expect(entry.clearedPantryItems).toEqual([{ id: meal.id, name: 'ITestUndo Stew', logEntryId: entry.id }])

    expect((await deleteRequest(entry.id)).status).toBe(204)

    expect(await pantryRowOf(meal.id)).toEqual(before)
    expect((await entryRow(entry.id)).date_deleted).not.toBeNull()
  })

  it('a log that leaves stock behind clears nothing, so there is nothing to name', async () => {
    const userId = await signedInUser('d')
    const food = await makeFood()
    const item = await createPantryItem({ userId, foodId: food.id, originalSizeAmount: 3, originalSizeUnit: 'cup', currentSizeAmount: 3, currentSizeUnit: 'cup' })

    const entry = await (await POST(postRequest({ foodId: food.id, pantryItemId: item.id, amount: 1, unit: 'cup' }))).json()

    expect(entry.clearedPantryItems).toEqual([])
  })
})
