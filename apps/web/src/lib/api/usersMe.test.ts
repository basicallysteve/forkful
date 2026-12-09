import { describe, it, expect, vi } from 'vitest'
import { apiFetchMe } from './users'
import { UnauthorizedError } from './errors'

describe('apiFetchMe', () => {
  it('returns the profile JSON', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ id: '1', username: 'a' }) } as Response)
    expect(await apiFetchMe()).toEqual({ id: '1', username: 'a' })
    expect(vi.mocked(global.fetch).mock.calls[0][0]).toBe('/api/users/me')
  })

  it('throws UnauthorizedError on 401', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({ error: 'Unauthorized' }) } as Response)
    await expect(apiFetchMe()).rejects.toBeInstanceOf(UnauthorizedError)
  })
})
