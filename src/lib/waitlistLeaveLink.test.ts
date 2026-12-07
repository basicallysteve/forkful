import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('@/db', () => ({ db: {} }))
vi.mock('@/lib/TaskRunner', () => ({ taskRunner: { run: (fn: () => unknown) => fn() } }))

import { waitlistLeaveUrl } from '@/lib/waitlistLeaveLink'
import { verifyWaitlistLeaveToken } from '@/lib/waitlist'

beforeEach(() => {
  process.env.AUTH_SECRET = 'test-secret-for-leave-link'
})

describe('waitlistLeaveUrl', () => {
  it('points at the leave page with a token that verifies back to the normalized email', () => {
    const url = new URL(waitlistLeaveUrl('  Sam@Example.com '))
    expect(url.pathname).toBe('/waitlist/leave')
    expect(verifyWaitlistLeaveToken(url.searchParams.get('token') ?? undefined)).toBe('sam@example.com')
  })

  it('is deterministic, so a refresh never changes the stored link', () => {
    expect(waitlistLeaveUrl('sam@example.com')).toBe(waitlistLeaveUrl('SAM@example.com'))
  })
})
