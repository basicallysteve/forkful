import { describe, it, expect, afterEach, afterAll } from 'vitest'
import { Pool } from 'pg'
import { signUp } from './users'
import { createProduct, getProducts } from './products'
import { searchLoggables } from './foodLog'

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`,
})

function makeProduct(name: string) {
  return createProduct({
    name, calories: 100, protein: 5, carbs: 10, fat: 2, fiber: 0,
    servingSize: 1, servingUnit: 'cup', measurements: [{ unit: 'cup' }],
  })
}

async function seed() {
  // These sort alphabetically before the exact match, so name order would put the exact match last.
  for (let i = 0; i < 25; i++) await makeProduct(`ITestKnn A long padded name number ${String(i).padStart(2, '0')} zzkq`)
  await makeProduct('ITestKnn zzkq')
}

describe('product search ranks by trigram distance and caps (#574)', () => {
  afterEach(async () => {
    await pool.query(`DELETE FROM users WHERE username LIKE 'itestknn%'`)
    await pool.query(`DELETE FROM products WHERE name LIKE 'ITestKnn%'`)
  })
  afterAll(async () => { await pool.end() })

  it('searchLoggables returns the closest product first and at most 20', async () => {
    await seed()
    const user = await signUp({ username: 'itestknn1', email: 'itestknn1@test.com', password: 'password123', cuisinePreferences: [], dietaryRestrictions: [] })
    const { products } = await searchLoggables(Number(user.id), 'ITestKnn zzkq')
    expect(products.length).toBe(20)
    expect(products[0].name).toBe('ITestKnn zzkq')
  })

  it('getProducts returns the closest product first and at most 20', async () => {
    await seed()
    const list = await getProducts({ search: 'ITestKnn zzkq' })
    expect(list.length).toBe(20)
    expect(list[0].name).toBe('ITestKnn zzkq')
  })
})
