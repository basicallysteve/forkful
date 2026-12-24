import { describe, it, expect, vi, beforeEach, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { GET } from '../../app/api/products/barcode/[code]/route'
import { getSessionUser } from '@/lib/auth'
import { getOpenFoodFactsProduct } from '@/lib/openFoodFacts'
import { createProduct, updateProduct, deleteProduct } from '@/lib/products'

vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn() }))
vi.mock('@/lib/openFoodFacts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/openFoodFacts')>()),
  getOpenFoodFactsProduct: vi.fn(),
}))

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`,
})

const base = {
  calories: 100,
  protein: 1,
  carbs: 20,
  fat: 1,
  fiber: 1,
  servingSize: 1,
  servingUnit: 'g',
} as const

describe('product slugs are unique across same-named products (integration)', () => {
  beforeEach(() => {
    vi.mocked(getSessionUser).mockReset()
    vi.mocked(getOpenFoodFactsProduct).mockReset()
  })

  afterEach(async () => {
    await pool.query(`DELETE FROM products WHERE name LIKE 'ITest%'`)
  })

  afterAll(async () => {
    await pool.end()
  })

  it('gives later same-named products the next free suffix', async () => {
    const a = await createProduct({ ...base, name: 'ITest Slug Oats' } as never)
    const b = await createProduct({ ...base, name: 'ITest Slug Oats' } as never)
    const c = await createProduct({ ...base, name: 'ITest Slug Oats' } as never)
    expect(a.slug).toBe('itest-slug-oats')
    expect(b.slug).toBe('itest-slug-oats-2')
    expect(c.slug).toBe('itest-slug-oats-3')
    expect(b.name).toBe('ITest Slug Oats')
  })

  it('treats soft-deleted rows as taken', async () => {
    const a = await createProduct({ ...base, name: 'ITest Slug Deleted' } as never)
    await deleteProduct(a.id)
    const b = await createProduct({ ...base, name: 'ITest Slug Deleted' } as never)
    expect(b.slug).toBe('itest-slug-deleted-2')
  })

  it('survives concurrent creates of the same name', async () => {
    const results = await Promise.all(
      Array.from({ length: 4 }, () => createProduct({ ...base, name: 'ITest Slug Race' } as never)),
    )
    expect(new Set(results.map(r => r.slug)).size).toBe(4)
  })

  it('picks a free slug when a rename collides, and keeps its own slug when renamed to the same name', async () => {
    await createProduct({ ...base, name: 'ITest Slug Rename A' } as never)
    const b = await createProduct({ ...base, name: 'ITest Slug Rename B' } as never)
    const renamed = await updateProduct(b.id, { name: 'ITest Slug Rename A' })
    expect(renamed?.slug).toBe('itest-slug-rename-a-2')
    const same = await updateProduct(b.id, { name: 'ITest Slug Rename A' })
    expect(same?.slug).toBe('itest-slug-rename-a-2')
  })

  it('barcode lookup returns 201 when the OFF product name clashes with an existing product', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ userId: 1, username: 'agent', avatarUrl: null, needsOnboarding: false, passwordResetRequired: false })
    await createProduct({ ...base, name: 'ITest Slug Granola' } as never)
    vi.mocked(getOpenFoodFactsProduct).mockResolvedValue({
      code: '9990000557001',
      product_name: 'ITest Slug Granola',
      nutriments: { 'energy-kcal_100g': 400 },
      serving_size: '40 g',
      serving_quantity: 40,
    })
    const res = await GET(new Request('http://localhost/api/products/barcode/9990000557001') as never, {
      params: Promise.resolve({ code: '9990000557001' }),
    })
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.slug).toBe('itest-slug-granola-2')
    expect(body.barcode).toBe('9990000557001')
  })
})
