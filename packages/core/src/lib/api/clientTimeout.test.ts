import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { configureApiClient, resetApiClient, apiRequest, API_TIMEOUT_MS } from './client'
import { apiCreateToken, serverMessageOrGeneric } from './auth'
import { ApiError } from './errors'

// A fetch that never replies but honours abort, like the real one.
function stalledFetch() {
  return vi.fn((_input: unknown, init?: RequestInit) => {
    return new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal
      const onAbort = () => reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'))
      if (signal?.aborted) onAbort()
      else signal?.addEventListener('abort', onAbort)
    })
  })
}

describe('API request timeout (configured client)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    configureApiClient({ baseUrl: 'https://x', getToken: () => null })
  })
  afterEach(() => {
    resetApiClient()
    vi.useRealTimers()
  })

  it('aborts a request that never replies and throws a friendly network ApiError', async () => {
    const fetchMock = stalledFetch()
    global.fetch = fetchMock as unknown as typeof fetch
    const pending = apiRequest('/api/pantry').catch((e) => e)
    await vi.advanceTimersByTimeAsync(API_TIMEOUT_MS + 1)
    const err = await pending
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ kind: 'network', status: 0 })
    expect(err.message).toContain('took too long')
    expect((fetchMock.mock.calls[0][1] as RequestInit).signal?.aborted).toBe(true)
  })

  it('does not abort before the limit', async () => {
    const fetchMock = stalledFetch()
    global.fetch = fetchMock as unknown as typeof fetch
    apiRequest('/api/pantry').catch(() => {})
    await vi.advanceTimersByTimeAsync(API_TIMEOUT_MS - 1000)
    expect((fetchMock.mock.calls[0][1] as RequestInit).signal?.aborted).toBe(false)
  })

  it("still aborts with the caller's own signal, and rethrows its abort rather than a timeout error", async () => {
    global.fetch = stalledFetch() as unknown as typeof fetch
    const controller = new AbortController()
    const pending = apiRequest('/api/pantry', { signal: controller.signal }).catch((e) => e)
    await vi.advanceTimersByTimeAsync(10)
    controller.abort()
    const err = await pending
    expect(err).not.toBeInstanceOf(ApiError)
    expect((err as Error).name).toBe('AbortError')
  })

  it('aborts at once when the caller signal is already aborted', async () => {
    global.fetch = stalledFetch() as unknown as typeof fetch
    const controller = new AbortController()
    controller.abort()
    const err = await apiRequest('/api/pantry', { signal: controller.signal }).catch((e) => e)
    expect(err).not.toBeInstanceOf(ApiError)
  })

  it('clears the timer when the request succeeds', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true, status: 200 } as Response)
    await apiRequest('/api/pantry')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('clears the timer when the request fails', async () => {
    global.fetch = vi.fn().mockRejectedValue(new TypeError('Network request failed'))
    await apiRequest('/api/pantry').catch(() => {})
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not time out a request to another origin differently: it is still bounded and carries no token', async () => {
    configureApiClient({ baseUrl: 'https://x', getToken: () => 'secret' })
    const fetchMock = stalledFetch()
    global.fetch = fetchMock as unknown as typeof fetch
    const pending = apiRequest('https://other.example/a').catch((e) => e)
    await vi.advanceTimersByTimeAsync(API_TIMEOUT_MS + 1)
    expect(await pending).toBeInstanceOf(ApiError)
    expect(new Headers((fetchMock.mock.calls[0][1] as RequestInit | undefined)?.headers).has('Authorization')).toBe(false)
  })

  it('sign-in times out with the generic message and keeps redirect: manual', async () => {
    const fetchMock = stalledFetch()
    global.fetch = fetchMock as unknown as typeof fetch
    const pending = apiCreateToken('u', 'p').catch((e) => e)
    await vi.advanceTimersByTimeAsync(API_TIMEOUT_MS + 1)
    const err = await pending
    expect(err).toBeInstanceOf(ApiError)
    expect((fetchMock.mock.calls[0][1] as RequestInit).redirect).toBe('manual')
    expect(serverMessageOrGeneric(err)).toBe('Something went wrong. Please try again.')
  })
})

describe('API request timeout (unconfigured client, the web app)', () => {
  it('is untouched: plain fetch with the same arguments', async () => {
    resetApiClient()
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 } as Response)
    global.fetch = fetchMock as unknown as typeof fetch
    await apiRequest('/api/pantry')
    expect(fetchMock).toHaveBeenCalledWith('/api/pantry')
  })
})
