import { describe, it, expect, afterEach, afterAll } from 'vitest'
import { Pool } from 'pg'
import { signUp } from './users'
import { getProducts } from './products'
import { searchLoggables, createFoodLogEntry } from './foodLog'

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`,
})

let seq = 0
// Direct insert: products.slug is unique and createProduct derives it from the name, so same-name variants need their own.
async function makeProduct(name: string, externalId?: string): Promise<{ id: number }> {
  const slug = `itestcol-${Date.now()}-${seq++}`
  const { rows } = await pool.query(
    `INSERT INTO products (name, slug, external_id, calories, protein, carbs, fat, fiber, serving_size, serving_unit, measurements)
     VALUES ($1, $2, $3, 100, 5, 10, 2, 0, 1, 'cup', '[{"unit":"cup"}]') RETURNING id`,
    [name, slug, externalId ?? null],
  )
  return { id: rows[0].id }
}

const newUser = (n: string) =>
  signUp({ username: `itestcol${n}`, email: `itestcol${n}@test.com`, password: 'password123', cuisinePreferences: [], dietaryRestrictions: [] })

describe('product search: alphabetical, collapsed by name, capped (#574)', () => {
  afterEach(async () => {
    await pool.query(`DELETE FROM users WHERE username LIKE 'itestcol%'`)
    await pool.query(`DELETE FROM products WHERE name ILIKE 'itestcol%'`)
  })
  afterAll(async () => { await pool.end() })

  it('collapses duplicate names to the newest record with a variant count', async () => {
    await makeProduct('ITestCol Zzq Milk', '1001')
    const newest = await makeProduct('itestcol zzq milk', '2002')
    await makeProduct('ITestCol Zzq Milk', '1500')
    await makeProduct('ITestCol Zzq Oats', '7')
    const list = await getProducts({ search: 'itestcol zzq' })
    expect(list.map((r) => r.name.toLowerCase())).toEqual(['itestcol zzq milk', 'itestcol zzq oats'])
    expect(list[0].id).toBe(newest.id)
    expect(list[0].variantCount).toBe(3)
    expect(list[1].variantCount).toBe(1)
  })

  it('prefers the variant the user has logged over a newer one', async () => {
    const used = await makeProduct('ITestCol Zzw Bread', '10')
    await makeProduct('ITestCol Zzw Bread', '9999')
    const user = await newUser('1')
    await createFoodLogEntry({ userId: Number(user.id), productId: used.id, amount: 1, unit: 'cup', logDate: '2026-12-01', mealSlot: 'Breakfast' })
    const { products } = await searchLoggables(Number(user.id), 'itestcol zzw')
    expect(products).toHaveLength(1)
    expect(products[0].id).toBe(used.id)
    expect(products[0].variantCount).toBe(2)
  })

  it('returns at most 20 groups in name order', async () => {
    for (let i = 0; i < 25; i++) await makeProduct(`ITestCol Zzk item ${String(i).padStart(2, '0')}`, String(i))
    const list = await getProducts({ search: 'itestcol zzk' })
    expect(list).toHaveLength(20)
    expect(list[0].name).toBe('ITestCol Zzk item 00')
    const user = await newUser('2')
    const { products } = await searchLoggables(Number(user.id), 'itestcol zzk')
    expect(products).toHaveLength(20)
  })
})
