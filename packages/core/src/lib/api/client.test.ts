import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { configureApiClient, resetApiClient, apiRequest } from './client'
import { apiFetchPantryItems } from './pantry'
import { apiFetchFoods, apiCreateFood, apiDeleteFood } from './foods'
import { apiFetchDailyLog } from './foodLog'

function okResponse(body: unknown = []) {
  return { ok: true, status: 200, json: async () => body } as Response
}

describe('configureApiClient', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue(okResponse())
    global.fetch = fetchMock as unknown as typeof fetch
    resetApiClient()
  })
  afterEach(() => resetApiClient())

  it('prefixes the base URL and sends the bearer token', async () => {
    configureApiClient({ baseUrl: 'https://x', getToken: () => 'abc' })
    await apiFetchPantryItems()
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://x/api/pantry')
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer abc')
  })

  it('stays relative with no Authorization header when unconfigured', async () => {
    await apiFetchPantryItems()
    expect(fetchMock).toHaveBeenCalledWith('/api/pantry', { signal: undefined })
  })

  it('sends no Authorization header when getToken returns null', async () => {
    configureApiClient({ baseUrl: 'https://x', getToken: () => null })
    await apiFetchPantryItems()
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://x/api/pantry')
    expect(new Headers(init?.headers).has('Authorization')).toBe(false)
  })

  it('awaits an async getToken', async () => {
    configureApiClient({ baseUrl: 'https://x', getToken: async () => 'async-token' })
    await apiFetchPantryItems()
    expect(new Headers(fetchMock.mock.calls[0][1].headers).get('Authorization')).toBe('Bearer async-token')
  })

  it('keeps existing headers such as Content-Type', async () => {
    configureApiClient({ baseUrl: 'https://x', getToken: () => 'abc' })
    fetchMock.mockResolvedValue(okResponse({ id: 1 }))
    await apiCreateFood({ name: 'Apple' } as never)
    const headers = new Headers(fetchMock.mock.calls[0][1].headers)
    expect(headers.get('Content-Type')).toBe('application/json')
    expect(headers.get('Authorization')).toBe('Bearer abc')
  })

  it('routes wrappers that called fetch directly (foods, food log)', async () => {
    configureApiClient({ baseUrl: 'https://x', getToken: () => 'abc' })
    fetchMock.mockResolvedValue(okResponse([]))
    await apiFetchFoods()
    await apiFetchDailyLog('2026-12-09').catch(() => undefined)
    fetchMock.mockResolvedValue({ ok: true, status: 204 } as Response)
    await apiDeleteFood('apple')
    expect(fetchMock.mock.calls.length).toBe(3)
    for (const [url, init] of fetchMock.mock.calls) {
      expect(String(url).startsWith('https://x/api/')).toBe(true)
      expect(new Headers(init.headers).get('Authorization')).toBe('Bearer abc')
    }
  })

  it('sends no token and no prefix to a foreign absolute string URL', async () => {
    configureApiClient({ baseUrl: 'https://x', getToken: () => 'abc' })
    await apiRequest('https://evil.example/api/pantry')
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://evil.example/api/pantry')
    expect(new Headers(init?.headers).has('Authorization')).toBe(false)
  })

  it('sends no token to a foreign URL object', async () => {
    configureApiClient({ baseUrl: 'https://x', getToken: () => 'abc' })
    await apiRequest(new URL('https://evil.example/api/pantry'))
    const [, init] = fetchMock.mock.calls[0]
    expect(new Headers(init?.headers).has('Authorization')).toBe(false)
  })

  it('sends the token to a same-origin absolute URL', async () => {
    configureApiClient({ baseUrl: 'https://x', getToken: () => 'abc' })
    await apiRequest('https://x/api/pantry')
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://x/api/pantry')
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer abc')
  })

  it('keeps the headers of a Request input', async () => {
    configureApiClient({ baseUrl: 'https://x', getToken: () => 'abc' })
    await apiRequest(new Request('https://x/api/pantry', { headers: { 'X-Custom': '1' } }))
    const headers = new Headers(fetchMock.mock.calls[0][1].headers)
    expect(headers.get('X-Custom')).toBe('1')
    expect(headers.get('Authorization')).toBe('Bearer abc')
  })

  it('resetApiClient returns to relative requests', async () => {
    configureApiClient({ baseUrl: 'https://x', getToken: () => 'abc' })
    resetApiClient()
    await apiFetchPantryItems()
    expect(fetchMock).toHaveBeenCalledWith('/api/pantry', { signal: undefined })
  })
})
