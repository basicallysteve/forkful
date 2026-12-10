import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest'
import { DELETE, PUT } from './route'
import { getSessionUser, isAdmin } from '@/lib/auth'
import { getProductBySlug, updateProduct, deleteProduct } from '@/lib/products'

vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn(), isAdmin: vi.fn() }))
vi.mock('@/lib/products', () => ({ getProductBySlug: vi.fn(), updateProduct: vi.fn(), deleteProduct: vi.fn() }))
vi.mock('@/lib/TaskRunner', () => ({ taskRunner: { run: vi.fn((fn: () => unknown) => fn()) } }))

const ctx = { params: Promise.resolve({ slug: 'oats' }) }
const req = (method: string, body?: unknown) => new Request('http://localhost/api/products/oats', {
  method,
  headers: { 'Content-Type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body),
}) as never

// Pins today's behaviour so the error-seam refactor (#497) cannot change it.
describe('/api/products/[slug] errors (characterization)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (getSessionUser as Mock).mockResolvedValue({ userId: 7 });
    (isAdmin as Mock).mockReturnValue(true);
    (getProductBySlug as Mock).mockResolvedValue({ id: 5 })
  })

  it('DELETE returns 409 with the library message when the product is in a pantry', async () => {
    (deleteProduct as Mock).mockRejectedValue(new Error('Cannot delete a product that is currently in the pantry'))
    const res = await DELETE(req('DELETE'), ctx)
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'Cannot delete a product that is currently in the pantry' })
  })

  it('DELETE returns 204 on success', async () => {
    (deleteProduct as Mock).mockResolvedValue(true)
    expect((await DELETE(req('DELETE'), ctx)).status).toBe(204)
  })

  it('DELETE returns 403 for a non-admin and 404 for an unknown slug', async () => {
    (isAdmin as Mock).mockReturnValue(false)
    expect((await DELETE(req('DELETE'), ctx)).status).toBe(403);
    (isAdmin as Mock).mockReturnValue(true);
    (getProductBySlug as Mock).mockResolvedValue(null)
    expect((await DELETE(req('DELETE'), ctx)).status).toBe(404)
  })

  it('PUT returns 404 when the product disappears mid-update', async () => {
    (updateProduct as Mock).mockResolvedValue(null)
    const res = await PUT(req('PUT', { name: 'x' }), ctx)
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Not found' })
  })
})
