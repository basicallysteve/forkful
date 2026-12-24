import { describe, it, expect, vi, beforeEach, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { POST } from '../../app/api/log/route'
import { POST as PREPARE } from '../../app/api/pantry/prepare/route'
import { getSessionUser } from '@/lib/auth'
import { signUp } from './users'
import { createFood } from './foods'
import { createRecipe } from './recipes'
import { createPantryItem } from './pantry'
import type { FillLevel } from '@forkful/core/types/PantryItem'

vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn() }))

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`,
})

const LOG_DATE = '2026-12-08'

function logRequest(body: unknown) {
  return new Request('http://localhost/api/log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mealSlot: 'Dinner', logDate: LOG_DATE, ...(body as object) }),
  })
}

async function signedInUser(suffix: string) {
  const user = await signUp({
    username: `itestfld${suffix}`,
    email: `itestfld${suffix}@test.com`,
    password: 'password123',
    cuisinePreferences: [],
    dietaryRestrictions: [],
  })
  const userId = Number(user.id)
  vi.mocked(getSessionUser).mockResolvedValue({ userId, username: `itestfld${suffix}`, avatarUrl: null, needsOnboarding: false, passwordResetRequired: false })
  return userId
}

function makeFood(name: string) {
  return createFood({
    name: `ITestFld ${name}`,
    calories: 100, protein: 5, carbs: 10, fat: 2, fiber: 0,
    servingSize: 100, servingUnit: 'g',
    measurements: [{ unit: 'g' }, { unit: 'oz' }],
  })
}

// A 16 oz item at the given level, with the given current amount.
function stock(userId: number, foodId: number, fillLevel: FillLevel | null, current: number) {
  return createPantryItem({
    userId, foodId, fillLevel,
    originalSizeAmount: 16, originalSizeUnit: 'oz',
    currentSizeAmount: current, currentSizeUnit: 'oz',
  })
}

async function row(id: number) {
  const { rows } = await pool.query('SELECT current_size_amount, fill_level, date_deleted FROM pantry_items WHERE id = $1', [id])
  return { current: Number(rows[0].current_size_amount), level: rows[0].fill_level as string | null, deleted: rows[0].date_deleted !== null }
}

async function logOz(foodId: number, pantryItemId: number, amount: number) {
  const res = await POST(logRequest({ foodId, pantryItemId, amount, unit: 'oz' }))
  expect(res.status).toBe(201)
  return res.json()
}

async function cleanup() {
  await pool.query(`DELETE FROM food_log_entries WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestfld%')`)
  await pool.query(`DELETE FROM pantry_items WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestfld%')`)
  await pool.query(`DELETE FROM recipes WHERE name LIKE 'ITestFld%'`)
  await pool.query(`DELETE FROM users WHERE username LIKE 'itestfld%'`)
  await pool.query(`DELETE FROM foods WHERE name LIKE 'ITestFld%'`)
}

afterAll(async () => { await pool.end() })

describe('logging from a Fill Level Pantry Item (#608)', () => {
  beforeEach(() => { vi.mocked(getSessionUser).mockReset() })
  beforeEach(cleanup)
  afterEach(cleanup)

  it('4 oz from a Full 16 oz item leaves 12, partially_used, no check', async () => {
    const userId = await signedInUser('a')
    const food = await makeFood('Rice')
    const item = await stock(userId, food.id, 'full', 16)

    const body = await logOz(food.id, item.id, 4)

    expect(await row(item.id)).toEqual({ current: 12, level: 'partially_used', deleted: false })
    expect(body.levelChanges).toEqual([{ pantryItemId: item.id, name: 'ITestFld Rice', from: 'full', to: 'partially_used', needsCheck: false }])
  })

  it('3 oz from a Partially used item at 8 leaves 5, partially_used, needs a check', async () => {
    const userId = await signedInUser('b')
    const food = await makeFood('Rice')
    const item = await stock(userId, food.id, 'partially_used', 8)

    const body = await logOz(food.id, item.id, 3)

    expect(await row(item.id)).toEqual({ current: 5, level: 'partially_used', deleted: false })
    expect(body.levelChanges).toEqual([{ pantryItemId: item.id, name: 'ITestFld Rice', from: 'partially_used', to: 'partially_used', needsCheck: true }])
  })

  it('6 oz from a Partially used item at 8 leaves 2, almost_empty, needs a check', async () => {
    const userId = await signedInUser('c')
    const food = await makeFood('Rice')
    const item = await stock(userId, food.id, 'partially_used', 8)

    const body = await logOz(food.id, item.id, 6)

    expect(await row(item.id)).toEqual({ current: 2, level: 'almost_empty', deleted: false })
    expect(body.levelChanges).toEqual([{ pantryItemId: item.id, name: 'ITestFld Rice', from: 'partially_used', to: 'almost_empty', needsCheck: true }])
  })

  it('logging the rest removes the item (#555) and reports no level change', async () => {
    const userId = await signedInUser('d')
    const food = await makeFood('Rice')
    const item = await stock(userId, food.id, 'almost_empty', 2.4)

    const body = await logOz(food.id, item.id, 2.4)

    expect((await row(item.id)).deleted).toBe(true)
    expect(body.clearedPantryItems).toEqual([{ id: item.id, name: 'ITestFld Rice' }])
    expect(body.levelChanges).toEqual([])
  })

  it('an Exact item behaves as before and has no levelChanges', async () => {
    const userId = await signedInUser('e')
    const food = await makeFood('Rice')
    const item = await stock(userId, food.id, null, 16)

    const body = await logOz(food.id, item.id, 4)

    expect(await row(item.id)).toEqual({ current: 12, level: null, deleted: false })
    expect(body.levelChanges).toEqual([])
  })
})

describe('Prepare Meal with Fill Level ingredients (#608)', () => {
  beforeEach(() => { vi.mocked(getSessionUser).mockReset() })
  beforeEach(cleanup)
  afterEach(cleanup)

  it('2 Fill Level items give 2 levelChanges in one response, and an Exact item adds none', async () => {
    const userId = await signedInUser('f')
    const rice = await makeFood('Rice')
    const beans = await makeFood('Beans')
    const salt = await makeFood('Salt')
    const recipe = await createRecipe({
      name: 'ITestFld Stew', meal: 'Dinner', description: '', serves: 2,
      ingredients: [rice, beans].map((food) => ({ food, quantity: 1, calories: 100, servingUnit: 'g' })),
      date_published: null, isPublic: false, userId,
    })
    const riceItem = await stock(userId, rice.id, 'full', 16)
    const beansItem = await stock(userId, beans.id, 'partially_used', 8)
    const saltItem = await stock(userId, salt.id, null, 16)

    const res = await PREPARE(new Request('http://localhost/api/pantry/prepare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipeShortId: recipe.shortId, servings: 2, skipDeduction: false,
        deductions: [
          { pantryItemId: riceItem.id, amount: 4 },
          { pantryItemId: beansItem.id, amount: 6 },
          { pantryItemId: saltItem.id, amount: 1 },
        ],
      }),
    }))

    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.levelChanges).toEqual([
      { pantryItemId: riceItem.id, name: 'ITestFld Rice', from: 'full', to: 'partially_used', needsCheck: false },
      { pantryItemId: beansItem.id, name: 'ITestFld Beans', from: 'partially_used', to: 'almost_empty', needsCheck: true },
    ])
    expect(await row(riceItem.id)).toEqual({ current: 12, level: 'partially_used', deleted: false })
    expect(await row(beansItem.id)).toEqual({ current: 2, level: 'almost_empty', deleted: false })
    expect(await row(saltItem.id)).toEqual({ current: 15, level: null, deleted: false })
  })

  it.each([
    ['full', 'partially_used'],
    ['partially_used', 'almost_empty'],
    ['almost_empty', 'almost_empty'],
  ] as const)('prepare: a level-only %s item subtracts nothing and suggests %s (#611)', async (level, suggested) => {
    const userId = await signedInUser(`lvo${level.slice(0, 4)}`)
    const jam = await makeFood(`Jam ${level}`)
    const recipe = await createRecipe({
      name: `ITestFld Toast ${level}`, meal: 'Breakfast', description: '', serves: 2,
      ingredients: [{ food: jam, quantity: 2, calories: 100, servingUnit: 'Tbs' }],
      date_published: null, isPublic: false, userId,
    })
    const item = await stock(userId, jam.id, level, 8)

    const res = await PREPARE(new Request('http://localhost/api/pantry/prepare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipeShortId: recipe.shortId, servings: 2, skipDeduction: false, deductions: [], levelOnlyPantryItemIds: [item.id] }),
    }))

    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.levelChanges).toEqual([{ pantryItemId: item.id, name: `ITestFld Jam ${level}`, from: level, to: suggested, needsCheck: true }])
    expect((await row(item.id)).current).toBe(8)
  })
})
