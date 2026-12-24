import { describe, it, expect, vi, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { createFoodLogEntry, deleteFoodLogEntry, getLoggedDates } from './foodLog'
import { createFood } from './foods'
import { signUp } from './users'
import { getSessionUser } from '@/lib/auth'
import { GET } from '../../app/api/log/days/route'

vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn() }))

const connectionString = process.env.DATABASE_URL || `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`
const pool = new Pool({ connectionString })

async function cleanup() {
  await pool.query(`DELETE FROM food_log_entries WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestlogdays%')`)
  await pool.query(`DELETE FROM foods WHERE name LIKE 'ITestLogDays%'`)
  await pool.query(`DELETE FROM users WHERE username LIKE 'itestlogdays%'`)
}

async function createTestUser(suffix: string) {
  const user = await signUp({
    username: `itestlogdays${suffix}`,
    email: `itestlogdays${suffix}@test.com`,
    password: 'password123',
    cuisinePreferences: [],
    dietaryRestrictions: [],
  })
  return { ...user, id: Number(user.id) }
}

const createTestFood = () =>
  createFood({
    name: 'ITestLogDays Rice', calories: 130, protein: 3, carbs: 28, fat: 0, fiber: 1,
    servingSize: 100, servingUnit: 'g', measurements: [{ unit: 'g' }],
  })

describe('logged days (integration)', () => {
  afterEach(cleanup)
  afterAll(() => pool.end())

  it('lists each day with a live entry once, inside the range, for that user only', async () => {
    const me = await createTestUser('a')
    const other = await createTestUser('b')
    const food = await createTestFood()
    const log = (userId: number, logDate: string) => createFoodLogEntry({ userId, foodId: food.id, amount: 100, unit: 'g', logDate, mealSlot: 'Breakfast' })
    await log(me.id, '2026-12-01')
    await log(me.id, '2026-12-01') // two entries, one date
    await log(me.id, '2026-12-15')
    await log(me.id, '2026-11-30') // before the range
    await log(me.id, '2027-01-01') // after the range
    await log(other.id, '2026-12-20') // someone else's day

    expect(await getLoggedDates(me.id, '2026-12-01', '2026-12-31')).toEqual(['2026-12-01', '2026-12-15'])
  })

  it('ignores soft-deleted entries', async () => {
    const me = await createTestUser('c')
    const food = await createTestFood()
    const entry = await createFoodLogEntry({ userId: me.id, foodId: food.id, amount: 100, unit: 'g', logDate: '2026-12-05', mealSlot: 'Breakfast' })
    await deleteFoodLogEntry(entry.id, me.id)

    expect(await getLoggedDates(me.id, '2026-12-01', '2026-12-31')).toEqual([])
  })

  it("GET /api/log/days answers with the signed-in user's dates", async () => {
    const me = await createTestUser('d')
    const food = await createTestFood()
    await createFoodLogEntry({ userId: me.id, foodId: food.id, amount: 100, unit: 'g', logDate: '2026-12-09', mealSlot: 'Breakfast' })
    vi.mocked(getSessionUser).mockResolvedValue({ userId: me.id, username: 'itestlogdaysd', avatarUrl: null, needsOnboarding: false, passwordResetRequired: false })

    const res = await GET(new Request('http://localhost/api/log/days?from=2026-12-01&to=2026-12-31'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ dates: ['2026-12-09'] })
  })
})
