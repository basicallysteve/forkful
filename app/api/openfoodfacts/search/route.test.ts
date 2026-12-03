import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { GET } from './route'
import { getSessionUser } from '@/lib/auth'
import { searchOpenFoodFacts } from '@/lib/openFoodFacts'
import { captureError } from '@/lib/logger'

vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn() }))
vi.mock('@/lib/openFoodFacts', () => ({ searchOpenFoodFacts: vi.fn() }))
vi.mock('@/lib/logger', () => ({ captureError: vi.fn() }))

const req = (qs: string) => new NextRequest(`http://localhost/api/openfoodfacts/search?${qs}`)

describe('GET /api/openfoodfacts/search', () => {
  beforeEach(() => vi.clearAllMocks())

  it('returns 401 and never calls Open Food Facts without a session', async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null)
    const res = await GET(req('q=apple'))
    expect(res.status).toBe(401)
    expect(searchOpenFoodFacts).not.toHaveBeenCalled()
  })

  it('returns products when signed in', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ id: 1 } as never)
    vi.mocked(searchOpenFoodFacts).mockResolvedValue([{ code: '1' }] as never)
    const res = await GET(req('q=apple'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ products: [{ code: '1' }] })
  })

  it('uses captureError (not console.error) and returns 502 on upstream failure', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ id: 1 } as never)
    vi.mocked(searchOpenFoodFacts).mockRejectedValue(new Error('boom'))
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await GET(req('q=apple'))
    expect(res.status).toBe(502)
    expect(captureError).toHaveBeenCalled()
    expect(spy).not.toHaveBeenCalled()
  })
})
