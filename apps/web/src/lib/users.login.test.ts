import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  sets: [] as unknown[],
  pwned: vi.fn(),
  revokeSessions: vi.fn(),
  logWarn: vi.fn(),
  compare: vi.fn(),
  order: [] as string[],
}))

vi.mock('@/db', () => {
  const select = () => ({
    from: (table: { [k: symbol]: unknown }) => ({
      // login() reads login_attempts twice and users once; only the users read returns the user.
      where: () => Promise.resolve(
        Object.getOwnPropertySymbols(table).some((s) => String(table[s]) === 'users') && mocks.user ? [mocks.user] : [],
      ),
    }),
  })
  const update = () => ({ set: (v: unknown) => { mocks.sets.push(v); mocks.order.push('flag'); return { where: () => Promise.resolve() } } })
  return { db: { select, update, insert: () => ({ values: () => Promise.resolve() }) } }
})
vi.mock('@/lib/pwnedPasswords', () => ({ isPasswordPwned: mocks.pwned }))
vi.mock('@/lib/sessionRevoke', () => ({ revokeSessions: (...a: unknown[]) => { mocks.order.push('revoke'); return mocks.revokeSessions(...a) } }))
vi.mock('@/lib/logger', () => ({ logWarn: mocks.logWarn, logInfo: vi.fn(), captureError: vi.fn() }))
vi.mock('bcrypt', () => ({ default: { compare: mocks.compare, hash: vi.fn() } }))
vi.mock('@/lib/email', () => ({ sendGoodbyeEmail: vi.fn(), sendDeactivationExpiryWarningEmail: vi.fn() }))

import { login } from './users'

const row = (over: Record<string, unknown> = {}) => ({
  id: 7, username: 'itestpw', email: 'itestpw@example.com', password: 'hashed',
  cuisinePreferences: [], dietaryRestrictions: [], mealSlots: null, avatarUrl: null,
  marketingEmailOptIn: false, recipeSuggestionFrequency: 'weekly', pantryExpirationFrequency: 'weekly',
  enableShoppingListPricingCollection: false, calorieGoal: null, proteinGoal: null, carbsGoal: null,
  fatGoal: null, fiberGoal: null, dateAdded: new Date(), dateDeleted: null, passwordResetRequired: false,
  ...over,
})

beforeEach(() => {
  vi.clearAllMocks()
  mocks.user = row()
  mocks.sets.length = 0
  mocks.order.length = 0
  mocks.compare.mockResolvedValue(true)
  mocks.revokeSessions.mockResolvedValue(undefined)
})

const signIn = () => login({ username: 'itestpw', password: 'the-password', ipAddress: '10.0.0.1' })

describe('login and the Pwned Passwords check', () => {
  it('a pwned password sets the flag, then cuts off sessions, and the sign-in still succeeds', async () => {
    mocks.pwned.mockResolvedValue(true)
    const user = await signIn()
    expect(user.username).toBe('itestpw')
    expect(mocks.sets).toContainEqual({ passwordResetRequired: true })
    expect(mocks.revokeSessions).toHaveBeenCalledWith(7)
    expect(mocks.order).toEqual(['flag', 'revoke'])
  })

  it('an already flagged user is not revoked again', async () => {
    mocks.user = row({ passwordResetRequired: true })
    mocks.pwned.mockResolvedValue(true)
    await signIn()
    expect(mocks.revokeSessions).not.toHaveBeenCalled()
  })

  it('a clean password changes nothing', async () => {
    mocks.pwned.mockResolvedValue(false)
    await signIn()
    expect(mocks.sets).toEqual([])
    expect(mocks.revokeSessions).not.toHaveBeenCalled()
    expect(mocks.logWarn).not.toHaveBeenCalled()
  })

  it('unknown lets the sign-in through, leaves the flag, and logs a warning without the password', async () => {
    mocks.pwned.mockResolvedValue('unknown')
    await expect(signIn()).resolves.toMatchObject({ username: 'itestpw' })
    expect(mocks.sets).toEqual([])
    expect(mocks.revokeSessions).not.toHaveBeenCalled()
    expect(mocks.logWarn).toHaveBeenCalledWith(expect.any(String), { area: 'auth', check: 'pwned', status: 'unknown' })
    expect(JSON.stringify(mocks.logWarn.mock.calls)).not.toContain('the-password')
  })

  it('a check that throws never blocks the sign-in', async () => {
    mocks.pwned.mockRejectedValue(new Error('boom'))
    await expect(signIn()).resolves.toMatchObject({ username: 'itestpw' })
    expect(mocks.revokeSessions).not.toHaveBeenCalled()
  })

  it('a wrong password never calls the check', async () => {
    mocks.compare.mockResolvedValue(false)
    await expect(signIn()).rejects.toThrow('Invalid username or password')
    expect(mocks.pwned).not.toHaveBeenCalled()
  })

  it('an unknown user or an OAuth-only user (no password) never calls the check', async () => {
    mocks.user = null
    await expect(signIn()).rejects.toThrow('Invalid username or password')
    mocks.user = row({ password: null })
    await expect(signIn()).rejects.toThrow('Invalid username or password')
    expect(mocks.pwned).not.toHaveBeenCalled()
  })

  it('a deactivated account never calls the check', async () => {
    mocks.user = row({ dateDeleted: new Date() })
    await expect(signIn()).rejects.toThrow('ACCOUNT_DEACTIVATED')
    expect(mocks.pwned).not.toHaveBeenCalled()
  })

  it('passes the typed password to the check', async () => {
    mocks.pwned.mockResolvedValue(false)
    await signIn()
    expect(mocks.pwned).toHaveBeenCalledWith('the-password')
  })
})
