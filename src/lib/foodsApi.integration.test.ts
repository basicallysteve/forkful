import { describe, it, expect, vi, beforeEach, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { POST } from '../../app/api/foods/route'
import { PUT, DELETE } from '../../app/api/foods/[slug]/route'
import { getSessionUser, isAdmin } from '@/lib/auth'
import { createFood, getFoodBySlug } from '@/lib/foods'
import { createRecipe } from '@/lib/recipes'
import { createPantryItem } from '@/lib/pantry'
import { createFoodLogEntry } from '@/lib/foodLog'
import { signUp } from '@/lib/users'

vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn(), isAdmin: vi.fn() }))

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`,
})

const signedIn = { userId: 1, username: 'agent', avatarUrl: null, needsOnboarding: false, needsPasswordReset: false }

const newFood = {
  name: 'ITest Route Apple',
  calories: 95,
  protein: 0.5,
  carbs: 25,
  fat: 0.3,
  fiber: 4,
  servingSize: 1,
  servingUnit: 'medium',
  measurements: [{ unit: 'medium' }, { unit: 'g' }],
}

function jsonRequest(method: string, body?: unknown) {
  return new Request('http://localhost/api/foods', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

const params = (slug: string) => ({ params: Promise.resolve({ slug }) })

describe('food write routes require sign-in (integration)', () => {
  beforeEach(() => {
    vi.mocked(getSessionUser).mockReset()
    vi.mocked(isAdmin).mockReset()
  })

  afterEach(async () => {
    await pool.query(`DELETE FROM food_log_entries WHERE food_id IN (SELECT id FROM foods WHERE name LIKE 'ITest%')`)
    await pool.query(`DELETE FROM pantry_items WHERE food_id IN (SELECT id FROM foods WHERE name LIKE 'ITest%')`)
    await pool.query(`DELETE FROM recipes WHERE name LIKE 'ITest%'`)
    await pool.query(`DELETE FROM "foods" WHERE name LIKE 'ITest%'`)
    await pool.query(`DELETE FROM users WHERE username LIKE 'itestfooddel%'`)
  })

  afterAll(async () => {
    await pool.end()
  })

  describe('POST /api/foods', () => {
    it('returns 401 and creates nothing without a session', async () => {
      vi.mocked(getSessionUser).mockResolvedValue(null)
      const res = await POST(jsonRequest('POST', newFood))
      expect(res.status).toBe(401)
      expect(await getFoodBySlug('itest-route-apple')).toBeNull()
    })

    it('creates the food with a session', async () => {
      vi.mocked(getSessionUser).mockResolvedValue(signedIn)
      const res = await POST(jsonRequest('POST', newFood))
      expect(res.status).toBe(201)
      expect((await res.json()).name).toBe('ITest Route Apple')
      expect(await getFoodBySlug('itest-route-apple')).not.toBeNull()
    })
  })

  describe('PUT /api/foods/[slug]', () => {
    it('returns 401 and changes nothing without a session', async () => {
      await createFood(newFood)
      vi.mocked(getSessionUser).mockResolvedValue(null)
      const res = await PUT(jsonRequest('PUT', { calories: 1 }), params('itest-route-apple'))
      expect(res.status).toBe(401)
      expect((await getFoodBySlug('itest-route-apple'))?.calories).toBe(95)
    })

    it('updates the food with a session', async () => {
      await createFood(newFood)
      vi.mocked(getSessionUser).mockResolvedValue(signedIn)
      const res = await PUT(jsonRequest('PUT', { calories: 100 }), params('itest-route-apple'))
      expect(res.status).toBe(200)
      expect((await getFoodBySlug('itest-route-apple'))?.calories).toBe(100)
    })
  })

  describe('DELETE /api/foods/[slug]', () => {
    it('returns 401 and deletes nothing without a session', async () => {
      await createFood(newFood)
      vi.mocked(getSessionUser).mockResolvedValue(null)
      const res = await DELETE(jsonRequest('DELETE'), params('itest-route-apple'))
      expect(res.status).toBe(401)
      expect(await getFoodBySlug('itest-route-apple')).not.toBeNull()
    })

    it('returns 403 and keeps the food for a signed-in non-admin', async () => {
      await createFood(newFood)
      vi.mocked(getSessionUser).mockResolvedValue(signedIn)
      vi.mocked(isAdmin).mockReturnValue(false)
      const res = await DELETE(jsonRequest('DELETE'), params('itest-route-apple'))
      expect(res.status).toBe(403)
      expect(await getFoodBySlug('itest-route-apple')).not.toBeNull()
    })

    it('soft-deletes the food for an admin: 204, then 404, row kept', async () => {
      await createFood(newFood)
      vi.mocked(getSessionUser).mockResolvedValue(signedIn)
      vi.mocked(isAdmin).mockReturnValue(true)
      const res = await DELETE(jsonRequest('DELETE'), params('itest-route-apple'))
      expect(res.status).toBe(204)
      expect(await getFoodBySlug('itest-route-apple')).toBeNull()
      const { rows } = await pool.query(`SELECT date_deleted FROM foods WHERE slug = 'itest-route-apple'`)
      expect(rows).toHaveLength(1)
      expect(rows[0].date_deleted).not.toBeNull()
    })

    it("keeps other users' ingredients, pantry items and log entries pointing at the food", async () => {
      const other = await signUp({
        username: 'itestfooddelowner',
        email: 'itestfooddelowner@test.com',
        password: 'password123',
        cuisinePreferences: [],
        dietaryRestrictions: [],
      })
      const ownerId = Number(other.id)
      const food = await createFood(newFood)
      await createRecipe({
        name: 'ITest Delete Cascade Recipe',
        meal: 'Breakfast',
        description: '',
        ingredients: [{ food, quantity: 1, calories: 0, servingUnit: 'medium' }],
        date_published: null,
        isPublic: false,
        userId: ownerId,
      })
      await createPantryItem({ userId: ownerId, foodId: food.id, originalSizeAmount: 1, currentSizeAmount: 1 })
      await createFoodLogEntry({ userId: ownerId, foodId: food.id, amount: 1, unit: 'medium', logDate: '2026-12-01' })

      vi.mocked(getSessionUser).mockResolvedValue(signedIn)
      vi.mocked(isAdmin).mockReturnValue(true)
      const res = await DELETE(jsonRequest('DELETE'), params('itest-route-apple'))
      expect(res.status).toBe(204)

      for (const table of ['ingredients', 'pantry_items', 'food_log_entries']) {
        const { rows } = await pool.query(`SELECT food_id FROM ${table} WHERE food_id = $1`, [food.id])
        expect(rows, table).toHaveLength(1)
      }
    })
  })
})
