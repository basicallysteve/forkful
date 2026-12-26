import { parseArgs } from 'node:util'
import { randomBytes } from 'node:crypto'
import { FAKE_PWNED_PASSWORDS } from '@/lib/pwnedPasswords.fake'

/** The one QA user the forced reset screen is tested with (dev database only). `Test`-prefixed so it is easy to find and clean up. */
export const QA_RESET_USERNAME = 'testpw3qa'
export const QA_RESET_EMAIL = 'testpw3qa@example.com'

export type QaResetArgs = { flag: boolean; pwned: boolean; credentialsFile?: string }

/**
 * `--flag` sets password_reset_required, `--clear-flag` clears it; with neither the user is left unflagged.
 * `--pwned` gives the (unflagged) user a password on the fake Pwned Passwords list: the next sign-in flags it.
 */
export function parseQaResetArgs(args: string[]): QaResetArgs {
  const { values } = parseArgs({
    args,
    options: { flag: { type: 'boolean' }, pwned: { type: 'boolean' }, 'clear-flag': { type: 'boolean' }, 'credentials-file': { type: 'string' } },
  })
  if (values.flag && values['clear-flag']) throw new Error('Use either --flag or --clear-flag, not both')
  if (values.pwned && values.flag) throw new Error('Use --pwned or --flag, not both: a flagged user is not checked again')
  return { flag: values.flag === true, pwned: values.pwned === true, credentialsFile: values['credentials-file'] }
}

/** A fresh random password that passes the app's password rule, or with `pwned` one on the fake list. Never print it. */
export function generateQaPassword({ pwned = false }: { pwned?: boolean } = {}): string {
  if (pwned) return FAKE_PWNED_PASSWORDS[0]
  return `${randomBytes(12).toString('base64url')}aA1!`
}
