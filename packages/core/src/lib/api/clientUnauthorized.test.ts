import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { configureApiClient, resetApiClient, apiRequest } from './client'

function reply(status: number) {
  return { ok: status < 300, status, json: async () => ({}) } as Response
}

describe('onUnauthorized', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => {
    fetchMock = vi.fn()
    global.fetch = fetchMock as unknown as typeof fetch
    resetApiClient()
  })
  afterEach(() => resetApiClient())

  it('is called once for a 401 on an authenticated request', async () => {
    const onUnauthorized = vi.fn()
    fetchMock.mockResolvedValue(reply(401))
    configureApiClient({ baseUrl: 'https://x', getToken: () => 'abc', onUnauthorized })
    const res = await apiRequest('/api/pantry')
    expect(res.status).toBe(401)
    expect(onUnauthorized).toHaveBeenCalledTimes(1)
  })

  it('passes the token that was sent, so a caller can ignore a stale one', async () => {
    const onUnauthorized = vi.fn()
    fetchMock.mockResolvedValue(reply(401))
    configureApiClient({ baseUrl: 'https://x', getToken: () => 'abc', onUnauthorized })
    await apiRequest('/api/pantry')
    expect(onUnauthorized).toHaveBeenCalledWith('abc')
  })

  it.each([200, 204, 400, 403, 404, 500])('is not called for a %i', async (status) => {
    const onUnauthorized = vi.fn()
    fetchMock.mockResolvedValue(reply(status))
    configureApiClient({ baseUrl: 'https://x', getToken: () => 'abc', onUnauthorized })
    await apiRequest('/api/pantry')
    expect(onUnauthorized).not.toHaveBeenCalled()
  })

  it('is not called for a 401 when no token was sent (a wrong password at sign-in)', async () => {
    const onUnauthorized = vi.fn()
    fetchMock.mockResolvedValue(reply(401))
    configureApiClient({ baseUrl: 'https://x', getToken: () => null, onUnauthorized })
    await apiRequest('/api/auth/token', { method: 'POST' })
    expect(onUnauthorized).not.toHaveBeenCalled()
  })

  it('is not called for a 401 from another origin', async () => {
    const onUnauthorized = vi.fn()
    fetchMock.mockResolvedValue(reply(401))
    configureApiClient({ baseUrl: 'https://x', getToken: () => 'abc', onUnauthorized })
    await apiRequest('https://other.example/thing')
    expect(onUnauthorized).not.toHaveBeenCalled()
  })

  it('leaves the web unchanged: without the option a 401 is returned as before', async () => {
    fetchMock.mockResolvedValue(reply(401))
    configureApiClient({ baseUrl: 'https://x', getToken: () => 'abc' })
    expect((await apiRequest('/api/pantry')).status).toBe(401)
    resetApiClient()
    expect((await apiRequest('/api/pantry')).status).toBe(401)
  })
})
