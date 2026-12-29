import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockSession = vi.fn()
const mockRun = vi.fn()
const mockPreview = vi.fn()
const mockLog = vi.fn()

vi.mock('@/lib/auth', () => ({
  getSessionUser: () => mockSession(),
  isAdmin: (id: number) => id === 1,
}))
vi.mock('@/lib/users', () => ({
  requirePasswordResetAll: (...a: unknown[]) => mockRun(...a),
  previewPasswordResetAll: (...a: unknown[]) => mockPreview(...a),
}))
vi.mock('@/lib/logger', () => ({ captureError: vi.fn(), logInfo: (...a: unknown[]) => mockLog(...a) }))

import { GET, POST } from './route'

const post = (body: unknown = { confirm: 'RESET ALL' }) =>
  POST(
    new Request('http://localhost/api/admin/users/require-password-reset-all', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  )

beforeEach(() => {
  mockSession.mockReset().mockResolvedValue({ userId: 1 })
  mockRun.mockReset().mockResolvedValue({ affected: 4, skippedOAuth: 1 })
  mockPreview.mockReset().mockResolvedValue({ affected: 4, skippedOAuth: 1 })
  mockLog.mockReset()
})

describe('/api/admin/users/require-password-reset-all', () => {
  it('returns 401 without a session and 403 for a non-admin, on both methods, changing nothing', async () => {
    mockSession.mockResolvedValue(null)
    expect((await post()).status).toBe(401)
    expect((await GET()).status).toBe(401)
    mockSession.mockResolvedValue({ userId: 2 })
    expect((await post()).status).toBe(403)
    expect((await GET()).status).toBe(403)
    expect(mockRun).not.toHaveBeenCalled()
    expect(mockPreview).not.toHaveBeenCalled()
  })

  it('GET previews the counts for the calling admin without running it', async () => {
    const res = await GET()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ affected: 4, skippedOAuth: 1 })
    expect(mockPreview).toHaveBeenCalledWith(1)
    expect(mockRun).not.toHaveBeenCalled()
  })

  it('POST runs it for the calling admin and returns the counts', async () => {
    const res = await post()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ affected: 4, skippedOAuth: 1 })
    expect(mockRun).toHaveBeenCalledWith(1)
  })

  it('POST audits who ran it and how many were affected', async () => {
    await post()
    expect(mockLog).toHaveBeenCalledWith('Admin required a password reset for all users', {
      adminUserId: 1,
      affected: 4,
      skippedOAuth: 1,
    })
  })

  it('POST refuses without the typed phrase (400) and does nothing', async () => {
    for (const body of [{}, { confirm: 'reset all' }, { confirm: 5 }, 'not json']) {
      expect((await post(body)).status).toBe(400)
    }
    expect(mockRun).not.toHaveBeenCalled()
    expect(mockLog).not.toHaveBeenCalled()
  })

  it('returns 500 when the run fails', async () => {
    mockRun.mockRejectedValue(new Error('db down'))
    expect((await post()).status).toBe(500)
    expect(mockLog).not.toHaveBeenCalled()
  })
})
