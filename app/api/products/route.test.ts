import { describe, it, expect, vi, beforeEach } from 'vitest'
import { GET } from './route'
import { getProducts } from '@/lib/products'
import { captureError } from '@/lib/logger'

vi.mock('@/lib/products', () => ({ getProducts: vi.fn(), createProduct: vi.fn() }))
vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn().mockResolvedValue(null) }))
vi.mock('@/lib/logger', () => ({ captureError: vi.fn() }))

beforeEach(() => vi.clearAllMocks())

describe('GET /api/products', () => {
  it('answers 5xx and reports the error when the database fails, not 200 []', async () => {
    const boom = new Error('connection refused')
    vi.mocked(getProducts).mockRejectedValue(boom)
    const res = await GET(new Request('http://localhost/api/products?search=oats'))
    expect(res.status).toBeGreaterThanOrEqual(500)
    expect(captureError).toHaveBeenCalledWith(boom, expect.anything())
  })

  it('still returns the list on success', async () => {
    vi.mocked(getProducts).mockResolvedValue([])
    const res = await GET(new Request('http://localhost/api/products'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual([])
  })
})
