import { describe, it, expect, vi, beforeEach, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { GET, POST } from '../../app/api/log/route'
import { getSessionUser } from '@/lib/auth'
import { signUp } from './users'
import { createProduct } from './products'
import { createFood } from './foods'
import { deleteFoodLogEntry, restoreFoodLogEntry } from './foodLog'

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

describe('POST /api/log (integration)', () => {
  beforeEach(() => {
    vi.mocked(getSessionUser).mockReset()
  })

  afterEach(async () => {
    await pool.query(`DELETE FROM users WHERE username LIKE 'itestlogapi%'`)
    await pool.query(`DELETE FROM products WHERE name LIKE 'ITestLogApi%'`)
    await pool.query(`DELETE FROM foods WHERE name LIKE 'ITestLogApi%'`)
  })

  afterAll(async () => {
    await pool.end()
  })

  it('returns 404 and logs nothing when the foodId does not exist', async () => {
    const user = await signUp({
      username: 'itestlogapia',
      email: 'itestlogapia@test.com',
      password: 'password123',
      cuisinePreferences: [],
      dietaryRestrictions: [],
    })
    const userId = Number(user.id)
    vi.mocked(getSessionUser).mockResolvedValue({ userId, username: 'itestlogapia', avatarUrl: null, needsOnboarding: false, passwordResetRequired: false })

    const res = await POST(postRequest({ foodId: 2147483000, amount: 1, unit: 'g', logDate: '2026-11-16' }))

    expect(res.status).toBe(404)
    const { rows } = await pool.query('SELECT 1 FROM food_log_entries WHERE user_id = $1', [userId])
    expect(rows).toHaveLength(0)
  })
  async function signedInUser(suffix: string) {
    const user = await signUp({
      username: `itestlogapi${suffix}`,
      email: `itestlogapi${suffix}@test.com`,
      password: 'password123',
      cuisinePreferences: [],
      dietaryRestrictions: [],
    })
    const userId = Number(user.id)
    vi.mocked(getSessionUser).mockResolvedValue({ userId, username: `itestlogapi${suffix}`, avatarUrl: null, needsOnboarding: false, passwordResetRequired: false })
    return userId
  }

  // 100 kcal per 170 g serving.
  function makeProduct() {
    return createProduct({
      name: 'ITestLogApi Yogurt',
      calories: 100, protein: 5, carbs: 10, fat: 2, fiber: 0,
      servingSize: 170, servingUnit: 'g',
      measurements: [{ unit: 'g' }],
    })
  }

  it('logs a Product amount via its Serving Definition and lists it with its name', async () => {
    await signedInUser('p1')
    const product = await makeProduct()

    const res = await POST(postRequest({ sourceType: 'product', productId: product.id, amount: 340, unit: 'g', logDate: '2026-11-16' }))
    expect(res.status).toBe(201)
    const entry = await res.json()
    expect(entry.calories).toBe(200)
    expect(entry.nutritionStatus).toBe('complete')

    const getRes = await GET(new Request('http://localhost/api/log?date=2026-11-16'))
    const daily = await getRes.json()
    expect(daily.entries).toHaveLength(1)
    expect(daily.entries[0].product.name).toBe('ITestLogApi Yogurt')
    expect(daily.entries[0].nutritionStatus).toBe('complete')
    expect(daily.total.calories).toBe(200)
  })

  it('restores a deleted Product entry with its product still attached', async () => {
    const userId = await signedInUser('p1r')
    const product = await makeProduct()
    const res = await POST(postRequest({ sourceType: 'product', productId: product.id, amount: 340, unit: 'g', logDate: '2026-11-16' }))
    const entry = await res.json()

    expect(await deleteFoodLogEntry(entry.id, userId)).toBe(true)
    const restored = await restoreFoodLogEntry(entry.id, userId)
    expect(restored?.product?.name).toBe('ITestLogApi Yogurt')
  })

  it('returns 400 for a unit the Product does not offer', async () => {
    await signedInUser('p2')
    const product = await makeProduct()
    const res = await POST(postRequest({ sourceType: 'product', productId: product.id, amount: 1, unit: 'cup', logDate: '2026-11-16' }))
    expect(res.status).toBe(400)
  })

  it('returns 404 for an unknown or soft-deleted product', async () => {
    await signedInUser('p3')
    const unknown = await POST(postRequest({ sourceType: 'product', productId: 2147483000, amount: 1, unit: 'g', logDate: '2026-11-16' }))
    expect(unknown.status).toBe(404)

    const product = await makeProduct()
    await pool.query('UPDATE products SET date_deleted = now() WHERE id = $1', [product.id])
    const deleted = await POST(postRequest({ sourceType: 'product', productId: product.id, amount: 1, unit: 'g', logDate: '2026-11-16' }))
    expect(deleted.status).toBe(404)
  })

  it('returns 400 when both foodId and productId are sent', async () => {
    await signedInUser('p4')
    const product = await makeProduct()
    const food = await createFood({ name: 'ITestLogApi Rice', calories: 100, protein: 1, carbs: 20, fat: 0, fiber: 0, servingSize: 100, servingUnit: 'g', measurements: [{ unit: 'g' }] })
    const res = await POST(postRequest({ foodId: food.id, productId: product.id, amount: 1, unit: 'g', logDate: '2026-11-16' }))
    expect(res.status).toBe(400)
  })

  it('reads existing Food entries back as nutritionStatus complete', async () => {
    await signedInUser('p5')
    const food = await createFood({ name: 'ITestLogApi Rice', calories: 100, protein: 1, carbs: 20, fat: 0, fiber: 0, servingSize: 100, servingUnit: 'g', measurements: [{ unit: 'g' }] })
    const res = await POST(postRequest({ foodId: food.id, amount: 100, unit: 'g', logDate: '2026-11-16' }))
    expect(res.status).toBe(201)
    const getRes = await GET(new Request('http://localhost/api/log?date=2026-11-16'))
    const daily = await getRes.json()
    expect(daily.entries[0].nutritionStatus).toBe('complete')
  })
})
