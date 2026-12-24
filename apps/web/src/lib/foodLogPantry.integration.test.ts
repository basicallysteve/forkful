import { describe, it, expect, vi, beforeEach, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { POST } from '../../app/api/log/route'
import { getSessionUser } from '@/lib/auth'
import { signUp } from './users'
import { createFood } from './foods'
import { createProduct } from './products'
import { createPantryItem } from './pantry'
import { deleteFoodLogEntry, getDailyLog } from './foodLog'

vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn() }))

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`,
})

function postRequest(body: unknown) {
  return new Request('http://localhost/api/log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mealSlot: 'Breakfast', ...(body as object) }),
  })
}

const LOG_DATE = '2026-12-03'

async function signedInUser(suffix: string) {
  const user = await signUp({
    username: `itestlogpan${suffix}`,
    email: `itestlogpan${suffix}@test.com`,
    password: 'password123',
    cuisinePreferences: [],
    dietaryRestrictions: [],
  })
  const userId = Number(user.id)
  vi.mocked(getSessionUser).mockResolvedValue({ userId, username: `itestlogpan${suffix}`, avatarUrl: null, needsOnboarding: false, passwordResetRequired: false })
  return userId
}

// 100 kcal per 1 cup serving; offers cup and g; density (g/ml) when given.
function makeFood(name = 'ITestLogPan Yogurt', density?: number) {
  return createFood({
    name,
    calories: 100, protein: 5, carbs: 10, fat: 2, fiber: 0,
    servingSize: 1, servingUnit: 'cup',
    density,
    measurements: [{ unit: 'cup' }, { unit: 'g' }],
  })
}

function makeProduct() {
  return createProduct({
    name: 'ITestLogPan Tub',
    calories: 100, protein: 5, carbs: 10, fat: 2, fiber: 0,
    servingSize: 1, servingUnit: 'cup',
    measurements: [{ unit: 'cup' }],
  })
}

function stockOf(userId: number, amount: number, unit: string, ids: { foodId?: number; productId?: number }) {
  return createPantryItem({
    userId,
    ...ids,
    originalSizeAmount: amount,
    originalSizeUnit: unit,
    currentSizeAmount: amount,
    currentSizeUnit: unit,
  })
}

async function currentAmount(pantryItemId: number) {
  const { rows } = await pool.query('SELECT current_size_amount FROM pantry_items WHERE id = $1', [pantryItemId])
  return Number(rows[0].current_size_amount)
}

describe('POST /api/log with pantryItemId (integration)', () => {
  beforeEach(() => {
    vi.mocked(getSessionUser).mockReset()
  })

  afterEach(async () => {
    await pool.query(`DELETE FROM pantry_items WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestlogpan%')`)
    await pool.query(`DELETE FROM users WHERE username LIKE 'itestlogpan%'`)
    await pool.query(`DELETE FROM products WHERE name LIKE 'ITestLogPan%'`)
    await pool.query(`DELETE FROM foods WHERE name LIKE 'ITestLogPan%'`)
  })

  afterAll(async () => {
    await pool.end()
  })

  it('deducts the logged amount from the pantry item and links the entry', async () => {
    const userId = await signedInUser('a')
    const food = await makeFood()
    const item = await stockOf(userId, 2, 'cup', { foodId: food.id })

    const res = await POST(postRequest({ foodId: food.id, pantryItemId: item.id, amount: 1, unit: 'cup', logDate: LOG_DATE }))

    expect(res.status).toBe(201)
    expect(await currentAmount(item.id)).toBe(1)
    const { rows } = await pool.query('SELECT pantry_item_id, calories FROM food_log_entries WHERE user_id = $1', [userId])
    expect(rows[0].pantry_item_id).toBe(item.id)
    expect(Number(rows[0].calories)).toBe(100)
  })

  it('the Daily Log entry carries the pantry item id, so the row can read From pantry (D12)', async () => {
    const userId = await signedInUser('z')
    const food = await makeFood()
    const item = await stockOf(userId, 2, 'cup', { foodId: food.id })
    await makeFood('ITestLogPan Plain')
    await POST(postRequest({ foodId: food.id, pantryItemId: item.id, amount: 1, unit: 'cup', logDate: LOG_DATE }))
    await POST(postRequest({ foodId: food.id, amount: 1, unit: 'cup', logDate: LOG_DATE }))

    const { entries } = await getDailyLog(userId, LOG_DATE)

    expect(entries.map((e) => e.pantryItemId)).toEqual([item.id, null])
  })

  it('floors the stock at 0 when logging more than is left, and still logs full nutrition', async () => {
    const userId = await signedInUser('b')
    const food = await makeFood()
    const item = await stockOf(userId, 0.5, 'cup', { foodId: food.id })

    const res = await POST(postRequest({ foodId: food.id, pantryItemId: item.id, amount: 1, unit: 'cup', logDate: LOG_DATE }))

    expect(res.status).toBe(201)
    expect((await res.json()).calories).toBe(100)
    expect(await currentAmount(item.id)).toBe(0)
  })

  it('converts g to the pantry unit (cup) using the Density', async () => {
    const userId = await signedInUser('c')
    const food = await makeFood('ITestLogPan Dense', 0.5)
    const item = await stockOf(userId, 2, 'cup', { foodId: food.id })

    // 1 cup = 236.588 ml; at 0.5 g/ml that is 118.294 g.
    const res = await POST(postRequest({ foodId: food.id, pantryItemId: item.id, amount: 118.294, unit: 'g', logDate: LOG_DATE }))

    expect(res.status).toBe(201)
    expect(await currentAmount(item.id)).toBe(1)
  })

  it('returns 400 and changes nothing when the logged unit cannot convert to the pantry unit', async () => {
    const userId = await signedInUser('d')
    const food = await makeFood() // no density
    const item = await stockOf(userId, 2, 'cup', { foodId: food.id })

    const res = await POST(postRequest({ foodId: food.id, pantryItemId: item.id, amount: 100, unit: 'g', logDate: LOG_DATE }))

    expect(res.status).toBe(400)
    expect(await currentAmount(item.id)).toBe(2)
    const { rows } = await pool.query('SELECT 1 FROM food_log_entries WHERE user_id = $1', [userId])
    expect(rows).toHaveLength(0)
  })

  it("returns 404 for another user's pantry item and leaves it untouched", async () => {
    const ownerId = await signedInUser('e1')
    const food = await makeFood()
    const item = await stockOf(ownerId, 2, 'cup', { foodId: food.id })
    const otherId = await signedInUser('e2')

    const res = await POST(postRequest({ foodId: food.id, pantryItemId: item.id, amount: 1, unit: 'cup', logDate: LOG_DATE }))

    expect(res.status).toBe(404)
    expect(await currentAmount(item.id)).toBe(2)
    const { rows } = await pool.query('SELECT 1 FROM food_log_entries WHERE user_id = $1', [otherId])
    expect(rows).toHaveLength(0)
  })

  it('returns 404 for a soft-deleted or unknown pantry item', async () => {
    const userId = await signedInUser('f')
    const food = await makeFood()
    const item = await stockOf(userId, 2, 'cup', { foodId: food.id })
    await pool.query('UPDATE pantry_items SET date_deleted = now() WHERE id = $1', [item.id])

    const deleted = await POST(postRequest({ foodId: food.id, pantryItemId: item.id, amount: 1, unit: 'cup', logDate: LOG_DATE }))
    expect(deleted.status).toBe(404)
    const unknown = await POST(postRequest({ foodId: food.id, pantryItemId: 2147483000, amount: 1, unit: 'cup', logDate: LOG_DATE }))
    expect(unknown.status).toBe(404)
    expect(await currentAmount(item.id)).toBe(2)
  })

  it('returns 400 when the pantry item is for a different Food or Product than the source', async () => {
    const userId = await signedInUser('g')
    const food = await makeFood()
    const otherFood = await makeFood('ITestLogPan Other')
    const product = await makeProduct()
    const foodItem = await stockOf(userId, 2, 'cup', { foodId: otherFood.id })
    const productItem = await stockOf(userId, 2, 'cup', { productId: product.id })

    const wrongFood = await POST(postRequest({ foodId: food.id, pantryItemId: foodItem.id, amount: 1, unit: 'cup', logDate: LOG_DATE }))
    expect(wrongFood.status).toBe(400)
    const foodVsProduct = await POST(postRequest({ foodId: food.id, pantryItemId: productItem.id, amount: 1, unit: 'cup', logDate: LOG_DATE }))
    expect(foodVsProduct.status).toBe(400)
    const productVsFood = await POST(postRequest({ sourceType: 'product', productId: product.id, pantryItemId: foodItem.id, amount: 1, unit: 'cup', logDate: LOG_DATE }))
    expect(productVsFood.status).toBe(400)
    expect(await currentAmount(foodItem.id)).toBe(2)
    expect(await currentAmount(productItem.id)).toBe(2)
  })

  it('deducts from a Product pantry item', async () => {
    const userId = await signedInUser('h')
    const product = await makeProduct()
    const item = await stockOf(userId, 3, 'cup', { productId: product.id })

    const res = await POST(postRequest({ sourceType: 'product', productId: product.id, pantryItemId: item.id, amount: 1, unit: 'cup', logDate: LOG_DATE }))

    expect(res.status).toBe(201)
    expect(await currentAmount(item.id)).toBe(2)
  })

  it('deducts from a frozen item and leaves it frozen, and deducts from an expired item', async () => {
    const userId = await signedInUser('i')
    const food = await makeFood()
    const frozen = await stockOf(userId, 2, 'cup', { foodId: food.id })
    await pool.query('UPDATE pantry_items SET frozen_date = now() WHERE id = $1', [frozen.id])
    const expired = await stockOf(userId, 2, 'cup', { foodId: food.id })
    await pool.query(`UPDATE pantry_items SET expiration_date = now() - interval '5 days' WHERE id = $1`, [expired.id])

    const f = await POST(postRequest({ foodId: food.id, pantryItemId: frozen.id, amount: 1, unit: 'cup', logDate: LOG_DATE }))
    const e = await POST(postRequest({ foodId: food.id, pantryItemId: expired.id, amount: 1, unit: 'cup', logDate: LOG_DATE }))

    expect(f.status).toBe(201)
    expect(e.status).toBe(201)
    expect(await currentAmount(frozen.id)).toBe(1)
    expect(await currentAmount(expired.id)).toBe(1)
    const { rows } = await pool.query('SELECT frozen_date FROM pantry_items WHERE id = $1', [frozen.id])
    expect(rows[0].frozen_date).not.toBeNull()
  })

  it('gives the stock back when the entry is later deleted (#565, replaces ADR-0025 Decision 3)', async () => {
    const userId = await signedInUser('j')
    const food = await makeFood()
    const item = await stockOf(userId, 2, 'cup', { foodId: food.id })
    const res = await POST(postRequest({ foodId: food.id, pantryItemId: item.id, amount: 1, unit: 'cup', logDate: LOG_DATE }))
    const entry = await res.json()

    expect(await deleteFoodLogEntry(entry.id, userId)).toBe(true)

    expect(await currentAmount(item.id)).toBe(2)
  })

  it('deducts from both of two parallel logs against the same pantry item', async () => {
    const userId = await signedInUser('m')
    const food = await makeFood()
    const item = await stockOf(userId, 2, 'cup', { foodId: food.id })

    const [a, b] = await Promise.all([
      POST(postRequest({ foodId: food.id, pantryItemId: item.id, amount: 0.5, unit: 'cup', logDate: LOG_DATE })),
      POST(postRequest({ foodId: food.id, pantryItemId: item.id, amount: 0.5, unit: 'cup', logDate: LOG_DATE })),
    ])

    expect(a.status).toBe(201)
    expect(b.status).toBe(201)
    expect(await currentAmount(item.id)).toBe(1)
  })

  it('returns 400 for a pantryItemId that is not a positive integer', async () => {
    await signedInUser('k')
    const food = await makeFood()
    for (const bad of ['abc', 0, -1, 1.5]) {
      const res = await POST(postRequest({ foodId: food.id, pantryItemId: bad, amount: 1, unit: 'cup', logDate: LOG_DATE }))
      expect(res.status).toBe(400)
    }
  })

  it('does not touch any stock when no pantryItemId is sent', async () => {
    const userId = await signedInUser('l')
    const food = await makeFood()
    const item = await stockOf(userId, 2, 'cup', { foodId: food.id })

    const res = await POST(postRequest({ foodId: food.id, amount: 1, unit: 'cup', logDate: LOG_DATE }))

    expect(res.status).toBe(201)
    expect(await currentAmount(item.id)).toBe(2)
    const { rows } = await pool.query('SELECT pantry_item_id FROM food_log_entries WHERE user_id = $1', [userId])
    expect(rows[0].pantry_item_id).toBeNull()
  })

  it('deducts 1 lb from a pound pantry item for a grams-only food, and rejects units that cannot convert', async () => {
    const userId = await signedInUser('lb')
    const food = await createFood({
      name: 'ITestLogPan Pork', calories: 250, protein: 20, carbs: 0, fat: 18, fiber: 0,
      servingSize: 100, servingUnit: 'g', measurements: [{ unit: 'g' }, { unit: 'scoop', gramsPerUnit: 453.592 }, { unit: 'slice' }],
    })
    const item = await stockOf(userId, 6, 'lb', { foodId: food.id })

    const res = await POST(postRequest({ foodId: food.id, pantryItemId: item.id, amount: 1, unit: 'lb', logDate: LOG_DATE }))
    expect(res.status).toBe(201)
    expect(await currentAmount(item.id)).toBe(5)

    const scoop = await POST(postRequest({ foodId: food.id, pantryItemId: item.id, amount: 1, unit: 'scoop', logDate: LOG_DATE }))
    expect(scoop.status).toBe(201)
    expect(await currentAmount(item.id)).toBeCloseTo(4, 3)

    const slice = await POST(postRequest({ foodId: food.id, pantryItemId: item.id, amount: 1, unit: 'slice', logDate: LOG_DATE }))
    expect(slice.status).toBe(400)
    // Without a pantry item, a unit the food does not list is still rejected.
    const plain = await POST(postRequest({ foodId: food.id, amount: 1, unit: 'lb', logDate: LOG_DATE }))
    expect(plain.status).toBe(400)
  })
})
