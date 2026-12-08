import { describe, it, expect, afterAll, beforeEach } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { Pool } from 'pg'
import { createFood } from './foods'
import { signUp } from './users'

const connectionString = process.env.DATABASE_URL || `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`
const pool = new Pool({ connectionString })

// The backfill is the UPDATE statement in the migration that adds name_snapshot (#544).
function backfillSql(): string {
  const file = readFileSync(join(process.cwd(), 'drizzle', '0044_worried_magma.sql'), 'utf8')
  const statement = file.split('--> statement-breakpoint').map((s) => s.trim()).find((s) => /^UPDATE\s+"?food_log_entries"?/i.test(s))
  if (!statement) throw new Error('No UPDATE backfill statement in 0044_worried_magma.sql')
  return statement
}

async function cleanup() {
  await pool.query(`DELETE FROM food_log_entries WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestbackfill%')`)
  await pool.query(`DELETE FROM products WHERE name LIKE 'ITestBackfill%'`)
  await pool.query(`DELETE FROM foods WHERE name LIKE 'ITestBackfill%'`)
  await pool.query(`DELETE FROM users WHERE username LIKE 'itestbackfill%'`)
}

describe('name_snapshot backfill (#544)', () => {
  beforeEach(cleanup)
  afterAll(async () => {
    await cleanup()
    await pool.end()
  })

  it('fills rows from the live food or product name, and leaves the rest alone', async () => {
    const user = await signUp({
      username: 'itestbackfill1',
      email: 'itestbackfill1@test.com',
      password: 'password123',
      cuisinePreferences: [],
      dietaryRestrictions: [],
    })
    const food = await createFood({
      name: 'ITestBackfill Chicken', calories: 200, protein: 30, carbs: 0, fat: 8, fiber: 0,
      servingSize: 100, servingUnit: 'g', measurements: [{ unit: 'g' }],
    })
    const { rows: [product] } = await pool.query(
      `INSERT INTO products (name, calories) VALUES ('ITestBackfill Bar', 150) RETURNING id`,
    )

    const insert = async (foodId: number | null, productId: number | null, snapshot: string | null) => {
      const { rows } = await pool.query(
        `INSERT INTO food_log_entries (user_id, food_id, product_id, name_snapshot, amount, unit, log_date, meal_slot)
         VALUES ($1, $2, $3, $4, 1, 'g', '2026-01-01', 'Breakfast') RETURNING id`,
        [user.id, foodId, productId, snapshot],
      )
      return rows[0].id as number
    }
    const foodEntry = await insert(Number(food.id), null, null)
    const productEntry = await insert(null, product.id, null)
    const orphanEntry = await insert(null, null, null)
    const snapshotted = await insert(Number(food.id), null, 'Old Name')

    await pool.query(backfillSql())

    const { rows } = await pool.query(
      `SELECT id, name_snapshot FROM food_log_entries WHERE id = ANY($1)`,
      [[foodEntry, productEntry, orphanEntry, snapshotted]],
    )
    const byId = new Map(rows.map((r) => [r.id, r.name_snapshot]))
    expect(byId.get(foodEntry)).toBe('ITestBackfill Chicken')
    expect(byId.get(productEntry)).toBe('ITestBackfill Bar')
    expect(byId.get(orphanEntry)).toBeNull()
    expect(byId.get(snapshotted)).toBe('Old Name')
  })
})
