import { describe, it, expect, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { getIngredientPantryMatches, getPantryItems, getPantryItemById, createPantryItem, updatePantryItem, restorePantryItem, createPreparedMeal, deletePantryItem, deletePantryItems, getExpiringPantryItems } from './pantry'
import { createFood } from './foods'
import { createRecipe } from './recipes'
import { signUp } from './users'
import {
  completeShoppingTrip,
  createShoppingListFoodItem,
  updateShoppingListItemDetails,
  updateShoppingListItemStatus,
} from './shoppingList'

const connectionString = process.env.DATABASE_URL || `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`

const pool = new Pool({ connectionString })

async function cleanup() {
  await pool.query(`DELETE FROM pantry_items WHERE food_id IN (SELECT id FROM foods WHERE name LIKE 'ITestPantry%')`)
  await pool.query(`DELETE FROM pantry_items WHERE recipe_id IN (SELECT id FROM recipes WHERE name LIKE 'ITestPantry%')`)
  await pool.query(`DELETE FROM recipes WHERE name LIKE 'ITestPantry%'`)
  await pool.query(`DELETE FROM foods WHERE name LIKE 'ITestPantry%'`)
  await pool.query(`DELETE FROM users WHERE username LIKE 'itestpantry%'`)
}

async function createTestUser(suffix: string) {
  const user = await signUp({
    username: `itestpantry${suffix}`,
    email: `itestpantry${suffix}@test.com`,
    password: 'password123',
    cuisinePreferences: [],
    dietaryRestrictions: [],
  })
  // signUp returns User whose id is typed string | number | undefined; the
  // pantry helpers require a numeric userId. Coerce once here so every call
  // site downstream gets a plain number.
  return { ...user, id: Number(user.id) }
}

async function createTestFood() {
  return createFood({
    name: 'ITestPantry Chicken',
    calories: 165,
    protein: 31,
    carbs: 0,
    fat: 3.6,
    fiber: 0,
    servingSize: 100,
    servingUnit: 'g',
    measurements: [{ unit: 'g' }, { unit: 'oz' }],
  })
}

describe('pantry data layer (integration)', () => {
  afterEach(cleanup)
  afterAll(() => pool.end())

  it('creates and retrieves a pantry item', async () => {
    const user = await createTestUser('a')
    const food = await createTestFood()

    const created = await createPantryItem({
      userId: user.id,
      foodId: food.id,
      originalSizeAmount: 2,
      originalSizeUnit: 'lb',
      currentSizeAmount: 1.5,
      currentSizeUnit: 'lb',
    })

    expect(created.id).toBeDefined()
    expect(created.food!.name).toBe('ITestPantry Chicken')
    expect(created.originalSize.size).toBe(2)
    expect(created.currentSize.size).toBe(1.5)
    expect(created.status).toBe('good')
    expect(created.frozenDate).toBeNull()
  })

  it('only returns items belonging to the requesting user', async () => {
    const userA = await createTestUser('b')
    const userB = await createTestUser('c')
    const food = await createTestFood()

    await createPantryItem({ userId: userA.id, foodId: food.id, originalSizeAmount: 1, currentSizeAmount: 1 })
    await createPantryItem({ userId: userB.id, foodId: food.id, originalSizeAmount: 2, currentSizeAmount: 2 })

    const itemsA = await getPantryItems(userA.id)
    const itemsB = await getPantryItems(userB.id)

    expect(itemsA).toHaveLength(1)
    expect(itemsA[0].originalSize.size).toBe(1)
    expect(itemsB).toHaveLength(1)
    expect(itemsB[0].originalSize.size).toBe(2)
  })

  it('getPantryItemById returns null for a different user', async () => {
    const userA = await createTestUser('d')
    const userB = await createTestUser('e')
    const food = await createTestFood()

    const item = await createPantryItem({ userId: userA.id, foodId: food.id, originalSizeAmount: 1, currentSizeAmount: 1 })

    const fetchedByOwner = await getPantryItemById(item.id, userA.id)
    const fetchedByOther = await getPantryItemById(item.id, userB.id)

    expect(fetchedByOwner).not.toBeNull()
    expect(fetchedByOther).toBeNull()
  })

  it('calculates expiration status correctly', async () => {
    const user = await createTestUser('f')
    const food = await createTestFood()

    const pastDate = new Date()
    pastDate.setDate(pastDate.getDate() - 1)

    const soonDate = new Date()
    soonDate.setDate(soonDate.getDate() + 3)

    const goodDate = new Date()
    goodDate.setDate(goodDate.getDate() + 30)

    const [expired, expiringSoon, good] = await Promise.all([
      createPantryItem({ userId: user.id, foodId: food.id, originalSizeAmount: 1, currentSizeAmount: 1, expirationDate: pastDate }),
      createPantryItem({ userId: user.id, foodId: food.id, originalSizeAmount: 1, currentSizeAmount: 1, expirationDate: soonDate }),
      createPantryItem({ userId: user.id, foodId: food.id, originalSizeAmount: 1, currentSizeAmount: 1, expirationDate: goodDate }),
    ])

    expect(expired.status).toBe('expired')
    expect(expiringSoon.status).toBe('expiring-soon')
    expect(good.status).toBe('good')
  })

  it('updates a pantry item', async () => {
    const user = await createTestUser('g')
    const food = await createTestFood()

    const item = await createPantryItem({ userId: user.id, foodId: food.id, originalSizeAmount: 2, currentSizeAmount: 2 })
    const updated = await updatePantryItem({ id: item.id, userId: user.id, data: { currentSizeAmount: 1 } })

    expect(updated?.currentSize.size).toBe(1)
    expect(updated?.originalSize.size).toBe(2)
  })

  it('updatePantryItem returns null for a different user', async () => {
    const userA = await createTestUser('h')
    const userB = await createTestUser('i')
    const food = await createTestFood()

    const item = await createPantryItem({ userId: userA.id, foodId: food.id, originalSizeAmount: 2, currentSizeAmount: 2 })
    const result = await updatePantryItem({ id: item.id, userId: userB.id, data: { currentSizeAmount: 0.5 } })

    expect(result).toBeNull()

    const unchanged = await getPantryItemById(item.id, userA.id)
    expect(unchanged?.currentSize.size).toBe(2)
  })

  it('can freeze and unfreeze an item', async () => {
    const user = await createTestUser('j')
    const food = await createTestFood()

    const item = await createPantryItem({ userId: user.id, foodId: food.id, originalSizeAmount: 1, currentSizeAmount: 1 })
    expect(item.frozenDate).toBeNull()

    const frozen = await updatePantryItem({ id: item.id, userId: user.id, data: { frozenDate: new Date() } })
    expect(frozen?.frozenDate).not.toBeNull()

    const thawed = await updatePantryItem({ id: item.id, userId: user.id, data: { frozenDate: null } })
    expect(thawed?.frozenDate).toBeNull()
  })

  it('soft-deletes a pantry item', async () => {
    const user = await createTestUser('k')
    const food = await createTestFood()

    const item = await createPantryItem({ userId: user.id, foodId: food.id, originalSizeAmount: 1, currentSizeAmount: 1 })
    const deleted = await deletePantryItem(item.id, user.id)
    expect(deleted).toBe(true)

    const fetched = await getPantryItemById(item.id, user.id)
    expect(fetched).toBeNull()
  })

  it('deletePantryItem returns false for a different user', async () => {
    const userA = await createTestUser('l')
    const userB = await createTestUser('m')
    const food = await createTestFood()

    const item = await createPantryItem({ userId: userA.id, foodId: food.id, originalSizeAmount: 1, currentSizeAmount: 1 })
    const result = await deletePantryItem(item.id, userB.id)
    expect(result).toBe(false)

    const unchanged = await getPantryItemById(item.id, userA.id)
    expect(unchanged).not.toBeNull()
  })

  it('bulk deletes multiple pantry items', async () => {
    const user = await createTestUser('n')
    const food = await createTestFood()

    const item1 = await createPantryItem({ userId: user.id, foodId: food.id, originalSizeAmount: 1, currentSizeAmount: 1 })
    const item2 = await createPantryItem({ userId: user.id, foodId: food.id, originalSizeAmount: 2, currentSizeAmount: 2 })
    const item3 = await createPantryItem({ userId: user.id, foodId: food.id, originalSizeAmount: 3, currentSizeAmount: 3 })

    const deletedIds = await deletePantryItems([item1.id, item2.id], user.id)
    expect(deletedIds).toEqual([item1.id, item2.id])

    const fetched1 = await getPantryItemById(item1.id, user.id)
    const fetched2 = await getPantryItemById(item2.id, user.id)
    const fetched3 = await getPantryItemById(item3.id, user.id)

    expect(fetched1).toBeNull()
    expect(fetched2).toBeNull()
    expect(fetched3).not.toBeNull()
  })

  it('bulk delete only deletes items owned by the user', async () => {
    const userA = await createTestUser('o')
    const userB = await createTestUser('p')
    const food = await createTestFood()

    const itemA = await createPantryItem({ userId: userA.id, foodId: food.id, originalSizeAmount: 1, currentSizeAmount: 1 })
    const itemB = await createPantryItem({ userId: userB.id, foodId: food.id, originalSizeAmount: 2, currentSizeAmount: 2 })

    const deletedIds = await deletePantryItems([itemA.id, itemB.id], userA.id)
    expect(deletedIds).toEqual([itemA.id])

    const fetchedA = await getPantryItemById(itemA.id, userA.id)
    const fetchedB = await getPantryItemById(itemB.id, userB.id)

    expect(fetchedA).toBeNull()
    expect(fetchedB).not.toBeNull()
  })

  it('bulk delete returns empty array for empty input', async () => {
    const user = await createTestUser('q')

    const deletedIds = await deletePantryItems([], user.id)
    expect(deletedIds).toEqual([])
  })

  describe('getExpiringPantryItems', () => {
    it('returns items expiring within the next 7 days, sorted soonest first', async () => {
      const user = await createTestUser(`exp_${Date.now()}`)
      const food = await createTestFood()

      const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1)
      const in3Days = new Date(); in3Days.setDate(in3Days.getDate() + 3)
      const in6Days = new Date(); in6Days.setDate(in6Days.getDate() + 6)
      const in10Days = new Date(); in10Days.setDate(in10Days.getDate() + 10)

      const [expired, soon3, soon6] = await Promise.all([
        createPantryItem({ userId: user.id, foodId: food.id, expirationDate: yesterday, originalSizeAmount: 1, currentSizeAmount: 1 }),
        createPantryItem({ userId: user.id, foodId: food.id, expirationDate: in3Days, originalSizeAmount: 1, currentSizeAmount: 1 }),
        createPantryItem({ userId: user.id, foodId: food.id, expirationDate: in6Days, originalSizeAmount: 1, currentSizeAmount: 1 }),
      ])
      // this one should be excluded (> 7 days out)
      await createPantryItem({ userId: user.id, foodId: food.id, expirationDate: in10Days, originalSizeAmount: 1, currentSizeAmount: 1 })

      const results = await getExpiringPantryItems(user.id)
      const ids = results.map(r => r.id)

      expect(ids).toContain(expired.id)
      expect(ids).toContain(soon3.id)
      expect(ids).toContain(soon6.id)
      expect(ids).not.toContain(in10Days) // sanity label — the item created with in10Days is excluded

      // sorted soonest first
      expect(ids.indexOf(expired.id)).toBeLessThan(ids.indexOf(soon3.id))
      expect(ids.indexOf(soon3.id)).toBeLessThan(ids.indexOf(soon6.id))
    })

    it('excludes items with no expiration date', async () => {
      const user = await createTestUser(`noexp_${Date.now()}`)
      const food = await createTestFood()

      const item = await createPantryItem({ userId: user.id, foodId: food.id, expirationDate: null, originalSizeAmount: 1, currentSizeAmount: 1 })

      const results = await getExpiringPantryItems(user.id)
      expect(results.some(r => r.id === item.id)).toBe(false)
    })

    it('respects the limit parameter', async () => {
      const user = await createTestUser(`lim_${Date.now()}`)
      const food = await createTestFood()

      const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1)
      await Promise.all([
        createPantryItem({ userId: user.id, foodId: food.id, expirationDate: tomorrow, originalSizeAmount: 1, currentSizeAmount: 1 }),
        createPantryItem({ userId: user.id, foodId: food.id, expirationDate: tomorrow, originalSizeAmount: 1, currentSizeAmount: 1 }),
        createPantryItem({ userId: user.id, foodId: food.id, expirationDate: tomorrow, originalSizeAmount: 1, currentSizeAmount: 1 }),
      ])

      const results = await getExpiringPantryItems(user.id, 2)
      expect(results).toHaveLength(2)
    })

    it('does not return items belonging to a different user', async () => {
      const user1 = await createTestUser(`u1_${Date.now()}`)
      const user2 = await createTestUser(`u2_${Date.now()}`)
      const food = await createTestFood()

      const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1)
      const item = await createPantryItem({ userId: user1.id, foodId: food.id, expirationDate: tomorrow, originalSizeAmount: 1, currentSizeAmount: 1 })

      const results = await getExpiringPantryItems(user2.id)
      expect(results.some(r => r.id === item.id)).toBe(false)
    })
  })

  describe('purchase price through the provenance FK', () => {
    it('surfaces the source Shopping List Item’s Line Price on a pantry item created by a trip', async () => {
      const user = await createTestUser('plink')
      const food = await createTestFood()

      // Buy a priced line, then complete the trip so it becomes a pantry item carrying the FK back to it.
      const line = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 2, unit: 'oz' })
      await updateShoppingListItemDetails(line.id, user.id, { linePrice: 6.5 })
      await updateShoppingListItemStatus(line.id, user.id, 'bought')
      const result = await completeShoppingTrip(user.id, { keepUnbought: false })
      expect(result?.pantryItemsCreated).toBe(1)

      // The price is read THROUGH shoppingListItemId — it is never stored on the pantry row itself.
      const [fromList] = await getPantryItems(user.id)
      expect(fromList.shoppingListItemId).toBe(line.id)
      expect(fromList.purchasePrice).toBe(6.5)

      const byId = await getPantryItemById(fromList.id, user.id)
      expect(byId?.purchasePrice).toBe(6.5)
    })

    it('reports a null purchase price for a manually-added pantry item (no source line)', async () => {
      const user = await createTestUser('noplink')
      const food = await createTestFood()

      const item = await createPantryItem({ userId: user.id, foodId: food.id, originalSizeAmount: 1, currentSizeAmount: 1 })
      expect(item.shoppingListItemId).toBeNull()
      expect(item.purchasePrice).toBeNull()

      const byId = await getPantryItemById(item.id, user.id)
      expect(byId?.purchasePrice).toBeNull()
    })
  })

  describe('getIngredientPantryMatches (Serving Definition conversion)', () => {
    it('suggests deducting 2 slice from 100 g stock, leaving 44 g', async () => {
      const user = await createTestUser('slice')
      const food = await createFood({
        name: 'ITestPantry Loaf',
        calories: 80,
        protein: 3,
        carbs: 15,
        fat: 1,
        fiber: 1,
        servingSize: 28,
        servingUnit: 'g',
        measurements: [{ unit: 'g' }, { unit: 'slice', gramsPerUnit: 28 }],
      })
      const recipe = await createRecipe({
        name: 'ITestPantry Toast',
        meal: 'Breakfast',
        description: '',
        ingredients: [{ food, quantity: 2, calories: 0, servingUnit: 'slice' }],
        date_published: null,
        isPublic: false,
        userId: user.id,
      })
      await createPantryItem({
        userId: user.id,
        foodId: food.id,
        originalSizeAmount: 100,
        currentSizeAmount: 100,
        currentSizeUnit: 'g',
      })

      const matches = await getIngredientPantryMatches(recipe.shortId, user.id)

      const match = matches![0].pantryMatches[0]
      expect(match.canAutoConvert).toBe(true)
      expect(100 - match.suggestedDeductAmount!).toBe(44)
    })

    it('falls back to manual entry when the custom unit is uncalibrated', async () => {
      const user = await createTestUser('uncal')
      const food = await createFood({
        name: 'ITestPantry Roll',
        calories: 80,
        protein: 3,
        carbs: 15,
        fat: 1,
        fiber: 1,
        servingSize: 28,
        servingUnit: 'g',
        measurements: [{ unit: 'g' }, { unit: 'slice' }],
      })
      const recipe = await createRecipe({
        name: 'ITestPantry Sandwich',
        meal: 'Lunch',
        description: '',
        ingredients: [{ food, quantity: 2, calories: 0, servingUnit: 'slice' }],
        date_published: null,
        isPublic: false,
        userId: user.id,
      })
      await createPantryItem({
        userId: user.id,
        foodId: food.id,
        originalSizeAmount: 100,
        currentSizeAmount: 100,
        currentSizeUnit: 'g',
      })

      const matches = await getIngredientPantryMatches(recipe.shortId, user.id)

      const match = matches![0].pantryMatches[0]
      expect(match.canAutoConvert).toBe(false)
      expect(match.suggestedDeductAmount).toBeNull()
    })
  })
  describe('remove at zero (#555)', () => {
    async function liveRow(id: number) {
      return (await pool.query(`SELECT current_size_amount, date_deleted FROM pantry_items WHERE id = $1`, [id])).rows[0]
    }

    it('editing the size to 0 soft-deletes the item and reports it as cleared', async () => {
      const user = await createTestUser('z1')
      const food = await createTestFood()
      const item = await createPantryItem({ userId: user.id, foodId: food.id, originalSizeAmount: 10, currentSizeAmount: 4, currentSizeUnit: 'g' })

      const updated = await updatePantryItem({ id: item.id, userId: user.id, data: { currentSizeAmount: 0 } })

      expect(updated?.clearedPantryItems).toEqual([{ id: item.id, name: 'ITestPantry Chicken' }])
      expect(await getPantryItemById(item.id, user.id)).toBeNull()
      const row = await liveRow(item.id)
      expect(row.date_deleted).not.toBeNull()
      expect(Number(row.current_size_amount)).toBe(0)
    })

    it('editing the size to a non-zero amount keeps the item', async () => {
      const user = await createTestUser('z2')
      const food = await createTestFood()
      const item = await createPantryItem({ userId: user.id, foodId: food.id, originalSizeAmount: 10, currentSizeAmount: 4, currentSizeUnit: 'g' })

      const updated = await updatePantryItem({ id: item.id, userId: user.id, data: { currentSizeAmount: 1 } })

      expect(updated?.clearedPantryItems).toEqual([])
      expect((await getPantryItemById(item.id, user.id))?.currentSize.size).toBe(1)
    })

    it('a Meal Preparation Deduction that takes the rest soft-deletes the item', async () => {
      const user = await createTestUser('z3')
      const food = await createTestFood()
      const stock = await createPantryItem({ userId: user.id, foodId: food.id, originalSizeAmount: 100, currentSizeAmount: 30, currentSizeUnit: 'g' })
      const recipe = await createRecipe({
        name: 'ITestPantry Stew', meal: 'Dinner', description: '',
        ingredients: [{ food, quantity: 30, calories: 0, servingUnit: 'g' }],
        date_published: null, isPublic: false, userId: user.id,
      })

      const meal = await createPreparedMeal({ userId: user.id, recipeShortId: recipe.shortId, servings: 2, deductions: [{ pantryItemId: stock.id, amount: 50 }] })

      expect(meal.clearedPantryItems).toEqual([{ id: stock.id, name: 'ITestPantry Chicken' }])
      expect(await getPantryItemById(stock.id, user.id)).toBeNull()
      expect(await getPantryItemById(meal.id, user.id)).not.toBeNull()
    })

    it('a partial Meal Preparation Deduction keeps the item', async () => {
      const user = await createTestUser('z4')
      const food = await createTestFood()
      const stock = await createPantryItem({ userId: user.id, foodId: food.id, originalSizeAmount: 100, currentSizeAmount: 30, currentSizeUnit: 'g' })
      const recipe = await createRecipe({
        name: 'ITestPantry Soup', meal: 'Dinner', description: '',
        ingredients: [{ food, quantity: 10, calories: 0, servingUnit: 'g' }],
        date_published: null, isPublic: false, userId: user.id,
      })

      const meal = await createPreparedMeal({ userId: user.id, recipeShortId: recipe.shortId, servings: 2, deductions: [{ pantryItemId: stock.id, amount: 10 }] })

      expect(meal.clearedPantryItems).toEqual([])
      expect((await getPantryItemById(stock.id, user.id))?.currentSize.size).toBe(20)
    })

    it('restorePantryItem brings a used-up item back at size 0, and only for its owner', async () => {
      const user = await createTestUser('z5')
      const other = await createTestUser('z6')
      const food = await createTestFood()
      const item = await createPantryItem({ userId: user.id, foodId: food.id, originalSizeAmount: 10, currentSizeAmount: 4, currentSizeUnit: 'g' })
      await updatePantryItem({ id: item.id, userId: user.id, data: { currentSizeAmount: 0 } })

      expect(await restorePantryItem(item.id, other.id)).toBeNull()
      const restored = await restorePantryItem(item.id, user.id)

      expect(restored?.id).toBe(item.id)
      expect(restored?.currentSize.size).toBe(0)
      expect((await liveRow(item.id)).date_deleted).toBeNull()
    })
  })
})
