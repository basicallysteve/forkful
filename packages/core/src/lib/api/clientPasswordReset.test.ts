import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { configureApiClient, resetApiClient, apiRequest } from './client'
import { ApiError, ForbiddenError, PasswordResetRequiredError } from './errors'

// The server's gate (#815) answers 403 with exactly this body; any other 403 keeps its own `error`.
function reply(status: number, body: unknown) {
  const make = (): Response => ({ ok: status < 300, status, json: async () => body, clone: make }) as unknown as Response
  return make()
}

describe('onPasswordResetRequired', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => {
    fetchMock = vi.fn()
    global.fetch = fetchMock as unknown as typeof fetch
    resetApiClient()
  })
  afterEach(() => resetApiClient())

  it('is called once for a 403 password_reset_required, and the request throws the typed error', async () => {
    const onPasswordResetRequired = vi.fn()
    fetchMock.mockResolvedValue(reply(403, { error: 'password_reset_required' }))
    configureApiClient({ baseUrl: 'https://x', getToken: () => 'abc', onPasswordResetRequired })
    const err = await apiRequest('/api/pantry').catch((e) => e)
    expect(err).toBeInstanceOf(PasswordResetRequiredError)
    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(403)
    expect(onPasswordResetRequired).toHaveBeenCalledTimes(1)
  })

  it('passes the token that was sent, so a caller can ignore a late 403 for an old session', async () => {
    const onPasswordResetRequired = vi.fn()
    fetchMock.mockResolvedValue(reply(403, { error: 'password_reset_required' }))
    configureApiClient({ baseUrl: 'https://x', getToken: () => 'abc', onPasswordResetRequired })
    await apiRequest('/api/pantry').catch(() => {})
    expect(onPasswordResetRequired).toHaveBeenCalledWith('abc')
  })

  it('throws the typed error even when no callback is configured', async () => {
    fetchMock.mockResolvedValue(reply(403, { error: 'password_reset_required' }))
    configureApiClient({ baseUrl: 'https://x', getToken: () => 'abc' })
    await expect(apiRequest('/api/pantry')).rejects.toBeInstanceOf(PasswordResetRequiredError)
  })

  it('is not a plain ForbiddenError, so screens do not show it as "not allowed"', () => {
    expect(new PasswordResetRequiredError()).not.toBeInstanceOf(ForbiddenError)
  })

  it.each([
    ['another error text', { error: 'Waitlisted' }],
    ['no error field', {}],
    ['a non-string error', { error: 5 }],
  ])('leaves a 403 with %s unchanged', async (_name, body) => {
    const onPasswordResetRequired = vi.fn()
    fetchMock.mockResolvedValue(reply(403, body))
    configureApiClient({ baseUrl: 'https://x', getToken: () => 'abc', onPasswordResetRequired })
    const res = await apiRequest('/api/pantry')
    expect(res.status).toBe(403)
    expect(onPasswordResetRequired).not.toHaveBeenCalled()
  })

  it('leaves a 403 with an unreadable body unchanged', async () => {
    const onPasswordResetRequired = vi.fn()
    const bad = { ok: false, status: 403, json: async () => { throw new SyntaxError('x') }, clone: () => bad } as unknown as Response
    fetchMock.mockResolvedValue(bad)
    configureApiClient({ baseUrl: 'https://x', getToken: () => 'abc', onPasswordResetRequired })
    expect((await apiRequest('/api/pantry')).status).toBe(403)
    expect(onPasswordResetRequired).not.toHaveBeenCalled()
  })

  it('does not interfere with a 401 that carried a token (ADR-0040)', async () => {
    const onUnauthorized = vi.fn()
    const onPasswordResetRequired = vi.fn()
    fetchMock.mockResolvedValue(reply(401, { error: 'Unauthorized' }))
    configureApiClient({ baseUrl: 'https://x', getToken: () => 'abc', onUnauthorized, onPasswordResetRequired })
    expect((await apiRequest('/api/pantry')).status).toBe(401)
    expect(onUnauthorized).toHaveBeenCalledWith('abc')
    expect(onPasswordResetRequired).not.toHaveBeenCalled()
  })

  it('is not called by the unconfigured (web) client', async () => {
    fetchMock.mockResolvedValue(reply(403, { error: 'password_reset_required' }))
    const res = await apiRequest('/api/pantry')
    expect(res.status).toBe(403)
  })
})
