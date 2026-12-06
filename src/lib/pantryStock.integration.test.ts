import { describe, it, expect, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { createPantryItem, getPantryStockByFood } from './pantry'
import { createFood } from './foods'
import { createProduct } from './products'
import { signUp } from './users'

const connectionString = process.env.DATABASE_URL || `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`

const pool = new Pool({ connectionString })

async function cleanup() {
  await pool.query(`DELETE FROM pantry_items WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestpstock%')`)
  await pool.query(`DELETE FROM products WHERE name LIKE 'ITestPStock%'`)
  await pool.query(`DELETE FROM foods WHERE name LIKE 'ITestPStock%'`)
  await pool.query(`DELETE FROM users WHERE username LIKE 'itestpstock%'`)
}

async function createTestUser(suffix: string) {
  const user = await signUp({
    username: `itestpstock${suffix}`,
    email: `itestpstock${suffix}@test.com`,
    password: 'password123',
    cuisinePreferences: [],
    dietaryRestrictions: [],
  })
  return { ...user, id: Number(user.id) }
}

function createTestFood(name: string) {
  return createFood({
    name,
    calories: 100,
    protein: 1,
    carbs: 1,
    fat: 1,
    fiber: 0,
    servingSize: 100,
    servingUnit: 'g',
    measurements: [{ unit: 'g' }],
  })
}

function createTestProduct(name: string, parentFoodId?: number) {
  return createProduct({
    name,
    parentFoodId,
    calories: 100,
    protein: 1,
    carbs: 1,
    fat: 1,
    fiber: 0,
    servingSize: 100,
    servingUnit: 'g',
    measurements: [{ unit: 'g' }],
  })
}

describe('getPantryStockByFood (integration)', () => {
  afterEach(cleanup)
  afterAll(() => pool.end())

  it('returns an empty map for empty user or food ids', async () => {
    const user = await createTestUser('empty')
    const food = await createTestFood('ITestPStock Flour')

    expect((await getPantryStockByFood([], [food.id])).size).toBe(0)
    expect((await getPantryStockByFood([user.id], [])).size).toBe(0)
  })

  it('returns food-sourced stock keyed by foodId', async () => {
    const user = await createTestUser('food')
    const food = await createTestFood('ITestPStock Rice')
    await createPantryItem({ userId: user.id, foodId: food.id, originalSizeAmount: 500, currentSizeAmount: 300, currentSizeUnit: 'g' })

    const stock = await getPantryStockByFood([user.id], [food.id])

    const entries = stock.get(food.id)!
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ userId: user.id, name: 'ITestPStock Rice', amount: 300, unit: 'g' })
    expect(entries[0].measurements).toEqual([{ unit: 'g' }])
  })

  it('returns product-sourced stock under the product parent food', async () => {
    const user = await createTestUser('prod')
    const food = await createTestFood('ITestPStock Milk')
    const product = await createTestProduct('ITestPStock Branded Milk', food.id)
    await createPantryItem({ userId: user.id, productId: product.id, originalSizeAmount: 120, currentSizeAmount: 120, currentSizeUnit: 'g' })

    const stock = await getPantryStockByFood([user.id], [food.id])

    const entries = stock.get(food.id)!
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ userId: user.id, name: 'ITestPStock Branded Milk', amount: 120, unit: 'g' })
  })

  it('lists food-sourced stock before product-sourced stock for the same food', async () => {
    const user = await createTestUser('both')
    const food = await createTestFood('ITestPStock Oats')
    const product = await createTestProduct('ITestPStock Branded Oats', food.id)
    await createPantryItem({ userId: user.id, productId: product.id, originalSizeAmount: 50, currentSizeAmount: 50, currentSizeUnit: 'g' })
    await createPantryItem({ userId: user.id, foodId: food.id, originalSizeAmount: 200, currentSizeAmount: 200, currentSizeUnit: 'g' })

    const entries = (await getPantryStockByFood([user.id], [food.id])).get(food.id)!

    expect(entries.map((e) => e.name)).toEqual(['ITestPStock Oats', 'ITestPStock Branded Oats'])
  })

  it('covers several users and only the requested users and foods', async () => {
    const alice = await createTestUser('a')
    const bob = await createTestUser('b')
    const carol = await createTestUser('c')
    const food = await createTestFood('ITestPStock Sugar')
    const other = await createTestFood('ITestPStock Salt')
    await createPantryItem({ userId: alice.id, foodId: food.id, originalSizeAmount: 100, currentSizeAmount: 100, currentSizeUnit: 'g' })
    await createPantryItem({ userId: bob.id, foodId: food.id, originalSizeAmount: 200, currentSizeAmount: 200, currentSizeUnit: 'g' })
    await createPantryItem({ userId: carol.id, foodId: food.id, originalSizeAmount: 300, currentSizeAmount: 300, currentSizeUnit: 'g' })
    await createPantryItem({ userId: alice.id, foodId: other.id, originalSizeAmount: 10, currentSizeAmount: 10, currentSizeUnit: 'g' })

    const stock = await getPantryStockByFood([alice.id, bob.id], [food.id])

    expect(stock.has(other.id)).toBe(false)
    const entries = stock.get(food.id)!
    expect(entries.map((e) => e.userId).sort()).toEqual([alice.id, bob.id].sort())
  })

  it('skips deleted pantry items and deleted products', async () => {
    const user = await createTestUser('del')
    const food = await createTestFood('ITestPStock Butter')
    const product = await createTestProduct('ITestPStock Branded Butter', food.id)
    const gone = await createPantryItem({ userId: user.id, foodId: food.id, originalSizeAmount: 100, currentSizeAmount: 100, currentSizeUnit: 'g' })
    await createPantryItem({ userId: user.id, productId: product.id, originalSizeAmount: 100, currentSizeAmount: 100, currentSizeUnit: 'g' })
    await pool.query(`UPDATE pantry_items SET date_deleted = now() WHERE id = $1`, [gone.id])
    await pool.query(`UPDATE products SET date_deleted = now() WHERE id = $1`, [product.id])

    const stock = await getPantryStockByFood([user.id], [food.id])

    expect(stock.size).toBe(0)
  })

  it('skips food-sourced stock of a soft-deleted food', async () => {
    const user = await createTestUser('delfood')
    const food = await createTestFood('ITestPStock Lard')
    await createPantryItem({ userId: user.id, foodId: food.id, originalSizeAmount: 100, currentSizeAmount: 100, currentSizeUnit: 'g' })
    await pool.query(`UPDATE foods SET date_deleted = now() WHERE id = $1`, [food.id])

    const stock = await getPantryStockByFood([user.id], [food.id])

    expect(stock.size).toBe(0)
  })
})
