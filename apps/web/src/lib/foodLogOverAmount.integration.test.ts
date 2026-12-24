import { describe, it, expect, vi, beforeEach, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { POST } from '../../app/api/log/route'
import { getSessionUser } from '@/lib/auth'
import { signUp } from './users'
import { createFood } from './foods'
import { createPantryItem } from './pantry'
import { deleteFoodLogEntry } from './foodLog'

vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn() }))

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`,
})

const LOG_DATE = '2026-12-21'

function postRequest(body: unknown) {
  return new Request('http://localhost/api/log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mealSlot: 'Breakfast', logDate: LOG_DATE, ...(body as object) }),
  })
}

async function signedInUser(suffix: string) {
  const user = await signUp({
    username: `itestover${suffix}`,
    email: `itestover${suffix}@test.com`,
    password: 'password123',
    cuisinePreferences: [],
    dietaryRestrictions: [],
  })
  const userId = Number(user.id)
  vi.mocked(getSessionUser).mockResolvedValue({ userId, username: `itestover${suffix}`, avatarUrl: null, needsOnboarding: false, passwordResetRequired: false })
  return userId
}

// 100 kcal per 1 cup serving; offers cup and g; density 0.5 g/ml so g converts to cup.
function makeFood() {
  return createFood({
    name: 'ITestOver Yogurt',
    calories: 100, protein: 5, carbs: 10, fat: 2, fiber: 0,
    servingSize: 1, servingUnit: 'cup',
    density: 0.5,
    measurements: [{ unit: 'cup' }, { unit: 'g' }],
  })
}

function stockOf(userId: number, foodId: number, amount: number) {
  return createPantryItem({ userId, foodId, originalSizeAmount: amount, originalSizeUnit: 'cup', currentSizeAmount: amount, currentSizeUnit: 'cup' })
}

async function pantryRow(id: number) {
  const { rows } = await pool.query('SELECT current_size_amount, date_deleted FROM pantry_items WHERE id = $1', [id])
  return { amount: Number(rows[0].current_size_amount), deleted: rows[0].date_deleted !== null }
}

async function deductedOf(entryId: number) {
  const { rows } = await pool.query('SELECT pantry_deducted_amount FROM food_log_entries WHERE id = $1', [entryId])
  return rows[0].pantry_deducted_amount === null ? null : Number(rows[0].pantry_deducted_amount)
}

describe('over-amount log with a stated remaining amount (integration, #565 slice B)', () => {
  beforeEach(() => {
    vi.mocked(getSessionUser).mockReset()
  })

  afterEach(async () => {
    await pool.query(`DELETE FROM food_log_entries WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestover%')`)
    await pool.query(`DELETE FROM pantry_items WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestover%')`)
    await pool.query(`DELETE FROM users WHERE username LIKE 'itestover%'`)
    await pool.query(`DELETE FROM foods WHERE name LIKE 'ITestOver%'`)
  })

  afterAll(async () => {
    await pool.end()
  })

  it('sets the item to the remaining amount and stores the real difference as the deduction', async () => {
    const userId = await signedInUser('a')
    const food = await makeFood()
    const item = await stockOf(userId, food.id, 2)

    const res = await POST(postRequest({ foodId: food.id, pantryItemId: item.id, amount: 3, unit: 'cup', pantryRemainingAmount: 0.5 }))
    const entry = await res.json()

    expect(res.status).toBe(201)
    expect(await pantryRow(item.id)).toEqual({ amount: 0.5, deleted: false })
    expect(await deductedOf(entry.id)).toBe(1.5)
    expect(entry.clearedPantryItems).toEqual([])
  })

  it('treats a remaining amount of 0 as used up: the item is removed and the whole stock is the deduction', async () => {
    const userId = await signedInUser('b')
    const food = await makeFood()
    const item = await stockOf(userId, food.id, 2)

    const res = await POST(postRequest({ foodId: food.id, pantryItemId: item.id, amount: 3, unit: 'cup', pantryRemainingAmount: 0 }))
    const entry = await res.json()

    expect(res.status).toBe(201)
    expect((await pantryRow(item.id)).deleted).toBe(true)
    expect(await deductedOf(entry.id)).toBe(2)
    expect(entry.clearedPantryItems).toHaveLength(1)
  })

  it('works when the amount is logged in another unit (remaining is always in the pantry unit)', async () => {
    const userId = await signedInUser('c')
    const food = await makeFood()
    const item = await stockOf(userId, food.id, 2)

    // 300 g is about 2.54 cups, more than the 2 cups left.
    const res = await POST(postRequest({ foodId: food.id, pantryItemId: item.id, amount: 300, unit: 'g', pantryRemainingAmount: 1.25 }))
    const entry = await res.json()

    expect(res.status).toBe(201)
    expect(await pantryRow(item.id)).toEqual({ amount: 1.25, deleted: false })
    expect(await deductedOf(entry.id)).toBe(0.75)
  })

  it('gives back exactly the stored difference when the entry is deleted', async () => {
    const userId = await signedInUser('d')
    const food = await makeFood()
    const item = await stockOf(userId, food.id, 2)
    const res = await POST(postRequest({ foodId: food.id, pantryItemId: item.id, amount: 3, unit: 'cup', pantryRemainingAmount: 0.5 }))
    const entry = await res.json()

    expect(await deleteFoodLogEntry(entry.id, userId)).toBe(true)

    expect(await pantryRow(item.id)).toEqual({ amount: 2, deleted: false })
  })

  it.each([
    ['more than the item holds', 2.5],
    ['negative', -1],
    ['not a number', 'half'],
  ])('rejects a remaining amount that is %s with 400 and changes nothing', async (_label, remaining) => {
    const userId = await signedInUser('e')
    const food = await makeFood()
    const item = await stockOf(userId, food.id, 2)

    const res = await POST(postRequest({ foodId: food.id, pantryItemId: item.id, amount: 3, unit: 'cup', pantryRemainingAmount: remaining }))

    expect(res.status).toBe(400)
    expect(await pantryRow(item.id)).toEqual({ amount: 2, deleted: false })
    const { rows } = await pool.query(`SELECT 1 FROM food_log_entries WHERE user_id = $1`, [userId])
    expect(rows).toHaveLength(0)
  })

  it('rejects a remaining amount when the log is not more than what is left (400)', async () => {
    const userId = await signedInUser('f')
    const food = await makeFood()
    const item = await stockOf(userId, food.id, 2)

    const res = await POST(postRequest({ foodId: food.id, pantryItemId: item.id, amount: 1, unit: 'cup', pantryRemainingAmount: 0.5 }))

    expect(res.status).toBe(400)
    expect(await pantryRow(item.id)).toEqual({ amount: 2, deleted: false })
  })

  it("never touches another user's pantry item", async () => {
    const otherId = await signedInUser('g1')
    const food = await makeFood()
    const theirs = await stockOf(otherId, food.id, 2)
    await signedInUser('g2')

    const res = await POST(postRequest({ foodId: food.id, pantryItemId: theirs.id, amount: 3, unit: 'cup', pantryRemainingAmount: 0.5 }))

    expect(res.status).toBe(404)
    expect(await pantryRow(theirs.id)).toEqual({ amount: 2, deleted: false })
  })
})
