import { describe, it, expect, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { createPantryItem, getPantryStockByFood, getIngredientPantryMatches } from './pantry'
import { fillPantryGapFromRecipe, type PantryGapFillResult } from './shoppingList'
import { createFood } from './foods'
import { createProduct } from './products'
import { createRecipe } from './recipes'
import { signUp } from './users'

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`,
})

async function cleanup() {
  await pool.query(`DELETE FROM shopping_list_items WHERE shopping_list_id IN (SELECT id FROM shopping_lists WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itesthier%'))`)
  await pool.query(`DELETE FROM shopping_lists WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itesthier%')`)
  await pool.query(`DELETE FROM pantry_items WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itesthier%')`)
  await pool.query(`DELETE FROM ingredients WHERE recipe_id IN (SELECT id FROM recipes WHERE name LIKE 'ITestHier%')`)
  await pool.query(`DELETE FROM recipes WHERE name LIKE 'ITestHier%'`)
  await pool.query(`DELETE FROM products WHERE name LIKE 'ITestHier%'`)
  await pool.query(`UPDATE foods SET parent_food_id = NULL, default_child_food_id = NULL WHERE name LIKE 'ITestHier%'`)
  await pool.query(`DELETE FROM foods WHERE name LIKE 'ITestHier%'`)
  await pool.query(`DELETE FROM users WHERE username LIKE 'itesthier%'`)
}

afterAll(() => pool.end())

async function user(suffix: string) {
  const u = await signUp({
    username: `itesthier${suffix}`,
    email: `itesthier${suffix}@test.com`,
    password: 'password123',
    cuisinePreferences: [],
    dietaryRestrictions: [],
  })
  return { ...u, id: Number(u.id) }
}

const nutrition = { calories: 100, protein: 1, carbs: 1, fat: 1, fiber: 0, servingSize: 1 }
const parentFood = (name: string) =>
  createFood({ name, isParent: true, calories: null, protein: null, carbs: null, fat: null, fiber: null, servingSize: 1, servingUnit: 'lb', measurements: [{ unit: 'lb' }] })
const childFood = (name: string, parentFoodId: number, servingUnit = 'lb') =>
  createFood({ name, parentFoodId, ...nutrition, servingUnit, measurements: [{ unit: servingUnit }] })
const standalone = (name: string) => createFood({ name, ...nutrition, servingUnit: 'lb', measurements: [{ unit: 'lb' }] })

const stock = (userId: number, foodId: number, amount: number, unit = 'lb') =>
  createPantryItem({ userId, foodId, originalSizeAmount: amount, currentSizeAmount: amount, currentSizeUnit: unit })

describe('Hierarchy Match in getPantryStockByFood (integration, #508)', () => {
  afterEach(cleanup)

  it('a Parent Food is met by stock of its Child Food, keyed by the requested Parent id', async () => {
    const u = await user('a')
    const chicken = await parentFood('ITestHier Chicken')
    const thigh = await childFood('ITestHier Chicken Thigh', chicken.id)
    await stock(u.id, thigh.id, 2)

    const entries = (await getPantryStockByFood([u.id], [chicken.id])).get(chicken.id)!

    expect(entries).toHaveLength(1)
    expect(entries[0].name).toBe('ITestHier Chicken Thigh')
    expect(entries[0].amount).toBe(2)
    expect(entries[0].unit).toBe('lb')
  })

  it('siblings never match: breast stock does not meet a thigh request', async () => {
    const u = await user('b')
    const chicken = await parentFood('ITestHier Chicken')
    const thigh = await childFood('ITestHier Chicken Thigh', chicken.id)
    const breast = await childFood('ITestHier Chicken Breast', chicken.id)
    await stock(u.id, breast.id, 2)

    const result = await getPantryStockByFood([u.id], [thigh.id])

    expect(result.get(thigh.id) ?? []).toHaveLength(0)
  })

  it('a Child Food request matches only itself, not its Parent Food', async () => {
    const u = await user('c')
    const chicken = await parentFood('ITestHier Chicken')
    const thigh = await childFood('ITestHier Chicken Thigh', chicken.id)
    await stock(u.id, thigh.id, 1)

    const result = await getPantryStockByFood([u.id], [thigh.id])

    expect(result.get(thigh.id)).toHaveLength(1)
    expect(result.has(chicken.id)).toBe(false)
  })

  it('a Product linked to a Child Food counts for the Parent Food', async () => {
    const u = await user('d')
    const chicken = await parentFood('ITestHier Chicken')
    const thigh = await childFood('ITestHier Chicken Thigh', chicken.id)
    const brand = await createProduct({ name: 'ITestHier Thigh Pack', parentFoodId: thigh.id, ...nutrition, servingUnit: 'lb', measurements: [{ unit: 'lb' }] })
    await createPantryItem({ userId: u.id, productId: brand.id, originalSizeAmount: 1, currentSizeAmount: 1, currentSizeUnit: 'lb' })

    const entries = (await getPantryStockByFood([u.id], [chicken.id])).get(chicken.id)!

    expect(entries.map(e => e.name)).toEqual(['ITestHier Thigh Pack'])
  })

  it('a soft-deleted Child Food does not count for the Parent Food', async () => {
    const u = await user('e')
    const chicken = await parentFood('ITestHier Chicken')
    const thigh = await childFood('ITestHier Chicken Thigh', chicken.id)
    await stock(u.id, thigh.id, 1)
    await pool.query(`UPDATE foods SET date_deleted = now() WHERE id = $1`, [thigh.id])

    expect((await getPantryStockByFood([u.id], [chicken.id])).get(chicken.id) ?? []).toHaveLength(0)
  })

  it('a soft-deleted Parent Food is not met by stock of its live Child Food', async () => {
    const u = await user('j')
    const chicken = await parentFood('ITestHier Chicken')
    const thigh = await childFood('ITestHier Chicken Thigh', chicken.id)
    await stock(u.id, thigh.id, 1)
    await pool.query(`UPDATE foods SET date_deleted = now() WHERE id = $1`, [chicken.id])

    expect((await getPantryStockByFood([u.id], [chicken.id])).get(chicken.id) ?? []).toHaveLength(0)
  })

  it('a stock item counts under each requested id that it meets (Parent and Child)', async () => {
    const u = await user('f')
    const chicken = await parentFood('ITestHier Chicken')
    const thigh = await childFood('ITestHier Chicken Thigh', chicken.id)
    await stock(u.id, thigh.id, 1)

    const result = await getPantryStockByFood([u.id], [chicken.id, thigh.id])

    expect(result.get(chicken.id)).toHaveLength(1)
    expect(result.get(thigh.id)).toHaveLength(1)
    expect(result.get(chicken.id)![0].pantryItemId).toBe(result.get(thigh.id)![0].pantryItemId)
  })

  it('a Standalone Food matches only itself', async () => {
    const u = await user('g')
    const salt = await standalone('ITestHier Salt')
    const pepper = await standalone('ITestHier Pepper')
    await stock(u.id, pepper.id, 1)
    await stock(u.id, salt.id, 3)

    const result = await getPantryStockByFood([u.id], [salt.id])

    expect(result.get(salt.id)).toHaveLength(1)
    expect(result.get(salt.id)![0].amount).toBe(3)
  })
})

describe('Hierarchy Match reaches Prepare Meal and gap-fill (integration, #508)', () => {
  afterEach(cleanup)

  it('Prepare Meal for a "Chicken" recipe lists the thigh item with its own unit', async () => {
    const u = await user('h')
    const chicken = await parentFood('ITestHier Chicken')
    const thigh = await childFood('ITestHier Chicken Thigh', chicken.id, 'g')
    const recipe = await createRecipe({
      name: 'ITestHier Roast', meal: 'Dinner', description: '',
      ingredients: [{ food: chicken, quantity: 1, calories: 0, servingUnit: 'lb' }],
      date_published: null, isPublic: false, userId: u.id,
    })
    await stock(u.id, thigh.id, 500, 'g')

    const matches = await getIngredientPantryMatches(recipe.shortId, u.id)

    expect(matches![0].pantryMatches).toHaveLength(1)
    expect(matches![0].pantryMatches[0].itemName).toBe('ITestHier Chicken Thigh')
    expect(matches![0].pantryMatches[0].currentSize).toEqual({ size: 500, unit: 'g' })
  })

  it('gap-fill for "1 lb Chicken" with 1 lb of thighs in stock adds no shopping line', async () => {
    const u = await user('i')
    const chicken = await parentFood('ITestHier Chicken')
    const thigh = await childFood('ITestHier Chicken Thigh', chicken.id)
    const recipe = await createRecipe({
      name: 'ITestHier Stew', meal: 'Dinner', description: '',
      ingredients: [{ food: chicken, quantity: 1, calories: 0, servingUnit: 'lb' }],
      date_published: null, isPublic: false, userId: u.id,
    })
    await stock(u.id, thigh.id, 1, 'lb')

    const result = (await fillPantryGapFromRecipe(u.id, recipe.shortId)) as PantryGapFillResult | null

    expect(result!.items).toHaveLength(0)
    expect(result!.skippedFullyStocked).toBe(1)
  })
})
