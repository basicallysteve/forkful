import type { ContactResult } from '@/lib/resendContacts'
import { hasTwinBaseUrl } from '@/lib/resendClient'

export type SyncRecipient = { email: string; name: string | null }
export type SyncSummary = { total: number; added: number; exists: number; unsubscribed: number; skipped: number; failed: number }
type Candidate = { email: string; name: string | null; marketingEmailOptIn: boolean }

/**
 * Who gets a Resend contact: Waitlist Entries and Users that opted in to marketing email
 * (ADR-0032). Opt-in false is excluded. Deduped case-insensitively; an entry's name wins.
 */
export function mergeRecipients(entries: Candidate[], users: Candidate[]): SyncRecipient[] {
  const byEmail = new Map<string, SyncRecipient>()
  for (const c of [...entries, ...users]) {
    if (!c.marketingEmailOptIn) continue
    const email = c.email.trim().toLowerCase()
    if (!byEmail.has(email)) byEmail.set(email, { email, name: c.name })
  }
  return [...byEmail.values()]
}

/**
 * Adds each recipient in turn (the throttle lives in the Resend client). A dry run calls
 * nothing and returns counts only, so no address ever reaches the output.
 */
export async function runSync(args: {
  recipients: SyncRecipient[]
  dryRun: boolean
  add: (r: SyncRecipient) => Promise<ContactResult>
}): Promise<SyncSummary> {
  const summary: SyncSummary = { total: args.recipients.length, added: 0, exists: 0, unsubscribed: 0, skipped: 0, failed: 0 }
  if (args.dryRun) return summary
  for (const recipient of args.recipients) {
    try {
      const result = await args.add(recipient)
      if (result === 'added') summary.added++
      else if (result === 'exists') summary.exists++
      else if (result === 'unsubscribed') summary.unsubscribed++
      else summary.skipped++
    } catch {
      summary.failed++
    }
  }
  return summary
}

/**
 * A real run needs the explicit production target set by `bun sync:waitlist-contacts:prod`, or,
 * in dev, the sandbox twin: a sandbox key AND a non-default RESEND_BASE_URL, so a dev run can
 * never reach the live Resend account.
 */
export function assertSyncAllowed(args: { dryRun: boolean; env: Record<string, string | undefined> }): void {
  if (args.dryRun) return
  const { env } = args
  if (env.SYNC_ALLOW_PRODUCTION === '1' && env.VERCEL_ENV === 'production') return
  if (env.VERCEL_ENV !== 'production' && env.RESEND_SANDBOX_API_KEY?.trim() && hasTwinBaseUrl(env)) return
  throw new Error(
    'Refusing to sync: a real run must target production on purpose, or the sandbox twin (RESEND_SANDBOX_API_KEY and RESEND_BASE_URL set). Use `bun sync:waitlist-contacts:prod` (or add --dry-run to count only).',
  )
}

/** Fail before processing anyone when the key for this environment is missing. */
export function assertResendKey(env: Record<string, string | undefined>): void {
  if (env.VERCEL_ENV === 'production') {
    if (!env.RESEND_API_KEY?.trim()) throw new Error('RESEND_API_KEY is not set (expected in .env.production). Nothing was sent.')
    return
  }
  if (!env.RESEND_SANDBOX_API_KEY?.trim()) throw new Error('RESEND_SANDBOX_API_KEY is not set (expected in .env.local). Nothing was sent.')
}
