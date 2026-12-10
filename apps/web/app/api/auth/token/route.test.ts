import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockLogin = vi.fn()
const mockTrack = vi.fn()
const mockHasAccess = vi.fn()
const mockIssue = vi.fn()
const mockRevoke = vi.fn()
vi.mock('@/lib/users', () => ({
  login: (a: unknown) => mockLogin(a),
  trackLoginAttempt: (a: unknown) => mockTrack(a),
}))
vi.mock('@/lib/access', () => ({ hasAccess: (id: number) => mockHasAccess(id) }))
vi.mock('@/lib/accessTokens', () => ({ issueAccessToken: (id: number) => mockIssue(id), revokeAccessToken: (t: string) => mockRevoke(t) }))

import { POST, DELETE } from './route'

function req(body: unknown) {
  return new Request('http://localhost/api/auth/token', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '9.9.9.9' },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  for (const m of [mockLogin, mockTrack, mockHasAccess, mockIssue, mockRevoke]) m.mockReset()
})

describe('POST /api/auth/token', () => {
  it('returns 200 with token and expiresAt for valid credentials', async () => {
    const expiresAt = new Date('2027-01-08T00:00:00.000Z')
    mockLogin.mockResolvedValue({ id: '7', username: 'sam' })
    mockHasAccess.mockResolvedValue(true)
    mockIssue.mockResolvedValue({ token: 'jwt.value.here', expiresAt })
    const res = await POST(req({ username: 'sam', password: 'pw' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ token: 'jwt.value.here', expiresAt: expiresAt.toISOString() })
    expect(mockIssue).toHaveBeenCalledWith(7)
    expect(mockLogin).toHaveBeenCalledWith({ username: 'sam', password: 'pw', ipAddress: '9.9.9.9' })
  })

  it('returns 401 with the web login message for a wrong password', async () => {
    mockLogin.mockRejectedValue(new Error('Invalid username or password'))
    const res = await POST(req({ username: 'sam', password: 'bad' }))
    expect(res.status).toBe(401)
    expect((await res.json()).error).toBe('Invalid username or password')
    expect(mockIssue).not.toHaveBeenCalled()
  })

  it('returns 403 and issues no token for a Waitlisted User', async () => {
    mockLogin.mockResolvedValue({ id: '7', username: 'sam' })
    mockHasAccess.mockResolvedValue(false)
    const res = await POST(req({ username: 'sam', password: 'pw' }))
    expect(res.status).toBe(403)
    expect((await res.json()).code).toBe('WAITLISTED')
    expect(mockIssue).not.toHaveBeenCalled()
  })

  it('returns the deactivated error for a deactivated account', async () => {
    mockLogin.mockRejectedValue(new Error('ACCOUNT_DEACTIVATED'))
    const res = await POST(req({ username: 'sam', password: 'pw' }))
    expect(res.status).toBe(403)
    expect((await res.json()).code).toBe('ACCOUNT_DEACTIVATED')
    expect(mockIssue).not.toHaveBeenCalled()
  })

  it('returns 429 when the login rate limit trips', async () => {
    mockLogin.mockRejectedValue(new Error('Too many failed login attempts. Please try again later.'))
    const res = await POST(req({ username: 'sam', password: 'pw' }))
    expect(res.status).toBe(429)
    expect((await res.json()).error).toBe('Too many failed login attempts. Please try again later.')
  })

  it('returns 400 for a missing or non-string username or password', async () => {
    expect((await POST(req({ username: 'sam' }))).status).toBe(400)
    expect((await POST(req({ username: 1, password: 'x' }))).status).toBe(400)
    expect(mockLogin).not.toHaveBeenCalled()
  })
})

describe('DELETE /api/auth/token', () => {
  const del = (authorization?: string) =>
    new Request('http://localhost/api/auth/token', { method: 'DELETE', headers: authorization ? { authorization } : {} })

  it('revokes the presented bearer token and returns 204', async () => {
    mockRevoke.mockResolvedValue(undefined)
    const res = await DELETE(del('Bearer abc.def.ghi'))
    expect(res.status).toBe(204)
    expect(mockRevoke).toHaveBeenCalledWith('abc.def.ghi')
  })

  it('returns 204 again for a repeat DELETE of an already revoked token', async () => {
    mockRevoke.mockResolvedValue(undefined)
    expect((await DELETE(del('Bearer abc.def.ghi'))).status).toBe(204)
    expect((await DELETE(del('Bearer abc.def.ghi'))).status).toBe(204)
  })

  it('returns 204 without touching anything when there is no bearer header', async () => {
    const res = await DELETE(del())
    expect(res.status).toBe(204)
    expect(mockRevoke).not.toHaveBeenCalled()
  })
})
