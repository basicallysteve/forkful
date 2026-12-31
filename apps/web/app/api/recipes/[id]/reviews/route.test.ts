import { describe, it, expect, vi, beforeEach } from 'vitest'

const getSessionUser = vi.fn()
vi.mock('@/lib/auth', () => ({ getSessionUser: (...a: unknown[]) => getSessionUser(...a) }))
const createReview = vi.fn()
vi.mock('@/lib/reviews', () => ({ createReview: (...a: unknown[]) => createReview(...a), getReviewsForRecipe: vi.fn() }))
vi.mock('@/lib/recipes', () => ({ getRecipeByShortId: vi.fn().mockResolvedValue({ id: 9 }) }))
vi.mock('@/lib/TaskRunner', () => ({ taskRunner: { run: (fn: () => unknown) => fn() } }))
const captureError = vi.fn()
vi.mock('@/lib/logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), captureError: (...a: unknown[]) => captureError(...a) }))

import { POST } from './route'
import { DomainError } from '@/lib/http/domainError'
import { drizzleQueryError, expectNoLeak } from '@/test/dbError'

const ctx = { params: Promise.resolve({ id: 'abc12345' }) }
const req = () => new Request('http://localhost/api/recipes/abc12345/reviews', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ rating: 5, body: 'Great' }),
})

beforeEach(() => {
  getSessionUser.mockReset().mockResolvedValue({ userId: 1 })
  createReview.mockReset()
  captureError.mockReset()
})

describe('POST /api/recipes/[id]/reviews', () => {
  it('answers 400 with the message when the recipe cannot be reviewed', async () => {
    createReview.mockRejectedValue(new DomainError('invalid', 'Users cannot review their own recipes'))
    const res = await POST(req(), ctx)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Users cannot review their own recipes' })
  })

  it('answers 409 with a friendly message when the user already reviewed it', async () => {
    createReview.mockRejectedValue(new DomainError('conflict', "You've already reviewed this recipe"))
    const res = await POST(req(), ctx)
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: "You've already reviewed this recipe" })
  })

  it('answers 500 with a fixed message for a database error, and sends the detail to captureError', async () => {
    const err = drizzleQueryError()
    createReview.mockRejectedValue(err)
    const res = await POST(req(), ctx)
    expect(res.status).toBe(500)
    const body = await res.json()
    expectNoLeak(body)
    expect(body).toEqual({ error: 'Something went wrong' })
    expect(captureError).toHaveBeenCalledWith(err, expect.objectContaining({ area: 'reviews' }))
  })
})
