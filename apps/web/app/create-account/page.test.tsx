import { describe, it, expect, vi, beforeEach } from 'vitest'
import { generateInviteCode, hashInviteCode } from '@/lib/invites'

const mockRedirect = vi.hoisted(() => vi.fn((url: string) => { throw new Error(`REDIRECT:${url}`) }))
const mockHasAccount = vi.fn()
const mockGetInvite = vi.fn()
const createAccountView = vi.hoisted(() => vi.fn(() => null))

vi.mock('next/navigation', () => ({ redirect: mockRedirect }))
vi.mock('@/lib/users', () => ({ emailHasAccount: (...a: unknown[]) => mockHasAccount(...a) }))
vi.mock('@/lib/invites', async (orig) => ({
  ...(await orig<typeof import('@/lib/invites')>()),
  getInviteByEmail: (...a: unknown[]) => mockGetInvite(...a),
}))
vi.mock('@/views/CreateAccount/CreateAccount', () => ({ default: createAccountView }))

import CreateAccountPage from './page'

const code = generateInviteCode()
const params = (p: { email?: string; code?: string }) => Promise.resolve(p)

beforeEach(() => {
  mockRedirect.mockClear()
  createAccountView.mockClear()
  mockHasAccount.mockReset().mockResolvedValue(false)
  mockGetInvite.mockReset().mockResolvedValue({ id: 1, codeHash: hashInviteCode(code), codeUsedAt: null })
})

describe('/create-account invite link', () => {
  it('sends a valid invite link for an email with an account to /login with the existing-account note', async () => {
    mockHasAccount.mockResolvedValue(true)
    await expect(CreateAccountPage({ searchParams: params({ email: 'pat@example.com', code }) })).rejects.toThrow(
      'REDIRECT:/login?existing-account=1',
    )
  })

  it('does not reveal an account for a link whose code does not match (no enumeration)', async () => {
    mockHasAccount.mockResolvedValue(true)
    const page = await CreateAccountPage({ searchParams: params({ email: 'pat@example.com', code: 'wrong' }) })
    expect(mockRedirect).not.toHaveBeenCalled()
    expect(page).toBeTruthy()
  })

  it('does not redirect when the email has no account', async () => {
    await CreateAccountPage({ searchParams: params({ email: 'pat@example.com', code }) })
    expect(mockRedirect).not.toHaveBeenCalled()
  })

  it('does not look anything up without an email and code', async () => {
    await CreateAccountPage({ searchParams: params({}) })
    expect(mockHasAccount).not.toHaveBeenCalled()
    expect(mockRedirect).not.toHaveBeenCalled()
  })
})
