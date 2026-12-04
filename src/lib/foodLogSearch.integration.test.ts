import { describe, it, expect, vi, beforeEach, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { GET } from '../../app/api/log/search/route'
import { getSessionUser } from '@/lib/auth'
import { signUp } from './users'
import { createFood } from './foods'
import { createProduct } from './products'
import { createPantryItem, updatePantryItem, deletePantryItem } from './pantry'
import { searchLoggables } from './foodLog'

vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn() }))

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`,
})

async function makeUser(suffix: string) {
  const user = await signUp({
    username: `itestlogsrch${suffix}`,
    email: `itestlogsrch${suffix}@test.com`,
    password: 'password123',
    cuisinePreferences: [],
    dietaryRestrictions: [],
  })
  return Number(user.id)
}

function makeFood(name: string) {
  return createFood({
    name, calories: 100, protein: 5, carbs: 10, fat: 2, fiber: 0,
    servingSize: 1, servingUnit: 'cup', measurements: [{ unit: 'cup' }],
  })
}

function makeProduct(name: string, parentFoodId?: number) {
  return createProduct({
    name, calories: 100, protein: 5, carbs: 10, fat: 2, fiber: 0,
    servingSize: 1, servingUnit: 'cup', measurements: [{ unit: 'cup' }], parentFoodId,
  })
}

function stock(userId: number, ids: { foodId?: number; productId?: number }, amount = 1) {
  return createPantryItem({
    userId, ...ids,
    originalSizeAmount: 1, originalSizeUnit: 'cup',
    currentSizeAmount: amount, currentSizeUnit: 'cup',
  })
}

describe('searchLoggables and GET /api/log/search (integration)', () => {
  beforeEach(() => {
    vi.mocked(getSessionUser).mockReset()
  })

  afterEach(async () => {
    await pool.query(`DELETE FROM pantry_items WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestlogsrch%')`)
    await pool.query(`DELETE FROM users WHERE username LIKE 'itestlogsrch%'`)
    await pool.query(`DELETE FROM products WHERE name LIKE 'ITestLogSrch%'`)
    await pool.query(`DELETE FROM foods WHERE name LIKE 'ITestLogSrch%'`)
  })

  afterAll(async () => {
    await pool.end()
  })

  it('returns foods and products matching the query, each flagged inPantry', async () => {
    const userId = await makeUser('a')
    const food = await makeFood('ITestLogSrch Oat food')
    await makeProduct('ITestLogSrch Oat bar')
    await stock(userId, { foodId: food.id })

    const { foods, products } = await searchLoggables(userId, 'ITestLogSrch oat')

    expect(foods.map((f) => [f.name, f.inPantry])).toEqual([['ITestLogSrch Oat food', true]])
    expect(products.map((p) => [p.name, p.inPantry])).toEqual([['ITestLogSrch Oat bar', false]])
  })

  it('sorts in-pantry items first within each group, then by the usual order', async () => {
    const userId = await makeUser('b')
    await makeFood('ITestLogSrch Apple')
    await makeFood('ITestLogSrch Apricot')
    const z = await makeFood('ITestLogSrch Zucchini apple')
    await makeProduct('ITestLogSrch Apple bar')
    const pz = await makeProduct('ITestLogSrch Apple zesty')
    await stock(userId, { foodId: z.id })
    await stock(userId, { productId: pz.id })

    const { foods, products } = await searchLoggables(userId, 'ITestLogSrch ap')

    expect(foods.map((f) => f.name)).toEqual(['ITestLogSrch Zucchini apple', 'ITestLogSrch Apple', 'ITestLogSrch Apricot'])
    expect(products.map((p) => p.name)).toEqual(['ITestLogSrch Apple zesty', 'ITestLogSrch Apple bar'])
  })

  it('does not count empty, deleted or another user\'s pantry items, but counts expired and frozen ones', async () => {
    const userId = await makeUser('c')
    const otherId = await makeUser('d')
    const empty = await makeFood('ITestLogSrch Empty')
    const gone = await makeFood('ITestLogSrch Gone')
    const theirs = await makeFood('ITestLogSrch Theirs')
    const expired = await makeFood('ITestLogSrch Expired')
    const frozen = await makeFood('ITestLogSrch Frozen')
    await stock(userId, { foodId: empty.id }, 0)
    const goneItem = await stock(userId, { foodId: gone.id })
    await deletePantryItem(goneItem.id, userId)
    await stock(otherId, { foodId: theirs.id })
    const expiredItem = await stock(userId, { foodId: expired.id })
    await updatePantryItem({ id: expiredItem.id, userId, data: { expirationDate: new Date('2020-01-01') } })
    const frozenItem = await stock(userId, { foodId: frozen.id })
    await updatePantryItem({ id: frozenItem.id, userId, data: { frozenDate: new Date() } })

    const { foods } = await searchLoggables(userId, 'ITestLogSrch')

    const flag = Object.fromEntries(foods.map((f) => [f.name.replace('ITestLogSrch ', ''), f.inPantry]))
    expect(flag).toEqual({ Empty: false, Gone: false, Theirs: false, Expired: true, Frozen: true })
  })

  it('a pantry product does not lift its linked food', async () => {
    const userId = await makeUser('e')
    const food = await makeFood('ITestLogSrch Yogurt')
    const product = await makeProduct('ITestLogSrch Yogurt tub', food.id)
    await stock(userId, { productId: product.id })

    const { foods, products } = await searchLoggables(userId, 'ITestLogSrch Yogurt')

    expect(foods.map((f) => f.inPantry)).toEqual([false])
    expect(products.map((p) => p.inPantry)).toEqual([true])
  })

  it('puts a pantry match first even when it ranks below the top 20, without duplicates (#554)', async () => {
    const userId = await makeUser('g')
    for (let i = 0; i < 22; i++) await makeFood(`ITestLogSrch Bulk ${String(i).padStart(2, '0')}`)
    for (let i = 0; i < 22; i++) await makeProduct(`ITestLogSrch Bulk ${String(i).padStart(2, '0')}`)
    const lastFood = await makeFood('ITestLogSrch Bulk zzz last')
    const lastProduct = await makeProduct('ITestLogSrch Bulk zzz last')
    await stock(userId, { foodId: lastFood.id })
    await stock(userId, { productId: lastProduct.id })

    const { foods, products } = await searchLoggables(userId, 'ITestLogSrch Bulk')

    expect(foods).toHaveLength(20)
    expect(products).toHaveLength(20)
    expect([foods[0].name, foods[0].inPantry]).toEqual(['ITestLogSrch Bulk zzz last', true])
    expect([products[0].name, products[0].inPantry]).toEqual(['ITestLogSrch Bulk zzz last', true])
    expect(new Set(foods.map((f) => f.id)).size).toBe(20)
    expect(new Set(products.map((p) => p.id)).size).toBe(20)
    expect(foods.filter((f) => f.inPantry)).toHaveLength(1)
  })

  it('caps each list at 20', async () => {
    const userId = await makeUser('f')
    for (let i = 0; i < 22; i++) await makeFood(`ITestLogSrch Many ${String(i).padStart(2, '0')}`)
    for (let i = 0; i < 22; i++) await makeProduct(`ITestLogSrch Many ${String(i).padStart(2, '0')}`)

    const { foods, products } = await searchLoggables(userId, 'ITestLogSrch Many')

    expect(foods).toHaveLength(20)
    expect(products).toHaveLength(20)
  })

  it('an empty or whitespace query lists only the user\'s pantry items', async () => {
    const userId = await makeUser('g')
    const food = await makeFood('ITestLogSrch Zzz stocked food')
    const product = await makeProduct('ITestLogSrch Zzz stocked product')
    await makeProduct('ITestLogSrch Aaa unstocked product')
    await stock(userId, { foodId: food.id })
    await stock(userId, { productId: product.id })

    for (const q of ['', '   ']) {
      const { foods, products } = await searchLoggables(userId, q)
      expect(foods.map((f) => f.name)).toEqual(['ITestLogSrch Zzz stocked food'])
      expect(foods.every((f) => f.inPantry)).toBe(true)
      // With no query only the products the user has on hand are offered, never the whole catalogue.
      expect(products.every((p) => p.inPantry)).toBe(true)
      expect(products.map((p) => p.name)).toEqual(['ITestLogSrch Zzz stocked product'])
    }
  })

  it('an empty query returns empty lists when the user has nothing in the pantry', async () => {
    const userId = await makeUser('i')
    await makeFood('ITestLogSrch Unstocked food')
    await makeProduct('ITestLogSrch Unstocked product')
    for (const q of ['', '   ']) {
      expect(await searchLoggables(userId, q)).toEqual({ foods: [], products: [] })
    }
  })

  it('an empty query orders the pantry items by name', async () => {
    const userId = await makeUser('j')
    const b = await makeFood('ITestLogSrch Bravo')
    const a = await makeFood('ITestLogSrch Alpha')
    await stock(userId, { foodId: b.id })
    await stock(userId, { foodId: a.id })
    const { foods } = await searchLoggables(userId, '')
    expect(foods.map((f) => f.name)).toEqual(['ITestLogSrch Alpha', 'ITestLogSrch Bravo'])
  })

  it('with 1 or 2 characters returns only pantry matches and skips the catalog (#554)', async () => {
    const userId = await makeUser('k')
    const stockedFood = await makeFood('ITestLogSrch Qzx stocked food')
    await makeFood('ITestLogSrch Qzx other food')
    const stockedProduct = await makeProduct('ITestLogSrch Qzx stocked product')
    await makeProduct('ITestLogSrch Qzx other product')
    await stock(userId, { foodId: stockedFood.id })
    await stock(userId, { productId: stockedProduct.id })

    for (const q of ['Q', 'Qz', ' Qz ']) {
      const { foods, products } = await searchLoggables(userId, q)
      expect(foods.map((f) => f.name)).toEqual(['ITestLogSrch Qzx stocked food'])
      expect(products.map((p) => p.name)).toEqual(['ITestLogSrch Qzx stocked product'])
    }
  })

  it('with 3 characters also returns the non-pantry matches (#554)', async () => {
    const userId = await makeUser('l')
    const stockedFood = await makeFood('ITestLogSrch Qzx stocked food')
    await makeFood('ITestLogSrch Qzx other food')
    await makeProduct('ITestLogSrch Qzx other product')
    await stock(userId, { foodId: stockedFood.id })

    const { foods, products } = await searchLoggables(userId, 'Qzx')
    expect(foods.map((f) => f.name)).toEqual(['ITestLogSrch Qzx stocked food', 'ITestLogSrch Qzx other food'])
    expect(products.map((p) => p.name)).toEqual(['ITestLogSrch Qzx other product'])
  })

  it('GET returns 401 when signed out', async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null)
    const res = await GET(new Request('http://localhost/api/log/search?q=oat'))
    expect(res.status).toBe(401)
  })

  it('GET returns both groups for a signed-in user, including inPantry', async () => {
    const userId = await makeUser('h')
    const food = await makeFood('ITestLogSrch Route food')
    await makeProduct('ITestLogSrch Route product')
    await stock(userId, { foodId: food.id })
    vi.mocked(getSessionUser).mockResolvedValue({ userId, username: 'itestlogsrchh', avatarUrl: null, needsOnboarding: false, needsPasswordReset: false })

    const res = await GET(new Request('http://localhost/api/log/search?q=ITestLogSrch%20Route'))

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.foods.map((f: { name: string; inPantry: boolean }) => [f.name, f.inPantry])).toEqual([['ITestLogSrch Route food', true]])
    expect(body.products.map((p: { name: string }) => p.name)).toEqual(['ITestLogSrch Route product'])
  })
})
