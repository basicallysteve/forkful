import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest'
import { Pool } from 'pg'
import { signUp, requirePasswordReset } from './users'
import { getSessionUser } from './auth'
import { issueAccessToken } from './accessTokens'
import { GET as getMe } from '../../app/api/users/me/route'
import { auth } from '@/auth'

// Only the Auth.js cookie session is faked; getSessionUser, the real gate and the DB run.
vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/email', () => ({ sendGoodbyeEmail: vi.fn().mockResolvedValue(undefined), sendDeactivationExpiryWarningEmail: vi.fn() }))
let authorization: string | null = null
vi.mock('next/headers', () => ({
  headers: async () => ({ get: (n: string) => (n.toLowerCase() === 'authorization' ? authorization : null) }),
}))

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`,
})

async function makeUser(name: string) {
  const user = await signUp({ username: name, email: `${name}@test.com`, password: 'Curr3nt!Passw0rd', cuisinePreferences: [], dietaryRestrictions: [] })
  await pool.query(`INSERT INTO invites (email, code_hash) VALUES ($1, $2)`, [`${name}@test.com`, `${name}-hash`])
  return Number(user.id)
}

const flagOf = async (id: number) =>
  (await pool.query(`SELECT password_reset_required AS f FROM users WHERE id = $1`, [id])).rows[0].f as boolean

const cookie = (userId: number, sessionStartedAt: number) =>
  ({ user: { id: String(userId), name: 'x', sessionStartedAt }, expires: '2999-01-01' }) as never

describe('requirePasswordReset (integration, ADR-0043)', () => {
  beforeEach(() => {
    vi.stubEnv('INVITE_ONLY_ACCESS', 'true')
    vi.stubEnv('AUTH_SECRET', 'itest-secret')
    vi.mocked(auth).mockReset().mockResolvedValue(null as never)
    authorization = null
  })
  afterEach(async () => {
    vi.unstubAllEnvs()
    await pool.query(`DELETE FROM invites WHERE lower(email) LIKE 'itestreqpw%'`)
    await pool.query(`DELETE FROM users WHERE username LIKE 'itestreqpw%'`)
  })
  afterAll(async () => { await pool.end() })

  it('flags the user and signs out every bearer token and cookie session', async () => {
    const id = await makeUser('itestreqpwall')
    const a = (await issueAccessToken(id)).token
    const b = (await issueAccessToken(id)).token
    const started = Date.now() - 1000

    authorization = `Bearer ${a}`
    expect(await getSessionUser()).not.toBeNull()
    vi.mocked(auth).mockResolvedValue(cookie(id, started))
    authorization = null
    expect(await getSessionUser()).not.toBeNull()

    expect(await requirePasswordReset('itestreqpwall')).toBe('ok')
    expect(await flagOf(id)).toBe(true)

    // The flag alone would hide the user from the default lookup, so ask past it: they must be revoked, not just gated.
    for (const token of [a, b]) {
      authorization = `Bearer ${token}`
      vi.mocked(auth).mockResolvedValue(null as never)
      expect(await getSessionUser({ allowPasswordResetRequired: true })).toBeNull()
    }
    authorization = null
    vi.mocked(auth).mockResolvedValue(cookie(id, started))
    expect(await getSessionUser({ allowPasswordResetRequired: true })).toBeNull()
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM access_tokens WHERE user_id = $1 AND revoked_at IS NULL`, [id])
    expect(rows[0].n).toBe(0)
  })

  it('a bearer that worked before gets 401 from the data route after the flag (same token, real handler)', async () => {
    const id = await makeUser('itestreqpwbearer')
    authorization = `Bearer ${(await issueAccessToken(id)).token}`
    expect((await getMe()).status).toBe(200)
    await requirePasswordReset('itestreqpwbearer')
    expect((await getMe()).status).toBe(401)
  })

  it('a fresh sign-in after it is allowed, but lands gated on the reset screen', async () => {
    const id = await makeUser('itestreqpwfresh')
    await requirePasswordReset('itestreqpwfresh')
    vi.mocked(auth).mockResolvedValue(cookie(id, Date.now() + 1000))
    expect(await getSessionUser()).toBeNull()
    expect(await getSessionUser({ allowPasswordResetRequired: true })).toMatchObject({ userId: id, passwordResetRequired: true })
  })

  it('answers not_found for an unknown user and no_password for an OAuth-only user, changing nothing', async () => {
    expect(await requirePasswordReset('itestreqpwnobody')).toBe('not_found')
    const id = await makeUser('itestreqpwoauth')
    await pool.query(`UPDATE users SET password = NULL WHERE id = $1`, [id])
    const token = (await issueAccessToken(id)).token
    expect(await requirePasswordReset('itestreqpwoauth')).toBe('no_password')
    expect(await flagOf(id)).toBe(false)
    authorization = `Bearer ${token}`
    expect(await getSessionUser()).not.toBeNull()
  })

  it('leaves other users alone', async () => {
    const a = await makeUser('itestreqpwa')
    const b = await makeUser('itestreqpwb')
    const tokenB = (await issueAccessToken(b)).token
    await requirePasswordReset('itestreqpwa')
    expect(await flagOf(a)).toBe(true)
    expect(await flagOf(b)).toBe(false)
    authorization = `Bearer ${tokenB}`
    expect(await getSessionUser()).not.toBeNull()
  })
})
