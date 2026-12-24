import { describe, it, expect, vi, beforeEach } from 'vitest'
import { apiCreateToken, apiRevokeToken, apiForgotPassword, apiResetPassword, apiSubmitOnboarding, serverMessageOrGeneric, GENERIC_AUTH_ERROR } from './auth'
import { ApiError } from './errors'

function respond(status: number, body: unknown) {
  global.fetch = vi.fn().mockResolvedValue({ ok: status >= 200 && status < 300, status, json: async () => body } as Response)
}
function lastCall() {
  const [url, init] = vi.mocked(global.fetch).mock.calls[0]
  return { url, init: init as RequestInit }
}

beforeEach(() => vi.restoreAllMocks())

describe('apiForgotPassword', () => {
  it('posts the email and returns the server answer', async () => {
    respond(200, { type: 'oauth', providers: ['google'] })
    expect(await apiForgotPassword('a@b.co')).toEqual({ type: 'oauth', providers: ['google'] })
    const { url, init } = lastCall()
    expect(url).toBe('/api/auth/forgot-password')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual({ email: 'a@b.co' })
  })

  it('throws an ApiError with the server message on failure', async () => {
    respond(429, { error: 'Too many requests' })
    await expect(apiForgotPassword('a@b.co')).rejects.toMatchObject({ message: 'Too many requests', status: 429 })
  })

  it('falls back to "Something went wrong" when the server sends no message', async () => {
    respond(500, {})
    const err = await apiForgotPassword('a@b.co').catch(e => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err.message).toBe('Something went wrong')
  })
})

describe('apiResetPassword', () => {
  it('sends the token and new password in token mode', async () => {
    respond(200, {})
    await apiResetPassword({ token: 't1', newPassword: 'pw' })
    const { url, init } = lastCall()
    expect(url).toBe('/api/auth/reset-password')
    expect(JSON.parse(init.body as string)).toEqual({ token: 't1', newPassword: 'pw' })
  })

  it('sends only the new password in forced mode and returns passwordChangedAt', async () => {
    respond(200, { passwordChangedAt: '2026-01-01', refreshProof: 'proof-1' })
    const data = await apiResetPassword({ newPassword: 'pw' })
    expect(data.refreshProof).toBe('proof-1')
    expect(JSON.parse(lastCall().init.body as string)).toEqual({ newPassword: 'pw' })
    expect(data.passwordChangedAt).toBe('2026-01-01')
  })

  it('throws with the server message on an invalid token', async () => {
    respond(400, { error: 'Invalid or expired token' })
    await expect(apiResetPassword({ token: 'x', newPassword: 'pw' })).rejects.toMatchObject({ message: 'Invalid or expired token' })
  })
})

describe('apiSubmitOnboarding', () => {
  const prefs = { cuisinePreferences: ['thai'], dietaryRestrictions: [], marketingEmailOptIn: true }

  it('posts the preferences to the user onboarding route', async () => {
    respond(200, {})
    await apiSubmitOnboarding('u1', prefs)
    const { url, init } = lastCall()
    expect(url).toBe('/api/users/u1/onboarding')
    expect(init.credentials).toBe('same-origin')
    expect(JSON.parse(init.body as string)).toEqual(prefs)
  })

  it('throws with the server message, else the generic one', async () => {
    respond(400, { error: 'Bad cuisine' })
    await expect(apiSubmitOnboarding('u1', prefs)).rejects.toMatchObject({ message: 'Bad cuisine' })
    respond(500, null)
    await expect(apiSubmitOnboarding('u1', prefs)).rejects.toMatchObject({ message: 'Something went wrong. Please try again.' })
  })
})

describe('serverMessageOrGeneric', () => {
  it('uses the server message for API failures, the generic one for network and unknown errors', () => {
    expect(serverMessageOrGeneric(new ApiError({ status: 400, kind: 'invalid', message: 'Bad token' }))).toBe('Bad token')
    expect(serverMessageOrGeneric(new ApiError({ status: 0, kind: 'network', message: 'Failed to fetch' }))).toBe(GENERIC_AUTH_ERROR)
    expect(serverMessageOrGeneric(new SyntaxError('Unexpected token'))).toBe('Something went wrong. Please try again.')
  })
})

describe('apiCreateToken', () => {
  it('posts the credentials and returns the token and expiry', async () => {
    respond(200, { token: 'tok-1', expiresAt: '2027-01-01T00:00:00.000Z' })
    expect(await apiCreateToken('maya', 'pw')).toEqual({ token: 'tok-1', expiresAt: '2027-01-01T00:00:00.000Z' })
    const { url, init } = lastCall()
    expect(url).toBe('/api/auth/token')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual({ username: 'maya', password: 'pw' })
  })

  it('throws an ApiError with the server message for a wrong password', async () => {
    respond(401, { error: 'Invalid username or password' })
    await expect(apiCreateToken('maya', 'bad')).rejects.toMatchObject({ message: 'Invalid username or password', status: 401 })
  })

  it('throws with the waitlist message for a waitlisted account', async () => {
    respond(403, { error: 'Your account is on the waitlist.', code: 'WAITLISTED' })
    await expect(apiCreateToken('maya', 'pw')).rejects.toMatchObject({ message: 'Your account is on the waitlist.', status: 403 })
  })

  it('refuses redirects so the password is never re-sent to another host', async () => {
    respond(200, { token: 'tok-1', expiresAt: '2027-01-01T00:00:00.000Z' })
    await apiCreateToken('maya', 'pw')
    expect(lastCall().init.redirect).toBe('manual')
  })

  it.each([
    ['a 308 redirect', { ok: false, status: 308, type: 'basic' }],
    ['an opaque redirect (status 0)', { ok: false, status: 0, type: 'opaqueredirect' }],
  ])('throws a generic ApiError for %s, even if the body is not JSON', async (_name, res) => {
    global.fetch = vi.fn().mockResolvedValue({ ...res, json: async () => { throw new SyntaxError('Unexpected token <') } } as unknown as Response)
    const err = await apiCreateToken('maya', 'pw').catch(e => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(serverMessageOrGeneric(err)).toBe(GENERIC_AUTH_ERROR)
  })

  it('throws a generic ApiError when a 200 reply is not JSON', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token <') } } as unknown as Response)
    const err = await apiCreateToken('maya', 'pw').catch(e => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(serverMessageOrGeneric(err)).toBe(GENERIC_AUTH_ERROR)
  })

  it('throws a generic ApiError when a 200 reply has no token', async () => {
    respond(200, { hello: 'world' })
    const err = await apiCreateToken('maya', 'pw').catch(e => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(serverMessageOrGeneric(err)).toBe(GENERIC_AUTH_ERROR)
  })
})

describe('apiRevokeToken', () => {
  it('sends DELETE and resolves on 204', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true, status: 204 } as Response)
    await expect(apiRevokeToken()).resolves.toBeUndefined()
    const { url, init } = lastCall()
    expect(url).toBe('/api/auth/token')
    expect(init.method).toBe('DELETE')
  })

  it('throws on a server error', async () => {
    respond(500, { error: 'Something went wrong' })
    await expect(apiRevokeToken()).rejects.toMatchObject({ status: 500 })
  })
})
