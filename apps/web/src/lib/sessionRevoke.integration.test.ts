import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest'
import { Pool } from 'pg'
import { signUp, deactivateAccount, createPasswordResetToken, redeemPasswordResetToken, forceResetPassword, updateUserPassword } from './users'
import { getSessionUser } from './auth'
import { canRefreshSession, createRefreshProof, revokeSessions } from './sessionRevoke'
import { auth } from '@/auth'

// Only the Auth.js cookie session is faked; getSessionUser and the real DB gate run.
vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/email', () => ({ sendGoodbyeEmail: vi.fn().mockResolvedValue(undefined), sendDeactivationExpiryWarningEmail: vi.fn() }))
vi.mock('next/headers', () => ({ headers: async () => ({ get: () => null }) }))

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`,
})

async function makeUser(name: string) {
  const user = await signUp({ username: name, email: `${name}@test.com`, password: 'password123', cuisinePreferences: [], dietaryRestrictions: [] })
  await pool.query(`INSERT INTO invites (email, code_hash) VALUES ($1, $2)`, [`${name}@test.com`, `${name}-hash`])
  return Number(user.id)
}

/** A cookie session as the Auth.js `session` callback exposes it. */
function cookie(userId: number, sessionStartedAt?: number) {
  return { user: { id: String(userId), name: 'x', sessionStartedAt }, expires: '2999-01-01' } as never
}

async function sessionOk(userId: number, startedAt?: number) {
  vi.mocked(auth).mockResolvedValue(cookie(userId, startedAt))
  // getSessionUser is wrapped in React cache(), which has no memo outside a request.
  return (await getSessionUser()) !== null
}

describe('cookie session revocation (integration)', () => {
  beforeEach(() => {
    vi.stubEnv('INVITE_ONLY_ACCESS', 'true')
    vi.stubEnv('AUTH_SECRET', 'itest-secret')
    vi.mocked(auth).mockReset()
  })
  afterEach(async () => {
    vi.unstubAllEnvs()
    await pool.query(`DELETE FROM invites WHERE lower(email) LIKE 'itestgate%'`)
    await pool.query(`DELETE FROM users WHERE username LIKE 'itestgate%'`)
  })
  afterAll(async () => { await pool.end() })

  it('a deactivated user has no cookie session', async () => {
    const id = await makeUser('itestgatedeact')
    const started = Date.now() - 1000
    expect(await sessionOk(id, started)).toBe(true)
    await deactivateAccount(id)
    expect(await sessionOk(id, started)).toBe(false)
  })

  it('a password reset by email signs out both cookie sessions', async () => {
    const id = await makeUser('itestgatereset')
    const s1 = Date.now() - 2000
    const s2 = Date.now() - 1000
    expect(await sessionOk(id, s1)).toBe(true)
    expect(await sessionOk(id, s2)).toBe(true)
    const created = await createPasswordResetToken('itestgatereset@test.com')
    await redeemPasswordResetToken(created!.token, 'Newpassword456!')
    expect(await sessionOk(id, s1)).toBe(false)
    expect(await sessionOk(id, s2)).toBe(false)
  })

  it('a forced reset signs out other sessions', async () => {
    const id = await makeUser('itestgateforce')
    const s1 = Date.now() - 1000
    await forceResetPassword(id, 'Newpassword456!')
    expect(await sessionOk(id, s1)).toBe(false)
  })

  it('a change from session 1 keeps session 1 (after its update) and signs out session 2', async () => {
    const id = await makeUser('itestgatechange')
    const s1 = Date.now() - 2000
    const s2 = Date.now() - 1000
    await updateUserPassword({ userId: id, currentPassword: 'password123', newPassword: 'Newpassword456!' })
    expect(await sessionOk(id, s1)).toBe(false)
    expect(await sessionOk(id, s2)).toBe(false)
    // The browser's update() call refreshes session 1's claim through the jwt callback, carrying
    // the proof the change response gave it.
    expect(await canRefreshSession(id, await createRefreshProof(id))).toBe(true)
    expect(await sessionOk(id, Date.now())).toBe(true)
    expect(await sessionOk(id, s2)).toBe(false)
  })

  it('does not let a session refresh itself when no revocation just happened', async () => {
    const id = await makeUser('itestgatenorefresh')
    expect(await canRefreshSession(id, await createRefreshProof(id))).toBe(false)
    await revokeSessions(id)
    const proof = (await createRefreshProof(id))!
    await pool.query(`UPDATE users SET sessions_revoked_at = now() - interval '1 day' WHERE id = $1`, [id])
    expect(await canRefreshSession(id, await createRefreshProof(id))).toBe(false)
    expect(proof).toBeTruthy()
  })

  describe('refresh proof (a cut-off cookie cannot re-stamp itself)', () => {
    it('refuses no proof and a wrong proof, accepts the right one', async () => {
      const id = await makeUser('itestgateproof')
      await revokeSessions(id)
      const proof = (await createRefreshProof(id))!
      expect(await canRefreshSession(id)).toBe(false)
      expect(await canRefreshSession(id, undefined)).toBe(false)
      expect(await canRefreshSession(id, '')).toBe(false)
      expect(await canRefreshSession(id, 'x')).toBe(false)
      expect(await canRefreshSession(id, 42)).toBe(false)
      expect(await canRefreshSession(id, proof.slice(0, -1) + (proof.endsWith('A') ? 'B' : 'A'))).toBe(false)
      expect(await canRefreshSession(id, proof)).toBe(true)
    })

    it('refuses a proof made for another user', async () => {
      const a = await makeUser('itestgateproofa')
      const b = await makeUser('itestgateproofb')
      await revokeSessions(a)
      await revokeSessions(b)
      expect(await canRefreshSession(b, await createRefreshProof(a))).toBe(false)
    })

    it('refuses a proof for an older sessions_revoked_at', async () => {
      const id = await makeUser('itestgateproofold')
      await revokeSessions(id)
      const old = await createRefreshProof(id)
      await new Promise((r) => setTimeout(r, 10))
      await revokeSessions(id)
      expect(await canRefreshSession(id, old)).toBe(false)
      expect(await canRefreshSession(id, await createRefreshProof(id))).toBe(true)
    })

    it('still needs the revocation to be within 2 minutes, whatever the proof', async () => {
      const id = await makeUser('itestgateproofwin')
      await revokeSessions(id)
      await pool.query(`UPDATE users SET sessions_revoked_at = now() - interval '3 minutes' WHERE id = $1`, [id])
      expect(await canRefreshSession(id, await createRefreshProof(id))).toBe(false)
    })

    it('cannot be made without AUTH_SECRET', async () => {
      const id = await makeUser('itestgateproofsec')
      await revokeSessions(id)
      vi.stubEnv('AUTH_SECRET', '')
      await expect(createRefreshProof(id)).rejects.toThrow()
      expect(await canRefreshSession(id, 'anything')).toBe(false)
    })
  })

  it('keeps a legacy cookie (no claim) until a revocation, then rejects it', async () => {
    const id = await makeUser('itestgatelegacy')
    expect(await sessionOk(id, undefined)).toBe(true)
    await forceResetPassword(id, 'Newpassword456!')
    expect(await sessionOk(id, undefined)).toBe(false)
  })

  it('leaves another user alone', async () => {
    const a = await makeUser('itestgatea')
    const b = await makeUser('itestgateb')
    const started = Date.now() - 1000
    await forceResetPassword(a, 'Newpassword456!')
    expect(await sessionOk(b, started)).toBe(true)
  })

  it('stores password_reset_required false by default and exposes it', async () => {
    const id = await makeUser('itestgateflag')
    const { rows } = await pool.query(`SELECT password_reset_required, sessions_revoked_at FROM users WHERE id = $1`, [id])
    expect(rows[0]).toEqual({ password_reset_required: false, sessions_revoked_at: null })
  })
})
