import { describe, it, expect, vi, beforeEach } from 'vitest'

const afterCallbacks: Array<() => unknown> = []
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (fn: () => unknown) => { afterCallbacks.push(fn) },
}))

const getSessionUser = vi.fn()
vi.mock('@/lib/auth', () => ({ getSessionUser: (...a: unknown[]) => getSessionUser(...a) }))
const createReviewReport = vi.fn()
vi.mock('@/lib/reviews', () => ({ createReviewReport: (...a: unknown[]) => createReviewReport(...a) }))
vi.mock('@/lib/TaskRunner', () => ({ taskRunner: { run: (fn: () => unknown) => fn() } }))
const recordAdminEvent = vi.fn()
vi.mock('@/lib/adminSignals', () => ({ recordAdminEvent: (...a: unknown[]) => recordAdminEvent(...a) }))
const captureError = vi.fn()
vi.mock('@/lib/logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), captureError: (...a: unknown[]) => captureError(...a) }))

import { POST } from './route'
import { DomainError } from '@/lib/http/domainError'
import { drizzleQueryError, expectNoLeak } from '@/test/dbError'

const ctx = { params: Promise.resolve({ reviewId: '5' }) }
function req(body: unknown) {
  return new Request('http://localhost/api/reviews/5/report', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}
async function flushAfter() {
  for (const fn of afterCallbacks.splice(0)) await fn()
}

beforeEach(() => {
  afterCallbacks.length = 0
  getSessionUser.mockReset().mockResolvedValue({ userId: 1 })
  createReviewReport.mockReset().mockResolvedValue(undefined)
  recordAdminEvent.mockReset().mockResolvedValue(undefined)
  captureError.mockReset()
})

describe('POST /api/reviews/[reviewId]/report', () => {
  it('records one review-report admin event after a report is filed, deferred with after()', async () => {
    const res = await POST(req({ reason: 'spam' }), ctx)
    expect(res.status).toBe(201)
    expect(recordAdminEvent).not.toHaveBeenCalled()
    await flushAfter()
    expect(recordAdminEvent).toHaveBeenCalledTimes(1)
    expect(recordAdminEvent).toHaveBeenCalledWith('review-report')
  })

  it('still answers success when recording the event fails', async () => {
    recordAdminEvent.mockRejectedValue(new Error('db down'))
    const res = await POST(req({ reason: 'spam' }), ctx)
    expect(res.status).toBe(201)
    await expect(flushAfter()).resolves.toBeUndefined()
  })

  it('records no event when the report was not filed', async () => {
    createReviewReport.mockRejectedValue(new DomainError('conflict', "You've already reported this review"))
    const res = await POST(req({ reason: 'spam' }), ctx)
    expect(res.status).toBe(409)
    await flushAfter()
    expect(recordAdminEvent).not.toHaveBeenCalled()
  })

  it('records no event for an invalid reason', async () => {
    const res = await POST(req({ reason: 'nope' }), ctx)
    expect(res.status).toBe(400)
    await flushAfter()
    expect(recordAdminEvent).not.toHaveBeenCalled()
  })

  it('answers 409 with a short friendly message for a duplicate report', async () => {
    createReviewReport.mockRejectedValue(new DomainError('conflict', "You've already reported this review"))
    const res = await POST(req({ reason: 'spam' }), ctx)
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: "You've already reported this review" })
    expect(captureError).not.toHaveBeenCalled()
  })

  it('answers 404 when the review does not exist', async () => {
    createReviewReport.mockRejectedValue(new DomainError('not_found', 'Review not found'))
    const res = await POST(req({ reason: 'spam' }), ctx)
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Review not found' })
  })

  it('answers 500 with a fixed message for a database error, and sends the detail to captureError', async () => {
    const err = drizzleQueryError()
    createReviewReport.mockRejectedValue(err)
    const res = await POST(req({ reason: 'spam' }), ctx)
    expect(res.status).toBe(500)
    const body = await res.json()
    expectNoLeak(body)
    expect(body).toEqual({ error: 'Something went wrong' })
    expect(captureError).toHaveBeenCalledWith(err, expect.objectContaining({ area: 'reviews' }))
    await flushAfter()
    expect(recordAdminEvent).not.toHaveBeenCalled()
  })
})
