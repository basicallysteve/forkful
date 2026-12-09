import { describe, it, expect, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { createFood, updateFood, getFoodById, FoodHierarchyError } from './foods'
import type { Food } from '@forkful/core/types/Food'

const databaseUrl = process.env.DATABASE_URL || `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`
const pool = new Pool({ connectionString: databaseUrl })

// Hard cleanup on purpose: deleteFood is a soft delete (ADR-0034). Alternative names cascade.
async function cleanup() {
  await pool.query(`DELETE FROM "foods" WHERE name LIKE 'ITest%'`)
}

const base: Omit<Food, 'id' | 'name'> = {
  calories: 100, protein: 1, carbs: 2, fat: 3, fiber: 4, servingSize: 100, servingUnit: 'g', measurements: [],
}

function parentFood(name: string) {
  return createFood({
    name, isParent: true, calories: null, protein: null, carbs: null, fat: null, fiber: null,
    servingSize: 1, servingUnit: 'g', measurements: [],
  })
}

afterEach(cleanup)
afterAll(async () => {
  await cleanup()
  await pool.end()
})

describe('food hierarchy (integration)', () => {

  it('sets a child under a Parent Food and returns parentFoodId', async () => {
    const parent = await parentFood('ITest Chicken')
    const child = await createFood({ ...base, name: 'ITest Chicken Thigh' })
    await updateFood(child.id, { parentFoodId: parent.id })
    const fetched = await getFoodById(child.id)
    expect(fetched?.parentFoodId).toBe(parent.id)
    expect((await getFoodById(parent.id))?.isParent).toBe(true)
  })

  it('refuses a parent on an is_parent row', async () => {
    const parent = await parentFood('ITest Beef')
    const other = await parentFood('ITest Meat')
    await expect(updateFood(parent.id, { parentFoodId: other.id })).rejects.toMatchObject({ kind: 'invalid' })
    await expect(
      pool.query(`UPDATE foods SET parent_food_id = $1 WHERE id = $2`, [other.id, parent.id]),
    ).rejects.toThrow()
  })

  it('refuses null calories on a non-parent Food (check constraint)', async () => {
    await expect(
      pool.query(`INSERT INTO foods (name, calories, serving_size) VALUES ('ITest NoCalories', NULL, 1)`),
    ).rejects.toThrow()
  })

  it('throws invalid when the parent is a Child Food (third level)', async () => {
    const parent = await parentFood('ITest Pork')
    const child = await createFood({ ...base, name: 'ITest Pork Chop', parentFoodId: parent.id })
    const grandchild = await createFood({ ...base, name: 'ITest Thick Pork Chop' })
    const err = await updateFood(grandchild.id, { parentFoodId: child.id }).catch((e) => e)
    expect(err).toBeInstanceOf(FoodHierarchyError)
    expect(err.kind).toBe('invalid')
  })

  it('throws invalid when the Default Child is not one of the parent\'s children', async () => {
    const parent = await parentFood('ITest Rice')
    const mine = await createFood({ ...base, name: 'ITest Basmati', parentFoodId: parent.id })
    const stranger = await createFood({ ...base, name: 'ITest Stranger' })
    await expect(updateFood(parent.id, { defaultChildFoodId: stranger.id })).rejects.toMatchObject({ kind: 'invalid' })
    const ok = await updateFood(parent.id, { defaultChildFoodId: mine.id })
    expect(ok?.defaultChildFoodId).toBe(mine.id)
  })

  it('refuses to demote a Parent Food that still has live children, but allows it once they are deleted', async () => {
    const parent = await parentFood('ITest Demote')
    const child = await createFood({ ...base, name: 'ITest Demote Child', parentFoodId: parent.id })
    await expect(updateFood(parent.id, { isParent: false, calories: 1, protein: 1, carbs: 1, fat: 1, fiber: 1 }))
      .rejects.toBeInstanceOf(FoodHierarchyError)
    await pool.query(`UPDATE foods SET date_deleted = now() WHERE id = $1`, [child.id])
    const ok = await updateFood(parent.id, { isParent: false, calories: 1, protein: 1, carbs: 1, fat: 1, fiber: 1 })
    expect(ok?.isParent).toBe(false)
  })

  it('refuses to detach or reparent the Default Child until the default is cleared', async () => {
    const parent = await parentFood('ITest Default Parent')
    const other = await parentFood('ITest Other Parent')
    const child = await createFood({ ...base, name: 'ITest Default Kid', parentFoodId: parent.id })
    await updateFood(parent.id, { defaultChildFoodId: child.id })
    await expect(updateFood(child.id, { parentFoodId: null })).rejects.toBeInstanceOf(FoodHierarchyError)
    await expect(updateFood(child.id, { parentFoodId: other.id })).rejects.toBeInstanceOf(FoodHierarchyError)
    expect((await getFoodById(child.id))?.parentFoodId).toBe(parent.id)
    await updateFood(parent.id, { defaultChildFoodId: null })
    const moved = await updateFood(child.id, { parentFoodId: other.id })
    expect(moved?.parentFoodId).toBe(other.id)
  })
})

describe('food_alternative_names (integration)', () => {
  it('refuses the same name twice for one food, ignoring case, but allows it on another food', async () => {
    const a = await createFood({ ...base, name: 'ITest Ground Beef' })
    const b = await createFood({ ...base, name: 'ITest Mince' })
    const insert = (foodId: number, name: string) =>
      pool.query(`INSERT INTO food_alternative_names (food_id, name, source) VALUES ($1, $2, 'sheet')`, [foodId, name])
    await insert(a.id, 'Hamburger Meat')
    await expect(insert(a.id, 'hamburger meat')).rejects.toThrow()
    await insert(b.id, 'Hamburger Meat')
  })

  it('deletes the names with their food', async () => {
    const a = await createFood({ ...base, name: 'ITest Cascade' })
    await pool.query(`INSERT INTO food_alternative_names (food_id, name, source) VALUES ($1, 'x', 'rename')`, [a.id])
    await pool.query(`DELETE FROM foods WHERE id = $1`, [a.id])
    const { rows } = await pool.query(`SELECT 1 FROM food_alternative_names WHERE food_id = $1`, [a.id])
    expect(rows).toHaveLength(0)
  })
})
