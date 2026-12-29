import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockSession = vi.fn()
const mockRequire = vi.fn()

vi.mock('@/lib/auth', () => ({
  getSessionUser: () => mockSession(),
  isAdmin: (id: number) => id === 1,
}))
vi.mock('@/lib/users', () => ({ requirePasswordReset: (...args: unknown[]) => mockRequire(...args) }))
vi.mock('@/lib/logger', () => ({ captureError: vi.fn() }))

import { POST } from './route'

const call = (body: unknown) =>
  POST(
    new Request('http://localhost/api/admin/users/require-password-reset', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  )

beforeEach(() => {
  mockSession.mockReset().mockResolvedValue({ userId: 1 })
  mockRequire.mockReset().mockResolvedValue('ok')
})

describe('POST /api/admin/users/require-password-reset', () => {
  it('returns 401 without a session', async () => {
    mockSession.mockResolvedValue(null)
    expect((await call({ username: 'pat' })).status).toBe(401)
    expect(mockRequire).not.toHaveBeenCalled()
  })

  it('returns 403 for a non-admin and changes nothing', async () => {
    mockSession.mockResolvedValue({ userId: 2 })
    expect((await call({ username: 'pat' })).status).toBe(403)
    expect(mockRequire).not.toHaveBeenCalled()
  })

  it('returns 404 for an unknown user', async () => {
    mockRequire.mockResolvedValue('not_found')
    const res = await call({ username: 'nobody' })
    expect(res.status).toBe(404)
    expect((await res.json()).error).toBe('User not found')
  })

  it('returns 409 with the Google message for an account with no password', async () => {
    mockRequire.mockResolvedValue('no_password')
    const res = await call({ username: 'gina' })
    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe('This account signs in with Google and has no password')
  })

  it('returns 204 with no body and flags the trimmed username', async () => {
    const res = await call({ username: '  pat  ' })
    expect(res.status).toBe(204)
    expect(await res.text()).toBe('')
    expect(mockRequire).toHaveBeenCalledWith('pat')
  })

  it('returns 400 (never 500) for bad bodies and usernames', async () => {
    const bad: unknown[] = ['not json', {}, { username: '' }, { username: '   ' }, { username: 5 }, { username: null }, { username: ['a'] }, { username: 'x'.repeat(10_000) }]
    for (const body of bad) expect((await call(body)).status).toBe(400)
    expect(mockRequire).not.toHaveBeenCalled()
  })

  it('says the username is too long for an over-limit username', async () => {
    const res = await call({ username: 'x'.repeat(300) })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('Username is too long')
  })

  it('returns 500 with a generic message when the write fails', async () => {
    mockRequire.mockRejectedValue(new Error('db down'))
    const res = await call({ username: 'pat' })
    expect(res.status).toBe(500)
    expect(JSON.stringify(await res.json())).not.toContain('db down')
  })
})
