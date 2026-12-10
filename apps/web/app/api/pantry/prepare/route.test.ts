import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest'
import { POST } from './route'
import { getSessionUser } from '@/lib/auth'
import { createPreparedMeal } from '@/lib/pantry'
import { captureError } from '@/lib/logger'
import { DomainError } from '@/lib/http/errors'

vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn() }))
vi.mock('@/lib/pantry', () => ({ createPreparedMeal: vi.fn(), getIngredientPantryMatches: vi.fn() }))
vi.mock('@/lib/logger', () => ({ captureError: vi.fn() }))
vi.mock('@/lib/TaskRunner', () => ({ taskRunner: { run: vi.fn((fn: () => unknown) => fn()) } }))

function post(body: Record<string, unknown> = {}) {
  return POST(new Request('http://localhost/api/pantry/prepare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipeShortId: 'abc', servings: 2, skipDeduction: true, deductions: [], ...body }),
  }))
}

// Pins today's behaviour so the error-seam refactor (#497) cannot change it.
describe('POST /api/pantry/prepare (characterization)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (getSessionUser as Mock).mockResolvedValue({ userId: 7 })
  })

  it('returns 401 when signed out', async () => {
    (getSessionUser as Mock).mockResolvedValue(null)
    const res = await post()
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'Unauthorized' })
  })

  it.each([
    [{ recipeShortId: '' }, 'recipeShortId is required'],
    [{ servings: 0 }, 'servings must be a positive number'],
    [{ expirationDate: 'nope' }, 'Invalid expirationDate'],
  ])('returns 400 for invalid input %j', async (extra, error) => {
    const res = await post(extra)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error })
  })

  it('returns 201 with the created item', async () => {
    (createPreparedMeal as Mock).mockResolvedValue({ id: 1 })
    const res = await post()
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ id: 1 })
  })

  it('maps "Recipe not found" to 404', async () => {
    (createPreparedMeal as Mock).mockRejectedValue(new DomainError('not_found', 'Recipe not found'))
    const res = await post()
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Recipe not found' })
  })
})

describe('POST /api/pantry/prepare unknown and malformed (error seam, #497)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (getSessionUser as Mock).mockResolvedValue({ userId: 7 })
  })

  it('answers an unknown error with a 500 JSON body and reports it', async () => {
    const boom = new Error('connection refused');
    (createPreparedMeal as Mock).mockRejectedValue(boom)
    const res = await post()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Something went wrong' })
    expect(captureError).toHaveBeenCalledWith(boom, expect.objectContaining({ area: 'pantry' }))
  })

  it('answers a malformed JSON body with a 400', async () => {
    const res = await POST(new Request('http://localhost/api/pantry/prepare', { method: 'POST', body: '{nope' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Invalid JSON body' })
  })
})
