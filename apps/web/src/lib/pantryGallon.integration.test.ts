import { describe, it, expect, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { createPantryItem, createPreparedMeal, getIngredientPantryMatches, getPantryItemById } from './pantry'
import { createFood } from './foods'
import { createRecipe } from './recipes'
import { signUp } from './users'

const connectionString = process.env.DATABASE_URL || `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`
const pool = new Pool({ connectionString })

async function cleanup() {
  await pool.query(`DELETE FROM pantry_items WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestgal%')`)
  await pool.query(`DELETE FROM recipes WHERE name LIKE 'ITestGal%'`)
  await pool.query(`DELETE FROM foods WHERE name LIKE 'ITestGal%'`)
  await pool.query(`DELETE FROM users WHERE username LIKE 'itestgal%'`)
}

describe('Prepare Meal from a gallon Fill Level item (#725)', () => {
  afterEach(cleanup)
  afterAll(async () => { await cleanup(); await pool.end() })

  it('1 cup from a 1 gal Full item leaves about 0.9375 gal, Partially used, and does not remove it', async () => {
    const user = await signUp({
      username: 'itestgala', email: 'itestgala@test.com', password: 'password123',
      cuisinePreferences: [], dietaryRestrictions: [],
    })
    const userId = Number(user.id)
    const food = await createFood({
      name: 'ITestGal Milk', calories: 150, protein: 8, carbs: 12, fat: 8, fiber: 0,
      servingSize: 1, servingUnit: 'cup', measurements: [{ unit: 'cup' }, { unit: 'gal' }],
    })
    const recipe = await createRecipe({
      name: 'ITestGal Pudding', meal: 'Dessert', description: '',
      ingredients: [{ food, quantity: 1, calories: 0, servingUnit: 'cup' }],
      date_published: null, isPublic: false, userId,
    })
    const item = await createPantryItem({
      userId, foodId: food.id, originalSizeAmount: 1, originalSizeUnit: 'gal', currentSizeUnit: 'gal', fillLevel: 'full',
    })

    // What the Prepare Meal dialog does with the matches: use the suggestion when it converts.
    const matches = await getIngredientPantryMatches(recipe.shortId, userId)
    const match = matches![0].pantryMatches[0]
    expect(match.canAutoConvert).toBe(true)
    expect(match.suggestedDeductAmount).toBeCloseTo(0.0625, 4)
    const result = await createPreparedMeal({
      userId, recipeShortId: recipe.shortId, servings: 2,
      deductions: [{ pantryItemId: item.id, amount: match.suggestedDeductAmount! }],
    })

    expect(result.clearedPantryItems).toEqual([])
    const after = await getPantryItemById(item.id, userId)
    expect(after).not.toBeNull()
    expect(after!.currentSize.size).toBeCloseTo(0.9375, 1)
    expect(after!.fillLevel).toBe('partially_used')
  })
})
