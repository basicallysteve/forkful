import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockJoin = vi.fn()
const mockAdd = vi.fn()
const afterCallbacks: Array<() => unknown> = []

vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (fn: () => unknown) => { afterCallbacks.push(fn) },
}))
vi.mock('@/db', () => ({ db: {} }))
vi.mock('@/lib/TaskRunner', () => ({ taskRunner: { run: (fn: () => unknown) => fn() } }))
vi.mock('@/lib/waitlist', async () => {
  const actual = await vi.importActual<typeof import('@/lib/waitlist')>('@/lib/waitlist')
  return { ...actual, joinWaitlist: (...args: unknown[]) => mockJoin(...args) }
})
vi.mock('@/lib/email', () => ({ sendWaitlistNotificationEmail: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/waitlistLimits', () => ({
  checkWaitlistRateLimit: vi.fn().mockResolvedValue({ limited: false }),
  waitlistEmailCapReached: vi.fn().mockResolvedValue(false),
}))
vi.mock('@/lib/resendContacts', () => ({
  safeAddContact: (...a: unknown[]) => mockAdd(...a),
}))

import { POST } from './route'

const req = (body: unknown) => new Request('http://localhost/api/waitlist', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})
async function flushAfter() {
  for (const fn of afterCallbacks.splice(0)) await fn()
}

beforeEach(() => {
  afterCallbacks.length = 0
  mockJoin.mockReset()
  mockAdd.mockReset().mockResolvedValue(undefined)
})

describe('POST /api/waitlist adds opted-in entries to Resend', () => {
  it('adds a new opted-in entry (normalized email) after the response', async () => {
    mockJoin.mockResolvedValue({ created: true })
    const res = await POST(req({ email: ' Sam@Example.com ', name: 'Sam', marketingEmailOptIn: true }))
    expect(res.status).toBe(200)
    expect(mockAdd).not.toHaveBeenCalled()
    await flushAfter()
    expect(mockAdd).toHaveBeenCalledTimes(1)
    expect(mockAdd).toHaveBeenCalledWith({ email: 'sam@example.com', name: 'Sam' })
  })

  it('does not add an entry that did not opt in', async () => {
    mockJoin.mockResolvedValue({ created: true })
    await POST(req({ email: 'sam@example.com', marketingEmailOptIn: false }))
    await flushAfter()
    expect(mockAdd).not.toHaveBeenCalled()
  })

  it('does not add a duplicate join', async () => {
    mockJoin.mockResolvedValue({ created: false })
    await POST(req({ email: 'sam@example.com', marketingEmailOptIn: true }))
    await flushAfter()
    expect(mockAdd).not.toHaveBeenCalled()
  })

  it('a failing Resend call never breaks the response or the deferred work', async () => {
    mockJoin.mockResolvedValue({ created: true })
    mockAdd.mockRejectedValue(new Error('resend down'))
    const res = await POST(req({ email: 'sam@example.com', marketingEmailOptIn: true }))
    expect(res.status).toBe(200)
    await expect(flushAfter()).resolves.toBeUndefined()
  })
})
