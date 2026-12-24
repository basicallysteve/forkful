import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockAuth = vi.fn()
const mockGate = vi.fn()
const mockHasAccess = vi.fn()
vi.mock('@/auth', () => ({ auth: () => mockAuth() }))
vi.mock('@/lib/access', () => ({
  getAccountGate: (id: number) => mockGate(id),
  hasAccess: (id: number) => mockHasAccess(id),
}))

import { getSessionUser } from './auth'

const NOW = 1_800_000_000_000
const gate = { active: true, invited: true, passwordResetRequired: false, sessionsRevokedAt: null as Date | null }
const session = (sessionStartedAt?: number) => ({ user: { id: '7', name: 'sam', image: null, sessionStartedAt } })

beforeEach(() => {
  mockAuth.mockReset()
  mockGate.mockReset()
  mockHasAccess.mockReset()
})

describe('getSessionUser access lock (one getAccountGate lookup, ADR-0032)', () => {
  it('returns null with no session, without looking the account up', async () => {
    mockAuth.mockResolvedValue(null)
    expect(await getSessionUser()).toBeNull()
    expect(mockGate).not.toHaveBeenCalled()
  })

  it('returns the user when the account is active and invited, with one lookup and no hasAccess call', async () => {
    mockAuth.mockResolvedValue(session(NOW))
    mockGate.mockResolvedValue(gate)
    expect(await getSessionUser()).toMatchObject({ userId: 7, username: 'sam' })
    expect(mockGate).toHaveBeenCalledTimes(1)
    expect(mockGate).toHaveBeenCalledWith(7)
    expect(mockHasAccess).not.toHaveBeenCalled()
  })

  it('returns null for a signed-in user without an Invite (APIs then answer 401)', async () => {
    mockAuth.mockResolvedValue(session(NOW))
    mockGate.mockResolvedValue({ ...gate, invited: false })
    expect(await getSessionUser()).toBeNull()
  })

  it('returns null for a deactivated user', async () => {
    mockAuth.mockResolvedValue(session(NOW))
    mockGate.mockResolvedValue({ ...gate, active: false })
    expect(await getSessionUser()).toBeNull()
  })

  it('returns null when the user row is gone', async () => {
    mockAuth.mockResolvedValue(session(NOW))
    mockGate.mockResolvedValue(null)
    expect(await getSessionUser()).toBeNull()
  })

  it('re-checks on every call so a revoked Invite takes effect without re-login', async () => {
    mockAuth.mockResolvedValue(session(NOW))
    mockGate.mockResolvedValueOnce(gate).mockResolvedValueOnce({ ...gate, invited: false })
    expect(await getSessionUser()).not.toBeNull()
    expect(await getSessionUser()).toBeNull()
  })
})

describe('getSessionUser cookie session revocation (sessions_revoked_at)', () => {
  it('returns null when the session started before sessions_revoked_at', async () => {
    mockAuth.mockResolvedValue(session(NOW - 1))
    mockGate.mockResolvedValue({ ...gate, sessionsRevokedAt: new Date(NOW) })
    expect(await getSessionUser()).toBeNull()
  })

  it('keeps a session that started at sessions_revoked_at', async () => {
    mockAuth.mockResolvedValue(session(NOW))
    mockGate.mockResolvedValue({ ...gate, sessionsRevokedAt: new Date(NOW) })
    expect(await getSessionUser()).not.toBeNull()
  })

  it('keeps a session that started after sessions_revoked_at', async () => {
    mockAuth.mockResolvedValue(session(NOW + 5000))
    mockGate.mockResolvedValue({ ...gate, sessionsRevokedAt: new Date(NOW) })
    expect(await getSessionUser()).not.toBeNull()
  })

  it('keeps a legacy cookie (no sessionStartedAt claim) while nothing has been revoked', async () => {
    mockAuth.mockResolvedValue(session(undefined))
    mockGate.mockResolvedValue(gate)
    expect(await getSessionUser()).not.toBeNull()
  })

  it('rejects a legacy cookie (no sessionStartedAt claim) once sessions_revoked_at is set', async () => {
    mockAuth.mockResolvedValue(session(undefined))
    mockGate.mockResolvedValue({ ...gate, sessionsRevokedAt: new Date(NOW) })
    expect(await getSessionUser()).toBeNull()
  })
})
