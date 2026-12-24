import { describe, it, expect, vi, beforeEach, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { POST } from '../../app/api/products/route'
import { PUT } from '../../app/api/products/[slug]/route'
import { getSessionUser } from '@/lib/auth'
import { createProduct, getProductBySlug } from '@/lib/products'

vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn(), isAdmin: vi.fn() }))

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`,
})

const signedIn = { userId: 1, username: 'agent', avatarUrl: null, needsOnboarding: false, passwordResetRequired: false }
const params = (slug: string) => ({ params: Promise.resolve({ slug }) })
const json = (method: string, body: unknown) =>
  new Request('http://localhost/api/products', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) as never

const newProduct = { name: 'ITest Calories Cereal', calories: 100, protein: 1, carbs: 20, fat: 1, fiber: 1, servingSize: 1, servingUnit: 'g' }

describe('product calories are whole numbers (#633, integration)', () => {
  beforeEach(() => {
    vi.mocked(getSessionUser).mockResolvedValue(signedIn)
  })
  afterEach(async () => {
    await pool.query(`DELETE FROM products WHERE name LIKE 'ITest%'`)
  })
  afterAll(async () => {
    await pool.end()
  })

  it('POST rounds decimal calories', async () => {
    const res = await POST(json('POST', { ...newProduct, calories: 119.5 }))
    expect(res.status).toBe(201)
    expect((await getProductBySlug('itest-calories-cereal'))?.calories).toBe(120)
  })

  it('PUT rounds decimal calories', async () => {
    await createProduct(newProduct as never)
    const res = await PUT(json('PUT', { calories: 119.5 }), params('itest-calories-cereal'))
    expect(res.status).toBe(200)
    expect((await getProductBySlug('itest-calories-cereal'))?.calories).toBe(120)
  })

  it.each([['abc'], [-1], [1e12]])('PUT returns 400, not 500, for calories %s', async (calories) => {
    await createProduct(newProduct as never)
    const res = await PUT(json('PUT', { calories }), params('itest-calories-cereal'))
    expect(res.status).toBe(400)
    expect((await getProductBySlug('itest-calories-cereal'))?.calories).toBe(100)
  })

  it.each([['abc'], [-1]])('POST returns 400, not 500, for calories %s', async (calories) => {
    const res = await POST(json('POST', { ...newProduct, calories }))
    expect(res.status).toBe(400)
  })
})
