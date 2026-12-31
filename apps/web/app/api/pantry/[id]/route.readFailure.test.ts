import { describe, it, expect, vi, beforeEach } from 'vitest'
import { GET } from './route'
import { getPantryItemById } from '@/lib/pantry'
import { captureError } from '@/lib/logger'

vi.mock('@/lib/pantry', () => ({ getPantryItemById: vi.fn(), updatePantryItem: vi.fn(), deletePantryItem: vi.fn() }))
vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn().mockResolvedValue({ userId: 1 }) }))
vi.mock('@/lib/logger', () => ({ captureError: vi.fn() }))

beforeEach(() => vi.clearAllMocks())

describe('GET /api/pantry/[id] when the read fails (#824)', () => {
  it('answers 500 {error} and reports with the pantry area, not 404', async () => {
    const boom = new Error('connection refused')
    vi.mocked(getPantryItemById).mockRejectedValue(boom)
    const res = await GET(new Request('http://localhost/api/pantry/1'), { params: Promise.resolve({ id: '1' }) })
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Something went wrong' })
    expect(captureError).toHaveBeenCalledWith(boom, expect.objectContaining({ area: 'pantry' }))
  })
})
