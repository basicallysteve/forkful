import { parseArgs } from 'node:util'
import { randomBytes } from 'node:crypto'

/** The one QA user the forced reset screen is tested with (dev database only). `Test`-prefixed so it is easy to find and clean up. */
export const QA_RESET_USERNAME = 'testpw3qa'
export const QA_RESET_EMAIL = 'testpw3qa@example.com'

export type QaResetArgs = { flag: boolean; credentialsFile?: string }

/** `--flag` sets password_reset_required, `--clear-flag` clears it; with neither the user is left unflagged. */
export function parseQaResetArgs(args: string[]): QaResetArgs {
  const { values } = parseArgs({
    args,
    options: { flag: { type: 'boolean' }, 'clear-flag': { type: 'boolean' }, 'credentials-file': { type: 'string' } },
  })
  if (values.flag && values['clear-flag']) throw new Error('Use either --flag or --clear-flag, not both')
  return { flag: values.flag === true, credentialsFile: values['credentials-file'] }
}

/** A fresh random password that passes the app's password rule. Never print it. */
export function generateQaPassword(): string {
  return `${randomBytes(12).toString('base64url')}aA1!`
}
