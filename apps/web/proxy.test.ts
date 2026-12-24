// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { SignJWT } from 'jose'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { accessTokenKey } from '@/lib/accessTokenSecret'

const mockGetToken = vi.fn()
const mockGate = vi.fn()
vi.mock('next-auth/jwt', () => ({ getToken: (...a: unknown[]) => mockGetToken(...a) }))
vi.mock('@/lib/access', () => ({ getAccountGate: (id: number) => mockGate(id) }))

import { proxy, config } from './proxy'

const open = { active: true, invited: true, passwordResetRequired: false, sessionsRevokedAt: null as Date | null }
const flagged = { ...open, passwordResetRequired: true }

function req(path: string, opts: { signedIn?: boolean; method?: string; bearer?: string; secure?: boolean } = {}) {
  const { signedIn = true, method = 'GET', bearer, secure = false } = opts
  const headers: Record<string, string> = {}
  if (signedIn) headers.cookie = `${secure ? '__Secure-' : ''}authjs.session-token=abc`
  if (bearer !== undefined) headers.authorization = bearer
  return new NextRequest(`${secure ? 'https://example.com' : 'http://localhost:3000'}${path}`, { method, headers })
}

const pathOf = (res: Response) => new URL(res.headers.get('location')!)
const passedThrough = (res: Response) => res.headers.get('location') === null && res.status === 200

/** A real Access Token as `issueAccessToken` signs it (ADR-0040): same key helper, issuer and audience. */
async function accessToken(userId: number, overrides: { key?: Uint8Array; audience?: string } = {}) {
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(userId))
    .setJti('jti-1')
    .setIssuer('forkful')
    .setAudience(overrides.audience ?? 'forkful-access-token')
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(overrides.key ?? accessTokenKey())
}

beforeEach(() => {
  vi.stubEnv('AUTH_SECRET', 'proxy-test-secret')
  vi.stubEnv('ACCESS_TOKEN_SECRET', '')
  mockGetToken.mockReset()
  mockGate.mockReset()
  mockGetToken.mockResolvedValue({ userId: 7, sessionStartedAt: Date.now() })
  mockGate.mockResolvedValue(open)
})

describe('proxy access lock (ADR-0032)', () => {
  it('redirects a signed-in user without an Invite from /pantry to /waitlist', async () => {
    mockGate.mockResolvedValue({ ...open, invited: false })
    const res = await proxy(req('/pantry'))
    expect(res.status).toBe(307)
    expect(pathOf(res).pathname).toBe('/waitlist')
    expect(mockGate).toHaveBeenCalledWith(7)
  })

  it('lets an allowed user through', async () => {
    expect(passedThrough(await proxy(req('/pantry')))).toBe(true)
  })

  it('locks other account pages too', async () => {
    mockGate.mockResolvedValue({ ...open, invited: false })
    for (const p of ['/profile', '/log', '/shopping-list', '/recipes/new']) {
      expect(pathOf(await proxy(req(p))).pathname, p).toBe('/waitlist')
    }
  })

  it('leaves public routes alone even for a signed-in user without an Invite', async () => {
    mockGate.mockResolvedValue({ ...open, invited: false })
    for (const p of ['/recipes', '/blog', '/blog/some-post', '/about', '/waitlist', '/waitlist/leave', '/login']) {
      expect(passedThrough(await proxy(req(p))), p).toBe(true)
    }
  })

  it('reads the __Secure- session cookie used over https (previews and production)', async () => {
    mockGate.mockResolvedValue({ ...open, invited: false })
    const res = await proxy(req('/pantry', { secure: true }))
    expect(mockGetToken).toHaveBeenCalledWith(expect.objectContaining({ secureCookie: true }))
    expect(pathOf(res).pathname).toBe('/waitlist')
  })

  it('reads the plain session cookie over http', async () => {
    await proxy(req('/pantry'))
    expect(mockGetToken).toHaveBeenCalledWith(expect.objectContaining({ secureCookie: false }))
  })

  it('still sends signed-out visitors on protected routes to /login without a DB check', async () => {
    const res = await proxy(req('/pantry', { signedIn: false }))
    expect(pathOf(res).pathname).toBe('/login')
    expect(pathOf(res).search).toBe('')
    expect(mockGate).not.toHaveBeenCalled()
  })

  it('does one account lookup for a signed-in page request', async () => {
    await proxy(req('/pantry'))
    expect(mockGate).toHaveBeenCalledTimes(1)
  })
})

describe('proxy pages: password_reset_required (ADR-0043)', () => {
  beforeEach(() => mockGate.mockResolvedValue(flagged))

  it('redirects a flagged user from /pantry to /reset-password', async () => {
    const res = await proxy(req('/pantry'))
    expect(res.status).toBe(307)
    expect(pathOf(res).pathname).toBe('/reset-password')
  })

  it('redirects a flagged user from every other page too, public ones included', async () => {
    for (const p of ['/', '/recipes', '/blog', '/profile', '/log']) {
      expect(pathOf(await proxy(req(p))).pathname, p).toBe('/reset-password')
    }
  })

  it('exempts the reset screen, forgot-password, login, logout and /api/auth', async () => {
    for (const p of ['/reset-password', '/forgot-password', '/login', '/logout']) {
      expect(passedThrough(await proxy(req(p))), p).toBe(true)
    }
  })

  it('does not exempt look-alike paths: only whole path segments match', async () => {
    for (const p of ['/login-evil', '/logout-x', '/forgot-password-x']) {
      expect(pathOf(await proxy(req(p))).pathname, p).toBe('/reset-password')
    }
    for (const p of ['/login/', '/login/x', '/reset-password/', '/forgot-password/']) {
      expect(passedThrough(await proxy(req(p))), p).toBe(true)
    }
  })

  it('takes the flag from the account lookup, not the cookie', async () => {
    mockGetToken.mockResolvedValue({ userId: 7, needsPasswordReset: true, sessionStartedAt: Date.now() })
    mockGate.mockResolvedValue(open)
    expect(passedThrough(await proxy(req('/pantry')))).toBe(true)
    mockGetToken.mockResolvedValue({ userId: 7, sessionStartedAt: Date.now() })
    mockGate.mockResolvedValue(flagged)
    expect(pathOf(await proxy(req('/pantry'))).pathname).toBe('/reset-password')
  })

  it('does not redirect an unflagged user whose password is 200 days old (the timer is gone)', async () => {
    const old = new Date(Date.now() - 200 * 24 * 60 * 60 * 1000).toISOString()
    mockGetToken.mockResolvedValue({ userId: 7, passwordChangedAt: old, needsPasswordReset: true, sessionStartedAt: Date.now() })
    mockGate.mockResolvedValue(open)
    for (const p of ['/pantry', '/recipes', '/']) expect(passedThrough(await proxy(req(p))), p).toBe(true)
  })

  it('does not send a Waitlisted User to /reset-password; locked pages go to /waitlist', async () => {
    mockGate.mockResolvedValue({ ...flagged, invited: false })
    expect(pathOf(await proxy(req('/pantry'))).pathname).toBe('/waitlist')
    expect(passedThrough(await proxy(req('/waitlist')))).toBe(true)
  })

  it('does not redirect a visitor with no session cookie', async () => {
    expect(passedThrough(await proxy(req('/recipes', { signedIn: false })))).toBe(true)
    expect(mockGate).not.toHaveBeenCalled()
  })
})

describe('proxy /reset-password page access', () => {
  it('lets a flagged user in', async () => {
    mockGate.mockResolvedValue(flagged)
    expect(passedThrough(await proxy(req('/reset-password')))).toBe(true)
  })

  it('lets an email-link visitor in with ?token=, signed in or not, without a lookup', async () => {
    expect(passedThrough(await proxy(req('/reset-password?token=abc', { signedIn: false })))).toBe(true)
    expect(passedThrough(await proxy(req('/reset-password?token=abc')))).toBe(true)
    expect(mockGate).not.toHaveBeenCalled()
  })

  it('sends a signed-out visitor to /login', async () => {
    expect(pathOf(await proxy(req('/reset-password', { signedIn: false }))).pathname).toBe('/login')
  })

  it('sends a signed-in user who is not flagged to /login', async () => {
    expect(pathOf(await proxy(req('/reset-password'))).pathname).toBe('/login')
  })
})

describe('proxy pages: a cut-off web session goes to /login?signedOut=1', () => {
  it('redirects when the cookie started before sessions_revoked_at', async () => {
    mockGetToken.mockResolvedValue({ userId: 7, sessionStartedAt: 1000 })
    mockGate.mockResolvedValue({ ...open, sessionsRevokedAt: new Date(2000) })
    const res = await proxy(req('/pantry'))
    expect(pathOf(res).pathname).toBe('/login')
    expect(pathOf(res).search).toBe('?signedOut=1')
  })

  it('redirects when the cookie does not decode (cookie present, no session)', async () => {
    mockGetToken.mockResolvedValue(null)
    const res = await proxy(req('/pantry'))
    expect(pathOf(res).pathname).toBe('/login')
    expect(pathOf(res).search).toBe('?signedOut=1')
    expect(mockGate).not.toHaveBeenCalled()
  })

  it('redirects a deactivated user and a user whose row is gone', async () => {
    mockGate.mockResolvedValue({ ...open, active: false })
    expect(pathOf(await proxy(req('/profile'))).search).toBe('?signedOut=1')
    mockGate.mockResolvedValue(null)
    expect(pathOf(await proxy(req('/profile'))).search).toBe('?signedOut=1')
  })

  it('keeps a session that started at or after the revocation, and a legacy cookie with no claim before any revocation', async () => {
    mockGetToken.mockResolvedValue({ userId: 7, sessionStartedAt: 2000 })
    mockGate.mockResolvedValue({ ...open, sessionsRevokedAt: new Date(2000) })
    expect(passedThrough(await proxy(req('/pantry')))).toBe(true)
    mockGetToken.mockResolvedValue({ userId: 7 })
    mockGate.mockResolvedValue(open)
    expect(passedThrough(await proxy(req('/pantry')))).toBe(true)
  })

  it('cuts off a legacy cookie with no claim once a revocation exists', async () => {
    mockGetToken.mockResolvedValue({ userId: 7 })
    mockGate.mockResolvedValue({ ...open, sessionsRevokedAt: new Date(2000) })
    expect(pathOf(await proxy(req('/pantry'))).search).toBe('?signedOut=1')
  })

  it('does not fire without a cookie: a signed-out visitor gets the plain /login', async () => {
    const res = await proxy(req('/pantry', { signedIn: false }))
    expect(pathOf(res).search).toBe('')
  })

  it('leaves public pages and /login itself alone, so there is no redirect loop', async () => {
    mockGetToken.mockResolvedValue({ userId: 7, sessionStartedAt: 1000 })
    mockGate.mockResolvedValue({ ...open, sessionsRevokedAt: new Date(2000) })
    for (const p of ['/recipes', '/blog', '/login', '/forgot-password']) {
      expect(passedThrough(await proxy(req(p))), p).toBe(true)
    }
  })
})

describe('proxy API gate: password_reset_required (ADR-0043)', () => {
  it('is part of the matcher, next to the page matcher that still skips static files', () => {
    expect(config.matcher).toContain('/api/:path*')
    expect(config.matcher.some((m) => m.includes('_next/static'))).toBe(true)
  })

  it('does not exempt look-alike API paths such as /api/authx', async () => {
    mockGate.mockResolvedValue(flagged)
    for (const p of ['/api/authx', '/api/auth-x/session']) {
      expect((await proxy(req(p))).status, p).toBe(403)
    }
    expect(passedThrough(await proxy(req('/api/auth')))).toBe(true)
  })

  it('page matcher skips every static file extension present in public/', () => {
    const publicDir = join(__dirname, 'public')
    const exts = new Set(readdirSync(publicDir, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile() && e.name.includes('.'))
      .map((e) => e.name.split('.').pop()!.toLowerCase()))
    expect(exts.size).toBeGreaterThan(0)
    const pageMatcher = config.matcher.find((m) => m.includes('_next/static'))!
    const group = /\\\.\(\?:([^)]*)\)\$/.exec(pageMatcher)![1].split('|')
    for (const ext of exts) expect(group, ext).toContain(ext)
  })

  it('answers a flagged cookie on GET /api/pantry with 403 password_reset_required', async () => {
    mockGate.mockResolvedValue(flagged)
    const res = await proxy(req('/api/pantry'))
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'password_reset_required' })
  })

  it('answers a flagged bearer on GET /api/pantry the same way, with the id from the verified token', async () => {
    mockGate.mockResolvedValue(flagged)
    const res = await proxy(req('/api/pantry', { signedIn: false, bearer: `Bearer ${await accessToken(7)}` }))
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'password_reset_required' })
    expect(mockGate).toHaveBeenCalledWith(7)
    expect(mockGetToken).not.toHaveBeenCalled()
  })

  it('gates writes as well as reads', async () => {
    mockGate.mockResolvedValue(flagged)
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect((await proxy(req('/api/pantry', { method }))).status, method).toBe(403)
    }
  })

  it('lets a flagged user reach POST /api/auth/reset-password and DELETE /api/auth/token, and Auth.js', async () => {
    mockGate.mockResolvedValue(flagged)
    const bearer = `Bearer ${await accessToken(7)}`
    for (const [method, path] of [['POST', '/api/auth/reset-password'], ['DELETE', '/api/auth/token'], ['GET', '/api/auth/session'], ['POST', '/api/auth/signout']] as const) {
      expect(passedThrough(await proxy(req(path, { method }))), `cookie ${method} ${path}`).toBe(true)
      expect(passedThrough(await proxy(req(path, { method, signedIn: false, bearer }))), `bearer ${method} ${path}`).toBe(true)
    }
  })

  it('leaves an unflagged cookie or bearer request unchanged', async () => {
    expect(passedThrough(await proxy(req('/api/pantry')))).toBe(true)
    const bearer = `Bearer ${await accessToken(7)}`
    expect(passedThrough(await proxy(req('/api/pantry', { signedIn: false, bearer })))).toBe(true)
  })

  it('does nothing for a request with no session cookie and no bearer, and makes no lookup', async () => {
    expect(passedThrough(await proxy(req('/api/pantry', { signedIn: false })))).toBe(true)
    expect(mockGate).not.toHaveBeenCalled()
    expect(mockGetToken).not.toHaveBeenCalled()
  })

  it('runs only the gate on /api: no page redirects and no access lock', async () => {
    mockGate.mockResolvedValue({ ...open, invited: false })
    expect(passedThrough(await proxy(req('/api/pantry')))).toBe(true)
    expect(passedThrough(await proxy(req('/api/foods/new', { signedIn: false })))).toBe(true)
  })

  it('passes a cookie that does not decode through to the route (which answers 401)', async () => {
    mockGetToken.mockResolvedValue(null)
    expect(passedThrough(await proxy(req('/api/pantry')))).toBe(true)
    expect(mockGate).not.toHaveBeenCalled()
  })

  it('never throws on a malformed bearer: it passes through and makes no lookup', async () => {
    const wrongKey = new TextEncoder().encode('some-other-secret')
    const bad = [
      'Bearer ', 'Bearer', 'Bearer not-a-jwt', 'Bearer a.b.c', 'Basic dXNlcjpwYXNz', 'bearer   ', '',
      `Bearer ${await accessToken(7, { key: wrongKey })}`,
      `Bearer ${await accessToken(7, { audience: 'someone-else' })}`,
      `Bearer ${await accessToken(Number.NaN)}`,
    ]
    mockGate.mockResolvedValue(flagged)
    for (const authorization of bad) {
      const res = await proxy(req('/api/pantry', { signedIn: false, bearer: authorization }))
      expect(passedThrough(res), JSON.stringify(authorization)).toBe(true)
    }
    expect(mockGate).not.toHaveBeenCalled()
  })

  it('treats a bearer like getSessionUser does: it never falls back to the cookie', async () => {
    mockGate.mockResolvedValue(flagged)
    const res = await proxy(req('/api/pantry', { bearer: 'Bearer not-a-jwt' }))
    expect(passedThrough(res)).toBe(true)
    expect(mockGate).not.toHaveBeenCalled()
  })

  it('verifies the bearer with the Access Token key helper, not AUTH_SECRET directly', async () => {
    vi.stubEnv('ACCESS_TOKEN_SECRET', 'dedicated-access-token-secret')
    mockGate.mockResolvedValue(flagged)
    const signedWithAuthSecret = await accessToken(7, { key: new TextEncoder().encode('proxy-test-secret') })
    expect(passedThrough(await proxy(req('/api/pantry', { signedIn: false, bearer: `Bearer ${signedWithAuthSecret}` })))).toBe(true)
    const signedWithDedicated = await accessToken(7)
    expect((await proxy(req('/api/pantry', { signedIn: false, bearer: `Bearer ${signedWithDedicated}` }))).status).toBe(403)
  })

  it('fails open when the account lookup throws: the route still checks the flag (getSessionUser)', async () => {
    mockGate.mockRejectedValue(new Error('db down'))
    expect(passedThrough(await proxy(req('/api/pantry')))).toBe(true)
  })
})
