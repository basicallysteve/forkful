import { describe, it, expect, vi, beforeEach, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { POST } from '../../app/api/foods/route'
import { PUT, DELETE } from '../../app/api/foods/[slug]/route'
import { getSessionUser, isAdmin } from '@/lib/auth'
import { createFood, getFoodBySlug, updateFood } from '@/lib/foods'
import { createRecipe, getRecipeById, updateRecipe } from '@/lib/recipes'
import { createPantryItem, getPantryItems } from '@/lib/pantry'
import { createShoppingListFoodItem, getShoppingListItems } from '@/lib/shoppingList'
import { createFoodLogEntry } from '@/lib/foodLog'
import { signUp } from '@/lib/users'

vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn(), isAdmin: vi.fn() }))

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`,
})

const signedIn = { userId: 1, username: 'agent', avatarUrl: null, needsOnboarding: false, passwordResetRequired: false }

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
    await pool.query(`DELETE FROM shopping_list_items WHERE food_id IN (SELECT id FROM foods WHERE name LIKE 'ITest%')`)
    await pool.query(`DELETE FROM shopping_lists WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestfooddel%')`)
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

    it('rounds decimal calories to a whole number (#633)', async () => {
      vi.mocked(getSessionUser).mockResolvedValue(signedIn)
      const res = await POST(jsonRequest('POST', { ...newFood, calories: 119.5 }))
      expect(res.status).toBe(201)
      expect((await getFoodBySlug('itest-route-apple'))?.calories).toBe(120)
    })

    it.each([['abc'], [-1], [1e12]])('returns 400, not 500, for calories %s (#633)', async (calories) => {
      vi.mocked(getSessionUser).mockResolvedValue(signedIn)
      const res = await POST(jsonRequest('POST', { ...newFood, calories }))
      expect(res.status).toBe(400)
      expect(typeof (await res.json()).error).toBe('string')
      expect(await getFoodBySlug('itest-route-apple')).toBeNull()
    })
  })

  describe('PUT /api/foods/[slug]', () => {
    it('rounds decimal calories to a whole number (#633)', async () => {
      await createFood(newFood)
      vi.mocked(getSessionUser).mockResolvedValue(signedIn)
      const res = await PUT(jsonRequest('PUT', { calories: 119.5 }), params('itest-route-apple'))
      expect(res.status).toBe(200)
      expect((await res.json()).calories).toBe(120)
      expect((await getFoodBySlug('itest-route-apple'))?.calories).toBe(120)
    })

    it.each([['abc'], [-1], [1e12]])('returns 400, not 500, for calories %s and keeps the food (#633)', async (calories) => {
      await createFood(newFood)
      vi.mocked(getSessionUser).mockResolvedValue(signedIn)
      const res = await PUT(jsonRequest('PUT', { calories }), params('itest-route-apple'))
      expect(res.status).toBe(400)
      expect(typeof (await res.json()).error).toBe('string')
      expect((await getFoodBySlug('itest-route-apple'))?.calories).toBe(95)
    })

    it('returns 404 and changes nothing for a soft-deleted food', async () => {
      const food = await createFood(newFood)
      await pool.query(`UPDATE foods SET date_deleted = now() WHERE id = $1`, [food.id])
      vi.mocked(getSessionUser).mockResolvedValue(signedIn)
      const res = await PUT(jsonRequest('PUT', { calories: 1 }), params('itest-route-apple'))
      expect(res.status).toBe(404)
      const { rows } = await pool.query(`SELECT calories FROM foods WHERE id = $1`, [food.id])
      expect(Number(rows[0].calories)).toBe(95)
    })

    it('updateFood does not modify a food that is soft-deleted', async () => {
      const food = await createFood(newFood)
      await pool.query(`UPDATE foods SET date_deleted = now() WHERE id = $1`, [food.id])
      expect(await updateFood(food.id, { calories: 1 })).toBeNull()
      const { rows } = await pool.query(`SELECT calories FROM foods WHERE id = $1`, [food.id])
      expect(Number(rows[0].calories)).toBe(95)
    })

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
      await createFoodLogEntry({ userId: ownerId, foodId: food.id, amount: 1, unit: 'medium', logDate: '2026-12-01', mealSlot: 'Breakfast' })

      vi.mocked(getSessionUser).mockResolvedValue(signedIn)
      vi.mocked(isAdmin).mockReturnValue(true)
      const res = await DELETE(jsonRequest('DELETE'), params('itest-route-apple'))
      expect(res.status).toBe(204)

      for (const table of ['ingredients', 'pantry_items', 'food_log_entries']) {
        const { rows } = await pool.query(`SELECT food_id FROM ${table} WHERE food_id = $1`, [food.id])
        expect(rows, table).toHaveLength(1)
      }
    })

    it("still shows other users' recipe ingredient, pantry item and shopping line after the food is deleted", async () => {
      const other = await signUp({
        username: 'itestfooddelreader',
        email: 'itestfooddelreader@test.com',
        password: 'password123',
        cuisinePreferences: [],
        dietaryRestrictions: [],
      })
      const ownerId = Number(other.id)
      const food = await createFood(newFood)
      const recipe = await createRecipe({
        name: 'ITest Delete Reader Recipe',
        meal: 'Breakfast',
        description: '',
        ingredients: [{ food, quantity: 1, calories: 0, servingUnit: 'medium' }],
        date_published: null,
        isPublic: false,
        userId: ownerId,
      })
      await createPantryItem({ userId: ownerId, foodId: food.id, originalSizeAmount: 1, currentSizeAmount: 1 })
      await createShoppingListFoodItem({ userId: ownerId, foodId: food.id, amount: 1, unit: 'medium' })

      vi.mocked(getSessionUser).mockResolvedValue(signedIn)
      vi.mocked(isAdmin).mockReturnValue(true)
      expect((await DELETE(jsonRequest('DELETE'), params('itest-route-apple'))).status).toBe(204)

      const read = await getRecipeById(recipe.id!)
      expect(read?.ingredients.map((i) => i.food.id)).toEqual([food.id])
      expect((await getPantryItems(ownerId)).map((i) => i.food?.id)).toContain(food.id)
      expect((await getShoppingListItems(ownerId)).map((i) => i.food?.id)).toContain(food.id)

      // Re-saving the recipe with its deleted-food ingredient keeps that ingredient.
      await updateRecipe(recipe.id!, { name: 'ITest Delete Reader Recipe', ingredients: read!.ingredients })
      expect((await getRecipeById(recipe.id!))?.ingredients.map((i) => i.food.id)).toEqual([food.id])
    })
  })
})
