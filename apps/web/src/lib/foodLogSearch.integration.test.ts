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

  it('returns the pantry matches as their own group and leaves them out of foods and products', async () => {
    const userId = await makeUser('a')
    const food = await makeFood('ITestLogSrch Oat food')
    await makeFood('ITestLogSrch Oat other')
    await makeProduct('ITestLogSrch Oat bar')
    await stock(userId, { foodId: food.id }, 2)

    const { pantry, foods, products } = await searchLoggables(userId, 'ITestLogSrch oat')

    expect(pantry).toHaveLength(1)
    expect(pantry[0]).toMatchObject({ name: 'ITestLogSrch Oat food', amountLeft: 2, unit: 'cup', frozen: false, expirationDate: null })
    expect(pantry[0].food?.id).toBe(food.id)
    expect(pantry[0].product).toBeNull()
    expect(typeof pantry[0].pantryItemId).toBe('number')
    expect(foods.map((f) => f.name)).toEqual(['ITestLogSrch Oat other'])
    expect(products.map((p) => p.name)).toEqual(['ITestLogSrch Oat bar'])
  })

  it('returns fillLevel on each pantry row: the stored level, or null for Exact Tracking (#609)', async () => {
    const userId = await makeUser('fl')
    const leveled = await makeFood('ITestLogSrch Lvl oil')
    const exact = await makeFood('ITestLogSrch Lvl rice')
    const leveledItem = await stock(userId, { foodId: leveled.id }, 0.5)
    await stock(userId, { foodId: exact.id }, 2)
    await pool.query(`UPDATE pantry_items SET fill_level = 'partially_used' WHERE id = $1`, [leveledItem.id])

    const { pantry } = await searchLoggables(userId, 'ITestLogSrch Lvl')

    const byName = Object.fromEntries(pantry.map((p) => [p.name, p.fillLevel]))
    expect(byName).toEqual({ 'ITestLogSrch Lvl oil': 'partially_used', 'ITestLogSrch Lvl rice': null })
  })

  it('orders the pantry rows soonest-expiring first, items with no date last', async () => {
    const userId = await makeUser('b')
    const late = await makeFood('ITestLogSrch Ord late')
    const none = await makeFood('ITestLogSrch Ord none')
    const soon = await makeFood('ITestLogSrch Ord soon')
    const prod = await makeProduct('ITestLogSrch Ord product')
    await stock(userId, { foodId: none.id })
    const lateItem = await stock(userId, { foodId: late.id })
    const soonItem = await stock(userId, { foodId: soon.id })
    const prodItem = await stock(userId, { productId: prod.id })
    await updatePantryItem({ id: lateItem.id, userId, data: { expirationDate: new Date('2031-01-01') } })
    await updatePantryItem({ id: soonItem.id, userId, data: { expirationDate: new Date('2030-01-01') } })
    await updatePantryItem({ id: prodItem.id, userId, data: { expirationDate: new Date('2030-06-01') } })

    const { pantry } = await searchLoggables(userId, 'ITestLogSrch Ord')

    expect(pantry.map((r) => r.name)).toEqual([
      'ITestLogSrch Ord soon', 'ITestLogSrch Ord product', 'ITestLogSrch Ord late', 'ITestLogSrch Ord none',
    ])
    expect(pantry[1].product?.id).toBe(prod.id)
    expect(pantry[1].food).toBeNull()
    expect(pantry[0].expirationDate).toBe(new Date('2030-01-01').toISOString())
  })

  it('has one row per pantry item, so two items of one food are two rows', async () => {
    const userId = await makeUser('m')
    const food = await makeFood('ITestLogSrch Twin')
    const a = await stock(userId, { foodId: food.id }, 1)
    const b = await stock(userId, { foodId: food.id }, 3)

    const { pantry, foods } = await searchLoggables(userId, 'ITestLogSrch Twin')

    expect(pantry.map((r) => r.pantryItemId).sort()).toEqual([a.id, b.id].sort())
    expect(foods).toEqual([])
  })

  it('does not list empty, deleted or another user\'s items, but lists expired and frozen ones', async () => {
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

    const { pantry, foods } = await searchLoggables(userId, 'ITestLogSrch')

    expect(pantry.map((r) => [r.name.replace('ITestLogSrch ', ''), r.frozen])).toEqual([['Expired', false], ['Frozen', true]])
    // Empty, deleted and the other user's stay in Foods (they are not in this user's pantry).
    expect(foods.map((f) => f.name.replace('ITestLogSrch ', '')).sort()).toEqual(['Empty', 'Gone', 'Theirs'])
  })

  it('a pantry product does not lift its linked food out of Foods', async () => {
    const userId = await makeUser('e')
    const food = await makeFood('ITestLogSrch Yogurt')
    const product = await makeProduct('ITestLogSrch Yogurt tub', food.id)
    await stock(userId, { productId: product.id })

    const { pantry, foods, products } = await searchLoggables(userId, 'ITestLogSrch Yogurt')

    expect(pantry.map((r) => r.name)).toEqual(['ITestLogSrch Yogurt tub'])
    expect(foods.map((f) => f.name)).toEqual(['ITestLogSrch Yogurt'])
    expect(products).toEqual([])
  })

  it('hides a Products group whose name is already shown under In your pantry, and refills to 20 (#574)', async () => {
    const userId = await makeUser('h')
    const stocked = await makeProduct('ITestLogSrch Hid Alpha')
    // Same name, own slug (products.slug is unique and createProduct derives it from the name).
    await pool.query(
      `INSERT INTO products (name, slug, calories, protein, carbs, fat, fiber, serving_size, serving_unit, measurements)
       VALUES ('ITestLogSrch Hid Alpha', $1, 100, 5, 10, 2, 0, 1, 'cup', '[{"unit":"cup"}]')`,
      [`itestlogsrch-hid-alpha-twin-${Date.now()}`],
    )
    for (let i = 0; i < 22; i++) await makeProduct(`ITestLogSrch Hid Zz ${String(i).padStart(2, "0")}`)
    await stock(userId, { productId: stocked.id })

    const { pantry, products } = await searchLoggables(userId, 'ITestLogSrch Hid')

    expect(pantry.map((r) => r.name)).toEqual(['ITestLogSrch Hid Alpha'])
    expect(products.map((p) => p.name.toLowerCase())).not.toContain('itestlogsrch hid alpha')
    expect(products).toHaveLength(20)
  })

  it('keeps a pantry match that ranks below the top 20 and fills foods and products from the rest (#554)', async () => {
    const userId = await makeUser('g')
    for (let i = 0; i < 22; i++) await makeFood(`ITestLogSrch Bulk ${String(i).padStart(2, '0')}`)
    for (let i = 0; i < 22; i++) await makeProduct(`ITestLogSrch Bulk ${String(i).padStart(2, '0')}`)
    const lastFood = await makeFood('ITestLogSrch Bulk zzz last')
    const lastProduct = await makeProduct('ITestLogSrch Bulk zzz last')
    await stock(userId, { foodId: lastFood.id })
    await stock(userId, { productId: lastProduct.id })

    const { pantry, foods, products } = await searchLoggables(userId, 'ITestLogSrch Bulk')

    expect(pantry.map((r) => r.name)).toEqual(['ITestLogSrch Bulk zzz last', 'ITestLogSrch Bulk zzz last'])
    expect(foods).toHaveLength(20)
    expect(products).toHaveLength(20)
    expect(foods.some((f) => f.id === lastFood.id)).toBe(false)
    expect(products.some((p) => p.id === lastProduct.id)).toBe(false)
  })

  it('caps each list at 20', async () => {
    const userId = await makeUser('f')
    for (let i = 0; i < 22; i++) await makeFood(`ITestLogSrch Many ${String(i).padStart(2, '0')}`)
    for (let i = 0; i < 22; i++) await makeProduct(`ITestLogSrch Many ${String(i).padStart(2, '0')}`)

    const { foods, products } = await searchLoggables(userId, 'ITestLogSrch Many')

    expect(foods).toHaveLength(20)
    expect(products).toHaveLength(20)
  })

  it('an empty or whitespace query lists only the pantry group', async () => {
    const userId = await makeUser('g')
    const food = await makeFood('ITestLogSrch Zzz stocked food')
    const product = await makeProduct('ITestLogSrch Zzz stocked product')
    await makeProduct('ITestLogSrch Aaa unstocked product')
    await stock(userId, { foodId: food.id })
    await stock(userId, { productId: product.id })

    for (const q of ['', '   ']) {
      const { pantry, foods, products } = await searchLoggables(userId, q)
      expect(pantry.map((r) => r.name).sort()).toEqual(['ITestLogSrch Zzz stocked food', 'ITestLogSrch Zzz stocked product'])
      expect(foods).toEqual([])
      expect(products).toEqual([])
    }
  })

  it('an empty query returns empty lists when the user has nothing in the pantry', async () => {
    const userId = await makeUser('i')
    await makeFood('ITestLogSrch Unstocked food')
    await makeProduct('ITestLogSrch Unstocked product')
    for (const q of ['', '   ']) {
      expect(await searchLoggables(userId, q)).toEqual({ suggested: [], pantry: [], foods: [], products: [] })
    }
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
      const { pantry, foods, products } = await searchLoggables(userId, q)
      expect(pantry.map((r) => r.name).sort()).toEqual(['ITestLogSrch Qzx stocked food', 'ITestLogSrch Qzx stocked product'])
      expect(foods).toEqual([])
      expect(products).toEqual([])
    }
  })

  it('with 3 characters also returns the non-pantry matches (#554)', async () => {
    const userId = await makeUser('l')
    const stockedFood = await makeFood('ITestLogSrch Qzx stocked food')
    await makeFood('ITestLogSrch Qzx other food')
    await makeProduct('ITestLogSrch Qzx other product')
    await stock(userId, { foodId: stockedFood.id })

    const { pantry, foods, products } = await searchLoggables(userId, 'Qzx')
    expect(pantry.map((r) => r.name)).toEqual(['ITestLogSrch Qzx stocked food'])
    expect(foods.map((f) => f.name)).toEqual(['ITestLogSrch Qzx other food'])
    expect(products.map((p) => p.name)).toEqual(['ITestLogSrch Qzx other product'])
  })

  it('GET returns 401 when signed out', async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null)
    const res = await GET(new Request('http://localhost/api/log/search?q=oat'))
    expect(res.status).toBe(401)
  })

  it('GET returns the pantry, foods and products groups for a signed-in user', async () => {
    const userId = await makeUser('h')
    const food = await makeFood('ITestLogSrch Route food')
    await makeProduct('ITestLogSrch Route product')
    await stock(userId, { foodId: food.id })
    vi.mocked(getSessionUser).mockResolvedValue({ userId, username: 'itestlogsrchh', avatarUrl: null, needsOnboarding: false, passwordResetRequired: false })

    const res = await GET(new Request('http://localhost/api/log/search?q=ITestLogSrch%20Route'))

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.pantry.map((r: { name: string }) => r.name)).toEqual(['ITestLogSrch Route food'])
    expect(body.foods).toEqual([])
    expect(body.products.map((p: { name: string }) => p.name)).toEqual(['ITestLogSrch Route product'])
  })
})
