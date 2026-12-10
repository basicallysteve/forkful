import { describe, it, expect, afterEach, afterAll } from 'vitest'
import { Pool } from 'pg'
import { signUp } from './users'
import { createFood } from './foods'
import { createPantryItem } from './pantry'
import { createFoodLogEntry, updateFoodLogEntry } from './foodLog'
import { DomainError } from '@/lib/http/domainError'

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`,
})

const LOG_DATE = '2026-12-03'

async function user(suffix: string) {
  const u = await signUp({
    username: `itestlogedit${suffix}`,
    email: `itestlogedit${suffix}@test.com`,
    password: 'password123',
    cuisinePreferences: [],
    dietaryRestrictions: [],
  })
  return Number(u.id)
}

// 100 kcal per 100 g; offers g and kg.
function makeFood(name = 'ITestLogEdit Oats') {
  return createFood({
    name, calories: 100, protein: 10, carbs: 20, fat: 1, fiber: 2,
    servingSize: 100, servingUnit: 'g', measurements: [{ unit: 'g' }, { unit: 'kg' }],
  })
}

function stock(userId: number, foodId: number, amount: number) {
  return createPantryItem({ userId, foodId, originalSizeAmount: amount, originalSizeUnit: 'g', currentSizeAmount: amount, currentSizeUnit: 'g' })
}

function log(userId: number, foodId: number, over: { amount?: number; pantryItemId?: number } = {}) {
  return createFoodLogEntry({ userId, foodId, amount: over.amount ?? 200, unit: 'g', logDate: LOG_DATE, mealSlot: 'Breakfast', pantryItemId: over.pantryItemId })
}

async function pantryAmount(id: number) {
  const { rows } = await pool.query('SELECT current_size_amount, date_deleted FROM pantry_items WHERE id = $1', [id])
  return { amount: Number(rows[0].current_size_amount), deleted: rows[0].date_deleted !== null }
}

async function rejection(promise: Promise<unknown>) {
  return promise.then(() => null, (e) => e as DomainError)
}

describe('updateFoodLogEntry (integration)', () => {
  afterEach(async () => {
    await pool.query(`DELETE FROM food_log_entries WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestlogedit%')`)
    await pool.query(`DELETE FROM pantry_items WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestlogedit%')`)
    await pool.query(`DELETE FROM users WHERE username LIKE 'itestlogedit%'`)
    await pool.query(`DELETE FROM foods WHERE name LIKE 'ITestLogEdit%'`)
  })
  afterAll(async () => {
    await pool.end()
  })

  it('changes only the slot and date and leaves the macros alone, even if the Food has since changed', async () => {
    const userId = await user('a')
    const food = await makeFood()
    const entry = await log(userId, food.id)
    await pool.query(`UPDATE foods SET calories = 500 WHERE id = $1`, [food.id])

    const updated = await updateFoodLogEntry({ id: entry.id, userId, mealSlot: 'Dinner', logDate: '2026-12-04' })

    expect(updated.mealSlot).toBe('Dinner')
    expect(updated.logDate).toBe('2026-12-04')
    expect(updated.calories).toBe(200)
    expect(updated.amount).toBe(200)
  })

  it("recomputes the macros from the Food's current nutrition when the amount changes", async () => {
    const userId = await user('b')
    const food = await makeFood()
    const entry = await log(userId, food.id)
    await pool.query(`UPDATE foods SET calories = 500 WHERE id = $1`, [food.id])

    const updated = await updateFoodLogEntry({ id: entry.id, userId, amount: 300 })

    expect(updated.amount).toBe(300)
    expect(updated.calories).toBe(1500)
    expect(updated.protein).toBe(30)
    expect(updated.nutritionStatus).toBe('complete')
  })

  it('refuses an amount whose macros would overflow the column, as invalid and not a database error', async () => {
    const userId = await user('big')
    const food = await makeFood()
    const entry = await log(userId, food.id)

    await expect(updateFoodLogEntry({ id: entry.id, userId, amount: 500000, unit: 'kg' })).rejects.toMatchObject({ kind: 'invalid' })
    const { rows } = await pool.query('SELECT amount FROM food_log_entries WHERE id = $1', [entry.id])
    expect(Number(rows[0].amount)).toBe(200)
  })

  it('accepts a changed unit and rejects one the food does not offer, changing nothing', async () => {
    const userId = await user('c')
    const food = await makeFood()
    const entry = await log(userId, food.id)

    const ok = await updateFoodLogEntry({ id: entry.id, userId, amount: 0.5, unit: 'kg' })
    expect(ok.unit).toBe('kg')
    expect(ok.calories).toBe(500)

    const err = await rejection(updateFoodLogEntry({ id: entry.id, userId, amount: 1, unit: 'banana' }))
    expect(err?.kind).toBe('invalid')
    const { rows } = await pool.query('SELECT unit, amount FROM food_log_entries WHERE id = $1', [entry.id])
    expect(rows[0].unit).toBe('kg')
    expect(Number(rows[0].amount)).toBe(0.5)
  })

  it("is not_found for another user's entry, a missing entry and a deleted one", async () => {
    const ownerId = await user('d1')
    const otherId = await user('d2')
    const food = await makeFood()
    const entry = await log(ownerId, food.id)

    expect((await rejection(updateFoodLogEntry({ id: entry.id, userId: otherId, mealSlot: 'Lunch' })))?.kind).toBe('not_found')
    expect((await rejection(updateFoodLogEntry({ id: 2147483000, userId: ownerId, mealSlot: 'Lunch' })))?.kind).toBe('not_found')
    await pool.query('UPDATE food_log_entries SET date_deleted = now() WHERE id = $1', [entry.id])
    expect((await rejection(updateFoodLogEntry({ id: entry.id, userId: ownerId, mealSlot: 'Lunch' })))?.kind).toBe('not_found')
  })

  it('on an orphan (Food soft-deleted) refuses amount and unit but still moves slot and date, keeping the snapshot', async () => {
    const userId = await user('e')
    const food = await makeFood()
    const entry = await log(userId, food.id)
    await pool.query('UPDATE foods SET date_deleted = now() WHERE id = $1', [food.id])

    const err = await rejection(updateFoodLogEntry({ id: entry.id, userId, amount: 300 }))
    expect(err?.kind).toBe('invalid')
    expect(err?.publicMessage).toBe("Amount can't be changed because this food was deleted. Slot, date and delete still work.")

    const updated = await updateFoodLogEntry({ id: entry.id, userId, mealSlot: 'Snack' })
    expect(updated.mealSlot).toBe('Snack')
    expect(updated.calories).toBe(200)
    expect(updated.nameSnapshot).toBe('ITestLogEdit Oats')
  })

  describe('with updatePantry', () => {
    it('takes the extra from the pantry when the amount goes up', async () => {
      const userId = await user('f')
      const food = await makeFood()
      const item = await stock(userId, food.id, 450)
      const entry = await log(userId, food.id, { pantryItemId: item.id }) // 450 -> 250

      const updated = await updateFoodLogEntry({ id: entry.id, userId, amount: 300, updatePantry: true })

      expect(updated.amount).toBe(300)
      expect((await pantryAmount(item.id)).amount).toBe(150)
    })

    it('puts the difference back when the amount goes down', async () => {
      const userId = await user('g')
      const food = await makeFood()
      const item = await stock(userId, food.id, 450)
      const entry = await log(userId, food.id, { pantryItemId: item.id, amount: 300 }) // 450 -> 150

      await updateFoodLogEntry({ id: entry.id, userId, amount: 200, updatePantry: true })

      expect((await pantryAmount(item.id)).amount).toBe(250)
    })

    it('leaves the pantry alone when unticked, when only slot or date changes, and when the amount is unchanged', async () => {
      const userId = await user('h')
      const food = await makeFood()
      const item = await stock(userId, food.id, 450)
      const entry = await log(userId, food.id, { pantryItemId: item.id }) // 250 left

      await updateFoodLogEntry({ id: entry.id, userId, amount: 300, updatePantry: false })
      expect((await pantryAmount(item.id)).amount).toBe(250)
      await updateFoodLogEntry({ id: entry.id, userId, mealSlot: 'Lunch', updatePantry: true })
      expect((await pantryAmount(item.id)).amount).toBe(250)
    })

    it('takes what is left when the pantry is short, and removes the used-up item like the create path', async () => {
      const userId = await user('i')
      const food = await makeFood()
      const item = await stock(userId, food.id, 240)
      const entry = await log(userId, food.id, { pantryItemId: item.id }) // 240 -> 40

      const updated = await updateFoodLogEntry({ id: entry.id, userId, amount: 300, updatePantry: true })

      expect(updated.calories).toBe(300)
      expect(await pantryAmount(item.id)).toEqual({ amount: 0, deleted: true })
      expect(updated.clearedPantryItems).toEqual([{ id: item.id, name: 'ITestLogEdit Oats' }])
    })

    it('changes nothing in the pantry when the item was deleted since, and still saves the entry', async () => {
      const userId = await user('j')
      const food = await makeFood()
      const item = await stock(userId, food.id, 450)
      const entry = await log(userId, food.id, { pantryItemId: item.id })
      await pool.query('UPDATE pantry_items SET date_deleted = now() WHERE id = $1', [item.id])

      const updated = await updateFoodLogEntry({ id: entry.id, userId, amount: 300, updatePantry: true })

      expect(updated.amount).toBe(300)
      expect(await pantryAmount(item.id)).toEqual({ amount: 250, deleted: true })
      expect(updated.clearedPantryItems).toEqual([])
    })

    it('changes nothing in the pantry for a Fill Level item (no amount to apply)', async () => {
      const userId = await user('k')
      const food = await makeFood()
      const item = await createPantryItem({ userId, foodId: food.id, originalSizeAmount: 500, originalSizeUnit: 'g', currentSizeUnit: 'g', fillLevel: 'full' })
      const entry = await log(userId, food.id, { pantryItemId: item.id })
      // Logging moved the level down already; the edit must leave whatever it is now alone.
      const before = await pantryAmount(item.id)
      const level = async () => (await pool.query('SELECT fill_level FROM pantry_items WHERE id = $1', [item.id])).rows[0].fill_level
      const levelBefore = await level()

      await updateFoodLogEntry({ id: entry.id, userId, amount: 300, updatePantry: true })

      expect((await pantryAmount(item.id)).amount).toBe(before.amount)
      expect(await level()).toBe(levelBefore)
    })

    it('ignores updatePantry for an entry that took nothing from the pantry', async () => {
      const userId = await user('l')
      const food = await makeFood()
      const other = await stock(userId, food.id, 450)
      const entry = await log(userId, food.id)

      await updateFoodLogEntry({ id: entry.id, userId, amount: 300, updatePantry: true })

      expect((await pantryAmount(other.id)).amount).toBe(450)
    })
  })
})
