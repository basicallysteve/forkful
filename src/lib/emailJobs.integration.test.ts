import { describe, it, expect, vi, beforeEach, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'

const sendPantryReminderEmail = vi.fn()
vi.mock('@/lib/email', () => ({
  sendPantryReminderEmail: (...a: unknown[]) => sendPantryReminderEmail(...a),
  sendRecipeSuggestionEmail: vi.fn(),
}))
vi.mock('@/lib/access', () => ({ hasAccess: vi.fn(async () => true) }))

import { processPantryReminders } from './emailJobs'
import { createFood } from './foods'
import { createPantryItem } from './pantry'
import { signUp } from './users'

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`,
})

const email = 'itestcronfood@test.com'

async function cleanup() {
  await pool.query(`DELETE FROM pantry_items WHERE food_id IN (SELECT id FROM foods WHERE name LIKE 'ITestCron%')`)
  await pool.query(`DELETE FROM foods WHERE name LIKE 'ITestCron%'`)
  await pool.query(`DELETE FROM users WHERE username LIKE 'itestcronfood%'`)
}

async function setUp(foodName: string) {
  const user = await signUp({
    username: 'itestcronfood',
    email,
    password: 'password123',
    cuisinePreferences: [],
    dietaryRestrictions: [],
  })
  const food = await createFood({
    name: foodName, calories: 10, protein: 1, carbs: 1, fat: 0, fiber: 0,
    servingSize: 1, servingUnit: 'g', measurements: [{ unit: 'g' }],
  })
  await createPantryItem({
    userId: Number(user.id),
    foodId: food.id,
    originalSizeAmount: 1,
    currentSizeAmount: 1,
    expirationDate: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000),
  })
  await pool.query(`UPDATE users SET pantry_expiration_frequency = 'weekly' WHERE id = $1`, [user.id])
  return food
}

function mailedToTestUser() {
  return sendPantryReminderEmail.mock.calls.filter(([arg]) => arg.to === email)
}

describe('processPantryReminders and soft-deleted foods (integration)', () => {
  beforeEach(() => sendPantryReminderEmail.mockReset())
  afterEach(cleanup)
  afterAll(() => pool.end())

  it('emails about an expiring item whose food is live', async () => {
    await setUp('ITestCron Milk')
    await processPantryReminders('weekly')
    const calls = mailedToTestUser()
    expect(calls).toHaveLength(1)
    expect(calls[0][0].items.map((i: { name: string }) => i.name)).toEqual(['ITestCron Milk'])
  })

  it('skips an expiring item whose food is soft-deleted', async () => {
    const food = await setUp('ITestCron Eggs')
    await pool.query(`UPDATE foods SET date_deleted = now() WHERE id = $1`, [food.id])
    await processPantryReminders('weekly')
    expect(mailedToTestUser()).toHaveLength(0)
  })
})
