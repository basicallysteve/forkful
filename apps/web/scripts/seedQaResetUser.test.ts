import { describe, it, expect } from 'vitest'
import { FAKE_PWNED_PASSWORDS } from '@/lib/pwnedPasswords.fake'
import { parseQaResetArgs, QA_RESET_USERNAME, generateQaPassword } from './seedQaResetUser'
import { assertDevDatabase } from './devInviteSeed'
import { isPasswordStrong } from '@forkful/core/utils/password'

const DEV = 'postgres://u:p@aws-0.pooler.supabase.com:6543/postgres?options=project%3Dgifuabcdef'
const PROD = 'postgres://u:p@aws-0.pooler.supabase.com:6543/postgres?options=project%3Dzhjfabcdef'

describe('seed-qa-reset-user (dev-only QA user for the forced reset screen)', () => {
  it('uses a clearly named Test user', () => {
    expect(QA_RESET_USERNAME.toLowerCase().startsWith('test')).toBe(true)
    expect(QA_RESET_USERNAME).toBe('testpw3qa')
  })

  it('--flag sets the flag, --clear-flag clears it, and neither leaves it unflagged on create', () => {
    expect(parseQaResetArgs(['--flag'])).toMatchObject({ flag: true })
    expect(parseQaResetArgs(['--clear-flag'])).toMatchObject({ flag: false })
    expect(parseQaResetArgs([])).toMatchObject({ flag: false })
  })

  it('--pwned gives the user a password on the fake Pwned Passwords list, so the next sign-in trips the check (#816)', () => {
    expect(parseQaResetArgs(['--pwned'])).toMatchObject({ pwned: true, flag: false })
    expect(parseQaResetArgs([])).toMatchObject({ pwned: false })
    expect(FAKE_PWNED_PASSWORDS).toContain(generateQaPassword({ pwned: true }))
    expect(FAKE_PWNED_PASSWORDS).not.toContain(generateQaPassword())
  })

  it('refuses --pwned together with --flag (a flagged user is not checked again)', () => {
    expect(() => parseQaResetArgs(['--pwned', '--flag'])).toThrow(/pwned/i)
  })

  it('refuses --flag together with --clear-flag', () => {
    expect(() => parseQaResetArgs(['--flag', '--clear-flag'])).toThrow(/either/i)
  })

  it('generates a fresh password that passes the app password rule, so the reset form accepts a different one', () => {
    const a = generateQaPassword()
    const b = generateQaPassword()
    expect(isPasswordStrong(a)).toBe(true)
    expect(a).not.toBe(b)
  })

  it('shares the dev-database guard: production and unknown databases are refused', () => {
    expect(() => assertDevDatabase({ DATABASE_URL: DEV })).not.toThrow()
    expect(() => assertDevDatabase({ DATABASE_URL: PROD })).toThrow(/dev/i)
    expect(() => assertDevDatabase({ DATABASE_URL: DEV, POSTGRES_URL: PROD })).toThrow(/dev/i)
  })
})
