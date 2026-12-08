import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { Pool } from 'pg'
import { createFood } from './foods'
import { createProduct } from './products'
import { createPantryItem } from './pantry'
import { createRecipe } from './recipes'
import { signUp } from './users'
import {
  completeShoppingTrip,
  createShoppingListFoodItem,
  createShoppingListFreeformItem,
  createShoppingListProductItem,
  deleteShoppingListItem,
  fillPantryGapFromRecipe,
  type PantryGapFillResult,
  getArchivedShoppingListById,
  getArchivedShoppingLists,
  getOrCreateActiveShoppingList,
  purgeEmptyArchivedShoppingLists,
  getShoppingListItems,
  scanToBuyShoppingListItem,
  splitShoppingListItem,
  updateShoppingListItemDetails,
  updateShoppingListItemStatus,
} from './shoppingList'

const connectionString = process.env.DATABASE_URL || `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`

const pool = new Pool({ connectionString })

async function cleanup() {
  // Trip Completion turns bought lines into pantry items; clear those first so the FK back to the
  // shopping line (onDelete set null) and the food/product deletes below have nothing dangling.
  await pool.query(`DELETE FROM pantry_items WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestshopping%')`)
  await pool.query(`DELETE FROM shopping_list_items WHERE shopping_list_id IN (SELECT id FROM shopping_lists WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestshopping%'))`)
  await pool.query(`DELETE FROM shopping_lists WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'itestshopping%')`)
  // Recipes drag their ingredients along (ingredients cascade on recipe delete); do this before the
  // foods delete so no ingredient row is left pointing at a food that's about to go.
  await pool.query(`DELETE FROM recipes WHERE name LIKE 'ITestShopping%'`)
  await pool.query(`DELETE FROM products WHERE name LIKE 'ITestShopping%'`)
  await pool.query(`DELETE FROM foods WHERE name LIKE 'ITestShopping%'`)
  await pool.query(`DELETE FROM users WHERE username LIKE 'itestshopping%'`)
}

async function createTestUser(suffix: string) {
  const user = await signUp({
    username: `itestshopping${suffix}`,
    email: `itestshopping${suffix}@test.com`,
    password: 'password123',
    cuisinePreferences: [],
    dietaryRestrictions: [],
  })
  // signUp returns User whose id is typed string | number | undefined; the
  // shopping-list helpers require a numeric userId. Coerce once here so every
  // call site downstream gets a plain number.
  return { ...user, id: Number(user.id) }
}

async function createTestFood(name = 'ITestShopping Chicken') {
  return createFood({
    name,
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

async function createTestProduct(name = 'ITestShopping Cereal') {
  return createProduct({
    name,
    calories: 120,
    protein: 3,
    carbs: 25,
    fat: 1,
    fiber: 2,
    servingSize: 1,
    servingUnit: 'box',
    measurements: [{ unit: 'box' }],
  })
}

describe('shopping list data layer (integration)', () => {
  afterEach(cleanup)
  afterAll(() => pool.end())

  it('creates an active shopping list lazily and keeps only one active list per user', async () => {
    const user = await createTestUser('a')

    const first = await getOrCreateActiveShoppingList(user.id)
    const second = await getOrCreateActiveShoppingList(user.id)

    expect(second.id).toBe(first.id)

    const result = await pool.query(
      `SELECT COUNT(*)::int AS count FROM shopping_lists WHERE user_id = $1 AND status = 'active'`,
      [user.id]
    )

    expect(result.rows[0].count).toBe(1)
  })

  it('adds a food item with sourceType food and default status to_buy', async () => {
    const user = await createTestUser('b')
    const food = await createTestFood()

    const created = await createShoppingListFoodItem({
      userId: user.id,
      foodId: food.id,
      amount: 2,
      unit: 'oz',
    })

    expect(created.food?.name).toBe('ITestShopping Chicken')
    expect(created.sourceType).toBe('food')
    expect(created.status).toBe('to_buy')
    expect(created.amount).toBe(2)
    expect(created.unit).toBe('oz')
  })

  it('lists shopping list items for the active list', async () => {
    const user = await createTestUser('c')
    const food = await createTestFood('ITestShopping Rice')

    await createShoppingListFoodItem({
      userId: user.id,
      foodId: food.id,
      amount: 3,
      unit: 'g',
    })

    const items = await getShoppingListItems(user.id)

    expect(items).toHaveLength(1)
    expect(items[0].food?.name).toBe('ITestShopping Rice')
    expect(items[0].sourceType).toBe('food')
    expect(items[0].status).toBe('to_buy')
  })

  it('merges a duplicate food + unit line into the existing open line', async () => {
    const user = await createTestUser('d')
    const food = await createTestFood('ITestShopping Merge')

    const first = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 2, unit: 'g' })
    const second = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 3, unit: 'g' })

    expect(second.id).toBe(first.id)
    expect(second.amount).toBe(5)

    const items = await getShoppingListItems(user.id)
    expect(items).toHaveLength(1)
    expect(items[0].amount).toBe(5)
  })

  it('keeps the same food as separate lines when the unit differs', async () => {
    const user = await createTestUser('e')
    const food = await createTestFood('ITestShopping Units')

    await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 2, unit: 'g' })
    await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 3, unit: 'oz' })

    const items = await getShoppingListItems(user.id)
    expect(items).toHaveLength(2)
  })

  it('adds a product item with sourceType product, constrained to the product’s units', async () => {
    const user = await createTestUser('f')
    const product = await createTestProduct('ITestShopping Cereal')

    const created = await createShoppingListProductItem({
      userId: user.id,
      productId: product.id,
      amount: 2,
      unit: 'box',
    })

    expect(created.sourceType).toBe('product')
    expect(created.status).toBe('to_buy')
    expect(created.name).toBe('ITestShopping Cereal')
    expect(created.product?.id).toBe(product.id)
    expect(created.food).toBeUndefined()
    expect(created.amount).toBe(2)
    expect(created.unit).toBe('box')

    await expect(
      createShoppingListProductItem({ userId: user.id, productId: product.id, amount: 1, unit: 'gallon' })
    ).rejects.toThrow('Unit is not valid for this product')
  })

  it('adds a freeform item with sourceType freeform and an optional unit', async () => {
    const user = await createTestUser('g')

    const withUnit = await createShoppingListFreeformItem({
      userId: user.id,
      name: 'ITestShopping Trash bags',
      amount: 2,
      unit: 'box',
    })

    expect(withUnit.sourceType).toBe('freeform')
    expect(withUnit.name).toBe('ITestShopping Trash bags')
    expect(withUnit.food).toBeUndefined()
    expect(withUnit.product).toBeUndefined()
    expect(withUnit.unit).toBe('box')

    const withoutUnit = await createShoppingListFreeformItem({
      userId: user.id,
      name: 'ITestShopping Napkins',
      amount: 1,
    })

    expect(withoutUnit.unit).toBeNull()

    const items = await getShoppingListItems(user.id)
    expect(items).toHaveLength(2)
    expect(items.map((item) => item.name).sort()).toEqual(['ITestShopping Napkins', 'ITestShopping Trash bags'])
  })

  it('rejects freeform name/unit that exceed the column limits before hitting the DB', async () => {
    const user = await createTestUser('j')

    await expect(
      createShoppingListFreeformItem({ userId: user.id, name: 'x'.repeat(256), amount: 1 })
    ).rejects.toThrow('Name is too long')

    await expect(
      createShoppingListFreeformItem({ userId: user.id, name: 'ITestShopping Long Unit', amount: 1, unit: 'x'.repeat(51) })
    ).rejects.toThrow('Unit is too long')
  })

  it('rejects an amount above the numeric(10,2) ceiling, including via a merge', async () => {
    const user = await createTestUser('k')
    const food = await createTestFood('ITestShopping Overflow')

    await expect(
      createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 100_000_000, unit: 'g' })
    ).rejects.toThrow('Amount is too large')

    // Two individually-valid adds whose sum overflows the column must fail cleanly, not 500.
    await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 99_999_999, unit: 'g' })
    await expect(
      createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 10, unit: 'g' })
    ).rejects.toThrow('Amount is too large')

    // The failed merge left the original line untouched.
    const items = await getShoppingListItems(user.id)
    expect(items).toHaveLength(1)
    expect(items[0].amount).toBe(99_999_999)
  })

  it('merges a duplicate freeform name + unit line, case-insensitively', async () => {
    const user = await createTestUser('h')

    const first = await createShoppingListFreeformItem({ userId: user.id, name: 'ITestShopping Foil', amount: 1, unit: 'roll' })
    // Different casing still merges; the existing line keeps its original casing.
    const second = await createShoppingListFreeformItem({ userId: user.id, name: 'ITestShopping foil', amount: 2, unit: 'roll' })

    expect(second.id).toBe(first.id)
    expect(second.amount).toBe(3)
    expect(second.name).toBe('ITestShopping Foil')

    const items = await getShoppingListItems(user.id)
    expect(items).toHaveLength(1)
  })

  it('lists all three variants together on the active list', async () => {
    const user = await createTestUser('i')
    const food = await createTestFood('ITestShopping Mixed Food')
    const product = await createTestProduct('ITestShopping Mixed Product')

    await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 1, unit: 'g' })
    await createShoppingListProductItem({ userId: user.id, productId: product.id, amount: 1, unit: 'box' })
    await createShoppingListFreeformItem({ userId: user.id, name: 'ITestShopping Mixed Freeform', amount: 1 })

    const items = await getShoppingListItems(user.id)
    expect(items).toHaveLength(3)
    expect(items.map((item) => item.sourceType).sort()).toEqual(['food', 'freeform', 'product'])
  })

  it('hard-deletes a line off the active list and reports success', async () => {
    const user = await createTestUser('j')
    const food = await createTestFood('ITestShopping Deletable')

    const created = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 1, unit: 'g' })

    const deleted = await deleteShoppingListItem(created.id, user.id)
    expect(deleted).toBe(true)

    // The row is gone outright — no soft-delete, so it no longer lists.
    const items = await getShoppingListItems(user.id)
    expect(items).toHaveLength(0)

    const rows = await pool.query('SELECT id FROM shopping_list_items WHERE id = $1', [created.id])
    expect(rows.rowCount).toBe(0)
  })

  it('returns false and leaves the line intact when another user tries to delete it', async () => {
    const owner = await createTestUser('k')
    const intruder = await createTestUser('l')
    const food = await createTestFood('ITestShopping Owned')

    const created = await createShoppingListFoodItem({ userId: owner.id, foodId: food.id, amount: 1, unit: 'g' })

    const deleted = await deleteShoppingListItem(created.id, intruder.id)
    expect(deleted).toBe(false)

    // The owner's line is untouched.
    const items = await getShoppingListItems(owner.id)
    expect(items).toHaveLength(1)
  })

  it('returns false for an unknown line id', async () => {
    const user = await createTestUser('m')

    const deleted = await deleteShoppingListItem(999_999_999, user.id)
    expect(deleted).toBe(false)
  })

  it('transitions a line through every status reversibly without touching its Food reference', async () => {
    const user = await createTestUser('n')
    const food = await createTestFood('ITestShopping Transitions')

    const created = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 1, unit: 'g' })
    expect(created.status).toBe('to_buy')

    // to_buy → bought → unavailable → to_buy, all reversible.
    for (const status of ['bought', 'unavailable', 'to_buy'] as const) {
      const updated = await updateShoppingListItemStatus(created.id, user.id, status)
      expect(updated).toEqual({ id: created.id, status })
    }

    // The foodId reference is never touched by a status change.
    const [row] = (await pool.query('SELECT status, food_id FROM shopping_list_items WHERE id = $1', [created.id])).rows
    expect(row.status).toBe('to_buy')
    expect(row.food_id).toBe(food.id)
  })

  it('returns null and leaves the status intact when another user tries to update it', async () => {
    const owner = await createTestUser('o')
    const intruder = await createTestUser('p')
    const food = await createTestFood('ITestShopping Guarded')

    const created = await createShoppingListFoodItem({ userId: owner.id, foodId: food.id, amount: 1, unit: 'g' })

    const updated = await updateShoppingListItemStatus(created.id, intruder.id, 'bought')
    expect(updated).toBeNull()

    // The owner's line is unchanged.
    const items = await getShoppingListItems(owner.id)
    expect(items[0].status).toBe('to_buy')
  })

  it('records and clears a Line Price and expiration without touching the status or reference', async () => {
    const user = await createTestUser('q')
    const food = await createTestFood('ITestShopping Priced')

    const created = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 2, unit: 'g' })
    expect(created.linePrice).toBeNull()
    expect(created.expirationDate).toBeNull()

    const expiration = new Date('2026-02-01T00:00:00.000Z')
    const priced = await updateShoppingListItemDetails(created.id, user.id, { linePrice: 4.5, expirationDate: expiration })
    expect(priced?.linePrice).toBe(4.5)
    expect(priced?.expirationDate?.getTime()).toBe(expiration.getTime())
    // Only price/expiration change — the status and Food reference are left as they were.
    expect(priced?.status).toBe('to_buy')
    expect(priced?.food?.id).toBe(food.id)

    // Each field clears independently: null the price, leave the expiration untouched by omitting it.
    const cleared = await updateShoppingListItemDetails(created.id, user.id, { linePrice: null })
    expect(cleared?.linePrice).toBeNull()
    expect(cleared?.expirationDate?.getTime()).toBe(expiration.getTime())
  })

  it('rounds the persisted Line Price to the numeric(10,2) column and rejects a negative price', async () => {
    const user = await createTestUser('r')
    const food = await createTestFood('ITestShopping Rounding')

    const created = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 3, unit: 'g' })

    // A per-unit × quantity total computed upstream can arrive with float drift; it persists rounded.
    const priced = await updateShoppingListItemDetails(created.id, user.id, { linePrice: 0.1 + 0.2 })
    expect(priced?.linePrice).toBe(0.3)

    await expect(
      updateShoppingListItemDetails(created.id, user.id, { linePrice: -1 })
    ).rejects.toThrow('Price must be zero or greater')
  })

  it('returns null when another user tries to set a line’s price', async () => {
    const owner = await createTestUser('s')
    const intruder = await createTestUser('t')
    const food = await createTestFood('ITestShopping PriceGuarded')

    const created = await createShoppingListFoodItem({ userId: owner.id, foodId: food.id, amount: 1, unit: 'g' })

    const updated = await updateShoppingListItemDetails(created.id, intruder.id, { linePrice: 9.99 })
    expect(updated).toBeNull()

    const items = await getShoppingListItems(owner.id)
    expect(items[0].linePrice).toBeNull()
  })

  it('splits a line into date-grouped lines, partitioning amount and distributing price', async () => {
    const user = await createTestUser('u')
    const food = await createTestFood('ITestShopping Splittable')

    const created = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 6, unit: 'g' })
    await updateShoppingListItemDetails(created.id, user.id, { linePrice: 6 })

    const augFirst = new Date('2026-08-01T00:00:00.000Z')
    const result = await splitShoppingListItem(created.id, user.id, [
      { amount: 4, expirationDate: augFirst },
      { amount: 2, expirationDate: null },
    ])

    expect(result).toHaveLength(2)

    const items = await getShoppingListItems(user.id)
    expect(items).toHaveLength(2)
    // The original line keeps its id as the first portion; a sibling line carries the rest.
    const original = items.find((item) => item.id === created.id)
    const sibling = items.find((item) => item.id !== created.id)
    expect(original?.amount).toBe(4)
    expect(original?.expirationDate?.getTime()).toBe(augFirst.getTime())
    expect(original?.food?.id).toBe(food.id)
    expect(sibling?.amount).toBe(2)
    expect(sibling?.expirationDate).toBeNull()
    expect(sibling?.food?.id).toBe(food.id)
    // The $6 total is split in proportion to amount (4:2), so the parts still sum to $6.
    expect((original?.linePrice ?? 0) + (sibling?.linePrice ?? 0)).toBe(6)
    expect(original?.linePrice).toBe(4)
    expect(sibling?.linePrice).toBe(2)
  })

  it('rejects a split whose portions do not sum to the line amount', async () => {
    const user = await createTestUser('v')
    const food = await createTestFood('ITestShopping BadSplit')

    const created = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 6, unit: 'g' })

    await expect(
      splitShoppingListItem(created.id, user.id, [
        { amount: 4, expirationDate: null },
        { amount: 1, expirationDate: null },
      ])
    ).rejects.toThrow('Portions must sum to the line amount')

    // The line is untouched.
    const items = await getShoppingListItems(user.id)
    expect(items).toHaveLength(1)
    expect(items[0].amount).toBe(6)
  })

  it('rejects a split whose portion rounds to a zero amount', async () => {
    const user = await createTestUser('y')
    const food = await createTestFood('ITestShopping SubCent')

    const created = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 2, unit: 'g' })

    // A sub-cent share rounds to 0.00 at the column scale, so it is rejected rather than stored as a
    // zero-amount line.
    await expect(
      splitShoppingListItem(created.id, user.id, [
        { amount: 1.999, expirationDate: null },
        { amount: 0.001, expirationDate: null },
      ])
    ).rejects.toThrow('Amount must be greater than zero')

    const items = await getShoppingListItems(user.id)
    expect(items).toHaveLength(1)
    expect(items[0].amount).toBe(2)
  })

  it('returns null when another user tries to split a line', async () => {
    const owner = await createTestUser('w')
    const intruder = await createTestUser('x')
    const food = await createTestFood('ITestShopping SplitGuarded')

    const created = await createShoppingListFoodItem({ userId: owner.id, foodId: food.id, amount: 2, unit: 'g' })

    const result = await splitShoppingListItem(created.id, intruder.id, [
      { amount: 1, expirationDate: null },
      { amount: 1, expirationDate: null },
    ])
    expect(result).toBeNull()

    const items = await getShoppingListItems(owner.id)
    expect(items).toHaveLength(1)
    expect(items[0].amount).toBe(2)
  })

  it('a bought amount and unit overwrite the line and become the pantry item on completion', async () => {
    const user = await createTestUser('boughtAmt')
    const food = await createTestFood('ITestShopping BoughtFood')
    const line = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 2, unit: 'oz' })

    const updated = await updateShoppingListItemDetails(line.id, user.id, { amount: 250, unit: 'g' })
    expect(updated?.amount).toBe(250)
    expect(updated?.unit).toBe('g')

    await updateShoppingListItemStatus(line.id, user.id, 'bought')
    await completeShoppingTrip(user.id, { keepUnbought: false })

    const pantry = await pool.query(
      `SELECT original_size_amount, original_size_unit, current_size_amount, current_size_unit FROM pantry_items WHERE user_id = $1`,
      [user.id]
    )
    expect(pantry.rowCount).toBe(1)
    expect(Number(pantry.rows[0].original_size_amount)).toBe(250)
    expect(pantry.rows[0].original_size_unit).toBe('g')
    expect(Number(pantry.rows[0].current_size_amount)).toBe(250)
    expect(pantry.rows[0].current_size_unit).toBe('g')
  })

  it('validates the bought unit for food and product lines but leaves freeform text free', async () => {
    const user = await createTestUser('boughtUnit')
    const food = await createTestFood('ITestShopping UnitFood')
    const foodLine = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 2, unit: 'oz' })

    await expect(
      updateShoppingListItemDetails(foodLine.id, user.id, { unit: 'zzz' })
    ).rejects.toThrow('Unit is not valid for this line')

    const ok = await updateShoppingListItemDetails(foodLine.id, user.id, { unit: 'g' })
    expect(ok?.unit).toBe('g')

    const freeform = await createShoppingListFreeformItem({ userId: user.id, name: 'ITestShopping UnitFoil', amount: 1, unit: 'roll' })
    const freeUpdated = await updateShoppingListItemDetails(freeform.id, user.id, { unit: 'anything goes' })
    expect(freeUpdated?.unit).toBe('anything goes')
  })

  it('rejects a bought amount with more than two decimals instead of rounding it', async () => {
    const user = await createTestUser('boughtDec')
    const food = await createTestFood('ITestShopping DecFood')
    const line = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 2, unit: 'g' })

    await expect(
      updateShoppingListItemDetails(line.id, user.id, { amount: 1.234 })
    ).rejects.toThrow('Amount must have at most 2 decimals')
    await expect(
      updateShoppingListItemDetails(line.id, user.id, { amount: 0 })
    ).rejects.toThrow('Amount must be greater than zero')
  })

  it('completes a trip: bought food/product lines become pantry items with carried size/expiration and provenance', async () => {
    const user = await createTestUser('tripA')
    const food = await createTestFood('ITestShopping TripFood')
    const product = await createTestProduct('ITestShopping TripProduct')

    const foodLine = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 2, unit: 'oz' })
    const productLine = await createShoppingListProductItem({ userId: user.id, productId: product.id, amount: 1, unit: 'box' })

    const expiration = new Date('2026-09-01T00:00:00.000Z')
    // The bought food line carries a price (not copied to the pantry) and an expiration (carried).
    await updateShoppingListItemDetails(foodLine.id, user.id, { linePrice: 5, expirationDate: expiration })
    await updateShoppingListItemStatus(foodLine.id, user.id, 'bought')
    await updateShoppingListItemStatus(productLine.id, user.id, 'bought')

    const result = await completeShoppingTrip(user.id, { keepUnbought: false })
    expect(result).not.toBeNull()
    expect(result?.pantryItemsCreated).toBe(2)
    // Nothing left unbought, so the fresh active list is empty.
    expect(result?.items).toHaveLength(0)

    // The old list is archived.
    const lists = await pool.query(`SELECT status FROM shopping_lists WHERE user_id = $1 ORDER BY id`, [user.id])
    expect(lists.rows.some((row) => row.status === 'archived')).toBe(true)

    // One pantry item per bought line, sizes/expiration/provenance carried; Line Price never copied.
    const pantry = await pool.query(
      `SELECT source_type, food_id, product_id, original_size_amount, original_size_unit, current_size_amount, current_size_unit, expiration_date, shopping_list_item_id
         FROM pantry_items WHERE user_id = $1 ORDER BY id`,
      [user.id]
    )
    expect(pantry.rowCount).toBe(2)

    const foodPantry = pantry.rows.find((row) => row.food_id === food.id)
    expect(foodPantry.source_type).toBe('food')
    expect(Number(foodPantry.original_size_amount)).toBe(2)
    expect(foodPantry.original_size_unit).toBe('oz')
    expect(Number(foodPantry.current_size_amount)).toBe(2)
    expect(foodPantry.current_size_unit).toBe('oz')
    expect(new Date(foodPantry.expiration_date).getTime()).toBe(expiration.getTime())
    expect(foodPantry.shopping_list_item_id).toBe(foodLine.id)

    const productPantry = pantry.rows.find((row) => row.product_id === product.id)
    expect(productPantry.source_type).toBe('product')
    expect(Number(productPantry.original_size_amount)).toBe(1)
    expect(productPantry.original_size_unit).toBe('box')
    expect(productPantry.shopping_list_item_id).toBe(productLine.id)
  })

  it('creates trip pantry items at fill level full, sized at the amount bought, leaving existing items untouched', async () => {
    const user = await createTestUser('tripFull')
    const rice = await createTestFood('ITestShopping TripRice')
    const oats = await createTestFood('ITestShopping TripOats')
    const product = await createTestProduct('ITestShopping TripFullProduct')

    // An item already in the pantry (not from a trip) must keep its null fill level.
    const existing = await pool.query(
      `INSERT INTO pantry_items (user_id, source_type, food_id, original_size_amount, original_size_unit, current_size_amount, current_size_unit)
       VALUES ($1, 'food', $2, 5, 'oz', 3, 'oz') RETURNING id`,
      [user.id, oats.id]
    )

    const riceLine = await createShoppingListFoodItem({ userId: user.id, foodId: rice.id, amount: 2, unit: 'oz' })
    const productLine = await createShoppingListProductItem({ userId: user.id, productId: product.id, amount: 1, unit: 'box' })
    const freeform = await createShoppingListFreeformItem({ userId: user.id, name: 'ITestShopping TripFullFoil', amount: 1, unit: 'roll' })
    await updateShoppingListItemStatus(riceLine.id, user.id, 'bought')
    await updateShoppingListItemStatus(productLine.id, user.id, 'bought')
    await updateShoppingListItemStatus(freeform.id, user.id, 'bought')

    const result = await completeShoppingTrip(user.id, { keepUnbought: false })
    expect(result?.pantryItemsCreated).toBe(2)

    const tripItems = await pool.query(
      `SELECT food_id, product_id, fill_level, original_size_amount, original_size_unit, current_size_amount, current_size_unit
         FROM pantry_items WHERE user_id = $1 AND shopping_list_item_id IS NOT NULL ORDER BY id`,
      [user.id]
    )
    expect(tripItems.rowCount).toBe(2)
    expect(tripItems.rows.every((row) => row.fill_level === 'full')).toBe(true)

    const riceItem = tripItems.rows.find((row) => row.food_id === rice.id)
    expect(Number(riceItem.original_size_amount)).toBe(2)
    expect(riceItem.original_size_unit).toBe('oz')
    expect(Number(riceItem.current_size_amount)).toBe(2)
    expect(riceItem.current_size_unit).toBe('oz')

    // The freeform line was not transferred.
    const all = await pool.query(`SELECT id FROM pantry_items WHERE user_id = $1`, [user.id])
    expect(all.rowCount).toBe(3)

    const untouched = await pool.query(
      `SELECT fill_level, current_size_amount FROM pantry_items WHERE id = $1`,
      [existing.rows[0].id]
    )
    expect(untouched.rows[0].fill_level).toBeNull()
    expect(Number(untouched.rows[0].current_size_amount)).toBe(3)
  })

  it('does not transfer a bought line whose product was soft-deleted since it was added', async () => {
    const user = await createTestUser('tripSoftDel')
    const product = await createTestProduct('ITestShopping TripSoftDeleted')

    const line = await createShoppingListProductItem({ userId: user.id, productId: product.id, amount: 1, unit: 'box' })
    await updateShoppingListItemStatus(line.id, user.id, 'bought')

    // Soft-delete the product after it was bought but before completion. Such a line is already hidden
    // from the shopping list and its resulting pantry item would be hidden too, so it must not transfer.
    await pool.query(`UPDATE products SET date_deleted = now() WHERE id = $1`, [product.id])

    const result = await completeShoppingTrip(user.id, { keepUnbought: false })
    expect(result?.pantryItemsCreated).toBe(0)

    const pantry = await pool.query(`SELECT id FROM pantry_items WHERE user_id = $1`, [user.id])
    expect(pantry.rowCount).toBe(0)
  })

  it('transfers a bought line for a soft-deleted food to the pantry on completion', async () => {
    const user = await createTestUser('tripFoodSoftDel')
    const food = await createTestFood('ITestShopping TripFoodSoftDeleted')

    const line = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 1, unit: 'oz' })
    await updateShoppingListItemStatus(line.id, user.id, 'bought')

    // A soft-deleted Food keeps existing references working (ADR-0034), so the bought line still transfers.
    await pool.query(`UPDATE foods SET date_deleted = now() WHERE id = $1`, [food.id])

    const result = await completeShoppingTrip(user.id, { keepUnbought: false })
    expect(result?.pantryItemsCreated).toBe(1)

    const pantry = await pool.query(`SELECT food_id FROM pantry_items WHERE user_id = $1`, [user.id])
    expect(pantry.rows.map((r) => r.food_id)).toEqual([food.id])
  })

  it('does not transfer bought freeform lines to the pantry on completion', async () => {
    const user = await createTestUser('tripB')

    const freeform = await createShoppingListFreeformItem({ userId: user.id, name: 'ITestShopping TripBags', amount: 3, unit: 'box' })
    await updateShoppingListItemStatus(freeform.id, user.id, 'bought')

    const result = await completeShoppingTrip(user.id, { keepUnbought: false })
    expect(result?.pantryItemsCreated).toBe(0)

    const pantry = await pool.query(`SELECT id FROM pantry_items WHERE user_id = $1`, [user.id])
    expect(pantry.rowCount).toBe(0)
  })

  it('keeps still-unbought lines on a fresh active list when the batch prompt is kept', async () => {
    const user = await createTestUser('tripC')
    const bought = await createTestFood('ITestShopping TripKeptBought')
    const toBuy = await createTestFood('ITestShopping TripKeptToBuy')
    const unavailable = await createTestFood('ITestShopping TripKeptUnavailable')

    const boughtLine = await createShoppingListFoodItem({ userId: user.id, foodId: bought.id, amount: 1, unit: 'g' })
    const toBuyLine = await createShoppingListFoodItem({ userId: user.id, foodId: toBuy.id, amount: 1, unit: 'g' })
    const unavailableLine = await createShoppingListFoodItem({ userId: user.id, foodId: unavailable.id, amount: 1, unit: 'g' })
    await updateShoppingListItemStatus(boughtLine.id, user.id, 'bought')
    await updateShoppingListItemStatus(unavailableLine.id, user.id, 'unavailable')

    const result = await completeShoppingTrip(user.id, { keepUnbought: true })
    expect(result?.pantryItemsCreated).toBe(1)
    // Both the to_buy and the unavailable line are kept together on the new active list.
    expect(result?.keptCount).toBe(2)
    expect(result?.droppedCount).toBe(0)

    const activeItems = await getShoppingListItems(user.id)
    expect(activeItems.map((item) => item.id).sort()).toEqual([toBuyLine.id, unavailableLine.id].sort())
    // Exactly one active list exists after completion.
    const active = await pool.query(`SELECT COUNT(*)::int AS count FROM shopping_lists WHERE user_id = $1 AND status = 'active'`, [user.id])
    expect(active.rows[0].count).toBe(1)
  })

  it('drops still-unbought lines with the archive when the batch prompt is not kept', async () => {
    const user = await createTestUser('tripD')
    const bought = await createTestFood('ITestShopping TripDropBought')
    const toBuy = await createTestFood('ITestShopping TripDropToBuy')

    const boughtLine = await createShoppingListFoodItem({ userId: user.id, foodId: bought.id, amount: 1, unit: 'g' })
    const toBuyLine = await createShoppingListFoodItem({ userId: user.id, foodId: toBuy.id, amount: 1, unit: 'g' })
    await updateShoppingListItemStatus(boughtLine.id, user.id, 'bought')

    const result = await completeShoppingTrip(user.id, { keepUnbought: false })
    expect(result?.keptCount).toBe(0)
    expect(result?.droppedCount).toBe(1)
    // Dropped lines are discarded with the archive: the fresh active list is empty.
    expect(result?.items).toHaveLength(0)

    // The dropped line stays on the archived list (not deleted) — just no longer on an active list.
    const stillThere = await pool.query(`SELECT id FROM shopping_list_items WHERE id = $1`, [toBuyLine.id])
    expect(stillThere.rowCount).toBe(1)
    const active = await pool.query(`SELECT COUNT(*)::int AS count FROM shopping_lists WHERE user_id = $1 AND status = 'active'`, [user.id])
    expect(active.rows[0].count).toBe(0)
  })

  it('adds a new line onto a fresh active list after a completion archived the previous one', async () => {
    const user = await createTestUser('tripReadd')
    const food = await createTestFood('ITestShopping TripReadd')

    const firstLine = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 1, unit: 'g' })
    await updateShoppingListItemStatus(firstLine.id, user.id, 'bought')
    await completeShoppingTrip(user.id, { keepUnbought: false })

    // Adding after completion must resolve (and, here, create) a fresh active list — never write onto
    // the archived one. This is the sequential form of the archived-under-lock retry guard.
    const secondLine = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 2, unit: 'g' })
    expect(secondLine.id).not.toBe(firstLine.id)

    const active = await getShoppingListItems(user.id)
    expect(active.map((item) => item.id)).toEqual([secondLine.id])

    // The new line sits on an active list distinct from the archived one holding the first line.
    const listRows = await pool.query(
      `SELECT sl.status FROM shopping_list_items sli JOIN shopping_lists sl ON sl.id = sli.shopping_list_id WHERE sli.id = $1`,
      [secondLine.id]
    )
    expect(listRows.rows[0].status).toBe('active')
  })

  it('returns null when completing a trip with no active list', async () => {
    const user = await createTestUser('tripE')
    // Create then archive the only active list, leaving none.
    await getOrCreateActiveShoppingList(user.id)
    await completeShoppingTrip(user.id, { keepUnbought: false })

    const result = await completeShoppingTrip(user.id, { keepUnbought: false })
    expect(result).toBeNull()
  })

  describe('Pantry-Gap Fill', () => {
    it('adds only the shortfall for a partially-stocked ingredient', async () => {
      const user = await createTestUser('gapA')
      const food = await createTestFood('ITestShopping Flour')
      const recipe = await createRecipe({
        name: 'ITestShopping Bread',
        meal: 'Dinner',
        description: '',
        ingredients: [{ food, quantity: 200, calories: 0, servingUnit: 'g' }],
        date_published: null,
        isPublic: false,
        userId: user.id,
      })
      // 120 g on hand against 200 g required → an 80 g shortfall.
      await createPantryItem({
        userId: user.id,
        foodId: food.id,
        originalSizeAmount: 120,
        currentSizeAmount: 120,
        currentSizeUnit: 'g',
      })

      const result = (await fillPantryGapFromRecipe(user.id, recipe.shortId)) as PantryGapFillResult | null

      expect(result).not.toBeNull()
      expect(result!.skippedFullyStocked).toBe(0)
      expect(result!.items).toHaveLength(1)
      expect(result!.items[0].sourceType).toBe('food')
      expect(result!.items[0].food?.id).toBe(food.id)
      expect(result!.items[0].amount).toBe(80)
      expect(result!.items[0].unit).toBe('g')

      const listed = await getShoppingListItems(user.id)
      expect(listed).toHaveLength(1)
      expect(listed[0].amount).toBe(80)
    })

    it('skips an ingredient that is already fully in stock', async () => {
      const user = await createTestUser('gapB')
      const food = await createTestFood('ITestShopping Sugar')
      const recipe = await createRecipe({
        name: 'ITestShopping Cookies',
        meal: 'Dinner',
        description: '',
        ingredients: [{ food, quantity: 200, calories: 0, servingUnit: 'g' }],
        date_published: null,
        isPublic: false,
        userId: user.id,
      })
      // 300 g covers the 200 g requirement — nothing should be added.
      await createPantryItem({
        userId: user.id,
        foodId: food.id,
        originalSizeAmount: 300,
        currentSizeAmount: 300,
        currentSizeUnit: 'g',
      })

      const result = (await fillPantryGapFromRecipe(user.id, recipe.shortId)) as PantryGapFillResult | null

      expect(result).not.toBeNull()
      expect(result!.items).toHaveLength(0)
      expect(result!.skippedFullyStocked).toBe(1)
      expect(await getShoppingListItems(user.id)).toHaveLength(0)
    })

    it('falls back to the full required quantity when stock cannot be converted', async () => {
      const user = await createTestUser('gapC')
      // "each" is an Uncalibrated Custom Unit — gram stock can't be converted to it.
      const food = await createTestFood('ITestShopping Eggs')
      const recipe = await createRecipe({
        name: 'ITestShopping Omelette',
        meal: 'Breakfast',
        description: '',
        ingredients: [{ food, quantity: 6, calories: 0, servingUnit: 'each' }],
        date_published: null,
        isPublic: false,
        userId: user.id,
      })
      await createPantryItem({
        userId: user.id,
        foodId: food.id,
        originalSizeAmount: 500,
        currentSizeAmount: 500,
        currentSizeUnit: 'g',
      })

      const result = (await fillPantryGapFromRecipe(user.id, recipe.shortId)) as PantryGapFillResult | null

      expect(result).not.toBeNull()
      expect(result!.items).toHaveLength(1)
      // The whole requirement is added in the ingredient's unit, ignoring the unconvertible stock.
      expect(result!.items[0].amount).toBe(6)
      expect(result!.items[0].unit).toBe('each')
    })

    it('counts product-sourced pantry stock (matched via parentFoodId) toward the shortfall', async () => {
      const user = await createTestUser('gapE')
      const food = await createTestFood('ITestShopping Milk')
      // A branded product linked to the ingredient Food — Meal-Prep-Deduction-style matching on parentFoodId.
      const product = await createProduct({
        name: 'ITestShopping Branded Milk',
        parentFoodId: food.id,
        calories: 60,
        protein: 3,
        carbs: 5,
        fat: 3,
        fiber: 0,
        servingSize: 100,
        servingUnit: 'g',
        measurements: [{ unit: 'g' }],
      })
      const recipe = await createRecipe({
        name: 'ITestShopping Latte',
        meal: 'Breakfast',
        description: '',
        ingredients: [{ food, quantity: 200, calories: 0, servingUnit: 'g' }],
        date_published: null,
        isPublic: false,
        userId: user.id,
      })
      // Stock is held as the product (not the bare Food); 120 g against 200 g → an 80 g shortfall.
      await createPantryItem({
        userId: user.id,
        productId: product.id,
        originalSizeAmount: 120,
        currentSizeAmount: 120,
        currentSizeUnit: 'g',
      })

      const result = (await fillPantryGapFromRecipe(user.id, recipe.shortId)) as PantryGapFillResult | null

      expect(result).not.toBeNull()
      expect(result!.items).toHaveLength(1)
      expect(result!.items[0].sourceType).toBe('food')
      expect(result!.items[0].food?.id).toBe(food.id)
      expect(result!.items[0].amount).toBe(80)
    })

    it('credits gram stock against a Calibrated Custom Unit ingredient (slice = 28 g)', async () => {
      const user = await createTestUser('gapSlice')
      const food = await createFood({
        name: 'ITestShopping Loaf',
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
        name: 'ITestShopping Toast',
        meal: 'Breakfast',
        description: '',
        ingredients: [{ food, quantity: 4, calories: 0, servingUnit: 'slice' }],
        date_published: null,
        isPublic: false,
        userId: user.id,
      })
      // 56 g on hand = 2 slices against 4 required → a 2-slice shortfall.
      await createPantryItem({
        userId: user.id,
        foodId: food.id,
        originalSizeAmount: 56,
        currentSizeAmount: 56,
        currentSizeUnit: 'g',
      })

      const result = (await fillPantryGapFromRecipe(user.id, recipe.shortId)) as PantryGapFillResult | null

      expect(result!.items).toHaveLength(1)
      expect(result!.items[0].amount).toBe(2)
      expect(result!.items[0].unit).toBe('slice')
    })

    it('merges the shortfall into an existing open line for the same Food and unit', async () => {
      const user = await createTestUser('gapF')
      const food = await createTestFood('ITestShopping Butter')
      const recipe = await createRecipe({
        name: 'ITestShopping Pastry',
        meal: 'Dinner',
        description: '',
        ingredients: [{ food, quantity: 200, calories: 0, servingUnit: 'g' }],
        date_published: null,
        isPublic: false,
        userId: user.id,
      })
      // An existing to_buy line for the same Food + unit already on the list.
      const existing = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 50, unit: 'g' })
      // 120 g on hand → an 80 g shortfall, which should merge onto the existing 50 g line (→ 130 g).
      await createPantryItem({
        userId: user.id,
        foodId: food.id,
        originalSizeAmount: 120,
        currentSizeAmount: 120,
        currentSizeUnit: 'g',
      })

      const result = (await fillPantryGapFromRecipe(user.id, recipe.shortId)) as PantryGapFillResult | null

      expect(result).not.toBeNull()
      expect(result!.items).toHaveLength(1)
      expect(result!.items[0].id).toBe(existing.id)
      expect(result!.items[0].amount).toBe(130)

      // Still a single line — the shortfall merged rather than adding a duplicate.
      const listed = await getShoppingListItems(user.id)
      expect(listed).toHaveLength(1)
      expect(listed[0].amount).toBe(130)
    })

    it('returns null for a recipe the user cannot see', async () => {
      const user = await createTestUser('gapD')
      const result = await fillPantryGapFromRecipe(user.id, 'n/ a-none')
      expect(result).toBeNull()
    })
  })

  describe('Gap-Fill Check', () => {
    async function setLevel(pantryItemId: number, level: 'full' | 'partially_used' | 'almost_empty') {
      await pool.query(`UPDATE pantry_items SET fill_level = $1 WHERE id = $2`, [level, pantryItemId])
    }

    const itemsOf = (result: unknown) =>
      result && typeof result === 'object' && 'items' in result ? (result as { items: { amount: number }[] }).items : []

    async function riceRecipe(suffix: string, missing = 4) {
      const user = await createTestUser(suffix)
      const rice = await createTestFood(`ITestShopping Rice ${suffix}`)
      const others = []
      for (let i = 0; i < missing; i++) others.push(await createTestFood(`ITestShopping Missing ${suffix}${i}`))
      const recipe = await createRecipe({
        name: `ITestShopping Pilaf ${suffix}`,
        meal: 'Dinner',
        description: '',
        ingredients: [
          { food: rice, quantity: 0.5, calories: 0, servingUnit: 'lb' },
          ...others.map((food) => ({ food, quantity: 10, calories: 0, servingUnit: 'g' })),
        ],
        date_published: null,
        isPublic: false,
        userId: user.id,
      })
      const pantry = await createPantryItem({
        userId: user.id,
        foodId: rice.id,
        originalSizeAmount: 2,
        currentSizeAmount: 0.3,
        currentSizeUnit: 'lb',
      })
      await setLevel(Number(pantry.id), 'almost_empty')
      return { user, rice, recipe }
    }

    it('returns the check list and writes nothing when include is absent', async () => {
      const { user, rice, recipe } = await riceRecipe('chkA')

      const result = await fillPantryGapFromRecipe(user.id, recipe.shortId)

      expect(result).toEqual({
        needsCheck: true,
        missingCount: 4,
        check: [{ foodId: rice.id, name: rice.name, amount: 0.5, unit: 'lb', fillLevel: 'almost_empty' }],
      })
      expect(await getShoppingListItems(user.id)).toHaveLength(0)
    })

    it('adds the included check line with the missing lines', async () => {
      const { user, rice, recipe } = await riceRecipe('chkB')

      const result = await fillPantryGapFromRecipe(user.id, recipe.shortId, { include: [rice.id] })

      expect(itemsOf(result)).toHaveLength(5)
      expect(await getShoppingListItems(user.id)).toHaveLength(5)
    })

    it('adds every unit line of a ticked Food, and none when it is not ticked', async () => {
      const user = await createTestUser('chkF')
      const rice = await createTestFood('ITestShopping Rice chkF')
      const recipe = await createRecipe({
        name: 'ITestShopping Pilaf chkF',
        meal: 'Dinner',
        description: '',
        ingredients: [
          { food: rice, quantity: 1, calories: 0, servingUnit: 'cup' },
          { food: rice, quantity: 2, calories: 0, servingUnit: 'Tbs' },
        ],
        date_published: null,
        isPublic: false,
        userId: user.id,
      })
      const pantry = await createPantryItem({
        userId: user.id,
        foodId: rice.id,
        originalSizeAmount: 2,
        currentSizeAmount: 0.3,
        currentSizeUnit: 'cup',
      })
      await setLevel(Number(pantry.id), 'almost_empty')

      const check = (await fillPantryGapFromRecipe(user.id, recipe.shortId)) as { check: { unit: string }[] }
      expect(check.check.map((c) => c.unit).sort()).toEqual(['Tbs', 'cup'])

      const none = await fillPantryGapFromRecipe(user.id, recipe.shortId, { include: [] })
      expect(itemsOf(none)).toHaveLength(0)
      expect(await getShoppingListItems(user.id)).toHaveLength(0)

      const result = await fillPantryGapFromRecipe(user.id, recipe.shortId, { include: [rice.id] })

      expect((result as { items: { unit: string }[] }).items.map((i) => i.unit).sort()).toEqual(['Tbs', 'cup'])
      expect(await getShoppingListItems(user.id)).toHaveLength(2)
    })

    it('adds only the clearly missing lines when include is empty (Skip)', async () => {
      const { user, recipe } = await riceRecipe('chkC')

      const result = await fillPantryGapFromRecipe(user.id, recipe.shortId, { include: [] })

      expect(itemsOf(result)).toHaveLength(4)
      expect(await getShoppingListItems(user.id)).toHaveLength(4)
    })

    it('ignores an unknown id in include', async () => {
      const { user, recipe } = await riceRecipe('chkD')

      const result = await fillPantryGapFromRecipe(user.id, recipe.shortId, { include: [999999999] })

      expect(itemsOf(result)).toHaveLength(4)
    })

    it('puts a Partially used match with a unit that does not convert in the check list', async () => {
      const user = await createTestUser('chkE')
      const oil = await createTestFood('ITestShopping Oil chkE')
      const recipe = await createRecipe({
        name: 'ITestShopping Dressing chkE',
        meal: 'Dinner',
        description: '',
        ingredients: [{ food: oil, quantity: 2, calories: 0, servingUnit: 'Tbs' }],
        date_published: null,
        isPublic: false,
        userId: user.id,
      })
      const pantry = await createPantryItem({
        userId: user.id,
        foodId: oil.id,
        originalSizeAmount: 32,
        currentSizeAmount: 16,
        currentSizeUnit: 'oz',
      })
      await setLevel(Number(pantry.id), 'partially_used')

      const result = await fillPantryGapFromRecipe(user.id, recipe.shortId)

      expect(result).toEqual({
        needsCheck: true,
        missingCount: 0,
        check: [{ foodId: oil.id, name: oil.name, amount: 2, unit: 'Tbs', fillLevel: 'partially_used' }],
      })
    })

    it('shows the amount still needed after Exact stock on a mixed-stock ingredient', async () => {
      const user = await createTestUser('chkF')
      const flour = await createTestFood('ITestShopping Flour chkF')
      const recipe = await createRecipe({
        name: 'ITestShopping Bread chkF',
        meal: 'Dinner',
        description: '',
        ingredients: [{ food: flour, quantity: 500, calories: 0, servingUnit: 'g' }],
        date_published: null,
        isPublic: false,
        userId: user.id,
      })
      await createPantryItem({ userId: user.id, foodId: flour.id, originalSizeAmount: 200, currentSizeAmount: 200, currentSizeUnit: 'g' })
      const almost = await createPantryItem({ userId: user.id, foodId: flour.id, originalSizeAmount: 1000, currentSizeAmount: 100, currentSizeUnit: 'g' })
      await setLevel(Number(almost.id), 'almost_empty')

      const result = await fillPantryGapFromRecipe(user.id, recipe.shortId)

      expect(result).toEqual({
        needsCheck: true,
        missingCount: 0,
        check: [{ foodId: flour.id, name: flour.name, amount: 300, unit: 'g', fillLevel: 'almost_empty' }],
      })
    })

    it('writes lines as today when only Full or Exact stock matches', async () => {
      const user = await createTestUser('chkG')
      const sugar = await createTestFood('ITestShopping Sugar chkG')
      const recipe = await createRecipe({
        name: 'ITestShopping Cake chkG',
        meal: 'Dinner',
        description: '',
        ingredients: [{ food: sugar, quantity: 200, calories: 0, servingUnit: 'g' }],
        date_published: null,
        isPublic: false,
        userId: user.id,
      })
      const full = await createPantryItem({ userId: user.id, foodId: sugar.id, originalSizeAmount: 120, currentSizeAmount: 120, currentSizeUnit: 'g' })
      await setLevel(Number(full.id), 'full')

      const result = await fillPantryGapFromRecipe(user.id, recipe.shortId)

      expect(itemsOf(result).map((i) => i.amount)).toEqual([80])
    })
  })

  describe('Archived lists & price history', () => {
    it('lists archived lists most-recent-first with a bought-line count and total spent', async () => {
      const user = await createTestUser('archIndex')
      const food = await createTestFood('ITestShopping ArchFood')

      // First trip: two bought lines, one priced ($5) and one left unpriced. Total spent = 5.
      const lineA = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 2, unit: 'oz' })
      const lineB = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 3, unit: 'g' })
      await updateShoppingListItemDetails(lineA.id, user.id, { linePrice: 5 })
      await updateShoppingListItemStatus(lineA.id, user.id, 'bought')
      await updateShoppingListItemStatus(lineB.id, user.id, 'bought')
      await completeShoppingTrip(user.id, { keepUnbought: false })

      // Second trip: one bought priced line ($7) plus a still-unbought line (excluded from the count).
      const lineC = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 1, unit: 'oz' })
      await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 4, unit: 'g' })
      await updateShoppingListItemDetails(lineC.id, user.id, { linePrice: 7 })
      await updateShoppingListItemStatus(lineC.id, user.id, 'bought')
      await completeShoppingTrip(user.id, { keepUnbought: false })

      const lists = await getArchivedShoppingLists(user.id)
      expect(lists).toHaveLength(2)
      // Most recent first: the second trip (1 bought line, $7) leads.
      expect(lists[0].boughtItemCount).toBe(1)
      expect(lists[0].pricedItemCount).toBe(1)
      expect(lists[0].totalSpent).toBe(7)
      // The first trip: two bought lines, only one priced, so the total is $5.
      expect(lists[1].boughtItemCount).toBe(2)
      expect(lists[1].pricedItemCount).toBe(1)
      expect(lists[1].totalSpent).toBe(5)
    })

    it('returns an archived list’s bought lines with their Line Prices and the total spent', async () => {
      const user = await createTestUser('archDetail')
      const food = await createTestFood('ITestShopping ArchDetailFood')

      const boughtPriced = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 2, unit: 'oz' })
      const boughtUnpriced = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 3, unit: 'g' })
      // A still-unbought line must NOT appear on the archived detail — history is what was bought.
      await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 5, unit: 'g' })
      await updateShoppingListItemDetails(boughtPriced.id, user.id, { linePrice: 4.5 })
      await updateShoppingListItemStatus(boughtPriced.id, user.id, 'bought')
      await updateShoppingListItemStatus(boughtUnpriced.id, user.id, 'bought')
      await completeShoppingTrip(user.id, { keepUnbought: false })

      const [summary] = await getArchivedShoppingLists(user.id)
      const detail = await getArchivedShoppingListById(summary.id, user.id)
      expect(detail).not.toBeNull()
      expect(detail?.items).toHaveLength(2)
      const priced = detail?.items.find((item) => item.id === boughtPriced.id)
      expect(priced?.linePrice).toBe(4.5)
      const unpriced = detail?.items.find((item) => item.id === boughtUnpriced.id)
      expect(unpriced?.linePrice).toBeNull()
      expect(detail?.totalSpent).toBe(4.5)
    })

    it('omits an archived list that has no bought lines from the index', async () => {
      const user = await createTestUser('archEmpty')
      const food = await createTestFood('ITestShopping ArchEmptyFood')

      // First trip: a real bought line, so this archived list should appear.
      const bought = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 1, unit: 'oz' })
      await updateShoppingListItemStatus(bought.id, user.id, 'bought')
      await completeShoppingTrip(user.id, { keepUnbought: false })

      // Second trip: a line was added but never bought, then dropped on completion — nothing bought, so
      // this archived list carries no price history and must not show up in the index.
      await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 2, unit: 'g' })
      await completeShoppingTrip(user.id, { keepUnbought: false })

      const lists = await getArchivedShoppingLists(user.id)
      expect(lists).toHaveLength(1)
      expect(lists[0].boughtItemCount).toBe(1)

      // The empty archived list is hidden from the index; a direct fetch of it 404s (null) too, so the
      // detail matches the index's exclusion. Grab its id straight from the DB since the index omits it.
      const { rows: emptyLists } = await pool.query(
        `SELECT sl.id FROM shopping_lists sl
           WHERE sl.user_id = $1 AND sl.status = 'archived'
             AND NOT EXISTS (
               SELECT 1 FROM shopping_list_items sli
                WHERE sli.shopping_list_id = sl.id AND sli.status = 'bought'
             )`,
        [user.id]
      )
      expect(emptyLists).toHaveLength(1)
      expect(await getArchivedShoppingListById(emptyLists[0].id, user.id)).toBeNull()
    })

    it('returns null for an active list, another user’s list, or a missing id', async () => {
      const owner = await createTestUser('archOwner')
      const other = await createTestUser('archOther')
      const food = await createTestFood('ITestShopping ArchScopeFood')

      // An active (un-completed) list is not retrievable via the archived reader.
      const activeList = await getOrCreateActiveShoppingList(owner.id)
      expect(await getArchivedShoppingListById(activeList.id, owner.id)).toBeNull()

      // Complete a trip so there is a real archived list, then check cross-user scoping.
      const line = await createShoppingListFoodItem({ userId: owner.id, foodId: food.id, amount: 1, unit: 'oz' })
      await updateShoppingListItemStatus(line.id, owner.id, 'bought')
      await completeShoppingTrip(owner.id, { keepUnbought: false })
      const [archived] = await getArchivedShoppingLists(owner.id)

      expect(await getArchivedShoppingListById(archived.id, other.id)).toBeNull()
      expect(await getArchivedShoppingListById(999999999, owner.id)).toBeNull()
      expect(await getArchivedShoppingLists(other.id)).toHaveLength(0)
    })

    it('purges archived lists with no bought lines but keeps ones that had a purchase', async () => {
      const user = await createTestUser('archPurge')
      const food = await createTestFood('ITestShopping ArchPurgeFood')

      // A trip with a real purchase — this archived list must survive the purge.
      const bought = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 1, unit: 'oz' })
      await updateShoppingListItemStatus(bought.id, user.id, 'bought')
      await completeShoppingTrip(user.id, { keepUnbought: false })
      const [kept] = await getArchivedShoppingLists(user.id)

      // Two trips completed with nothing bought — these empty archived lists should be swept away.
      await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 2, unit: 'g' })
      await completeShoppingTrip(user.id, { keepUnbought: false })
      await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 3, unit: 'g' })
      await completeShoppingTrip(user.id, { keepUnbought: false })

      const before = await pool.query(`SELECT COUNT(*)::int AS n FROM shopping_lists WHERE user_id = $1 AND status = 'archived'`, [user.id])
      expect(before.rows[0].n).toBe(3)

      const result = await purgeEmptyArchivedShoppingLists()
      // Global sweep, so at least the two empties here were removed (other suites may add more).
      expect(result.deletedCount).toBeGreaterThanOrEqual(2)

      // Only the list with a purchase remains, and it's still readable.
      const remaining = await pool.query(`SELECT id FROM shopping_lists WHERE user_id = $1 AND status = 'archived'`, [user.id])
      expect(remaining.rows).toHaveLength(1)
      expect(remaining.rows[0].id).toBe(kept.id)
      expect(await getArchivedShoppingListById(kept.id, user.id)).not.toBeNull()
    })
  })

  describe('scan-to-buy (ADR-0021)', () => {
    it('upgrades a planned food line to the scanned product in place and marks it bought', async () => {
      const user = await createTestUser('scan-upgrade')
      const food = await createTestFood('ITestShopping Milk')
      const product = await createProduct({
        name: 'ITestShopping Lucerne 2% Milk',
        barcode: '0001112223334',
        parentFoodId: food.id,
        calories: 120, protein: 8, carbs: 12, fat: 5, fiber: 0,
        servingSize: 1, servingUnit: 'carton', measurements: [{ unit: 'carton' }],
      })

      const planned = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 2, unit: 'g' })

      const result = await scanToBuyShoppingListItem(user.id, product.id)

      expect(result).not.toBeNull()
      expect(result!.outcome).toBe('upgraded')
      // Same line, mutated in place — the id is preserved.
      expect(result!.item.id).toBe(planned.id)
      expect(result!.item.sourceType).toBe('product')
      expect(result!.item.status).toBe('bought')
      expect(result!.item.product?.id).toBe(product.id)
      // The planned quantity/unit is preserved through the upgrade.
      expect(result!.item.amount).toBe(2)
      expect(result!.item.unit).toBe('g')

      // No duplicate line was created; the one line is now the upgraded product line.
      const items = await getShoppingListItems(user.id)
      expect(items).toHaveLength(1)
      expect(items[0].id).toBe(planned.id)
      expect(items[0].sourceType).toBe('product')
    })

    it('adds a new already-bought product line for an off-list scan (impulse buy)', async () => {
      const user = await createTestUser('scan-impulse')
      const food = await createTestFood('ITestShopping Bread')
      const product = await createProduct({
        name: 'ITestShopping Artisan Loaf',
        barcode: '0002223334445',
        parentFoodId: food.id,
        calories: 90, protein: 3, carbs: 18, fat: 1, fiber: 1,
        servingSize: 1, servingUnit: 'loaf', measurements: [{ unit: 'loaf' }],
      })

      const result = await scanToBuyShoppingListItem(user.id, product.id)

      expect(result!.outcome).toBe('impulse')
      expect(result!.item.sourceType).toBe('product')
      expect(result!.item.status).toBe('bought')
      expect(result!.item.product?.id).toBe(product.id)
      expect(result!.item.amount).toBe(1)
      expect(result!.item.unit).toBe('loaf')

      const items = await getShoppingListItems(user.id)
      expect(items).toHaveLength(1)
    })

    it('checks off a planned product line for the same product without duplicating it', async () => {
      const user = await createTestUser('scan-checked')
      const product = await createProduct({
        name: 'ITestShopping Cola',
        barcode: '0003334445556',
        calories: 140, protein: 0, carbs: 39, fat: 0, fiber: 0,
        servingSize: 1, servingUnit: 'can', measurements: [{ unit: 'can' }],
      })

      const planned = await createShoppingListProductItem({ userId: user.id, productId: product.id, amount: 3, unit: 'can' })

      const result = await scanToBuyShoppingListItem(user.id, product.id)

      expect(result!.outcome).toBe('checked')
      expect(result!.item.id).toBe(planned.id)
      expect(result!.item.status).toBe('bought')
      // The quantity is untouched — a scan check-off doesn't change what was planned.
      expect(result!.item.amount).toBe(3)

      const items = await getShoppingListItems(user.id)
      expect(items).toHaveLength(1)
    })

    it('returns null for a product that does not exist', async () => {
      const user = await createTestUser('scan-missing')
      expect(await scanToBuyShoppingListItem(user.id, 999_999_999)).toBeNull()
    })

    it('keeps the upgraded product reference when the line is later un-checked', async () => {
      const user = await createTestUser('scan-uncheck')
      const food = await createTestFood('ITestShopping Yogurt')
      const product = await createProduct({
        name: 'ITestShopping Chobani Yogurt',
        barcode: '0004445556667',
        parentFoodId: food.id,
        calories: 100, protein: 12, carbs: 6, fat: 0, fiber: 0,
        servingSize: 1, servingUnit: 'cup', measurements: [{ unit: 'cup' }],
      })

      const planned = await createShoppingListFoodItem({ userId: user.id, foodId: food.id, amount: 1, unit: 'g' })
      const upgraded = await scanToBuyShoppingListItem(user.id, product.id)
      expect(upgraded!.outcome).toBe('upgraded')

      // Un-checking is non-destructive: the line stays a Product line (no revert to Food).
      await updateShoppingListItemStatus(planned.id, user.id, 'to_buy')

      const items = await getShoppingListItems(user.id)
      expect(items).toHaveLength(1)
      expect(items[0].id).toBe(planned.id)
      expect(items[0].sourceType).toBe('product')
      expect(items[0].status).toBe('to_buy')
      expect(items[0].product?.id).toBe(product.id)
    })
  })
})
