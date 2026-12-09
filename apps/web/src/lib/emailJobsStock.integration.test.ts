import { describe, it, expect, vi, beforeEach, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'

// Never send real email: both senders are mocked, and hasAccess is stubbed open.
const sendPantryReminderEmail = vi.fn()
const sendRecipeSuggestionEmail = vi.fn()
vi.mock('@/lib/email', () => ({
  sendPantryReminderEmail: (...a: unknown[]) => sendPantryReminderEmail(...a),
  sendRecipeSuggestionEmail: (...a: unknown[]) => sendRecipeSuggestionEmail(...a),
}))
vi.mock('@/lib/access', () => ({ hasAccess: vi.fn(async () => true) }))

import { processPantryReminders, processRecipeSuggestions } from './emailJobs'
import { createFood } from './foods'
import { createProduct } from './products'
import { createPantryItem } from './pantry'
import { signUp } from './users'

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`,
})

const email = 'itestcronstock@test.com'
const inTwoDays = () => new Date(Date.now() + 2 * 24 * 60 * 60 * 1000)

async function cleanup() {
  await pool.query(`DELETE FROM pantry_items WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestcronstock%')`)
  await pool.query(`DELETE FROM ingredients WHERE recipe_id IN (SELECT id FROM recipes WHERE name LIKE 'ITestCronStock%')`)
  await pool.query(`DELETE FROM recipes WHERE name LIKE 'ITestCronStock%'`)
  await pool.query(`DELETE FROM products WHERE name LIKE 'ITestCronStock%'`)
  await pool.query(`DELETE FROM foods WHERE name LIKE 'ITestCronStock%'`)
  await pool.query(`DELETE FROM users WHERE username LIKE 'itestcronstock%'`)
}

async function setUpUser(frequencyColumn: 'pantry_expiration_frequency' | 'recipe_suggestion_frequency', value: string) {
  const user = await signUp({
    username: 'itestcronstock',
    email,
    password: 'password123',
    cuisinePreferences: [],
    dietaryRestrictions: [],
  })
  await pool.query(`UPDATE users SET ${frequencyColumn} = $1 WHERE id = $2`, [value, user.id])
  return Number(user.id)
}

function food(name: string) {
  return createFood({ name, calories: 10, protein: 1, carbs: 1, fat: 0, fiber: 0, servingSize: 1, servingUnit: 'g', measurements: [{ unit: 'g' }] })
}

function product(name: string, parentFoodId?: number) {
  return createProduct({ name, parentFoodId, calories: 10, protein: 1, carbs: 1, fat: 0, fiber: 0, servingSize: 1, servingUnit: 'g', measurements: [{ unit: 'g' }] })
}

async function publishedRecipeUsing(name: string, shortId: string, foodId: number) {
  const { rows } = await pool.query(
    `INSERT INTO recipes (name, short_id, slug, is_public, date_published) VALUES ($1, $2, $3, 1, now()) RETURNING id`,
    [name, shortId, shortId],
  )
  await pool.query(`INSERT INTO ingredients (recipe_id, food_id, quantity, serving_unit) VALUES ($1, $2, 1, 'g')`, [rows[0].id, foodId])
}

const mailedPantry = () => sendPantryReminderEmail.mock.calls.filter(([a]) => a.to === email)
const mailedSuggestions = () => sendRecipeSuggestionEmail.mock.calls.filter(([a]) => a.to === email)

describe('cron emails read shared Pantry stock (integration, #495 slice 7b)', () => {
  beforeEach(() => {
    sendPantryReminderEmail.mockReset()
    sendRecipeSuggestionEmail.mockReset()
  })
  afterEach(cleanup)
  afterAll(() => pool.end())

  it('recipe suggestion: a Product stocked under Food X counts toward a recipe using X', async () => {
    const userId = await setUpUser('recipe_suggestion_frequency', 'weekly')
    const stocked = await food('ITestCronStock Stocked')
    const other = await food('ITestCronStock Other')
    const brand = await product('ITestCronStock Brand', stocked.id)
    await createPantryItem({ userId, productId: brand.id, originalSizeAmount: 100, currentSizeAmount: 100, currentSizeUnit: 'g' })
    // The unstocked recipe is published later, so on a tie it would come first.
    await publishedRecipeUsing('ITestCronStock Makeable', 'itcs0001', stocked.id)
    await new Promise(r => setTimeout(r, 20))
    await publishedRecipeUsing('ITestCronStock Unmakeable', 'itcs0002', other.id)

    await processRecipeSuggestions('weekly')

    const calls = mailedSuggestions()
    expect(calls).toHaveLength(1)
    const names = calls[0][0].recipes.map((r: { name: string }) => r.name)
    expect(names.indexOf('ITestCronStock Makeable')).toBeGreaterThanOrEqual(0)
    expect(names.indexOf('ITestCronStock Makeable')).toBeLessThan(names.indexOf('ITestCronStock Unmakeable'))
  })

  it('expiring reminder: lists a Product and a Prepared Meal by name when they are the only expiring items', async () => {
    const userId = await setUpUser('pantry_expiration_frequency', 'weekly')
    const brand = await product('ITestCronStock Yoghurt')
    await createPantryItem({ userId, productId: brand.id, originalSizeAmount: 1, currentSizeAmount: 1, expirationDate: inTwoDays() })
    await pool.query(
      `INSERT INTO pantry_items (user_id, source_type, recipe_name_snapshot, original_size_amount, current_size_amount, expiration_date)
       VALUES ($1, 'recipe', 'ITestCronStock Lasagne', 4, 4, $2)`,
      [userId, inTwoDays()],
    )

    await processPantryReminders('weekly')

    const calls = mailedPantry()
    expect(calls).toHaveLength(1)
    const names = calls[0][0].items.map((i: { name: string }) => i.name).sort()
    expect(names).toEqual(['ITestCronStock Lasagne', 'ITestCronStock Yoghurt'])
  })

  it('expiring reminder: a soft-deleted Product is not listed', async () => {
    const userId = await setUpUser('pantry_expiration_frequency', 'weekly')
    const brand = await product('ITestCronStock Gone')
    await createPantryItem({ userId, productId: brand.id, originalSizeAmount: 1, currentSizeAmount: 1, expirationDate: inTwoDays() })
    await pool.query(`UPDATE products SET date_deleted = now() WHERE id = $1`, [brand.id])

    await processPantryReminders('weekly')

    expect(mailedPantry()).toHaveLength(0)
  })
})
