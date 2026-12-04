import { describe, it, expect, vi, beforeEach, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { GET } from '../../app/api/log/search/route'
import { getSessionUser } from '@/lib/auth'
import { signUp } from './users'
import { createFood } from './foods'
import { createProduct } from './products'
import { createPantryItem, updatePantryItem } from './pantry'
import { createFoodLogEntry, searchLoggables, SUGGESTION_WINDOW_DAYS, MAX_SUGGESTIONS } from './foodLog'

vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn() }))

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`,
})

async function makeUser(suffix: string) {
  const user = await signUp({
    username: `itestlogsugg${suffix}`,
    email: `itestlogsugg${suffix}@test.com`,
    password: 'password123',
    cuisinePreferences: [],
    dietaryRestrictions: [],
  })
  return Number(user.id)
}

function makeFood(name: string) {
  return createFood({
    name, calories: 100, protein: 5, carbs: 10, fat: 2, fiber: 0,
    servingSize: 1, servingUnit: 'cup', measurements: [{ unit: 'cup' }, { unit: 'g' }],
  })
}

function makeProduct(name: string) {
  return createProduct({
    name, calories: 100, protein: 5, carbs: 10, fat: 2, fiber: 0,
    servingSize: 1, servingUnit: 'cup', measurements: [{ unit: 'cup' }],
  })
}

function daysAgo(n: number): string {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() - n)
  return d.toISOString().slice(0, 10)
}

type Src = { foodId?: number; productId?: number }
async function log(userId: number, src: Src, opts: { slot?: string | null; daysAgo?: number; amount?: number; unit?: string; minutesAgo?: number } = {}) {
  const entry = await createFoodLogEntry({
    userId, ...src,
    amount: opts.amount ?? 1, unit: opts.unit ?? 'cup',
    logDate: daysAgo(opts.daysAgo ?? 1),
    mealSlot: opts.slot === undefined ? 'Breakfast' : opts.slot,
  })
  // Pin date_added so the "most recent" tie-break does not depend on insert timing.
  await pool.query(`UPDATE food_log_entries SET date_added = now() - ($1 || ' minutes')::interval WHERE id = $2`, [String(opts.minutesAgo ?? 0), entry.id])
  return entry
}

describe('searchLoggables suggestions (integration)', () => {
  beforeEach(() => {
    vi.mocked(getSessionUser).mockReset()
  })

  afterEach(async () => {
    await pool.query(`DELETE FROM food_log_entries WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestlogsugg%')`)
    await pool.query(`DELETE FROM pantry_items WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestlogsugg%')`)
    await pool.query(`DELETE FROM users WHERE username LIKE 'itestlogsugg%'`)
    await pool.query(`DELETE FROM products WHERE name LIKE 'ITestLogSugg%'`)
    await pool.query(`DELETE FROM foods WHERE name LIKE 'ITestLogSugg%'`)
  })

  afterAll(async () => {
    await pool.end()
  })

  it('exposes the window and the cap as named constants', () => {
    expect(SUGGESTION_WINDOW_DAYS).toBe(30)
    expect(MAX_SUGGESTIONS).toBe(8)
  })

  it('ranks by times logged for the slot, then by most recent', async () => {
    const userId = await makeUser('a')
    const once = await makeFood('ITestLogSugg Once')
    const twice = await makeFood('ITestLogSugg Twice')
    const tieOld = await makeFood('ITestLogSugg TieOld')
    const tieNew = await makeFood('ITestLogSugg TieNew')
    await log(userId, { foodId: once.id }, { minutesAgo: 1 })
    await log(userId, { foodId: twice.id }, { minutesAgo: 500 })
    await log(userId, { foodId: twice.id }, { minutesAgo: 600 })
    await log(userId, { foodId: tieOld.id }, { minutesAgo: 400 })
    await log(userId, { foodId: tieOld.id }, { minutesAgo: 700 })
    await log(userId, { foodId: tieNew.id }, { minutesAgo: 10 })
    await log(userId, { foodId: tieNew.id }, { minutesAgo: 20 })

    const { suggested } = await searchLoggables(userId, '', 'Breakfast')

    expect(suggested.map((s) => s.name)).toEqual([
      'ITestLogSugg TieNew', 'ITestLogSugg TieOld', 'ITestLogSugg Twice', 'ITestLogSugg Once',
    ])
  })

  it('covers Products and returns the last amount and unit used for the item', async () => {
    const userId = await makeUser('b')
    const food = await makeFood('ITestLogSugg Oats')
    const product = await makeProduct('ITestLogSugg Bar')
    await log(userId, { foodId: food.id }, { amount: 1, unit: 'cup', minutesAgo: 900 })
    await log(userId, { foodId: food.id }, { amount: 40, unit: 'g', minutesAgo: 5 })
    await log(userId, { productId: product.id }, { amount: 2, unit: 'cup', minutesAgo: 1 })

    const { suggested } = await searchLoggables(userId, '', 'Breakfast')

    const oats = suggested.find((s) => s.name === 'ITestLogSugg Oats')!
    expect(oats).toMatchObject({ lastAmount: 40, lastUnit: 'g' })
    expect(oats.food?.id).toBe(food.id)
    expect(oats.product).toBeNull()
    const bar = suggested.find((s) => s.name === 'ITestLogSugg Bar')!
    expect(bar.product?.id).toBe(product.id)
    expect(bar.food).toBeNull()
    expect(bar).toMatchObject({ lastAmount: 2, lastUnit: 'cup' })
  })

  it('only counts entries for the requested slot, and returns none without a slot', async () => {
    const userId = await makeUser('c')
    const lunch = await makeFood('ITestLogSugg Lunchy')
    const noSlot = await makeFood('ITestLogSugg Slotless')
    await log(userId, { foodId: lunch.id }, { slot: 'Lunch' })
    await log(userId, { foodId: noSlot.id }, { slot: null })

    expect((await searchLoggables(userId, '', 'Breakfast')).suggested).toEqual([])
    expect((await searchLoggables(userId, '', 'Lunch')).suggested.map((s) => s.name)).toEqual(['ITestLogSugg Lunchy'])
    expect((await searchLoggables(userId, '')).suggested).toEqual([])
  })

  it('looks back 30 days only', async () => {
    const userId = await makeUser('d')
    const inside = await makeFood('ITestLogSugg Inside')
    const outside = await makeFood('ITestLogSugg Outside')
    await log(userId, { foodId: inside.id }, { daysAgo: SUGGESTION_WINDOW_DAYS })
    await log(userId, { foodId: outside.id }, { daysAgo: SUGGESTION_WINDOW_DAYS + 1 })

    const { suggested } = await searchLoggables(userId, '', 'Breakfast')

    expect(suggested.map((s) => s.name)).toEqual(['ITestLogSugg Inside'])
  })

  it('is per user', async () => {
    const userId = await makeUser('e')
    const otherId = await makeUser('f')
    const food = await makeFood('ITestLogSugg Private')
    await log(otherId, { foodId: food.id })

    expect((await searchLoggables(userId, '', 'Breakfast')).suggested).toEqual([])
  })

  it('leaves out soft-deleted entries, soft-deleted items and Parent Foods', async () => {
    const userId = await makeUser('g')
    const deletedEntry = await makeFood('ITestLogSugg DelEntry')
    const deletedFood = await makeFood('ITestLogSugg DelFood')
    const deletedProduct = await makeProduct('ITestLogSugg DelProduct')
    const parent = await makeFood('ITestLogSugg Parent')
    const kept = await makeFood('ITestLogSugg Kept')
    const entry = await log(userId, { foodId: deletedEntry.id })
    await log(userId, { foodId: deletedFood.id })
    await log(userId, { productId: deletedProduct.id })
    await log(userId, { foodId: parent.id })
    await log(userId, { foodId: kept.id })
    await pool.query(`UPDATE food_log_entries SET date_deleted = now() WHERE id = $1`, [entry.id])
    await pool.query(`UPDATE foods SET date_deleted = now() WHERE id = $1`, [deletedFood.id])
    await pool.query(`UPDATE products SET date_deleted = now() WHERE id = $1`, [deletedProduct.id])
    await pool.query(`UPDATE foods SET is_parent = true, calories = NULL, protein = NULL, carbs = NULL, fat = NULL, fiber = NULL WHERE id = $1`, [parent.id])

    const { suggested } = await searchLoggables(userId, '', 'Breakfast')

    expect(suggested.map((s) => s.name)).toEqual(['ITestLogSugg Kept'])
  })

  it('caps the list at 8, keeping the most logged', async () => {
    const userId = await makeUser('h')
    for (let i = 1; i <= 10; i++) {
      const food = await makeFood(`ITestLogSugg Cap ${String(i).padStart(2, '0')}`)
      // Item i is logged i times, so items 01 and 02 fall off.
      for (let n = 0; n < i; n++) await log(userId, { foodId: food.id }, { minutesAgo: i * 10 + n })
    }

    const { suggested } = await searchLoggables(userId, '', 'Breakfast')

    expect(suggested).toHaveLength(MAX_SUGGESTIONS)
    expect(suggested[0].name).toBe('ITestLogSugg Cap 10')
    expect(suggested.map((s) => s.name)).not.toContain('ITestLogSugg Cap 01')
  })

  it('filters the suggestions by the query before the cap', async () => {
    const userId = await makeUser('i')
    const oat = await makeFood('ITestLogSugg Oat')
    const egg = await makeFood('ITestLogSugg Egg')
    await log(userId, { foodId: oat.id })
    await log(userId, { foodId: egg.id })

    const { suggested } = await searchLoggables(userId, 'oat', 'Breakfast')

    expect(suggested.map((s) => s.name)).toEqual(['ITestLogSugg Oat'])
  })

  it('does not repeat a suggested Food in the Foods group', async () => {
    const userId = await makeUser('j')
    const oat = await makeFood('ITestLogSugg Dup Oat')
    await makeFood('ITestLogSugg Dup Other Oat')
    await log(userId, { foodId: oat.id })

    const { suggested, foods } = await searchLoggables(userId, 'ITestLogSugg Dup', 'Breakfast')

    expect(suggested.map((s) => s.name)).toEqual(['ITestLogSugg Dup Oat'])
    expect(foods.map((f) => f.name)).toEqual(['ITestLogSugg Dup Other Oat'])
  })

  it('passes ?slot= through GET /api/log/search', async () => {
    const userId = await makeUser('k')
    vi.mocked(getSessionUser).mockResolvedValue({ userId } as never)
    const food = await makeFood('ITestLogSugg Route')
    await log(userId, { foodId: food.id }, { slot: 'Dinner' })

    const res = await GET(new Request('http://localhost/api/log/search?q=&slot=Dinner'))
    const body = await res.json()

    expect(body.suggested.map((s: { name: string }) => s.name)).toEqual(['ITestLogSugg Route'])
  })

  it('returns the day of the last entry', async () => {
    const userId = await makeUser('l')
    const food = await makeFood('ITestLogSugg LastDay')
    await log(userId, { foodId: food.id }, { daysAgo: 5, minutesAgo: 900 })
    await log(userId, { foodId: food.id }, { daysAgo: 2, minutesAgo: 10 })

    const { suggested } = await searchLoggables(userId, '', 'Breakfast')

    expect(suggested[0].lastLogDate).toBe(daysAgo(2))
  })

  it('counts the window from the local today the client sends, not the server UTC date', async () => {
    const userId = await makeUser('m')
    const edge = await makeFood('ITestLogSugg Edge')
    // The user is a day ahead of UTC: their today is UTC tomorrow, so an entry 30 UTC-days ago is 31 days old.
    await log(userId, { foodId: edge.id }, { daysAgo: SUGGESTION_WINDOW_DAYS })

    expect((await searchLoggables(userId, '', 'Breakfast', daysAgo(-1))).suggested).toEqual([])
    expect((await searchLoggables(userId, '', 'Breakfast', daysAgo(0))).suggested.map((s) => s.name)).toEqual(['ITestLogSugg Edge'])
  })

  it('passes ?today= through GET /api/log/search', async () => {
    const userId = await makeUser('n')
    vi.mocked(getSessionUser).mockResolvedValue({ userId } as never)
    const food = await makeFood('ITestLogSugg RouteToday')
    await log(userId, { foodId: food.id }, { daysAgo: SUGGESTION_WINDOW_DAYS })

    const res = await GET(new Request(`http://localhost/api/log/search?q=&slot=Breakfast&today=${daysAgo(-1)}`))
    expect((await res.json()).suggested).toEqual([])
  })

  describe('stocked suggestions', () => {
    function stock(userId: number, ids: Src, amount = 3) {
      return createPantryItem({
        userId, ...ids,
        originalSizeAmount: 5, originalSizeUnit: 'cup',
        currentSizeAmount: amount, currentSizeUnit: 'cup',
      })
    }

    it('attaches the soonest-expiring stocked item and drops it from the pantry group', async () => {
      const userId = await makeUser('o')
      const food = await makeFood('ITestLogSugg Stocked')
      await log(userId, { foodId: food.id })
      const later = await stock(userId, { foodId: food.id }, 4)
      const sooner = await stock(userId, { foodId: food.id }, 3)
      await updatePantryItem({ id: later.id, userId, data: { expirationDate: new Date('2031-01-01') } })
      await updatePantryItem({ id: sooner.id, userId, data: { expirationDate: new Date('2030-01-01') } })

      const { suggested, pantry } = await searchLoggables(userId, '', 'Breakfast')

      expect(suggested[0].pantry).toMatchObject({ pantryItemId: sooner.id, amountLeft: 3, unit: 'cup' })
      expect(suggested[0].pantry?.food?.id).toBe(food.id)
      expect(pantry).toEqual([])
    })

    it('does not attach an item that is used up, and keeps other pantry rows', async () => {
      const userId = await makeUser('p')
      const empty = await makeFood('ITestLogSugg Empty')
      const other = await makeFood('ITestLogSugg Other')
      await log(userId, { foodId: empty.id })
      await stock(userId, { foodId: empty.id }, 0)
      await stock(userId, { foodId: other.id })

      const { suggested, pantry } = await searchLoggables(userId, '', 'Breakfast')

      expect(suggested[0].pantry).toBeNull()
      expect(pantry.map((r) => r.name)).toEqual(['ITestLogSugg Other'])
    })

    it('matches a Product suggestion to its own pantry item only', async () => {
      const userId = await makeUser('q')
      const product = await makeProduct('ITestLogSugg StockedBar')
      await log(userId, { productId: product.id })
      const item = await stock(userId, { productId: product.id }, 2)

      const { suggested, pantry } = await searchLoggables(userId, '', 'Breakfast')

      expect(suggested[0].pantry).toMatchObject({ pantryItemId: item.id, amountLeft: 2 })
      expect(suggested[0].pantry?.product?.id).toBe(product.id)
      expect(pantry).toEqual([])
    })

    describe('pantryTotal: the stock across all stocked batches', () => {
      it('totals two batches in the soonest batch unit and still picks the soonest', async () => {
        const userId = await makeUser('t1')
        const food = await makeFood('ITestLogSugg TotalTwo')
        await log(userId, { foodId: food.id })
        const later = await stock(userId, { foodId: food.id }, 3)
        const sooner = await stock(userId, { foodId: food.id }, 1)
        await updatePantryItem({ id: later.id, userId, data: { expirationDate: new Date('2031-01-01') } })
        await updatePantryItem({ id: sooner.id, userId, data: { expirationDate: new Date('2030-01-01') } })

        const { suggested } = await searchLoggables(userId, '', 'Breakfast')

        expect(suggested[0].pantryTotal).toBe(4)
        expect(suggested[0].pantry).toMatchObject({ pantryItemId: sooner.id, amountLeft: 1, unit: 'cup' })
      })

      it('converts a batch stocked in another unit into the soonest batch unit', async () => {
        const userId = await makeUser('t2')
        const food = await makeFood('ITestLogSugg TotalMixed')
        await log(userId, { foodId: food.id })
        const sooner = await stock(userId, { foodId: food.id }, 1)
        await updatePantryItem({ id: sooner.id, userId, data: { expirationDate: new Date('2030-01-01') } })
        await createPantryItem({
          userId, foodId: food.id,
          originalSizeAmount: 480, originalSizeUnit: 'ml', currentSizeAmount: 480, currentSizeUnit: 'ml',
        })

        const { suggested } = await searchLoggables(userId, '', 'Breakfast')

        // 480 ml is about 2.03 cups.
        expect(suggested[0].pantryTotal).toBeGreaterThan(3)
        expect(suggested[0].pantryTotal).toBeLessThan(3.1)
      })

      it('leaves out a batch that cannot convert and totals the rest', async () => {
        const userId = await makeUser('t3')
        const food = await makeFood('ITestLogSugg TotalNoConv')
        await log(userId, { foodId: food.id })
        const sooner = await stock(userId, { foodId: food.id }, 2)
        await updatePantryItem({ id: sooner.id, userId, data: { expirationDate: new Date('2030-01-01') } })
        await createPantryItem({
          userId, foodId: food.id,
          originalSizeAmount: 500, originalSizeUnit: 'g', currentSizeAmount: 500, currentSizeUnit: 'g',
        })

        const { suggested } = await searchLoggables(userId, '', 'Breakfast')

        expect(suggested[0].pantryTotal).toBe(2)
      })

      it('equals the one batch when there is only one, and is null with no stock', async () => {
        const userId = await makeUser('t4')
        const food = await makeFood('ITestLogSugg TotalOne')
        const bare = await makeFood('ITestLogSugg TotalNone')
        await log(userId, { foodId: food.id })
        await log(userId, { foodId: bare.id })
        await stock(userId, { foodId: food.id }, 3)

        const { suggested } = await searchLoggables(userId, '', 'Breakfast')

        expect(suggested.find((s) => s.name === 'ITestLogSugg TotalOne')?.pantryTotal).toBe(3)
        expect(suggested.find((s) => s.name === 'ITestLogSugg TotalNone')?.pantryTotal).toBeNull()
      })
    })
  })
})
