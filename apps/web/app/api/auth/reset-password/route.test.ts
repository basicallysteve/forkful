import { describe, it, expect, vi, beforeEach, Mock } from 'vitest'
import { POST } from './route'
import { redeemPasswordResetToken, forceResetPassword } from '@/lib/users'
import { getSessionUser } from '@/lib/auth'
import { DomainError } from '@/lib/http/domainError'
import { drizzleQueryError, expectNoLeak } from '@/test/dbError'

vi.mock('@/lib/users', () => ({
  redeemPasswordResetToken: vi.fn(),
  forceResetPassword: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({
  getSessionUser: vi.fn(),
}))

const captureError = vi.hoisted(() => vi.fn())
vi.mock('@/lib/logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), captureError: (...a: unknown[]) => captureError(...a) }))

const createRefreshProof = vi.hoisted(() => vi.fn())
vi.mock('@/lib/sessionRevoke', () => ({ createRefreshProof: (...a: unknown[]) => createRefreshProof(...a) }))

const STRONG_PASSWORD = 'Str0ng!Pass'

function makeRequest(body: Record<string, unknown>) {
  return new Request('http://localhost/api/auth/reset-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('POST /api/auth/reset-password', () => {
  describe('input validation', () => {
    it('returns 400 when newPassword is missing', async () => {
      const res = await POST(makeRequest({ token: 'tok' }))
      expect(res.status).toBe(400)
      expect(redeemPasswordResetToken).not.toHaveBeenCalled()
    })

    it('returns 400 when password is too short', async () => {
      const res = await POST(makeRequest({ token: 'tok', newPassword: 'Short1!' }))
      expect(res.status).toBe(400)
    })

    it('returns 400 when password has no uppercase letter', async () => {
      const res = await POST(makeRequest({ token: 'tok', newPassword: 'str0ng!pass' }))
      expect(res.status).toBe(400)
    })

    it('returns 400 when password has no number', async () => {
      const res = await POST(makeRequest({ token: 'tok', newPassword: 'StrongPass!' }))
      expect(res.status).toBe(400)
    })

    it('returns 400 when password has no special character', async () => {
      const res = await POST(makeRequest({ token: 'tok', newPassword: 'Str0ngPass' }))
      expect(res.status).toBe(400)
    })
  })

  describe('token mode', () => {
    it('returns 400 when token is a non-string type', async () => {
      const res = await POST(makeRequest({ token: 12345, newPassword: STRONG_PASSWORD }))
      expect(res.status).toBe(400)
      expect(redeemPasswordResetToken).not.toHaveBeenCalled()
    })

    it('redeems the token and returns success', async () => {
      (redeemPasswordResetToken as Mock).mockResolvedValue(undefined)

      const res = await POST(makeRequest({ token: 'raw-tok', newPassword: STRONG_PASSWORD }))

      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ type: 'success' })
      expect(redeemPasswordResetToken).toHaveBeenCalledWith('raw-tok', STRONG_PASSWORD)
      expect(forceResetPassword).not.toHaveBeenCalled()
    })

    it('returns 400 when the token has already been used', async () => {
      (redeemPasswordResetToken as Mock).mockRejectedValue(new DomainError('invalid', 'This reset link has already been used'))

      const res = await POST(makeRequest({ token: 'used-tok', newPassword: STRONG_PASSWORD }))

      expect(res.status).toBe(400)
      expect((await res.json()).error).toMatch(/already been used/i)
    })

    it('returns 400 when the token has expired', async () => {
      (redeemPasswordResetToken as Mock).mockRejectedValue(new DomainError('invalid', 'This reset link has expired'))

      const res = await POST(makeRequest({ token: 'old-tok', newPassword: STRONG_PASSWORD }))

      expect(res.status).toBe(400)
      expect((await res.json()).error).toMatch(/expired/i)
    })

    it('returns 400 when the token is invalid', async () => {
      (redeemPasswordResetToken as Mock).mockRejectedValue(new DomainError('invalid', 'Invalid or expired reset link'))

      const res = await POST(makeRequest({ token: 'bad-tok', newPassword: STRONG_PASSWORD }))

      expect(res.status).toBe(400)
    })

    it('answers 500 with the approved generic message for a database error, and sends the detail to captureError', async () => {
      const err = drizzleQueryError();
      (redeemPasswordResetToken as Mock).mockRejectedValue(err)

      const res = await POST(makeRequest({ token: 'tok', newPassword: STRONG_PASSWORD }))

      expect(res.status).toBe(500)
      const body = await res.json()
      expectNoLeak(body)
      expect(body).toEqual({ error: 'Something went wrong' })
      expect(captureError).toHaveBeenCalledWith(err, expect.objectContaining({ area: 'auth' }))
    })
  })

  describe('forced mode (no token)', () => {
    it('answers 500 with the approved generic message for a database error, and returns no proof', async () => {
      const err = drizzleQueryError();
      (getSessionUser as Mock).mockResolvedValue({ userId: 42, username: 'alice', passwordResetRequired: true });
      (forceResetPassword as Mock).mockRejectedValue(err)

      const res = await POST(makeRequest({ newPassword: STRONG_PASSWORD }))

      expect(res.status).toBe(500)
      const body = await res.json()
      expectNoLeak(body)
      expect(body).toEqual({ error: 'Something went wrong' })
      expect(captureError).toHaveBeenCalledWith(err, expect.objectContaining({ area: 'auth' }))
      expect(createRefreshProof).not.toHaveBeenCalled()
    })

    it('returns 401 when there is no session', async () => {
      (getSessionUser as Mock).mockResolvedValue(null)

      const res = await POST(makeRequest({ newPassword: STRONG_PASSWORD }))

      expect(res.status).toBe(401)
      expect(forceResetPassword).not.toHaveBeenCalled()
    })

    it('returns 401 when the session user is not flagged', async () => {
      (getSessionUser as Mock).mockResolvedValue({ userId: 42, username: 'alice', passwordResetRequired: false })

      const res = await POST(makeRequest({ newPassword: STRONG_PASSWORD }))

      expect(res.status).toBe(401)
      expect(forceResetPassword).not.toHaveBeenCalled()
    })

    it('resets the password for the session user and returns passwordChangedAt', async () => {
      (getSessionUser as Mock).mockResolvedValue({ userId: 42, username: 'alice', passwordResetRequired: true });
      (forceResetPassword as Mock).mockResolvedValue(undefined)

      const res = await POST(makeRequest({ newPassword: STRONG_PASSWORD }))

      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.type).toBe('success')
      expect(body.passwordChangedAt).toBeDefined()
      expect(forceResetPassword).toHaveBeenCalledWith(42, STRONG_PASSWORD, { keepTokenId: undefined })
      expect(redeemPasswordResetToken).not.toHaveBeenCalled()
    })

    it('asks for the flagged session explicitly: only this route may see a flagged user', async () => {
      (getSessionUser as Mock).mockResolvedValue({ userId: 42, username: 'alice', passwordResetRequired: true });
      (forceResetPassword as Mock).mockResolvedValue(undefined)

      await POST(makeRequest({ newPassword: STRONG_PASSWORD }))

      expect(getSessionUser).toHaveBeenCalledWith({ allowPasswordResetRequired: true })
    })

    it('finds a flagged user through the flag-aware lookup that the default lookup hides', async () => {
      (getSessionUser as Mock).mockImplementation(async (opts?: { allowPasswordResetRequired?: boolean }) =>
        opts?.allowPasswordResetRequired ? { userId: 42, username: 'alice', passwordResetRequired: true } : null)
      ;(forceResetPassword as Mock).mockResolvedValue(undefined)

      expect((await POST(makeRequest({ newPassword: STRONG_PASSWORD }))).status).toBe(200)
    })

    it('a flagged bearer resets too: the current token is kept and no cookie proof is returned', async () => {
      (getSessionUser as Mock).mockResolvedValue({ userId: 42, username: 'alice', passwordResetRequired: true, accessTokenId: 'jti-9' });
      (forceResetPassword as Mock).mockResolvedValue(undefined)

      const res = await POST(makeRequest({ newPassword: STRONG_PASSWORD }))
      const body = await res.json()

      expect(res.status).toBe(200)
      expect(forceResetPassword).toHaveBeenCalledWith(42, STRONG_PASSWORD, { keepTokenId: 'jti-9' })
      expect(body.refreshProof).toBeUndefined()
      expect(createRefreshProof).not.toHaveBeenCalled()
    })

    it('reusing the current password answers 400 and returns no proof', async () => {
      (getSessionUser as Mock).mockResolvedValue({ userId: 42, username: 'alice', passwordResetRequired: true });
      (forceResetPassword as Mock).mockRejectedValue(new DomainError('invalid', 'New password must be different from your current password'))

      const res = await POST(makeRequest({ newPassword: STRONG_PASSWORD }))

      expect(res.status).toBe(400)
      expect((await res.json()).error).toBe('New password must be different from your current password')
      expect(createRefreshProof).not.toHaveBeenCalled()
    })

    it('a weak password answers 400 before any lookup or write', async () => {
      (getSessionUser as Mock).mockResolvedValue({ userId: 42, username: 'alice', passwordResetRequired: true })

      const res = await POST(makeRequest({ newPassword: 'weakpass' }))

      expect(res.status).toBe(400)
      expect(forceResetPassword).not.toHaveBeenCalled()
    })

    it('returns the refreshProof for the session user, only after the reset succeeded', async () => {
      (getSessionUser as Mock).mockResolvedValue({ userId: 42, username: 'alice', passwordResetRequired: true });
      (forceResetPassword as Mock).mockResolvedValue(undefined)
      createRefreshProof.mockResolvedValue('proof-42')

      const body = await (await POST(makeRequest({ newPassword: STRONG_PASSWORD }))).json()

      expect(createRefreshProof).toHaveBeenCalledWith(42)
      expect(body.refreshProof).toBe('proof-42')
    })

    it('returns no proof when the reset fails', async () => {
      (getSessionUser as Mock).mockResolvedValue({ userId: 42, username: 'alice', passwordResetRequired: true });
      (forceResetPassword as Mock).mockRejectedValue(new DomainError('invalid', 'New password must be different from your current password'))

      const res = await POST(makeRequest({ newPassword: STRONG_PASSWORD }))

      expect(res.status).toBe(400)
      expect(JSON.stringify(await res.json())).not.toContain('refreshProof')
      expect(createRefreshProof).not.toHaveBeenCalled()
    })

    it('a reset by email token returns no proof (no browser to keep signed in)', async () => {
      (redeemPasswordResetToken as Mock).mockResolvedValue(undefined)

      const body = await (await POST(makeRequest({ token: 'abc', newPassword: STRONG_PASSWORD }))).json()

      expect(body.refreshProof).toBeUndefined()
      expect(createRefreshProof).not.toHaveBeenCalled()
    })

    it('returns a valid ISO timestamp for passwordChangedAt', async () => {
      (getSessionUser as Mock).mockResolvedValue({ userId: 1, username: 'bob', passwordResetRequired: true });
      (forceResetPassword as Mock).mockResolvedValue(undefined)

      const res = await POST(makeRequest({ newPassword: STRONG_PASSWORD }))
      const { passwordChangedAt } = await res.json()

      expect(new Date(passwordChangedAt).toString()).not.toBe('Invalid Date')
    })
  })
})
