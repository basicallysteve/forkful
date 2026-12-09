import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockAuth = vi.fn()
const mockHasAccess = vi.fn()
const mockVerify = vi.fn()
let authorization: string | null = null
vi.mock('@/auth', () => ({ auth: () => mockAuth() }))
vi.mock('@/lib/access', () => ({ hasAccess: (id: number) => mockHasAccess(id) }))
vi.mock('@/lib/accessTokens', () => ({ verifyAccessToken: (t: string) => mockVerify(t) }))
vi.mock('next/headers', () => ({
  headers: async () => ({ get: (n: string) => (n.toLowerCase() === 'authorization' ? authorization : null) }),
}))

import { getSessionUser } from './auth'

const tokenUser = { userId: 7, username: 'sam', avatarUrl: null, needsOnboarding: false }

beforeEach(() => {
  mockAuth.mockReset()
  mockHasAccess.mockReset()
  mockVerify.mockReset()
  authorization = null
})

describe('getSessionUser with a bearer Access Token', () => {
  it('returns the token user and runs the Access Lock check', async () => {
    authorization = 'Bearer abc.def.ghi'
    mockVerify.mockResolvedValue(tokenUser)
    mockHasAccess.mockResolvedValue(true)
    expect(await getSessionUser()).toMatchObject({ userId: 7, username: 'sam' })
    expect(mockVerify).toHaveBeenCalledWith('abc.def.ghi')
    expect(mockHasAccess).toHaveBeenCalledWith(7)
    expect(mockAuth).not.toHaveBeenCalled()
  })

  it('returns null when the token is invalid, and does not fall back to the cookie', async () => {
    authorization = 'Bearer bad'
    mockVerify.mockResolvedValue(null)
    mockAuth.mockResolvedValue({ user: { id: '7', name: 'sam' } })
    expect(await getSessionUser()).toBeNull()
    expect(mockAuth).not.toHaveBeenCalled()
  })

  it('returns null when the User was Waitlisted after the token was issued', async () => {
    authorization = 'Bearer abc.def.ghi'
    mockVerify.mockResolvedValue(tokenUser)
    mockHasAccess.mockResolvedValue(false)
    expect(await getSessionUser()).toBeNull()
  })

  it('uses the cookie when there is no Authorization header', async () => {
    mockAuth.mockResolvedValue({ user: { id: '7', name: 'sam', image: null } })
    mockHasAccess.mockResolvedValue(true)
    expect(await getSessionUser()).toMatchObject({ userId: 7 })
    expect(mockVerify).not.toHaveBeenCalled()
  })
})
