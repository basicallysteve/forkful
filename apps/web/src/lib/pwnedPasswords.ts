import { logWarn } from '@/lib/logger'
import { FAKE_PWNED_PASSWORDS } from '@/lib/pwnedPasswords.fake'

/**
 * Pwned Passwords check (ADR-0043). `true` = the password is in a known list, `false` = it is not,
 * `'unknown'` = the service could not answer (the sign-in goes ahead either way). A real seam: the
 * HTTP adapter runs in production, the fake adapter everywhere else.
 */
export type PwnedResult = boolean | 'unknown'

export interface PwnedPasswordsAdapter {
  check(password: string): Promise<PwnedResult>
}

/**
 * SHA-1 hex (upper case) of the password. SHA-1 is what the range API is keyed by; it is a lookup key
 * here, never how a password is stored (that is bcrypt, `hashPassword`).
 */
async function sha1Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()
}

const RANGE_URL = 'https://api.pwnedpasswords.com/range/'
const TIMEOUT_MS = 2000
// Descriptive and free of personal data (the service asks clients to identify themselves).
const USER_AGENT = 'forkful-password-check (https://eatforkful.com)'

/**
 * k-anonymity range lookup: SHA-1 the password, send only the first 5 hex characters, and compare
 * the returned suffixes here. The password, its hash and the prefix are never logged. Any failure
 * (network, timeout, non-200) is `'unknown'`; it never throws.
 */
export function createHttpAdapter(fetchImpl: typeof fetch = (...args) => fetch(...args)): PwnedPasswordsAdapter {
  return {
    async check(password) {
      const hash = await sha1Hex(password)
      const prefix = hash.slice(0, 5)
      const suffix = hash.slice(5)
      try {
        const res = await fetchImpl(`${RANGE_URL}${prefix}`, {
          headers: { 'Add-Padding': 'true', 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        })
        if (res.status !== 200) return 'unknown'
        const body = await res.text()
        // Lines are `SUFFIX:COUNT`. Padding adds fake lines with a count of 0: those never match.
        return body.split(/\r?\n/).some((line) => {
          const [candidate, count] = line.trim().split(':')
          return candidate?.toUpperCase() === suffix && Number(count) > 0
        })
      } catch {
        return 'unknown'
      }
    },
  }
}

export const fakeAdapter: PwnedPasswordsAdapter = {
  async check(password) {
    return FAKE_PWNED_PASSWORDS.includes(password)
  },
}

let warnedFakeOverride = false

/**
 * Always real in production (`PWNED_PASSWORDS=fake` is ignored there, with one warning per process, so
 * the breach check cannot be switched off). Elsewhere fake, unless `PWNED_PASSWORDS=real`.
 */
export function selectAdapter(env: Record<string, string | undefined>): PwnedPasswordsAdapter {
  const override = env.PWNED_PASSWORDS
  if (env.NODE_ENV === 'production') {
    if (override === 'fake' && !warnedFakeOverride) {
      warnedFakeOverride = true
      logWarn('PWNED_PASSWORDS=fake ignored in production; using the real breach check')
    }
    return createHttpAdapter()
  }
  if (override === 'real') return createHttpAdapter()
  return fakeAdapter
}

export function isPasswordPwned(password: string): Promise<PwnedResult> {
  return selectAdapter(process.env).check(password)
}
