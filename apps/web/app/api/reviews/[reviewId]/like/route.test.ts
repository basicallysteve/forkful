import { describe, it, expect, vi, beforeEach } from 'vitest'

const getSessionUser = vi.fn()
vi.mock('@/lib/auth', () => ({ getSessionUser: (...a: unknown[]) => getSessionUser(...a) }))
const toggleReviewLike = vi.fn()
vi.mock('@/lib/reviews', () => ({ toggleReviewLike: (...a: unknown[]) => toggleReviewLike(...a) }))
vi.mock('@/lib/TaskRunner', () => ({ taskRunner: { run: (fn: () => unknown) => fn() } }))
const captureError = vi.fn()
vi.mock('@/lib/logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), captureError: (...a: unknown[]) => captureError(...a) }))

import { POST } from './route'
import { DomainError } from '@/lib/http/domainError'
import { drizzleQueryError, expectNoLeak } from '@/test/dbError'

const ctx = { params: Promise.resolve({ reviewId: '5' }) }
const req = () => new Request('http://localhost/api/reviews/5/like', { method: 'POST' })

beforeEach(() => {
  getSessionUser.mockReset().mockResolvedValue({ userId: 1 })
  toggleReviewLike.mockReset().mockResolvedValue({ liked: true })
  captureError.mockReset()
})

describe('POST /api/reviews/[reviewId]/like', () => {
  it('returns the toggled state', async () => {
    const res = await POST(req(), ctx)
    expect(await res.json()).toEqual({ liked: true })
  })

  it('answers 404 for a review that does not exist', async () => {
    toggleReviewLike.mockRejectedValue(new DomainError('not_found', 'Review not found'))
    const res = await POST(req(), ctx)
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Review not found' })
  })

  it('answers 400 with the message for liking your own review', async () => {
    toggleReviewLike.mockRejectedValue(new DomainError('invalid', 'Users cannot like their own reviews'))
    const res = await POST(req(), ctx)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Users cannot like their own reviews' })
  })

  it('answers 500 with a fixed message for a database error, and sends the detail to captureError', async () => {
    const err = drizzleQueryError()
    toggleReviewLike.mockRejectedValue(err)
    const res = await POST(req(), ctx)
    expect(res.status).toBe(500)
    const body = await res.json()
    expectNoLeak(body)
    expect(body).toEqual({ error: 'Something went wrong' })
    expect(captureError).toHaveBeenCalledWith(err, expect.objectContaining({ area: 'reviews' }))
  })
})
