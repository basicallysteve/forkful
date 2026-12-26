import { describe, it, expect, vi, beforeEach, afterAll, afterEach } from 'vitest'
import { Pool } from 'pg'
import { NextRequest } from 'next/server'
import { POST } from '../../app/api/auth/token/route'
import { GET as getPantry } from '../../app/api/pantry/route'
import { signUp, login } from './users'
import { issueAccessToken } from './accessTokens'
import { getSessionUser } from './auth'
import { getAccountGate } from './access'
import { isSessionCutOff } from './sessionCutoff'
import { auth } from '@/auth'

// Only the Auth.js cookie session and the jwt cookie decode are faked; login, the token route, the
// real DB gate and the real proxy run. The pwned check uses the fake adapter (NODE_ENV is test).
vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/email', () => ({ sendGoodbyeEmail: vi.fn().mockResolvedValue(undefined), sendDeactivationExpiryWarningEmail: vi.fn() }))
const getToken = vi.hoisted(() => vi.fn())
vi.mock('next-auth/jwt', () => ({ getToken: (...a: unknown[]) => getToken(...a) }))
let authorization: string | null = null
vi.mock('next/headers', () => ({
  headers: async () => ({ get: (n: string) => (n.toLowerCase() === 'authorization' ? authorization : null) }),
}))

import { proxy } from '../../proxy'

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    `postgresql://${process.env.DATABASE_USER}:${process.env.DATABASE_PASSWORD}@${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME}`,
})

// An entry of the fake adapter's list (pwnedPasswords.fake.ts).
const PWNED = 'ForkfulPwned1!'
const CLEAN = 'Clean-Itest-Pass-7!'
let ipCounter = 0
const nextIp = () => `10.253.0.${++ipCounter}`

function tokenReq(username: string, password: string) {
  return new Request('http://localhost/api/auth/token', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': nextIp() },
    body: JSON.stringify({ username, password }),
  })
}
const pantryReq = () => new Request('http://localhost/api/pantry') as never

async function makeUser(name: string, password: string) {
  const user = await signUp({ username: name, email: `${name}@test.com`, password, cuisinePreferences: [], dietaryRestrictions: [] })
  await pool.query(`INSERT INTO invites (email, code_hash) VALUES ($1, $2)`, [`${name}@test.com`, `${name}-hash`])
  return Number(user.id)
}

async function pantryStatus(token: string) {
  authorization = `Bearer ${token}`
  return (await getPantry(pantryReq())).status
}

describe('Pwned Passwords at sign-in (integration)', () => {
  beforeEach(() => {
    vi.stubEnv('INVITE_ONLY_ACCESS', 'true')
    vi.stubEnv('AUTH_SECRET', 'itest-secret')
    vi.mocked(auth).mockReset().mockResolvedValue(null as never)
    getToken.mockReset()
    authorization = null
  })
  afterEach(async () => {
    vi.unstubAllEnvs()
    await pool.query(`DELETE FROM login_attempts WHERE ip_address LIKE '10.253.%'`)
    await pool.query(`DELETE FROM invites WHERE lower(email) LIKE 'itestpwned%'`)
    await pool.query(`DELETE FROM users WHERE username LIKE 'itestpwned%'`)
  })
  afterAll(async () => { await pool.end() })

  it('token route: a pwned sign-in revokes tokens A and B (401) and the new token gets 403 password_reset_required from the proxy', async () => {
    const id = await makeUser('itestpwnedtok', PWNED)
    const a = (await issueAccessToken(id)).token
    const b = (await issueAccessToken(id)).token
    expect(await pantryStatus(a)).toBe(200)

    const res = await POST(tokenReq('itestpwnedtok', PWNED))
    expect(res.status).toBe(200)
    const body = await res.json() as { token: string }
    expect(Object.keys(body).sort()).toEqual(['expiresAt', 'token'])
    const { token } = body

    expect(await pantryStatus(a)).toBe(401)
    expect(await pantryStatus(b)).toBe(401)

    // The new token is alive (not revoked by this sign-in) but the flag stops it at the proxy (403)...
    const gated = await proxy(new NextRequest('http://localhost:3000/api/pantry', { headers: { authorization: `Bearer ${token}` } }))
    expect(gated.status).toBe(403)
    expect(await gated.json()).toEqual({ error: 'password_reset_required' })
    // ...and the route itself, if the proxy were bypassed, also refuses it.
    expect(await pantryStatus(token)).toBe(401)
    const [row] = (await pool.query(`SELECT revoked_at FROM access_tokens WHERE user_id = $1 ORDER BY date_added DESC LIMIT 1`, [id])).rows
    expect(row.revoked_at).toBeNull()
  })

  it('a pwned sign-in sets the flag; a clean one leaves the user alone and does not cut tokens', async () => {
    const pwnedId = await makeUser('itestpwnedflag', PWNED)
    const cleanId = await makeUser('itestpwnedclean', CLEAN)
    const keep = (await issueAccessToken(cleanId)).token
    await login({ username: 'itestpwnedflag', password: PWNED, ipAddress: nextIp() })
    await login({ username: 'itestpwnedclean', password: CLEAN, ipAddress: nextIp() })
    expect((await getAccountGate(pwnedId))?.passwordResetRequired).toBe(true)
    expect((await getAccountGate(cleanId))?.passwordResetRequired).toBe(false)
    expect((await getAccountGate(cleanId))?.sessionsRevokedAt).toBeNull()
    expect(await pantryStatus(keep)).toBe(200)
  })

  it('web Credentials: the cookie started right after login stays valid, the flag sends it to /reset-password, older cookies are cut off', async () => {
    const id = await makeUser('itestpwnedweb', PWNED)
    const oldCookie = Date.now() - 5000
    await login({ username: 'itestpwnedweb', password: PWNED, ipAddress: nextIp() })
    // jwt callback: `if (account) token.sessionStartedAt = Date.now()` runs after authorize() returns.
    const newCookie = Date.now()
    const gate = await getAccountGate(id)
    expect(gate?.passwordResetRequired).toBe(true)
    expect(isSessionCutOff(newCookie, gate!.sessionsRevokedAt)).toBe(false)
    expect(isSessionCutOff(oldCookie, gate!.sessionsRevokedAt)).toBe(true)

    // getSessionUser: no session for a flagged user, except for the forced reset route.
    vi.mocked(auth).mockResolvedValue({ user: { id: String(id), name: 'x', sessionStartedAt: newCookie }, expires: '2999-01-01' } as never)
    expect(await getSessionUser()).toBeNull()
    expect(await getSessionUser({ allowPasswordResetRequired: true })).not.toBeNull()

    // The proxy: the new cookie goes to /reset-password, the old one is signed out.
    const pageReq = () => new NextRequest('http://localhost:3000/pantry', { headers: { cookie: 'authjs.session-token=abc' } })
    getToken.mockResolvedValue({ userId: id, sessionStartedAt: newCookie })
    const redirect = await proxy(pageReq())
    expect(new URL(redirect.headers.get('location')!).pathname).toBe('/reset-password')
    getToken.mockResolvedValue({ userId: id, sessionStartedAt: oldCookie })
    const signedOut = await proxy(pageReq())
    expect(new URL(signedOut.headers.get('location')!).pathname).toBe('/login')
  })

  it('an already flagged user is not revoked again on the next sign-in', async () => {
    const id = await makeUser('itestpwnedtwice', PWNED)
    await login({ username: 'itestpwnedtwice', password: PWNED, ipAddress: nextIp() })
    const first = (await getAccountGate(id))!.sessionsRevokedAt
    await new Promise((r) => setTimeout(r, 20))
    await login({ username: 'itestpwnedtwice', password: PWNED, ipAddress: nextIp() })
    expect((await getAccountGate(id))!.sessionsRevokedAt).toEqual(first)
  })

  it('a wrong password does not flag the user', async () => {
    const id = await makeUser('itestpwnedwrong', PWNED)
    await expect(login({ username: 'itestpwnedwrong', password: 'Wrong-Itest-Pass-3!', ipAddress: nextIp() })).rejects.toThrow('Invalid username or password')
    expect((await getAccountGate(id))?.passwordResetRequired).toBe(false)
  })
})
