import { describe, it, expect, vi, afterEach } from 'vitest'
import { apiSearchLoggables } from './foodLog'

afterEach(() => vi.restoreAllMocks())

describe('apiSearchLoggables', () => {
  it('passes the AbortSignal through to fetch', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ foods: [], products: [] }), { status: 200 }),
    )
    const controller = new AbortController()
    await apiSearchLoggables('fre', controller.signal)
    expect(spy.mock.calls[0][0]).toBe('/api/log/search?q=fre')
    expect((spy.mock.calls[0][1] as RequestInit).signal).toBe(controller.signal)
  })
})
