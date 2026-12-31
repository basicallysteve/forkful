import { describe, it, expect, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { createFoodLogEntry, getDailyLog, deleteFoodLogEntry, restoreFoodLogEntry } from './foodLog'
import { createPantryItem } from './pantry'
import { createFood, updateFood, deleteFood } from './foods'
import { signUp, updateMealSlots } from './users'

const connectionString = process.env.DATABASE_URL || `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`

const pool = new Pool({ connectionString })

async function cleanup() {
  await pool.query(`DELETE FROM food_log_entries WHERE food_id IN (SELECT id FROM foods WHERE name LIKE 'ITestLog%')`)
  await pool.query(`DELETE FROM food_log_entries WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestlog%')`)
  await pool.query(`DELETE FROM foods WHERE name LIKE 'ITestLog%'`)
  await pool.query(`DELETE FROM users WHERE username LIKE 'itestlog%'`)
}

async function createTestUser(suffix: string) {
  const user = await signUp({
    username: `itestlog${suffix}`,
    email: `itestlog${suffix}@test.com`,
    password: 'password123',
    cuisinePreferences: [],
    dietaryRestrictions: [],
  })
  return { ...user, id: Number(user.id) }
}

async function createTestFood() {
  return createFood({
    name: 'ITestLog Chicken',
    calories: 200,
    protein: 30,
    carbs: 0,
    fat: 8,
    fiber: 0,
    servingSize: 100,
    servingUnit: 'g',
    measurements: [{ unit: 'g' }, { unit: 'oz' }],
  })
}

describe('food log data layer (integration)', () => {
  afterEach(cleanup)

  it('creates an entry with the five macros frozen at log time', async () => {
    const user = await createTestUser('a')
    const food = await createTestFood()

    const entry = await createFoodLogEntry({
      userId: user.id,
      foodId: food.id,
      amount: 200,
      unit: 'g',
      logDate: '2026-08-19',
      mealSlot: 'Breakfast',
    })

    expect(entry.id).toBeDefined()
    expect(entry.calories).toBe(400)
    expect(entry.protein).toBe(60)
    expect(entry.fat).toBe(16)
    expect(entry.food?.name).toBe('ITestLog Chicken')
    expect(entry.logDate).toBe('2026-08-19')
  })

  it('keeps the logged name after the Food is renamed, and after it is soft-deleted (#544)', async () => {
    const user = await createTestUser('snap')
    const food = await createTestFood()

    const created = await createFoodLogEntry({ userId: user.id, foodId: food.id, amount: 100, unit: 'g', logDate: '2026-08-19', mealSlot: 'Breakfast' })
    expect(created.nameSnapshot).toBe('ITestLog Chicken')

    await updateFood(food.id, { name: 'ITestLog Renamed Chicken' })
    const [renamed] = (await getDailyLog(user.id, '2026-08-19')).entries
    expect(renamed.food?.name).toBe('ITestLog Renamed Chicken')
    expect(renamed.nameSnapshot).toBe('ITestLog Chicken')

    await deleteFood(food.id)
    const [deleted] = (await getDailyLog(user.id, '2026-08-19')).entries
    expect(deleted.food).toBeNull()
    expect(deleted.nameSnapshot).toBe('ITestLog Chicken')
  })

  it('freezes macros against later changes to the referent Food', async () => {
    const user = await createTestUser('b')
    const food = await createTestFood()

    const entry = await createFoodLogEntry({
      userId: user.id,
      foodId: food.id,
      amount: 100,
      unit: 'g',
      logDate: '2026-08-19',
      mealSlot: 'Breakfast',
    })
    expect(entry.calories).toBe(200)

    // Bump the Food's calories after logging.
    await pool.query(`UPDATE foods SET calories = 999 WHERE id = $1`, [food.id])

    const daily = await getDailyLog(user.id, '2026-08-19')
    // The snapshot stands — the total reflects the calories at log time, not the new value.
    expect(daily.total.calories).toBe(200)
  })

  it("sums today's entries and buckets them by logDate", async () => {
    const user = await createTestUser('c')
    const food = await createTestFood()

    await createFoodLogEntry({ userId: user.id, foodId: food.id, amount: 100, unit: 'g', logDate: '2026-08-19', mealSlot: 'Breakfast' })
    await createFoodLogEntry({ userId: user.id, foodId: food.id, amount: 50, unit: 'g', logDate: '2026-08-19', mealSlot: 'Breakfast' })
    // A different day must not leak into today's total.
    await createFoodLogEntry({ userId: user.id, foodId: food.id, amount: 100, unit: 'g', logDate: '2026-08-18', mealSlot: 'Breakfast' })

    const today = await getDailyLog(user.id, '2026-08-19')
    expect(today.entries).toHaveLength(2)
    expect(today.total.calories).toBe(300)
    expect(today.total.protein).toBe(45)
  })

  it('rejects a unit the food does not offer', async () => {
    const user = await createTestUser('f')
    const food = await createTestFood() // measurements: g, oz

    await expect(
      createFoodLogEntry({ userId: user.id, foodId: food.id, amount: 1, unit: 'cup', logDate: '2026-08-19', mealSlot: 'Breakfast' })
    ).rejects.toThrow('Invalid unit')
  })

  it('nulls the referent food in the daily log once it is soft-deleted', async () => {
    const user = await createTestUser('g')
    const food = await createTestFood()

    await createFoodLogEntry({ userId: user.id, foodId: food.id, amount: 100, unit: 'g', logDate: '2026-08-19', mealSlot: 'Breakfast' })
    await pool.query(`UPDATE foods SET date_deleted = now() WHERE id = $1`, [food.id])

    const daily = await getDailyLog(user.id, '2026-08-19')
    expect(daily.entries).toHaveLength(1)
    expect(daily.entries[0].food).toBeNull()
    // The frozen macros still stand — the entry survives on its snapshot.
    expect(daily.total.calories).toBe(200)
  })

  it('scopes the daily log to the requesting user', async () => {
    const userA = await createTestUser('d')
    const userB = await createTestUser('e')
    const food = await createTestFood()

    await createFoodLogEntry({ userId: userA.id, foodId: food.id, amount: 100, unit: 'g', logDate: '2026-08-19', mealSlot: 'Breakfast' })

    const bLog = await getDailyLog(userB.id, '2026-08-19')
    expect(bLog.entries).toHaveLength(0)
    expect(bLog.total.calories).toBe(0)
  })

  it('persists the Meal Slot label and reads it back', async () => {
    const user = await createTestUser('h')
    const food = await createTestFood()
    const base = { userId: user.id, foodId: food.id, amount: 100, unit: 'g', logDate: '2026-08-19' }

    const withSlot = await createFoodLogEntry({ ...base, mealSlot: 'Brunch' })
    expect(withSlot.mealSlot).toBe('Brunch')

    const daily = await getDailyLog(user.id, '2026-08-19')
    expect(daily.entries.map((e) => e.mealSlot)).toEqual(['Brunch'])
  })

  it('keeps the label snapshot when the User later removes the slot', async () => {
    const user = await createTestUser('i')
    const food = await createTestFood()
    await createFoodLogEntry({ userId: user.id, foodId: food.id, amount: 100, unit: 'g', logDate: '2026-08-19', mealSlot: 'Brunch' })

    await updateMealSlots(user.id, ['Breakfast'])

    const daily = await getDailyLog(user.id, '2026-08-19')
    expect(daily.entries[0].mealSlot).toBe('Brunch')
  })
})

describe('deleting and restoring a log entry (integration)', () => {
  afterEach(async () => {
    await pool.query(`DELETE FROM pantry_items WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestlog%')`)
    await cleanup()
  })

  it('soft-deletes: the entry leaves the daily log and its total, and restores with its macros', async () => {
    const user = await createTestUser('d')
    const food = await createTestFood()
    const a = await createFoodLogEntry({ userId: user.id, foodId: food.id, amount: 100, unit: 'g', logDate: '2026-08-19', mealSlot: 'Breakfast' })
    await createFoodLogEntry({ userId: user.id, foodId: food.id, amount: 50, unit: 'g', logDate: '2026-08-19', mealSlot: 'Breakfast' })

    expect(await deleteFoodLogEntry(a.id, user.id)).toBe(true)
    const after = await getDailyLog(user.id, '2026-08-19')
    expect(after.entries).toHaveLength(1)
    expect(after.total.calories).toBe(100)
    const { rows } = await pool.query(`SELECT date_deleted FROM food_log_entries WHERE id = $1`, [a.id])
    expect(rows[0].date_deleted).not.toBeNull()

    const restored = await restoreFoodLogEntry(a.id, user.id)
    expect(restored?.calories).toBe(200)
    expect((await getDailyLog(user.id, '2026-08-19')).total.calories).toBe(300)
  })

  it("never deletes or restores another user's entry", async () => {
    const owner = await createTestUser('e')
    const other = await createTestUser('f')
    const food = await createTestFood()
    const e = await createFoodLogEntry({ userId: owner.id, foodId: food.id, amount: 100, unit: 'g', logDate: '2026-08-19', mealSlot: 'Breakfast' })

    expect(await deleteFoodLogEntry(e.id, other.id)).toBe(false)
    expect((await getDailyLog(owner.id, '2026-08-19')).entries).toHaveLength(1)

    await deleteFoodLogEntry(e.id, owner.id)
    expect(await restoreFoodLogEntry(e.id, other.id)).toBeNull()
    expect((await getDailyLog(owner.id, '2026-08-19')).entries).toHaveLength(0)
  })

  it('deleting twice, or restoring a live entry, finds nothing to do', async () => {
    const user = await createTestUser('g')
    const food = await createTestFood()
    const e = await createFoodLogEntry({ userId: user.id, foodId: food.id, amount: 100, unit: 'g', logDate: '2026-08-19', mealSlot: 'Breakfast' })
    expect(await restoreFoodLogEntry(e.id, user.id)).toBeNull()
    expect(await deleteFoodLogEntry(e.id, user.id)).toBe(true)
    expect(await deleteFoodLogEntry(e.id, user.id)).toBe(false)
  })

  it('leaves pantry stock unchanged on delete and on restore (ADR-0025)', async () => {
    const user = await createTestUser('h')
    const food = await createTestFood()
    const item = await createPantryItem({
      userId: user.id,
      foodId: food.id,
      originalSizeAmount: 500,
      originalSizeUnit: 'g',
      currentSizeAmount: 400,
      currentSizeUnit: 'g',
    })
    const stock = async () =>
      (await pool.query(`SELECT current_size_amount, current_size_unit, date_deleted FROM pantry_items WHERE id = $1`, [item.id])).rows[0]
    const before = await stock()

    const e = await createFoodLogEntry({ userId: user.id, foodId: food.id, amount: 100, unit: 'g', logDate: '2026-08-19', mealSlot: 'Breakfast' })
    expect(await stock()).toEqual(before)
    await deleteFoodLogEntry(e.id, user.id)
    expect(await stock()).toEqual(before)
    await restoreFoodLogEntry(e.id, user.id)
    expect(await stock()).toEqual(before)
  })
  describe('remove at zero (#555)', () => {
    it('logging the rest of a Pantry Item soft-deletes it, keeps the entry linked, and reports it', async () => {
      const user = await createTestUser('z1')
      const food = await createTestFood()
      const item = await createPantryItem({ userId: user.id, foodId: food.id, originalSizeAmount: 100, currentSizeAmount: 40, currentSizeUnit: 'g' })

      const entry = await createFoodLogEntry({ userId: user.id, foodId: food.id, amount: 50, unit: 'g', logDate: '2026-12-03', pantryItemId: item.id, mealSlot: 'Breakfast' })

      expect(entry.clearedPantryItems).toEqual([{ id: item.id, name: 'ITestLog Chicken', logEntryId: entry.id }])
      const row = (await pool.query(`SELECT current_size_amount, date_deleted FROM pantry_items WHERE id = $1`, [item.id])).rows[0]
      expect(row.date_deleted).not.toBeNull()
      expect(Number(row.current_size_amount)).toBe(0)
      const logged = (await pool.query(`SELECT pantry_item_id FROM food_log_entries WHERE id = $1`, [entry.id])).rows[0]
      expect(logged.pantry_item_id).toBe(item.id)
    })

    it('a partial take keeps the Pantry Item', async () => {
      const user = await createTestUser('z2')
      const food = await createTestFood()
      const item = await createPantryItem({ userId: user.id, foodId: food.id, originalSizeAmount: 100, currentSizeAmount: 40, currentSizeUnit: 'g' })

      const entry = await createFoodLogEntry({ userId: user.id, foodId: food.id, amount: 10, unit: 'g', logDate: '2026-12-03', pantryItemId: item.id, mealSlot: 'Breakfast' })

      expect(entry.clearedPantryItems).toEqual([])
      const row = (await pool.query(`SELECT current_size_amount, date_deleted FROM pantry_items WHERE id = $1`, [item.id])).rows[0]
      expect(row.date_deleted).toBeNull()
      expect(Number(row.current_size_amount)).toBe(30)
    })

    it('a log with no pantry item clears nothing', async () => {
      const user = await createTestUser('z3')
      const food = await createTestFood()
      const entry = await createFoodLogEntry({ userId: user.id, foodId: food.id, amount: 10, unit: 'g', logDate: '2026-12-03', mealSlot: 'Breakfast' })
      expect(entry.clearedPantryItems).toEqual([])
    })
  })
})

afterAll(() => pool.end())
