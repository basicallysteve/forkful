import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest'
import { Pool } from 'pg'
import { decodeJwt } from 'jose'
import { signUp, forceResetPassword } from './users'
import { getSessionUser } from './auth'
import { canRefreshSession } from './sessionRevoke'
import { issueAccessToken } from './accessTokens'
import { POST as resetPassword } from '../../app/api/auth/reset-password/route'
import { DELETE as signOut } from '../../app/api/auth/token/route'
import { GET as getPantry } from '../../app/api/pantry/route'
import { auth } from '@/auth'

// Only the Auth.js cookie session is faked; getSessionUser, the real gate, the routes and the DB run.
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

const CURRENT = 'Curr3nt!Passw0rd'
const NEXT = 'Newpassword456!'

async function makeUser(name: string, { flagged = true }: { flagged?: boolean } = {}) {
  const user = await signUp({ username: name, email: `${name}@test.com`, password: CURRENT, cuisinePreferences: [], dietaryRestrictions: [] })
  const id = Number(user.id)
  await pool.query(`INSERT INTO invites (email, code_hash) VALUES ($1, $2)`, [`${name}@test.com`, `${name}-hash`])
  if (flagged) await pool.query(`UPDATE users SET password_reset_required = true WHERE id = $1`, [id])
  return id
}

const flagOf = async (id: number) =>
  (await pool.query(`SELECT password_reset_required AS f FROM users WHERE id = $1`, [id])).rows[0].f as boolean

function cookie(userId: number, sessionStartedAt: number) {
  return { user: { id: String(userId), name: 'x', sessionStartedAt }, expires: '2999-01-01' } as never
}

const resetReq = (newPassword: string) =>
  new Request('http://localhost/api/auth/reset-password', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ newPassword }),
  })

async function pantryStatus(): Promise<number> {
  return (await getPantry(new Request('http://localhost/api/pantry') as never)).status
}

describe('password_reset_required (integration, ADR-0043)', () => {
  beforeEach(() => {
    vi.stubEnv('INVITE_ONLY_ACCESS', 'true')
    vi.stubEnv('AUTH_SECRET', 'itest-secret')
    vi.mocked(auth).mockReset().mockResolvedValue(null as never)
    authorization = null
  })
  afterEach(async () => {
    vi.unstubAllEnvs()
    await pool.query(`DELETE FROM invites WHERE lower(email) LIKE 'itestpwr%'`)
    await pool.query(`DELETE FROM users WHERE username LIKE 'itestpwr%'`)
  })
  afterAll(async () => { await pool.end() })

  it('a flagged cookie user gets no session from the default lookup, and the API answers 401', async () => {
    const id = await makeUser('itestpwrcookie')
    vi.mocked(auth).mockResolvedValue(cookie(id, Date.now()))
    expect(await getSessionUser()).toBeNull()
    expect(await pantryStatus()).toBe(401)
    expect(await getSessionUser({ allowPasswordResetRequired: true })).toMatchObject({ userId: id, passwordResetRequired: true })
  })

  it('an unflagged user is unchanged and exposes passwordResetRequired: false', async () => {
    const id = await makeUser('itestpwrplain', { flagged: false })
    vi.mocked(auth).mockResolvedValue(cookie(id, Date.now()))
    expect(await getSessionUser()).toMatchObject({ userId: id, passwordResetRequired: false })
    expect(await pantryStatus()).toBe(200)
  })

  it('an unflagged user cannot use the forced reset route (401) and the password stays', async () => {
    const id = await makeUser('itestpwrnoflag', { flagged: false })
    vi.mocked(auth).mockResolvedValue(cookie(id, Date.now()))
    expect((await resetPassword(resetReq(NEXT))).status).toBe(401)
    expect(await flagOf(id)).toBe(false)
  })

  it('a forced reset by cookie clears the flag and keeps this browser, while another browser is cut off', async () => {
    const id = await makeUser('itestpwrforce')
    const other = Date.now() - 2000
    const mine = Date.now() - 1000
    vi.mocked(auth).mockResolvedValue(cookie(id, mine))

    const res = await resetPassword(resetReq(NEXT))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.refreshProof).toBeTruthy()
    expect(await flagOf(id)).toBe(false)

    // Both started before the revocation: cut off until the reset browser's update() re-stamps it.
    expect(await getSessionUser()).toBeNull()
    expect(await canRefreshSession(id, body.refreshProof)).toBe(true)
    vi.mocked(auth).mockResolvedValue(cookie(id, Date.now()))
    expect(await getSessionUser()).toMatchObject({ userId: id, passwordResetRequired: false })
    expect(await pantryStatus()).toBe(200)
    vi.mocked(auth).mockResolvedValue(cookie(id, other))
    expect(await getSessionUser()).toBeNull()
    // The other browser has no proof: it cannot re-stamp itself.
    expect(await canRefreshSession(id)).toBe(false)
    expect(await canRefreshSession(id, 'guess')).toBe(false)
  })

  it('refuses the current password (400): the flag stays and nobody is signed out', async () => {
    const id = await makeUser('itestpwrsame')
    const started = Date.now() - 1000
    vi.mocked(auth).mockResolvedValue(cookie(id, started))
    const res = await resetPassword(resetReq(CURRENT))
    expect(res.status).toBe(400)
    expect(JSON.stringify(await res.json())).not.toContain('refreshProof')
    expect(await flagOf(id)).toBe(true)
    expect(await getSessionUser({ allowPasswordResetRequired: true })).not.toBeNull()
  })

  it('refuses weak passwords (400) and leaves the flag set', async () => {
    const id = await makeUser('itestpwrweak')
    vi.mocked(auth).mockResolvedValue(cookie(id, Date.now()))
    for (const weak of ['Sh0rt!', 'alllowercase1!', '']) {
      expect((await resetPassword(resetReq(weak))).status, weak).toBe(400)
    }
    expect(await flagOf(id)).toBe(true)
  })

  it('a flagged bearer is refused by the API (401) and can still reset: that token is kept, the others are revoked', async () => {
    const id = await makeUser('itestpwrbearer')
    const a = (await issueAccessToken(id)).token
    const b = (await issueAccessToken(id)).token

    authorization = `Bearer ${a}`
    expect(await pantryStatus()).toBe(401)

    const res = await resetPassword(resetReq(NEXT))
    expect(res.status).toBe(200)
    expect((await res.json()).refreshProof).toBeUndefined()
    expect(await flagOf(id)).toBe(false)

    expect(await pantryStatus()).toBe(200)
    authorization = `Bearer ${b}`
    expect(await pantryStatus()).toBe(401)
  })

  it('a flagged bearer can sign out: DELETE /api/auth/token revokes it and the flag stays', async () => {
    const id = await makeUser('itestpwrout')
    const a = (await issueAccessToken(id)).token
    authorization = `Bearer ${a}`
    expect((await signOut(new Request('http://localhost/api/auth/token', { method: 'DELETE', headers: { authorization } }))).status).toBe(204)
    const { rows } = await pool.query(`SELECT revoked_at FROM access_tokens WHERE user_id = $1`, [id])
    expect(rows[0].revoked_at).not.toBeNull()
    expect(await flagOf(id)).toBe(true)
  })

  it('forceResetPassword takes the token to keep and clears the flag in the same step', async () => {
    const id = await makeUser('itestpwrlib')
    const keep = decodeJwt((await issueAccessToken(id)).token).jti!
    const drop = decodeJwt((await issueAccessToken(id)).token).jti!
    await forceResetPassword(id, NEXT, { keepTokenId: keep })
    expect(await flagOf(id)).toBe(false)
    const live = await pool.query(`SELECT id FROM access_tokens WHERE user_id = $1 AND revoked_at IS NULL`, [id])
    expect(live.rows.map((r) => r.id)).toEqual([keep])
    expect(drop).not.toBe(keep)
    expect((await pool.query(`SELECT sessions_revoked_at FROM users WHERE id = $1`, [id])).rows[0].sessions_revoked_at).not.toBeNull()
  })
})
