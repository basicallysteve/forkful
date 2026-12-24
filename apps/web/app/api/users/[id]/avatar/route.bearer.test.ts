import { describe, it, expect, vi, beforeEach } from 'vitest'

// The real getSessionUser runs here (only its inputs are mocked), so this proves the App's Access Token
// (ADR-0040) is accepted by the avatar route end to end, without touching Blob or the database.
const mockVerify = vi.fn()
const mockGate = vi.fn()
const cookieSet = vi.fn()
const put = vi.fn()
let authorization: string | null = null

const mockAuth = vi.fn()
vi.mock('@/auth', () => ({ auth: () => mockAuth() }))
vi.mock('@/lib/access', () => ({ getAccountGate: (id: number) => mockGate(id) }))
vi.mock('@/lib/accessTokens', () => ({ verifyAccessToken: (t: string) => mockVerify(t) }))
vi.mock('next/headers', () => ({
  headers: async () => ({ get: (n: string) => (n.toLowerCase() === 'authorization' ? authorization : null) }),
  cookies: async () => ({ set: cookieSet }),
}))
vi.mock('@/lib/users', () => ({
  getUser: vi.fn().mockResolvedValue({ avatarUrl: null }),
  updateUserAvatar: vi.fn(),
  deleteUserAvatar: vi.fn(),
}))
vi.mock('@/lib/TaskRunner', () => ({ taskRunner: { run: vi.fn((fn: () => unknown) => fn()) } }))
vi.mock('@/lib/session', () => ({ encrypt: vi.fn().mockResolvedValue('t'), SESSION_DURATION_MS: 1000 }))
vi.mock('@vercel/blob', () => ({ put: (...args: unknown[]) => put(...args) }))

import { POST, DELETE } from './route'
import { updateUserAvatar, deleteUserAvatar } from '@/lib/users'

function pngRequest(id: string, header = 'Bearer abc.def.ghi') {
  const bytes = new Uint8Array(100)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const file = new File([bytes], 'avatar.png', { type: 'image/png' })
  // jsdom has no Blob.arrayBuffer(); give the magic-byte slice the real bytes.
  file.slice = ((start = 0, end = bytes.length) => {
    const blob = new Blob([bytes.slice(start, end)])
    ;(blob as Blob & { arrayBuffer(): Promise<ArrayBuffer> }).arrayBuffer = () => Promise.resolve(bytes.slice(start, end).buffer)
    return blob
  }) as typeof file.slice
  const formData = new FormData()
  formData.append('file', file)
  const request = Object.assign(new Request(`http://localhost/api/users/${id}/avatar`, { method: 'POST', headers: { authorization: header } }), { formData: async () => formData })
  return { request, params: Promise.resolve({ id }) }
}

beforeEach(() => {
  vi.clearAllMocks()
  authorization = 'Bearer abc.def.ghi'
  mockAuth.mockResolvedValue(null)
  mockVerify.mockResolvedValue({ userId: 7, username: 'sam', avatarUrl: null, needsOnboarding: false })
  mockGate.mockResolvedValue({ active: true, invited: true, passwordResetRequired: false, sessionsRevokedAt: null })
  put.mockResolvedValue({ url: 'https://blob.test/avatars/7-1.png' })
})

describe('avatar route with a bearer Access Token', () => {
  it('uploads the avatar for the token user without setting a session cookie', async () => {
    const { request, params } = pngRequest('7')
    const res = await POST(request, { params })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ url: 'https://blob.test/avatars/7-1.png' })
    expect(updateUserAvatar).toHaveBeenCalledWith({ userId: 7, avatarUrl: 'https://blob.test/avatars/7-1.png', oldAvatarUrl: null })
    expect(cookieSet).not.toHaveBeenCalled()
  })

  it('answers 401 for an invalid token and never uploads', async () => {
    mockVerify.mockResolvedValue(null)
    const { request, params } = pngRequest('7')
    const res = await POST(request, { params })
    expect(res.status).toBe(401)
    expect(put).not.toHaveBeenCalled()
  })

  it('answers 403 when the token user is not the target user', async () => {
    const { request, params } = pngRequest('8')
    expect((await POST(request, { params })).status).toBe(403)
    expect(put).not.toHaveBeenCalled()
  })

  it('removes the avatar for the token user without setting a session cookie', async () => {
    const res = await DELETE(new Request('http://localhost/api/users/7/avatar', { method: 'DELETE', headers: { authorization: 'Bearer abc.def.ghi' } }), { params: Promise.resolve({ id: '7' }) })
    expect(res.status).toBe(200)
    expect(deleteUserAvatar).toHaveBeenCalledWith(7, null)
    expect(cookieSet).not.toHaveBeenCalled()
  })

  it('treats a malformed Authorization header like auth does (cookie session), so the cookie is still reissued', async () => {
    authorization = 'Bearer two words'
    mockAuth.mockResolvedValue({ user: { id: '7', name: 'sam', image: null } })
    const { request, params } = pngRequest('7', 'Bearer two words')
    const res = await POST(request, { params })
    expect(res.status).toBe(200)
    expect(mockVerify).not.toHaveBeenCalled()
    expect(cookieSet).toHaveBeenCalledTimes(1)
  })
})
