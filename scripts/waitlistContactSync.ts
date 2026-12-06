import type { ContactResult } from '@/lib/resendContacts'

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

/** A real run needs the explicit production target set by `bun sync:waitlist-contacts:prod`. */
export function assertSyncAllowed(args: { dryRun: boolean; env: Record<string, string | undefined> }): void {
  if (args.dryRun) return
  if (args.env.SYNC_ALLOW_PRODUCTION === '1' && args.env.VERCEL_ENV === 'production') return
  throw new Error(
    'Refusing to sync: a real run must target production on purpose. Use `bun sync:waitlist-contacts:prod` (or add --dry-run to count only).',
  )
}

/** Fail before processing anyone when the production key is missing. */
export function assertResendKey(env: Record<string, string | undefined>): void {
  if (!env.RESEND_API_KEY?.trim()) throw new Error('RESEND_API_KEY is not set (expected in .env.production). Nothing was sent.')
}
