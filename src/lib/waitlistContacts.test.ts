import { describe, it, expect, vi, beforeEach } from 'vitest'

const deleted: { rows: Array<{ id: number; email: string }> } = { rows: [] }
const selectRows: { rows: unknown[] } = { rows: [] }
vi.mock('@/db', () => {
  const chain = () => {
    const c: Record<string, unknown> = {}
    c.from = () => c
    c.where = () => c
    c.limit = () => Promise.resolve(selectRows.rows)
    c.returning = () => Promise.resolve(deleted.rows)
    c.then = (resolve: (v: unknown) => unknown) => resolve(deleted.rows)
    return c
  }
  return { db: { delete: chain, select: chain } }
})
vi.mock('@/lib/TaskRunner', () => ({ taskRunner: { run: (fn: () => unknown) => fn() } }))
vi.mock('@/lib/users', () => ({ deactivateAccount: vi.fn() }))
const mockRemove = vi.fn()
vi.mock('@/lib/resendContacts', () => ({
  safeRemoveContact: (...a: unknown[]) => mockRemove(...a),
}))

import { leaveWaitlist, deleteWaitlistEntry, signWaitlistLeaveToken } from '@/lib/waitlist'

beforeEach(() => {
  process.env.AUTH_SECRET = 'test-secret-for-waitlist'
  mockRemove.mockReset().mockResolvedValue(undefined)
  deleted.rows = []
  selectRows.rows = []
})

describe('leaving the waitlist removes the Resend contact', () => {
  it('removes the contact for a valid token', async () => {
    const token = signWaitlistLeaveToken('Sam@Example.com')
    expect(await leaveWaitlist(token)).toBe('removed')
    expect(mockRemove).toHaveBeenCalledTimes(1)
    expect(mockRemove).toHaveBeenCalledWith('sam@example.com')
  })

  it('does not touch Resend for an invalid token', async () => {
    expect(await leaveWaitlist('garbage')).toBe('invalid')
    expect(mockRemove).not.toHaveBeenCalled()
  })

  it('still reports removed when the Resend removal fails', async () => {
    mockRemove.mockRejectedValue(new Error('resend down'))
    expect(await leaveWaitlist(signWaitlistLeaveToken('sam@example.com'))).toBe('removed')
  })
})

describe('admin removal of an entry removes the Resend contact', () => {
  it('removes the removed entry email', async () => {
    deleted.rows = [{ id: 7, email: 'sam@example.com' }]
    expect(await deleteWaitlistEntry(7)).toBe(true)
    expect(mockRemove).toHaveBeenCalledWith('sam@example.com')
  })

  it('does nothing when the entry did not exist', async () => {
    deleted.rows = []
    expect(await deleteWaitlistEntry(7)).toBe(false)
    expect(mockRemove).not.toHaveBeenCalled()
  })

  it('still succeeds when the Resend removal fails', async () => {
    deleted.rows = [{ id: 7, email: 'sam@example.com' }]
    mockRemove.mockRejectedValue(new Error('resend down'))
    expect(await deleteWaitlistEntry(7)).toBe(true)
  })
})
