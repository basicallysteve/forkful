import { describe, it, expect, vi, beforeEach, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'

// Never send real email: the senders are mocked, and hasAccess is stubbed open.
const sendPantryReminderEmail = vi.fn()
const sendRecipeSuggestionEmail = vi.fn()
vi.mock('@/lib/email', () => ({
  sendPantryReminderEmail: (...a: unknown[]) => sendPantryReminderEmail(...a),
  sendRecipeSuggestionEmail: (...a: unknown[]) => sendRecipeSuggestionEmail(...a),
}))
vi.mock('@/lib/access', () => ({ hasAccess: vi.fn(async () => true) }))

import { processRecipeSuggestions } from './emailJobs'
import { createFood } from './foods'
import { createPantryItem } from './pantry'
import { signUp } from './users'

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`,
})

const email = 'itestcronhier@test.com'

async function cleanup() {
  await pool.query(`DELETE FROM pantry_items WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestcronhier%')`)
  await pool.query(`DELETE FROM ingredients WHERE recipe_id IN (SELECT id FROM recipes WHERE name LIKE 'ITestCronHier%')`)
  await pool.query(`DELETE FROM recipes WHERE name LIKE 'ITestCronHier%'`)
  await pool.query(`UPDATE foods SET parent_food_id = NULL WHERE name LIKE 'ITestCronHier%'`)
  await pool.query(`DELETE FROM foods WHERE name LIKE 'ITestCronHier%'`)
  await pool.query(`DELETE FROM users WHERE username LIKE 'itestcronhier%'`)
}

const base = { servingSize: 1, servingUnit: 'g', measurements: [{ unit: 'g' }] }
const parent = (name: string) => createFood({ name, isParent: true, calories: null, protein: null, carbs: null, fat: null, fiber: null, ...base })
const child = (name: string, parentFoodId: number) => createFood({ name, parentFoodId, calories: 10, protein: 1, carbs: 1, fat: 0, fiber: 0, ...base })
const plain = (name: string) => createFood({ name, calories: 10, protein: 1, carbs: 1, fat: 0, fiber: 0, ...base })

async function publishedRecipeUsing(name: string, shortId: string, foodId: number) {
  const { rows } = await pool.query(
    `INSERT INTO recipes (name, short_id, slug, is_public, date_published) VALUES ($1, $2, $3, 1, now()) RETURNING id`,
    [name, shortId, shortId],
  )
  await pool.query(`INSERT INTO ingredients (recipe_id, food_id, quantity, serving_unit) VALUES ($1, $2, 1, 'g')`, [rows[0].id, foodId])
}

// The first recipe is published earlier, so the second is listed first unless the first has stock credit.
async function suggestedNames(firstFoodId: number, secondFoodId: number) {
  await publishedRecipeUsing('ITestCronHier First', 'ithr0001', firstFoodId)
  await new Promise(r => setTimeout(r, 20))
  await publishedRecipeUsing('ITestCronHier Second', 'ithr0002', secondFoodId)
  await processRecipeSuggestions('weekly')
  const calls = sendRecipeSuggestionEmail.mock.calls.filter(([a]) => a.to === email)
  expect(calls).toHaveLength(1)
  return calls[0][0].recipes.map((r: { name: string }) => r.name) as string[]
}

async function setUp() {
  const user = await signUp({ username: 'itestcronhier', email, password: 'password123', cuisinePreferences: [], dietaryRestrictions: [] })
  await pool.query(`UPDATE users SET recipe_suggestion_frequency = 'weekly' WHERE id = $1`, [user.id])
  return Number(user.id)
}

describe('recipe suggestion emails use Hierarchy Match (integration, #508)', () => {
  beforeEach(() => {
    sendPantryReminderEmail.mockReset()
    sendRecipeSuggestionEmail.mockReset()
  })
  afterEach(cleanup)
  afterAll(() => pool.end())

  it('Chicken Thigh in the pantry gives +1 to a recipe using the Parent Food Chicken', async () => {
    const userId = await setUp()
    const chicken = await parent('ITestCronHier Chicken')
    const thigh = await child('ITestCronHier Chicken Thigh', chicken.id)
    const beef = await plain('ITestCronHier Beef')
    await createPantryItem({ userId, foodId: thigh.id, originalSizeAmount: 100, currentSizeAmount: 100, currentSizeUnit: 'g' })

    const names = await suggestedNames(chicken.id, beef.id)

    expect(names.indexOf('ITestCronHier First')).toBeGreaterThanOrEqual(0)
    expect(names.indexOf('ITestCronHier First')).toBeLessThan(names.indexOf('ITestCronHier Second'))
  })

  it('Chicken Breast gives +0 to a recipe using Chicken Thigh (siblings never match)', async () => {
    const userId = await setUp()
    const chicken = await parent('ITestCronHier Chicken')
    const thigh = await child('ITestCronHier Chicken Thigh', chicken.id)
    const breast = await child('ITestCronHier Chicken Breast', chicken.id)
    const beef = await plain('ITestCronHier Beef')
    await createPantryItem({ userId, foodId: breast.id, originalSizeAmount: 100, currentSizeAmount: 100, currentSizeUnit: 'g' })

    const names = await suggestedNames(thigh.id, beef.id)

    expect(names.indexOf('ITestCronHier Second')).toBeLessThan(names.indexOf('ITestCronHier First'))
  })
})
