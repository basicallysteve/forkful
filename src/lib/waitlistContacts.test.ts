import { describe, it, expect, vi, beforeEach } from 'vitest'

const deleted: { rows: Array<{ id: number; email: string }> } = { rows: [] }
const selectRows: { rows: unknown[] } = { rows: [] }
const updateFailure: { error: Error | null } = { error: null }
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
  const update = () => ({ set: () => ({ where: () => (updateFailure.error ? Promise.reject(updateFailure.error) : Promise.resolve([])) }) })
  return { db: { delete: chain, select: chain, update } }
})
vi.mock('@/lib/TaskRunner', () => ({ taskRunner: { run: (fn: () => unknown) => fn() } }))
const deactivate = vi.fn()
vi.mock('@/lib/users', () => ({ deactivateAccount: (...a: unknown[]) => deactivate(...a) }))
const afterCallbacks: Array<() => unknown> = []
vi.mock('next/server', () => ({ after: (fn: () => unknown) => { afterCallbacks.push(fn) } }))
const mockRemove = vi.fn()
vi.mock('@/lib/resendContacts', () => ({
  safeRemoveContact: (...a: unknown[]) => mockRemove(...a),
}))

import { leaveWaitlist, deleteWaitlistEntry, signWaitlistLeaveToken } from '@/lib/waitlist'

const flushAfter = async () => { for (const fn of afterCallbacks.splice(0)) await fn() }

beforeEach(() => {
  afterCallbacks.length = 0
  process.env.AUTH_SECRET = 'test-secret-for-waitlist'
  deactivate.mockReset()
  mockRemove.mockReset().mockResolvedValue(undefined)
  deleted.rows = []
  selectRows.rows = []
  updateFailure.error = null
})

describe('leaving the waitlist removes the Resend contact', () => {
  it('removes the contact for a valid token', async () => {
    const token = signWaitlistLeaveToken('Sam@Example.com')
    expect(await leaveWaitlist(token)).toBe('removed')
    await flushAfter()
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
    await expect(flushAfter()).resolves.toBeUndefined()
  })

  it('still removes the Resend contact when the marketing opt-out update fails', async () => {
    deleted.rows = [{ id: 7, email: 'sam@example.com' }]
    updateFailure.error = new Error('opt-out update failed')
    expect(await deleteWaitlistEntry(7)).toBe(true)
    await flushAfter()
    expect(mockRemove).toHaveBeenCalledWith('sam@example.com')
  })

  it('a stalled Resend call never blocks leaving or deactivating the account', async () => {
    mockRemove.mockReturnValue(new Promise(() => {}))
    selectRows.rows = [{ id: 42 }]
    expect(await leaveWaitlist(signWaitlistLeaveToken('sam@example.com'))).toBe('removed')
    expect(deactivate).toHaveBeenCalledWith(42)
  })
})

describe('admin removal of an entry removes the Resend contact', () => {
  it('removes the removed entry email', async () => {
    deleted.rows = [{ id: 7, email: 'sam@example.com' }]
    expect(await deleteWaitlistEntry(7)).toBe(true)
    await flushAfter()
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
    await expect(flushAfter()).resolves.toBeUndefined()
  })

  it('a stalled Resend call never blocks the admin delete', async () => {
    deleted.rows = [{ id: 7, email: 'sam@example.com' }]
    mockRemove.mockReturnValue(new Promise(() => {}))
    expect(await deleteWaitlistEntry(7)).toBe(true)
  })
})
