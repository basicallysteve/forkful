import { describe, it, expect, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { getPantryItems } from './pantry'
import { createFood } from './foods'
import { signUp } from './users'

const connectionString = process.env.DATABASE_URL || `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`
const pool = new Pool({ connectionString })

async function cleanup() {
  await pool.query(`DELETE FROM pantry_items WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestfill%')`)
  await pool.query(`DELETE FROM foods WHERE name LIKE 'ITestFill%'`)
  await pool.query(`DELETE FROM users WHERE username LIKE 'itestfill%'`)
}

async function setup(suffix: string) {
  const user = await signUp({
    username: `itestfill${suffix}`,
    email: `itestfill${suffix}@test.com`,
    password: 'password123',
    cuisinePreferences: [],
    dietaryRestrictions: [],
  })
  const food = await createFood({
    name: `ITestFill Rice ${suffix}`,
    calories: 130, protein: 2, carbs: 28, fat: 0.3, fiber: 0.4,
    servingSize: 100, servingUnit: 'g',
    measurements: [{ unit: 'g' }],
  })
  return { userId: Number(user.id), foodId: Number(food.id) }
}

describe('pantry_items.fill_level', () => {
  afterEach(cleanup)
  afterAll(async () => { await cleanup(); await pool.end() })

  it('accepts a fill level on a food item', async () => {
    const { userId, foodId } = await setup('a')
    const res = await pool.query(
      `INSERT INTO pantry_items (user_id, source_type, food_id, original_size_amount, current_size_amount, fill_level)
       VALUES ($1, 'food', $2, 16, 8, 'partially_used') RETURNING fill_level`,
      [userId, foodId],
    )
    expect(res.rows[0].fill_level).toBe('partially_used')
  })

  it('rejects a fill level on a recipe item', async () => {
    const { userId } = await setup('b')
    await expect(
      pool.query(
        `INSERT INTO pantry_items (user_id, source_type, original_size_amount, current_size_amount, fill_level)
         VALUES ($1, 'recipe', 1, 1, 'full')`,
        [userId],
      ),
    ).rejects.toThrow(/pantry_items_fill_level_not_for_recipe/)
  })

  it('rejects empty as a stored level', async () => {
    const { userId, foodId } = await setup('c')
    await expect(
      pool.query(
        `INSERT INTO pantry_items (user_id, source_type, food_id, original_size_amount, current_size_amount, fill_level)
         VALUES ($1, 'food', $2, 16, 0, 'empty')`,
        [userId, foodId],
      ),
    ).rejects.toThrow(/invalid input value for enum/)
  })

  it('returns fillLevel null for existing rows and the stored level otherwise', async () => {
    const { userId, foodId } = await setup('d')
    await pool.query(
      `INSERT INTO pantry_items (user_id, source_type, food_id, original_size_amount, current_size_amount)
       VALUES ($1, 'food', $2, 16, 16)`,
      [userId, foodId],
    )
    await pool.query(
      `INSERT INTO pantry_items (user_id, source_type, food_id, original_size_amount, current_size_amount, fill_level)
       VALUES ($1, 'food', $2, 16, 2.4, 'almost_empty')`,
      [userId, foodId],
    )
    const items = await getPantryItems(userId)
    expect(items.map((i) => i.fillLevel).sort()).toEqual(['almost_empty', null])
  })
})
