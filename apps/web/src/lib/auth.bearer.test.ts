import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockAuth = vi.fn()
const mockGate = vi.fn()
const mockHasAccess = vi.fn()
const mockVerify = vi.fn()
let authorization: string | null = null
vi.mock('@/auth', () => ({ auth: () => mockAuth() }))
vi.mock('@/lib/access', () => ({
  getAccountGate: (id: number) => mockGate(id),
  hasAccess: (id: number) => mockHasAccess(id),
}))
vi.mock('@/lib/accessTokens', () => ({ verifyAccessToken: (t: string) => mockVerify(t) }))
vi.mock('next/headers', () => ({
  headers: async () => ({ get: (n: string) => (n.toLowerCase() === 'authorization' ? authorization : null) }),
}))

import { getSessionUser } from './auth'

const gate = { active: true, invited: true, passwordResetRequired: false, sessionsRevokedAt: null as Date | null }
const tokenUser = { userId: 7, username: 'sam', avatarUrl: null, needsOnboarding: false }

beforeEach(() => {
  mockAuth.mockReset()
  mockGate.mockReset()
  mockHasAccess.mockReset()
  mockVerify.mockReset()
  authorization = null
})

describe('getSessionUser with a bearer Access Token', () => {
  it('returns the token user and runs the Access Lock check', async () => {
    authorization = 'Bearer abc.def.ghi'
    mockVerify.mockResolvedValue(tokenUser)
    mockGate.mockResolvedValue(gate)
    expect(await getSessionUser()).toMatchObject({ userId: 7, username: 'sam' })
    expect(mockVerify).toHaveBeenCalledWith('abc.def.ghi')
    expect(mockGate).toHaveBeenCalledTimes(1)
    expect(mockGate).toHaveBeenCalledWith(7)
    expect(mockHasAccess).not.toHaveBeenCalled()
    expect(mockAuth).not.toHaveBeenCalled()
  })

  it('returns null when the token is invalid, and does not fall back to the cookie', async () => {
    authorization = 'Bearer bad'
    mockVerify.mockResolvedValue(null)
    mockAuth.mockResolvedValue({ user: { id: '7', name: 'sam' } })
    expect(await getSessionUser()).toBeNull()
    expect(mockAuth).not.toHaveBeenCalled()
  })

  it('returns null when the User was Waitlisted after the token was issued', async () => {
    authorization = 'Bearer abc.def.ghi'
    mockVerify.mockResolvedValue(tokenUser)
    mockGate.mockResolvedValue({ ...gate, invited: false })
    expect(await getSessionUser()).toBeNull()
  })

  it('returns null for a deactivated user', async () => {
    authorization = 'Bearer abc.def.ghi'
    mockVerify.mockResolvedValue(tokenUser)
    mockGate.mockResolvedValue({ ...gate, active: false })
    expect(await getSessionUser()).toBeNull()
  })

  it('ignores sessions_revoked_at: it cuts cookie sessions, tokens are revoked by row', async () => {
    authorization = 'Bearer abc.def.ghi'
    mockVerify.mockResolvedValue(tokenUser)
    mockGate.mockResolvedValue({ ...gate, sessionsRevokedAt: new Date() })
    expect(await getSessionUser()).toMatchObject({ userId: 7 })
  })

  it('uses the cookie when there is no Authorization header', async () => {
    mockAuth.mockResolvedValue({ user: { id: '7', name: 'sam', image: null } })
    mockGate.mockResolvedValue(gate)
    expect(await getSessionUser()).toMatchObject({ userId: 7 })
    expect(mockVerify).not.toHaveBeenCalled()
  })
})

describe('getSessionUser with a bearer: password_reset_required (ADR-0043)', () => {
  beforeEach(() => {
    authorization = 'Bearer abc.def.ghi'
    mockVerify.mockResolvedValue({ ...tokenUser, accessTokenId: 'jti-1' })
  })

  it('returns null for a flagged bearer user', async () => {
    mockGate.mockResolvedValue({ ...gate, passwordResetRequired: true })
    expect(await getSessionUser()).toBeNull()
  })

  it('returns the flagged bearer user with the option set, keeping the token id for the reset', async () => {
    mockGate.mockResolvedValue({ ...gate, passwordResetRequired: true })
    expect(await getSessionUser({ allowPasswordResetRequired: true })).toMatchObject({
      userId: 7, passwordResetRequired: true, accessTokenId: 'jti-1',
    })
  })

  it('exposes passwordResetRequired: false for an unflagged bearer user', async () => {
    mockGate.mockResolvedValue(gate)
    const user = await getSessionUser()
    expect(user).toMatchObject({ userId: 7, passwordResetRequired: false })
    expect(user).not.toHaveProperty('needsPasswordReset')
  })
})
