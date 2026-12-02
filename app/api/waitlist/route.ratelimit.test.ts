import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockJoin = vi.fn()
const mockNotify = vi.fn()
const mockCheck = vi.fn()
const mockCapReached = vi.fn()
const mockLogWarn = vi.fn()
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
vi.mock('@/lib/email', () => ({ sendWaitlistNotificationEmail: (...args: unknown[]) => mockNotify(...args) }))
vi.mock('@/lib/waitlistLimits', () => ({
  checkWaitlistRateLimit: (...args: unknown[]) => mockCheck(...args),
  waitlistEmailCapReached: (...args: unknown[]) => mockCapReached(...args),
}))
vi.mock('@/lib/logger', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/logger')>()),
  logWarn: (...args: unknown[]) => mockLogWarn(...args),
}))

import { POST } from './route'

function req(body: unknown, headers: Record<string, string> = {}) {
  return new Request('http://localhost/api/waitlist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
}

async function flushAfter() {
  for (const fn of afterCallbacks.splice(0)) await fn()
}

beforeEach(() => {
  afterCallbacks.length = 0
  mockJoin.mockReset().mockResolvedValue({ created: true })
  mockNotify.mockReset().mockResolvedValue(undefined)
  mockCheck.mockReset().mockResolvedValue({ limited: false })
  mockCapReached.mockReset().mockResolvedValue(false)
  mockLogWarn.mockReset()
})

describe('POST /api/waitlist rate limit (#371)', () => {
  it('answers 429 with Retry-After and creates nothing when the limiter says limited', async () => {
    mockCheck.mockResolvedValue({ limited: true })
    const res = await POST(req({ email: 'sam@example.com' }, { 'x-forwarded-for': '203.0.113.7' }))
    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toBe('3600')
    expect(await res.json()).toEqual({ error: 'Too many requests. Please try again later.' })
    expect(mockJoin).not.toHaveBeenCalled()
    await flushAfter()
    expect(mockNotify).not.toHaveBeenCalled()
  })

  it('uses the first x-forwarded-for entry as the client IP', async () => {
    await POST(req({ email: 'sam@example.com' }, { 'x-forwarded-for': '203.0.113.7, 10.0.0.1' }))
    expect(mockCheck).toHaveBeenCalledWith({ ip: '203.0.113.7', email: 'sam@example.com' })
  })

  it('falls back to x-real-ip', async () => {
    await POST(req({ email: 'sam@example.com' }, { 'x-real-ip': '198.51.100.9' }))
    expect(mockCheck).toHaveBeenCalledWith({ ip: '198.51.100.9', email: 'sam@example.com' })
  })

  it('passes a null IP when no header is present, so the limiter skips the IP bucket', async () => {
    await POST(req({ email: 'sam@example.com' }))
    expect(mockCheck).toHaveBeenCalledWith({ ip: null, email: 'sam@example.com' })
  })

  it('does not spend the limit on an invalid email', async () => {
    const res = await POST(req({ email: 'nope' }))
    expect(res.status).toBe(400)
    expect(mockCheck).not.toHaveBeenCalled()
  })

  it('gives a duplicate the same response as a new entry (the limiter sees both alike)', async () => {
    const first = await POST(req({ email: 'sam@example.com' }))
    mockJoin.mockResolvedValue({ created: false })
    const second = await POST(req({ email: 'sam@example.com' }))
    expect(second.status).toBe(first.status)
    expect(await second.text()).toBe(await first.text())
    expect(mockCheck).toHaveBeenCalledTimes(2)
  })
})

describe('admin notification cap (#371)', () => {
  it('still records the entry and answers success, but sends no email once the cap is reached', async () => {
    mockCapReached.mockResolvedValue(true)
    const res = await POST(req({ email: 'sam@example.com' }))
    expect(res.status).toBe(200)
    expect(mockJoin).toHaveBeenCalledTimes(1)
    await flushAfter()
    expect(mockNotify).not.toHaveBeenCalled()
  })

  it('logs the throttle with a constant message and no email address', async () => {
    mockCapReached.mockResolvedValue(true)
    await POST(req({ email: 'sam@example.com' }))
    await flushAfter()
    expect(mockLogWarn).toHaveBeenCalledWith('Waitlist admin notification skipped: hourly cap reached', { area: 'waitlist' })
  })

  it('sends the email while under the cap', async () => {
    await POST(req({ email: 'sam@example.com' }))
    await flushAfter()
    expect(mockNotify).toHaveBeenCalledTimes(1)
  })

  it('never checks the cap or sends for a duplicate', async () => {
    mockJoin.mockResolvedValue({ created: false })
    await POST(req({ email: 'sam@example.com' }))
    await flushAfter()
    expect(mockCapReached).not.toHaveBeenCalled()
    expect(mockNotify).not.toHaveBeenCalled()
  })
})
