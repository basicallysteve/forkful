import { describe, it, expect, vi, beforeEach, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { POST } from '../../app/api/log/route'
import { getSessionUser } from '@/lib/auth'
import { signUp } from './users'
import { createFood } from './foods'
import { createPantryItem } from './pantry'
import { createFoodLogEntry, deleteFoodLogEntry, restoreFoodLogEntry, updateFoodLogEntry } from './foodLog'

vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn() }))

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`,
})

const LOG_DATE = '2026-12-15'

function postRequest(body: unknown) {
  return new Request('http://localhost/api/log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mealSlot: 'Breakfast', ...(body as object) }),
  })
}

async function signedInUser(suffix: string) {
  const user = await signUp({
    username: `itestrestore${suffix}`,
    email: `itestrestore${suffix}@test.com`,
    password: 'password123',
    cuisinePreferences: [],
    dietaryRestrictions: [],
  })
  const userId = Number(user.id)
  vi.mocked(getSessionUser).mockResolvedValue({ userId, username: `itestrestore${suffix}`, avatarUrl: null, needsOnboarding: false, passwordResetRequired: false })
  return userId
}

// 100 kcal per 1 cup serving; offers cup and g; density 0.5 g/ml so g converts to cup.
function makeFood(name = 'ITestRestore Yogurt') {
  return createFood({
    name,
    calories: 100, protein: 5, carbs: 10, fat: 2, fiber: 0,
    servingSize: 1, servingUnit: 'cup',
    density: 0.5,
    measurements: [{ unit: 'cup' }, { unit: 'g' }],
  })
}

function stockOf(userId: number, foodId: number, original: number, current = original) {
  return createPantryItem({
    userId,
    foodId,
    originalSizeAmount: original,
    originalSizeUnit: 'cup',
    currentSizeAmount: current,
    currentSizeUnit: 'cup',
  })
}

async function pantryRow(id: number) {
  const { rows } = await pool.query('SELECT current_size_amount, date_deleted FROM pantry_items WHERE id = $1', [id])
  return { amount: Number(rows[0].current_size_amount), deleted: rows[0].date_deleted !== null }
}

async function deductedOf(entryId: number) {
  const { rows } = await pool.query('SELECT pantry_deducted_amount FROM food_log_entries WHERE id = $1', [entryId])
  return rows[0].pantry_deducted_amount === null ? null : Number(rows[0].pantry_deducted_amount)
}

async function logFrom(userId: number, foodId: number, pantryItemId: number | undefined, amount: number, unit = 'cup') {
  return createFoodLogEntry({ userId, foodId, pantryItemId, amount, unit, logDate: LOG_DATE, mealSlot: 'Breakfast' })
}

describe('restoring pantry stock when a log entry is deleted (integration, #565 slice A)', () => {
  beforeEach(() => {
    vi.mocked(getSessionUser).mockReset()
  })

  afterEach(async () => {
    await pool.query(`DELETE FROM food_log_entries WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestrestore%')`)
    await pool.query(`DELETE FROM pantry_items WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestrestore%')`)
    await pool.query(`DELETE FROM users WHERE username LIKE 'itestrestore%'`)
    await pool.query(`DELETE FROM foods WHERE name LIKE 'ITestRestore%'`)
  })

  afterAll(async () => {
    await pool.end()
  })

  it('stores the amount actually deducted, in the pantry unit, after flooring at 0', async () => {
    const userId = await signedInUser('a')
    const food = await makeFood()
    const item = await stockOf(userId, food.id, 0.5)

    const res = await POST(postRequest({ foodId: food.id, pantryItemId: item.id, amount: 1, unit: 'cup', logDate: LOG_DATE }))
    const entry = await res.json()

    expect(res.status).toBe(201)
    expect(await deductedOf(entry.id)).toBe(0.5)
  })

  it('stores the converted amount when the entry was logged in another unit', async () => {
    const userId = await signedInUser('b')
    const food = await makeFood()
    const item = await stockOf(userId, food.id, 2)

    // 1 cup = 236.588 ml; at 0.5 g/ml that is 118.294 g.
    const entry = await logFrom(userId, food.id, item.id, 118.294, 'g')

    expect(await deductedOf(entry.id)).toBe(1)
  })

  it('stores nothing for an entry with no pantry item', async () => {
    const userId = await signedInUser('c')
    const food = await makeFood()
    const entry = await logFrom(userId, food.id, undefined, 1)
    expect(await deductedOf(entry.id)).toBeNull()
  })

  it('gives the deducted amount back when the entry is deleted, and takes it again on Undo', async () => {
    const userId = await signedInUser('d')
    const food = await makeFood()
    const item = await stockOf(userId, food.id, 3)
    const entry = await logFrom(userId, food.id, item.id, 1)
    expect((await pantryRow(item.id)).amount).toBe(2)

    expect(await deleteFoodLogEntry(entry.id, userId)).toBe(true)
    expect((await pantryRow(item.id)).amount).toBe(3)

    expect(await restoreFoodLogEntry(entry.id, userId)).not.toBeNull()
    expect((await pantryRow(item.id)).amount).toBe(2)
  })

  it('gives back only what was really taken when the stock was short', async () => {
    const userId = await signedInUser('e')
    const food = await makeFood()
    const item = await stockOf(userId, food.id, 0.5)
    const entry = await logFrom(userId, food.id, item.id, 1)

    await deleteFoodLogEntry(entry.id, userId)

    expect((await pantryRow(item.id)).amount).toBe(0.5)
  })

  it('does not restore twice when the entry is deleted twice', async () => {
    const userId = await signedInUser('f')
    const food = await makeFood()
    const item = await stockOf(userId, food.id, 3)
    const entry = await logFrom(userId, food.id, item.id, 1)

    await deleteFoodLogEntry(entry.id, userId)
    expect(await deleteFoodLogEntry(entry.id, userId)).toBe(false)

    expect((await pantryRow(item.id)).amount).toBe(3)
  })

  it('changes no pantry row for an entry with no pantry item', async () => {
    const userId = await signedInUser('g')
    const food = await makeFood()
    const bystander = await stockOf(userId, food.id, 2)
    const entry = await logFrom(userId, food.id, undefined, 1)

    await deleteFoodLogEntry(entry.id, userId)
    await restoreFoodLogEntry(entry.id, userId)

    expect((await pantryRow(bystander.id)).amount).toBe(2)
  })

  it("never touches another user's pantry item", async () => {
    const userId = await signedInUser('h')
    const food = await makeFood()
    const other = await signUp({ username: 'itestrestoreh2', email: 'itestrestoreh2@test.com', password: 'password123', cuisinePreferences: [], dietaryRestrictions: [] })
    const otherItem = await stockOf(Number(other.id), food.id, 2)
    const entry = await logFrom(userId, food.id, undefined, 1)
    await pool.query('UPDATE food_log_entries SET pantry_item_id = $1, pantry_deducted_amount = 1 WHERE id = $2', [otherItem.id, entry.id])

    await deleteFoodLogEntry(entry.id, userId)

    expect((await pantryRow(otherItem.id)).amount).toBe(2)
  })

  it('brings back a pantry item that was removed at 0, with the restored amount', async () => {
    const userId = await signedInUser('i')
    const food = await makeFood()
    const item = await stockOf(userId, food.id, 1)
    const entry = await logFrom(userId, food.id, item.id, 1)
    expect(await pantryRow(item.id)).toEqual({ amount: 0, deleted: true })

    await deleteFoodLogEntry(entry.id, userId)

    expect(await pantryRow(item.id)).toEqual({ amount: 1, deleted: false })

    await restoreFoodLogEntry(entry.id, userId)
    expect(await pantryRow(item.id)).toEqual({ amount: 0, deleted: true })
  })

  it('leaves a pantry item the user deleted by hand (stock above 0) deleted', async () => {
    const userId = await signedInUser('j')
    const food = await makeFood()
    const item = await stockOf(userId, food.id, 3)
    const entry = await logFrom(userId, food.id, item.id, 1)
    await pool.query('UPDATE pantry_items SET date_deleted = now() WHERE id = $1', [item.id])

    await deleteFoodLogEntry(entry.id, userId)

    expect((await pantryRow(item.id)).deleted).toBe(true)
  })

  it('recomputes from the entry for one logged before the amount was stored, capped at the original size', async () => {
    const userId = await signedInUser('k')
    const food = await makeFood()
    const item = await stockOf(userId, food.id, 2, 1.5)
    const entry = await logFrom(userId, food.id, undefined, 1)
    await pool.query('UPDATE food_log_entries SET pantry_item_id = $1, pantry_deducted_amount = NULL WHERE id = $2', [item.id, entry.id])

    await deleteFoodLogEntry(entry.id, userId)

    // 1.5 + 1 would be 2.5, over the 2 cups the item started with.
    expect((await pantryRow(item.id)).amount).toBe(2)
  })

  it('converts the unit when recomputing an old entry', async () => {
    const userId = await signedInUser('l')
    const food = await makeFood()
    const item = await stockOf(userId, food.id, 3, 1)
    const entry = await logFrom(userId, food.id, undefined, 118.294, 'g')
    await pool.query('UPDATE food_log_entries SET pantry_item_id = $1, pantry_deducted_amount = NULL WHERE id = $2', [item.id, entry.id])

    await deleteFoodLogEntry(entry.id, userId)

    expect((await pantryRow(item.id)).amount).toBe(2)
  })

  it('keeps the stored amount in step when an edit moves the pantry stock', async () => {
    const userId = await signedInUser('m')
    const food = await makeFood()
    const item = await stockOf(userId, food.id, 5)
    const entry = await logFrom(userId, food.id, item.id, 1)

    await updateFoodLogEntry({ id: entry.id, userId, amount: 2, updatePantry: true })
    expect((await pantryRow(item.id)).amount).toBe(3)
    expect(await deductedOf(entry.id)).toBe(2)

    await deleteFoodLogEntry(entry.id, userId)
    expect((await pantryRow(item.id)).amount).toBe(5)
  })

  it('locks the entry before the pantry row, so an edit and a delete of one entry cannot deadlock', async () => {
    const userId = await signedInUser('lockorder')
    const food = await makeFood()
    const item = await stockOf(userId, food.id, 5)
    const entry = await logFrom(userId, food.id, item.id, 1)

    // A delete in flight: it has taken the entry row and next wants the pantry row.
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      await client.query('UPDATE food_log_entries SET date_deleted = now() WHERE id = $1', [entry.id])
      const edit = updateFoodLogEntry({ id: entry.id, userId, amount: 2, updatePantry: true }).then(
        () => null,
        (e: unknown) => e,
      )
      await new Promise((r) => setTimeout(r, 400)) // let the edit reach its locks
      let deleteError: unknown = null
      try {
        await client.query('SELECT id FROM pantry_items WHERE id = $1 FOR UPDATE', [item.id])
        await client.query('UPDATE pantry_items SET current_size_amount = current_size_amount + 1 WHERE id = $1', [item.id])
        await client.query('COMMIT')
      } catch (e) {
        deleteError = e
        await client.query('ROLLBACK').catch(() => {})
      }
      const editError = await edit
      // Wrong lock order shows up as Postgres killing one side with "deadlock detected" (40P01).
      expect((deleteError as { code?: string } | null)?.code).not.toBe('40P01')
      expect((editError as { code?: string; cause?: { code?: string } } | null)?.cause?.code).not.toBe('40P01')
      expect((editError as { code?: string } | null)?.code).not.toBe('40P01')
      expect(deleteError).toBeNull()
      // The delete won: the edit finds no live entry and changes nothing.
      expect(editError).not.toBeNull()
      expect((await pantryRow(item.id)).amount).toBe(5)
    } finally {
      client.release()
    }
  })

  it('stores each real deduction when two logs hit one item at the same time', async () => {
    const userId = await signedInUser('n')
    const food = await makeFood()
    const item = await stockOf(userId, food.id, 5)

    const entries = await Promise.all([1, 2, 3, 4].map(() => logFrom(userId, food.id, item.id, 1)))

    expect((await pantryRow(item.id)).amount).toBe(1)
    for (const e of entries) expect(await deductedOf(e.id)).toBe(1)
    await Promise.all(entries.map((e) => deleteFoodLogEntry(e.id, userId)))
    expect((await pantryRow(item.id)).amount).toBe(5)
  })

  it('loses no restore when two entries of one item are deleted at the same time', async () => {
    const userId = await signedInUser('o')
    const food = await makeFood()
    const item = await stockOf(userId, food.id, 6)
    const a = await logFrom(userId, food.id, item.id, 1)
    const b = await logFrom(userId, food.id, item.id, 2)
    const c = await logFrom(userId, food.id, item.id, 1)

    await Promise.all([a, b, c].map((e) => deleteFoodLogEntry(e.id, userId)))

    expect((await pantryRow(item.id)).amount).toBe(6)
  })

  it('Undo of a capped old entry takes back only what the delete added', async () => {
    const userId = await signedInUser('p')
    const food = await makeFood()
    const item = await stockOf(userId, food.id, 2, 1.5)
    const entry = await logFrom(userId, food.id, undefined, 1)
    await pool.query('UPDATE food_log_entries SET pantry_item_id = $1, pantry_deducted_amount = NULL WHERE id = $2', [item.id, entry.id])

    await deleteFoodLogEntry(entry.id, userId)
    expect((await pantryRow(item.id)).amount).toBe(2)
    await restoreFoodLogEntry(entry.id, userId)

    expect((await pantryRow(item.id)).amount).toBe(1.5)
  })

  it("does not restore an old prepared meal entry into an item that is not counted in servings", async () => {
    const userId = await signedInUser('q')
    const food = await makeFood()
    const item = await stockOf(userId, food.id, 3, 1)
    const entry = await logFrom(userId, food.id, undefined, 1)
    await pool.query("UPDATE food_log_entries SET source_type = 'prepared_meal', food_id = NULL, unit = 'serving', pantry_item_id = $1, pantry_deducted_amount = NULL WHERE id = $2", [item.id, entry.id])

    await deleteFoodLogEntry(entry.id, userId)

    expect((await pantryRow(item.id)).amount).toBe(1)
  })
})
