import { describe, it, expect, vi, beforeEach } from 'vitest'
import { GET } from './route'
import { getFoods } from '@/lib/foods'
import { captureError } from '@/lib/logger'

vi.mock('@/lib/foods', () => ({ getFoods: vi.fn(), createFood: vi.fn() }))
vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn(), isAdmin: vi.fn() }))
vi.mock('@/lib/logger', () => ({ captureError: vi.fn() }))

beforeEach(() => vi.clearAllMocks())

describe('GET /api/foods when the read fails (#824)', () => {
  it('answers 500 {error} and reports with the foods area, not 200 []', async () => {
    const boom = new Error('connection refused')
    vi.mocked(getFoods).mockRejectedValue(boom)
    const res = await GET(new Request('http://localhost/api/foods?search=oats'))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Something went wrong' })
    expect(captureError).toHaveBeenCalledWith(boom, expect.objectContaining({ area: 'foods' }))
  })
})
