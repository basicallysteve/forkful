import { describe, it, expect, vi, beforeEach, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { POST } from '../../app/api/auth/token/route'
import { GET as getPantry } from '../../app/api/pantry/route'
import { signUp, deactivateAccount, createPasswordResetToken, redeemPasswordResetToken, forceResetPassword, updateUserPassword } from './users'
import { PATCH as patchUser } from '../../app/api/users/[id]/route'
import { DELETE } from '../../app/api/auth/token/route'
import { auth } from '@/auth'

// Only the Auth.js cookie session is faked; the real bearer path, login and hasAccess run.
vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('server-only', () => ({}))
// Deactivation sends a goodbye email: never reach Resend from a test.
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

const DAY = 24 * 60 * 60 * 1000

function tokenReq(username: string, password: string, ip: string) {
  return new Request('http://localhost/api/auth/token', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify({ username, password }),
  })
}

function pantryReq() {
  return new Request('http://localhost/api/pantry') as never
}

async function makeUser(name: string) {
  return signUp({ username: name, email: `${name}@test.com`, password: 'password123', cuisinePreferences: [], dietaryRestrictions: [] })
}

describe('Access Tokens (integration)', () => {
  beforeEach(() => {
    vi.stubEnv('INVITE_ONLY_ACCESS', 'true')
    vi.stubEnv('AUTH_SECRET', 'itest-secret')
    vi.mocked(auth).mockReset().mockResolvedValue(null as never)
    authorization = null
  })
  afterEach(async () => {
    vi.unstubAllEnvs()
    await pool.query(`DELETE FROM login_attempts WHERE ip_address LIKE '10.254.%'`)
    await pool.query(`DELETE FROM invites WHERE lower(email) LIKE 'itesttok%'`)
    await pool.query(`DELETE FROM users WHERE username LIKE 'itesttok%'`)
  })
  afterAll(async () => { await pool.end() })

  it('issues a 30 day token whose bearer reads the same pantry as the cookie', async () => {
    const user = await makeUser('itesttokok')
    await pool.query(`INSERT INTO invites (email, code_hash) VALUES ($1, $2)`, ['itesttokok@test.com', 'itesttokok-hash'])

    const res = await POST(tokenReq('itesttokok', 'password123', '10.254.0.1'))
    expect(res.status).toBe(200)
    const { token, expiresAt } = await res.json()
    expect(typeof token).toBe('string')
    const days = (new Date(expiresAt).getTime() - Date.now()) / DAY
    expect(days).toBeGreaterThan(29.99)
    expect(days).toBeLessThanOrEqual(30)
    const { rows } = await pool.query(`SELECT revoked_at FROM access_tokens WHERE user_id = $1`, [user.id])
    expect(rows).toHaveLength(1)
    expect(rows[0].revoked_at).toBeNull()

    vi.mocked(auth).mockResolvedValue({ user: { id: String(user.id), name: 'itesttokok' }, expires: '2999-01-01' } as never)
    const cookieRes = await getPantry(pantryReq())
    vi.mocked(auth).mockResolvedValue(null as never)
    authorization = `Bearer ${token}`
    const bearerRes = await getPantry(pantryReq())
    expect(bearerRes.status).toBe(200)
    expect(await bearerRes.json()).toEqual(await cookieRes.json())
  })

  it('answers 401 on the next request once the User is Waitlisted', async () => {
    await makeUser('itesttokwait')
    await pool.query(`INSERT INTO invites (email, code_hash) VALUES ($1, $2)`, ['itesttokwait@test.com', 'itesttokwait-hash'])
    const { token } = await (await POST(tokenReq('itesttokwait', 'password123', '10.254.0.2'))).json()
    authorization = `Bearer ${token}`
    expect((await getPantry(pantryReq())).status).toBe(200)

    await pool.query(`DELETE FROM invites WHERE lower(email) = 'itesttokwait@test.com'`)
    expect((await getPantry(pantryReq())).status).toBe(401)
  })

  it('issues no token row to a Waitlisted User', async () => {
    const user = await makeUser('itesttokno')
    const res = await POST(tokenReq('itesttokno', 'password123', '10.254.0.3'))
    expect(res.status).toBe(403)
    const { rows } = await pool.query(`SELECT 1 FROM access_tokens WHERE user_id = $1`, [user.id])
    expect(rows).toHaveLength(0)
  })

  it('rate limits the 6th bad attempt', async () => {
    await makeUser('itesttokrate')
    for (let i = 0; i < 5; i++) {
      expect((await POST(tokenReq('itesttokrate', 'wrong', '10.254.0.4'))).status).toBe(401)
    }
    expect((await POST(tokenReq('itesttokrate', 'wrong', '10.254.0.4'))).status).toBe(429)
  })

  it('rejects a revoked token', async () => {
    const user = await makeUser('itesttokrev')
    await pool.query(`INSERT INTO invites (email, code_hash) VALUES ($1, $2)`, ['itesttokrev@test.com', 'itesttokrev-hash'])
    const { token } = await (await POST(tokenReq('itesttokrev', 'password123', '10.254.0.5'))).json()
    await pool.query(`UPDATE access_tokens SET revoked_at = now() WHERE user_id = $1`, [user.id])
    authorization = `Bearer ${token}`
    expect((await getPantry(pantryReq())).status).toBe(401)
  })

  it('DELETE /api/auth/token revokes the token: 204, then 401 on the API, and a repeat is 204', async () => {
    const user = await makeUser('itesttokout')
    await pool.query(`INSERT INTO invites (email, code_hash) VALUES ($1, $2)`, ['itesttokout@test.com', 'itesttokout-hash'])
    const { token } = await (await POST(tokenReq('itesttokout', 'password123', '10.254.0.6'))).json()
    authorization = `Bearer ${token}`
    expect((await getPantry(pantryReq())).status).toBe(200)

    const delReq = () => new Request('http://localhost/api/auth/token', { method: 'DELETE', headers: { authorization: `Bearer ${token}` } })
    expect((await DELETE(delReq())).status).toBe(204)
    expect((await getPantry(pantryReq())).status).toBe(401)
    const { rows } = await pool.query(`SELECT revoked_at FROM access_tokens WHERE user_id = $1`, [user.id])
    expect(rows[0].revoked_at).not.toBeNull()
    expect((await DELETE(delReq())).status).toBe(204)
  })

  it('Account Deactivation revokes every token of the User and leaves others alone', async () => {
    const user = await makeUser('itesttokdeact')
    const other = await makeUser('itesttokother')
    for (const n of ['itesttokdeact', 'itesttokother']) {
      await pool.query(`INSERT INTO invites (email, code_hash) VALUES ($1, $2)`, [`${n}@test.com`, `${n}-hash`])
    }
    await POST(tokenReq('itesttokdeact', 'password123', '10.254.0.7'))
    await POST(tokenReq('itesttokdeact', 'password123', '10.254.0.7'))
    await POST(tokenReq('itesttokother', 'password123', '10.254.0.8'))

    await deactivateAccount(Number(user.id))

    const mine = await pool.query(`SELECT revoked_at FROM access_tokens WHERE user_id = $1`, [user.id])
    expect(mine.rows).toHaveLength(2)
    expect(mine.rows.every((r) => r.revoked_at !== null)).toBe(true)
    const theirs = await pool.query(`SELECT revoked_at FROM access_tokens WHERE user_id = $1`, [other.id])
    expect(theirs.rows[0].revoked_at).toBeNull()
  })
  // PW1 (#813, ADR-0040): a password change ends the App sessions; ADR-0006 reset flows stay intact.
  async function twoTokens(name: string, ip: string) {
    const user = await makeUser(name)
    await pool.query(`INSERT INTO invites (email, code_hash) VALUES ($1, $2)`, [`${name}@test.com`, `${name}-hash`])
    const a = (await (await POST(tokenReq(name, 'password123', ip))).json()).token as string
    const b = (await (await POST(tokenReq(name, 'password123', ip))).json()).token as string
    return { user, a, b }
  }
  async function pantryStatus(token: string) {
    authorization = `Bearer ${token}`
    return (await getPantry(pantryReq())).status
  }

  it('redeeming an email reset revokes every token of the User', async () => {
    const { a, b } = await twoTokens('itesttokreset', '10.254.0.9')
    expect(await pantryStatus(a)).toBe(200)
    const created = await createPasswordResetToken('itesttokreset@test.com')
    await redeemPasswordResetToken(created!.token, 'newpassword456')
    expect(await pantryStatus(a)).toBe(401)
    expect(await pantryStatus(b)).toBe(401)
  })

  it('a forced reset revokes every token of the User', async () => {
    const { user, a, b } = await twoTokens('itesttokforce', '10.254.0.10')
    await forceResetPassword(Number(user.id), 'newpassword456')
    expect(await pantryStatus(a)).toBe(401)
    expect(await pantryStatus(b)).toBe(401)
  })

  it('changing the password with bearer A revokes B and keeps A', async () => {
    const { user, a, b } = await twoTokens('itesttokchange', '10.254.0.11')
    authorization = `Bearer ${a}`
    const res = await patchUser(
      new Request(`http://localhost/api/users/${user.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'password', currentPassword: 'password123', newPassword: 'Newpassword456!' }),
      }),
      { params: Promise.resolve({ id: String(user.id) }) },
    )
    expect(res.status).toBe(200)
    expect(await pantryStatus(a)).toBe(200)
    expect(await pantryStatus(b)).toBe(401)
  })

  it('changing the password with no current token (cookie) revokes every token', async () => {
    const { user, a, b } = await twoTokens('itesttokcookie', '10.254.0.12')
    await updateUserPassword({ userId: Number(user.id), currentPassword: 'password123', newPassword: 'Newpassword456!' })
    expect(await pantryStatus(a)).toBe(401)
    expect(await pantryStatus(b)).toBe(401)
  })
})
