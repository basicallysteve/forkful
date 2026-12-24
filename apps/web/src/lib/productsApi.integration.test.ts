import { describe, it, expect, vi, beforeEach, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { DELETE } from '../../app/api/products/[slug]/route'
import { getSessionUser, isAdmin } from '@/lib/auth'
import { createProduct, getProductBySlug } from '@/lib/products'

vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn(), isAdmin: vi.fn() }))

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`,
})

const signedIn = { userId: 1, username: 'agent', avatarUrl: null, needsOnboarding: false, passwordResetRequired: false }
const params = (slug: string) => ({ params: Promise.resolve({ slug }) })
const request = () => new Request('http://localhost/api/products/x', { method: 'DELETE' }) as never

describe('DELETE /api/products/[slug] is admin-only (integration)', () => {
  beforeEach(async () => {
    vi.mocked(getSessionUser).mockReset()
    vi.mocked(isAdmin).mockReset()
    await createProduct({
      name: 'ITest Route Cereal',
      calories: 100,
      protein: 1,
      carbs: 20,
      fat: 1,
      fiber: 1,
      servingSize: 1,
      servingUnit: 'g',
    } as never)
  })

  afterEach(async () => {
    await pool.query(`DELETE FROM products WHERE name LIKE 'ITest%'`)
  })

  afterAll(async () => {
    await pool.end()
  })

  it('returns 403 and keeps the product for a signed-in non-admin', async () => {
    vi.mocked(getSessionUser).mockResolvedValue(signedIn)
    vi.mocked(isAdmin).mockReturnValue(false)
    const res = await DELETE(request(), params('itest-route-cereal'))
    expect(res.status).toBe(403)
    expect(await getProductBySlug('itest-route-cereal')).not.toBeNull()
  })

  it('returns 204 and soft-deletes for an admin', async () => {
    vi.mocked(getSessionUser).mockResolvedValue(signedIn)
    vi.mocked(isAdmin).mockReturnValue(true)
    const res = await DELETE(request(), params('itest-route-cereal'))
    expect(res.status).toBe(204)
    expect(await getProductBySlug('itest-route-cereal')).toBeNull()
  })
})
