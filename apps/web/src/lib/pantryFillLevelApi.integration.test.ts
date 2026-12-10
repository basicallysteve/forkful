import { describe, it, expect, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { createPantryItem, getPantryItemById, updatePantryItem } from './pantry'
import { createFood } from './foods'
import { signUp } from './users'
import { FillLevelRequestError } from '@forkful/core/utils/fillLevel'

const connectionString = process.env.DATABASE_URL || `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`
const pool = new Pool({ connectionString })

async function cleanup() {
  await pool.query(`DELETE FROM pantry_items WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestfla%')`)
  await pool.query(`DELETE FROM foods WHERE name LIKE 'ITestFla%'`)
  await pool.query(`DELETE FROM users WHERE username LIKE 'itestfla%'`)
}

async function setup(suffix: string) {
  const user = await signUp({
    username: `itestfla${suffix}`,
    email: `itestfla${suffix}@test.com`,
    password: 'password123',
    cuisinePreferences: [],
    dietaryRestrictions: [],
  })
  const food = await createFood({
    name: `ITestFla Rice ${suffix}`,
    calories: 130, protein: 2, carbs: 28, fat: 0.3, fiber: 0.4,
    servingSize: 100, servingUnit: 'g',
    measurements: [{ unit: 'g' }],
  })
  const userId = Number(user.id)
  const foodId = Number(food.id)
  const item = await createPantryItem({ userId, foodId, originalSizeAmount: 16, originalSizeUnit: 'oz', currentSizeAmount: 16, currentSizeUnit: 'oz' })
  return { userId, foodId, item }
}

async function createMeal(userId: number, extra: { fillLevel?: 'full' } = {}) {
  return createPantryItem({ userId, sourceType: 'recipe', recipeNameSnapshot: 'ITestFla Meal', originalSizeAmount: 4, originalSizeUnit: 'serving', currentSizeAmount: 4, currentSizeUnit: 'serving', ...extra })
}

describe('set Fill Level through the data layer (#604)', () => {
  afterEach(cleanup)
  afterAll(async () => { await cleanup(); await pool.end() })

  it('almost_empty on a 16 oz item stores the level and 2.40, and both survive a re-read', async () => {
    const { userId, item } = await setup('a')

    const updated = await updatePantryItem({ id: item.id, userId, data: { fillLevel: 'almost_empty' } })
    expect(updated?.fillLevel).toBe('almost_empty')
    expect(updated?.currentSize.size).toBe(2.4)

    const reread = await getPantryItemById(item.id, userId)
    expect(reread?.fillLevel).toBe('almost_empty')
    expect(reread?.currentSize.size).toBe(2.4)
  })

  it('empty soft-deletes the item and flags it removed', async () => {
    const { userId, item } = await setup('b')

    const updated = await updatePantryItem({ id: item.id, userId, data: { fillLevel: 'empty' } })
    expect(updated?.clearedPantryItems.map((c) => c.id)).toEqual([item.id])
    expect(await getPantryItemById(item.id, userId)).toBeNull()
    expect(await getPantryItemById(item.id, userId, { includeDeleted: true })).not.toBeNull()
  })

  it('rejects a level on a recipe item', async () => {
    const { userId } = await setup('c')
    const meal = await createMeal(userId)

    await expect(updatePantryItem({ id: meal.id, userId, data: { fillLevel: 'full' } })).rejects.toBeInstanceOf(FillLevelRequestError)
    expect((await getPantryItemById(meal.id, userId))?.fillLevel ?? null).toBeNull()
  })

  it('null with currentSizeAmount goes back to Exact at that amount', async () => {
    const { userId, item } = await setup('d')
    await updatePantryItem({ id: item.id, userId, data: { fillLevel: 'partially_used' } })

    const updated = await updatePantryItem({ id: item.id, userId, data: { fillLevel: null, currentSizeAmount: 9 } })
    expect(updated?.fillLevel).toBeNull()
    expect(updated?.currentSize.size).toBe(9)
  })

  it('null without currentSizeAmount is rejected and changes nothing', async () => {
    const { userId, item } = await setup('e')
    await updatePantryItem({ id: item.id, userId, data: { fillLevel: 'partially_used' } })

    await expect(updatePantryItem({ id: item.id, userId, data: { fillLevel: null } })).rejects.toBeInstanceOf(FillLevelRequestError)
    expect((await getPantryItemById(item.id, userId))?.fillLevel).toBe('partially_used')
  })

  it('a level with currentSizeAmount on an Exact item keeps that amount', async () => {
    const { userId, item } = await setup('f')

    const updated = await updatePantryItem({ id: item.id, userId, data: { fillLevel: 'partially_used', currentSizeAmount: 12 } })
    expect(updated?.fillLevel).toBe('partially_used')
    expect(updated?.currentSize.size).toBe(12)
  })

  it('creates an item at a level, defaulting current to the estimate', async () => {
    const { userId, foodId } = await setup('g')

    const created = await createPantryItem({ userId, foodId, originalSizeAmount: 16, originalSizeUnit: 'oz', fillLevel: 'partially_used' })
    expect(created.fillLevel).toBe('partially_used')
    expect(created.currentSize.size).toBe(8)
  })

  it('rejects creating a recipe item with a level', async () => {
    const { userId } = await setup('h')

    await expect(createMeal(userId, { fillLevel: 'full' })).rejects.toBeInstanceOf(FillLevelRequestError)
  })
})
