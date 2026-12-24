import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mockInviteOnly = vi.fn()
vi.mock('@/lib/inviteOnly', () => ({ isInviteOnly: (...a: unknown[]) => mockInviteOnly(...a) }))
const limit = vi.fn()
const select = vi.fn(() => ({
  from: () => ({ leftJoin: () => ({ where: () => ({ limit }) }) }),
}))
vi.mock('@/db', () => ({ db: { select: () => select() } }))

import { getAccountGate, hasAccess } from './access'

const ORIGINAL_ADMIN = process.env.ADMIN_USER_ID
const REVOKED = new Date('2026-12-01T10:00:00Z')
const row = { dateDeleted: null, inviteId: 5, passwordResetRequired: false, sessionsRevokedAt: null }

beforeEach(() => {
  limit.mockReset()
  select.mockClear()
  mockInviteOnly.mockReset().mockResolvedValue(true)
  process.env.ADMIN_USER_ID = '1'
})
afterEach(() => {
  if (ORIGINAL_ADMIN === undefined) delete process.env.ADMIN_USER_ID
  else process.env.ADMIN_USER_ID = ORIGINAL_ADMIN
})

describe('getAccountGate (one lookup for active, invited, reset flag and revocation)', () => {
  it('returns active and invited for a live user whose email has an Invite', async () => {
    limit.mockResolvedValue([row])
    expect(await getAccountGate(7)).toEqual({ active: true, invited: true, passwordResetRequired: false, sessionsRevokedAt: null })
  })

  it('is not active when the user is deactivated (dateDeleted set)', async () => {
    limit.mockResolvedValue([{ ...row, dateDeleted: new Date() }])
    expect(await getAccountGate(7)).toMatchObject({ active: false })
  })

  it('is not invited without an Invite', async () => {
    limit.mockResolvedValue([{ ...row, inviteId: null }])
    expect(await getAccountGate(7)).toMatchObject({ invited: false })
  })

  it('keeps the admin bypass: invited without an Invite', async () => {
    limit.mockResolvedValue([{ ...row, inviteId: null }])
    expect(await getAccountGate(1)).toMatchObject({ invited: true })
  })

  it('treats everyone as invited in open sign-up mode, with exactly one query', async () => {
    mockInviteOnly.mockResolvedValue(false)
    limit.mockResolvedValue([{ ...row, inviteId: null }])
    expect(await getAccountGate(7)).toMatchObject({ active: true, invited: true })
    expect(select).toHaveBeenCalledTimes(1)
  })

  it('exposes passwordResetRequired and sessionsRevokedAt', async () => {
    limit.mockResolvedValue([{ ...row, passwordResetRequired: true, sessionsRevokedAt: REVOKED }])
    expect(await getAccountGate(7)).toMatchObject({ passwordResetRequired: true, sessionsRevokedAt: REVOKED })
  })

  it('returns null when there is no such user', async () => {
    limit.mockResolvedValue([])
    expect(await getAccountGate(7)).toBeNull()
  })

  it('checks the database on every call (nothing cached)', async () => {
    limit.mockResolvedValueOnce([row]).mockResolvedValueOnce([{ ...row, inviteId: null }])
    expect((await getAccountGate(7))?.invited).toBe(true)
    expect((await getAccountGate(7))?.invited).toBe(false)
    expect(select).toHaveBeenCalledTimes(2)
  })
})

describe('hasAccess stays exported for other callers', () => {
  it('is still a function', () => {
    expect(typeof hasAccess).toBe('function')
  })
})
