// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const canRefreshSession = vi.hoisted(() => vi.fn())
const held = vi.hoisted(() => ({ config: undefined as unknown }))
type JwtArgs = { token: Record<string, unknown>; trigger?: string; session?: Record<string, unknown>; account?: { provider: string }; user?: { id: string } }
type Config = { callbacks: { jwt: (a: JwtArgs) => Promise<Record<string, unknown>>; session: (a: { session: { user: Record<string, unknown> }; token: Record<string, unknown> }) => Promise<{ user: Record<string, unknown> }> } }

vi.mock('next-auth', () => ({
  default: (config: unknown) => {
    held.config = config
    return { handlers: {}, signIn: vi.fn(), signOut: vi.fn(), auth: vi.fn() }
  },
  CredentialsSignin: class extends Error {},
}))
vi.mock('next-auth/providers/google', () => ({ default: () => ({}) }))
vi.mock('next-auth/providers/apple', () => ({ default: () => ({}) }))
vi.mock('next-auth/providers/credentials', () => ({ default: (o: unknown) => o }))
const dbRow = vi.hoisted(() => ({ row: undefined as Record<string, unknown> | undefined }))
vi.mock('@/db', () => ({ db: { select: () => ({ from: () => ({ where: async () => (dbRow.row ? [dbRow.row] : []) }) }) } }))
vi.mock('@/lib/users', () => ({ login: vi.fn(), trackLoginAttempt: vi.fn(), reactivateAccount: vi.fn() }))
vi.mock('@/lib/access', () => ({ hasAccess: vi.fn() }))
vi.mock('@/lib/sessionRevoke', () => ({ canRefreshSession: (...a: unknown[]) => canRefreshSession(...a) }))

import './auth'

const jwt = (a: JwtArgs) => (held.config as Config).callbacks.jwt(a)

beforeEach(() => {
  canRefreshSession.mockReset()
})

describe('jwt callback: the session update() trigger (#814)', () => {
  const base = { userId: 7, username: 'sam', sessionStartedAt: 1000 }

  it('re-stamps sessionStartedAt when canRefreshSession accepts the proof', async () => {
    canRefreshSession.mockResolvedValue(true)
    const before = Date.now()
    const token = await jwt({ token: { ...base }, trigger: 'update', session: { passwordChangedAt: '2026-12-24T00:00:00.000Z', refreshProof: 'p1' } })
    expect(canRefreshSession).toHaveBeenCalledWith(7, 'p1')
    expect(token.sessionStartedAt as number).toBeGreaterThanOrEqual(before)
    expect(token.passwordChangedAt).toBe('2026-12-24T00:00:00.000Z')
    expect(token).not.toHaveProperty('needsPasswordReset')
  })

  it('leaves sessionStartedAt alone when the proof is refused', async () => {
    canRefreshSession.mockResolvedValue(false)
    const token = await jwt({ token: { ...base }, trigger: 'update', session: { passwordChangedAt: 'x', refreshProof: 'bad' } })
    expect(token.sessionStartedAt).toBe(1000)
  })

  it('passes undefined when the client sent no proof, and does not re-stamp', async () => {
    canRefreshSession.mockResolvedValue(false)
    const token = await jwt({ token: { ...base }, trigger: 'update', session: { passwordChangedAt: 'x' } })
    expect(canRefreshSession).toHaveBeenCalledWith(7, undefined)
    expect(token.sessionStartedAt).toBe(1000)
  })

  it('does not re-stamp a legacy token (no claim) that is refused', async () => {
    canRefreshSession.mockResolvedValue(false)
    const token = await jwt({ token: { userId: 7, username: 'sam' }, trigger: 'update', session: { passwordChangedAt: 'x' } })
    expect(token.sessionStartedAt).toBeUndefined()
  })

  it('never re-stamps on an update that is not a password change', async () => {
    const token = await jwt({ token: { ...base }, trigger: 'update', session: { username: 'sammy', refreshProof: 'p1' } })
    expect(canRefreshSession).not.toHaveBeenCalled()
    expect(token.sessionStartedAt).toBe(1000)
  })
})

describe('jwt and session callbacks: sign-in stamp (#814)', () => {
  it('stamps sessionStartedAt on a sign-in', async () => {
    const before = Date.now()
    const token = await jwt({ token: { username: 'sam' }, account: { provider: 'credentials' }, user: { id: '7' } })
    expect(token.sessionStartedAt as number).toBeGreaterThanOrEqual(before)
  })

  it('exposes the claim on session.user for getSessionUser', async () => {
    const out = await (held.config as Config).callbacks.session({ session: { user: {} }, token: { userId: 7, username: 'sam', sessionStartedAt: 1234 } })
    expect(out.user.sessionStartedAt).toBe(1234)
  })
})

describe('jwt callback: the 90-day timer is gone', () => {
  it('does not derive a reset flag from an old passwordChangedAt on credential sign-in', async () => {
    const old = new Date(Date.now() - 200 * 24 * 60 * 60 * 1000)
    dbRow.row = { username: 'sam', avatarUrl: null, passwordChangedAt: old }
    const token = await jwt({ token: {}, account: { provider: 'credentials' }, user: { id: '7' } })
    expect(token.username).toBe('sam')
    expect(token).not.toHaveProperty('needsPasswordReset')
    const out = await (held.config as Config).callbacks.session({ session: { user: {} }, token })
    expect(out.user).not.toHaveProperty('needsPasswordReset')
  })
})
