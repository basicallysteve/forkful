import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { GET } from './route'
import { getSessionUser } from '@/lib/auth'
import { getOpenFoodFactsProduct } from '@/lib/openFoodFacts'
import { captureError } from '@/lib/logger'

vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn() }))
vi.mock('@/lib/openFoodFacts', () => ({ getOpenFoodFactsProduct: vi.fn() }))
vi.mock('@/lib/logger', () => ({ captureError: vi.fn() }))

const call = (code: string) =>
  GET(new NextRequest(`http://localhost/api/openfoodfacts/barcode/${code}`), {
    params: Promise.resolve({ code }),
  })

describe('GET /api/openfoodfacts/barcode/[code]', () => {
  beforeEach(() => vi.clearAllMocks())

  it('returns 401 and never calls Open Food Facts without a session', async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null)
    const res = await call('012345678905')
    expect(res.status).toBe(401)
    expect(getOpenFoodFactsProduct).not.toHaveBeenCalled()
  })

  it('returns the product when signed in', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ id: 1 } as never)
    vi.mocked(getOpenFoodFactsProduct).mockResolvedValue({ code: '012345678905' } as never)
    const res = await call('012345678905')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ product: { code: '012345678905' } })
  })

  it('returns 404 when not found and 400 for an invalid code, signed in', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ id: 1 } as never)
    vi.mocked(getOpenFoodFactsProduct).mockResolvedValue(null)
    expect((await call('012345678905')).status).toBe(404)
    expect((await call('abc')).status).toBe(400)
  })

  it('uses captureError and returns 502 on upstream failure', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ id: 1 } as never)
    vi.mocked(getOpenFoodFactsProduct).mockRejectedValue(new Error('boom'))
    const res = await call('012345678905')
    expect(res.status).toBe(502)
    expect(captureError).toHaveBeenCalled()
  })
})
