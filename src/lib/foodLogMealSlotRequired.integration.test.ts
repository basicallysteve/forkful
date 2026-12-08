import { describe, it, expect, afterAll, beforeEach } from 'vitest'
import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { Pool } from 'pg'
import { signUp } from './users'

const connectionString = process.env.DATABASE_URL || `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`
const pool = new Pool({ connectionString })

// The migration that makes food_log_entries.meal_slot NOT NULL (#637), found by what it does so the test
// does not hard-code drizzle's generated file name.
function migrationStatements(): string[] {
  const dir = join(process.cwd(), 'drizzle')
  const file = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .find((f) => /"meal_slot"\s+SET NOT NULL/i.test(readFileSync(join(dir, f), 'utf8')))
  if (!file) throw new Error('No migration sets food_log_entries.meal_slot NOT NULL')
  return readFileSync(join(dir, file), 'utf8').split('--> statement-breakpoint').map((s) => s.trim()).filter(Boolean)
}

async function cleanup() {
  await pool.query(`DELETE FROM food_log_entries WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestslotreq%')`)
  await pool.query(`DELETE FROM users WHERE username LIKE 'itestslotreq%'`)
}

async function makeUser(tag: string, mealSlotsJson: string | null): Promise<number> {
  const user = await signUp({
    username: `itestslotreq${tag}`,
    email: `itestslotreq${tag}@test.com`,
    password: 'password123',
    cuisinePreferences: [],
    dietaryRestrictions: [],
  })
  await pool.query(`UPDATE users SET meal_slots = $1::jsonb WHERE id = $2`, [mealSlotsJson, user.id])
  return Number(user.id)
}

describe('food_log_entries.meal_slot is required (#637)', () => {
  beforeEach(cleanup)
  afterAll(async () => {
    await cleanup()
    await pool.end()
  })

  it('rejects an insert with no meal_slot', async () => {
    const userId = await makeUser('a', '["Breakfast"]')
    await expect(pool.query(
      `INSERT INTO food_log_entries (user_id, amount, unit, log_date) VALUES ($1, 1, 'g', '2026-01-01')`,
      [userId],
    )).rejects.toMatchObject({ code: '23502' })
  })

  it('backfills NULL rows to the first slot, then Breakfast when the User has none, and leaves set slots alone', async () => {
    const withSlots = await makeUser('b', '["Brunch", "Lunch"]')
    const emptySlots = await makeUser('c', '[]')
    const nullSlots = await makeUser('d', null)
    const update = migrationStatements().find((s) => /^UPDATE\s+"?food_log_entries"?/i.test(s))
    if (!update) throw new Error('The migration has no UPDATE backfill statement')

    // Re-create the pre-migration state inside a transaction, run the backfill, then roll everything back.
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      await client.query(`ALTER TABLE food_log_entries ALTER COLUMN meal_slot DROP NOT NULL`)
      const insert = async (userId: number, slot: string | null) => {
        const { rows } = await client.query(
          `INSERT INTO food_log_entries (user_id, amount, unit, log_date, meal_slot) VALUES ($1, 1, 'g', '2026-01-01', $2) RETURNING id`,
          [userId, slot],
        )
        return rows[0].id as number
      }
      const a = await insert(withSlots, null)
      const b = await insert(emptySlots, null)
      const c = await insert(nullSlots, null)
      const kept = await insert(withSlots, 'Dessert')

      await client.query(update)

      const { rows } = await client.query(`SELECT id, meal_slot FROM food_log_entries WHERE id = ANY($1)`, [[a, b, c, kept]])
      const byId = new Map(rows.map((r) => [r.id, r.meal_slot]))
      expect(byId.get(a)).toBe('Brunch')
      expect(byId.get(b)).toBe('Breakfast')
      expect(byId.get(c)).toBe('Breakfast')
      expect(byId.get(kept)).toBe('Dessert')
    } finally {
      await client.query('ROLLBACK')
      client.release()
    }
  })
})
