import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

const mockFoods = vi.fn()
const mockBranded = vi.fn()
const mockLogWarn = vi.fn()
const mockCaptureError = vi.fn()
const mockSession = vi.fn()

vi.mock('@/lib/usda', async () => {
  const actual = await vi.importActual<typeof import('@/lib/usda')>('@/lib/usda')
  return {
    ...actual,
    searchUSDAFoods: (...a: unknown[]) => mockFoods(...a),
    searchUSDABranded: (...a: unknown[]) => mockBranded(...a),
  }
})
vi.mock('@/lib/auth', () => ({ getSessionUser: () => mockSession() }))
vi.mock('@/lib/logger', () => ({
  logWarn: (...a: unknown[]) => mockLogWarn(...a),
  captureError: (...a: unknown[]) => mockCaptureError(...a),
}))

import { GET } from './route'

const req = (q: string, type = 'branded') =>
  new NextRequest(`http://localhost/api/usda/search?q=${encodeURIComponent(q)}&type=${type}`)

describe('GET /api/usda/search', () => {
  const original = process.env.USDA_API_KEY
  beforeEach(() => {
    mockFoods.mockReset().mockResolvedValue([{ fdcId: 1 }])
    mockBranded.mockReset().mockResolvedValue([{ fdcId: 2 }])
    mockLogWarn.mockReset()
    mockCaptureError.mockReset()
    mockSession.mockReset().mockResolvedValue({ id: 1 })
  })
  afterEach(() => {
    if (original === undefined) delete process.env.USDA_API_KEY
    else process.env.USDA_API_KEY = original
  })

  describe('without a session', () => {
    beforeEach(() => {
      process.env.USDA_API_KEY = 'test-key'
      mockSession.mockResolvedValue(null)
    })

    it('returns 401 and never calls USDA', async () => {
      const res = await GET(req('apple', 'all'))
      expect(res.status).toBe(401)
      expect(mockFoods).not.toHaveBeenCalled()
      expect(mockBranded).not.toHaveBeenCalled()
    })
  })

  describe('without USDA_API_KEY', () => {
    beforeEach(() => { delete process.env.USDA_API_KEY })

    it('returns 503 with an unavailable body and empty results', async () => {
      const res = await GET(req('apple'))
      expect(res.status).toBe(503)
      expect(await res.json()).toEqual({ unavailable: true, foods: [], products: [] })
    })

    it('does not call USDA and raises no Sentry exception', async () => {
      await GET(req('apple'))
      expect(mockFoods).not.toHaveBeenCalled()
      expect(mockBranded).not.toHaveBeenCalled()
      expect(mockCaptureError).not.toHaveBeenCalled()
    })

    it('logs one constant warning with no attributes', async () => {
      await GET(req('apple'))
      expect(mockLogWarn).toHaveBeenCalledTimes(1)
      expect(mockLogWarn).toHaveBeenCalledWith('USDA search unavailable: API key not configured')
    })

    it('treats a blank key as missing', async () => {
      process.env.USDA_API_KEY = '   '
      const res = await GET(req('apple'))
      expect(res.status).toBe(503)
    })

    it('still short-circuits short queries with an empty 200', async () => {
      const res = await GET(req('a'))
      expect(res.status).toBe(200)
      expect(mockLogWarn).not.toHaveBeenCalled()
    })
  })

  describe('with USDA_API_KEY', () => {
    beforeEach(() => { process.env.USDA_API_KEY = 'test-key' })

    it('returns results as before without a warning', async () => {
      const res = await GET(req('apple', 'all'))
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ foods: [{ fdcId: 1 }], products: [{ fdcId: 2 }] })
      expect(mockLogWarn).not.toHaveBeenCalled()
    })

    it('still returns 502 and captures the error when USDA fails', async () => {
      mockBranded.mockRejectedValue(new Error('boom'))
      const res = await GET(req('apple'))
      expect(res.status).toBe(502)
      expect(mockCaptureError).toHaveBeenCalledTimes(1)
    })
  })
})
