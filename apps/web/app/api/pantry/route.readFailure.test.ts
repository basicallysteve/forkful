import { describe, it, expect, vi, beforeEach } from 'vitest'
import { GET } from './route'
import { getPantryItems } from '@/lib/pantry'
import { captureError } from '@/lib/logger'

vi.mock('@/lib/pantry', () => ({ getPantryItems: vi.fn(), createPantryItem: vi.fn(), deletePantryItems: vi.fn() }))
vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn().mockResolvedValue({ userId: 1 }) }))
vi.mock('@/lib/logger', () => ({ captureError: vi.fn() }))

beforeEach(() => vi.clearAllMocks())

describe('GET /api/pantry when the read fails (#824)', () => {
  it('answers 500 {error} and reports with the pantry area, not 200 []', async () => {
    const boom = new Error('connection refused')
    vi.mocked(getPantryItems).mockRejectedValue(boom)
    const res = await GET(new Request('http://localhost/api/pantry'))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Something went wrong' })
    expect(captureError).toHaveBeenCalledWith(boom, expect.objectContaining({ area: 'pantry' }))
  })
})
