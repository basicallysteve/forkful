import { Resend } from 'resend'
import { captureError } from '@/lib/logger'

/**
 * The one place that decides which Resend client and key to use (#600), for email.ts and
 * resendContacts.ts alike.
 *
 * - Production (VERCEL_ENV === 'production' exactly): RESEND_API_KEY, but only when
 *   RESEND_BASE_URL is unset or the live API. Any other base URL (for example the FetchSandbox
 *   twin) is refused: no client, reported to Sentry. A misconfigured env must never route
 *   production email or contacts to a sandbox.
 * - Elsewhere: RESEND_SANDBOX_API_KEY, or no client when it is unset. The SDK itself reads
 *   RESEND_BASE_URL, which is how dev reaches the twin.
 * `requireTwin` (contacts) additionally needs a non-default RESEND_BASE_URL outside production.
 * Key values are never logged.
 */
export type ResendSelection =
  | { mode: 'production' | 'sandbox'; resend: Resend }
  | { mode: 'none' | 'refused'; resend: null }

const LIVE_BASE_URL = 'https://api.resend.com'

function isLiveBaseUrl(raw: string | undefined): boolean {
  const url = raw?.trim()
  if (!url) return true
  return url.replace(/\/+$/, '') === LIVE_BASE_URL
}

export function selectResend(options: { requireTwin?: boolean } = {}): ResendSelection {
  if (process.env.VERCEL_ENV === 'production') {
    if (!isLiveBaseUrl(process.env.RESEND_BASE_URL)) {
      captureError(new Error('RESEND_BASE_URL is not the live Resend API in production; Resend call refused'), {
        area: 'resend',
      })
      return { mode: 'refused', resend: null }
    }
    return { mode: 'production', resend: new Resend(process.env.RESEND_API_KEY) }
  }
  const sandboxKey = process.env.RESEND_SANDBOX_API_KEY
  if (!sandboxKey) return { mode: 'none', resend: null }
  // Contacts are team-wide: a sandbox key alone could hit the live account, so they need the twin URL too.
  if (options.requireTwin && !hasTwinBaseUrl(process.env)) return { mode: 'none', resend: null }
  return { mode: 'sandbox', resend: new Resend(sandboxKey) }
}

/**
 * True when RESEND_BASE_URL is a parseable URL that does not resolve to the live API (the sandbox
 * twin). Host case, the default port and a trailing slash don't matter, and an unparseable value
 * is not a twin. Only dev gates use this; the production guard above stays the strict check.
 */
export function hasTwinBaseUrl(env: Record<string, string | undefined>): boolean {
  const raw = env.RESEND_BASE_URL?.trim()
  if (!raw) return false
  try {
    const { protocol, hostname } = new URL(raw)
    if (protocol !== 'https:' && protocol !== 'http:') return false
    return hostname.toLowerCase() !== 'api.resend.com'
  } catch {
    return false
  }
}
