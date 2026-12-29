import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn().mockResolvedValue({ userId: 1 }) }))
vi.mock('@/lib/recipes', () => ({ getRecipes: vi.fn(), createRecipe: vi.fn() }))
vi.mock('@/lib/TaskRunner', () => ({ taskRunner: { run: <T,>(fn: () => Promise<T>) => fn() } }))
vi.mock('@/lib/logger', () => ({ captureError: vi.fn() }))

import { GET } from './route'
import { getRecipes } from '@/lib/recipes'
import { captureError } from '@/lib/logger'

beforeEach(() => vi.clearAllMocks())

describe('GET /api/recipes when the read fails (#824)', () => {
  it('answers 500 {error} and reports with the recipes area, not 200 []', async () => {
    const boom = new Error('connection refused')
    vi.mocked(getRecipes).mockRejectedValue(boom)
    const res = await GET(new Request('http://localhost/api/recipes'))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Something went wrong' })
    expect(captureError).toHaveBeenCalledWith(boom, expect.objectContaining({ area: 'recipes' }))
  })
})
