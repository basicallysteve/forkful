#!/usr/bin/env bun
/**
 * One-time (re-runnable) sync of opted-in Waitlist Entries and Users into Resend contacts (#383).
 *
 * Usage:
 *   bun sync:waitlist-contacts -- --dry-run   # dev database, counts only, calls nothing
 *   bun sync:waitlist-contacts                # dev database into the Resend sandbox twin; needs
 *                                             # RESEND_SANDBOX_API_KEY and RESEND_BASE_URL in .env.local
 *   bun sync:waitlist-contacts:prod -- --dry-run   # production database, counts only
 *   bun sync:waitlist-contacts:prod           # deliberately syncs production (Steve runs this)
 *
 * Production needs RESEND_API_KEY in .env.production (dev uses RESEND_SANDBOX_API_KEY).
 * RESEND_WAITLIST_SEGMENT_ID is optional. Contacts Resend already has (subscribed or
 * unsubscribed) keep their subscription state; only their `leave_url` property (the broadcast
 * "remove me" link, #628) is set or refreshed, and only when it differs, so re-running is
 * idempotent and backfills it. Throttled below 10 requests per second; waits out a
 * 429's retry-after. Output is counts only, never addresses.
 */
import { parseArgs } from 'node:util'
import { existsSync, readFileSync } from 'node:fs'
import { eq, isNull, and } from 'drizzle-orm'
import { assertSafeSeedTarget } from './seedGuard'
import { assertResendKey, assertSyncAllowed, mergeRecipients, runSync } from './waitlistContactSync'
import { db } from '@/db'
import { users, waitlistEntries } from '@/db/schema'
import { addContact } from '@/lib/resendContacts'

assertSafeSeedTarget(
  process.env,
  existsSync('.env.production') ? readFileSync('.env.production', 'utf-8') : null,
)

const { values: args } = parseArgs({
  args: process.argv.slice(2).filter(a => a !== '--'),
  options: { 'dry-run': { type: 'boolean', default: false } },
})
const dryRun = args['dry-run'] ?? false
assertSyncAllowed({ dryRun, env: process.env })
if (!dryRun) assertResendKey(process.env)

const [entries, accounts] = await Promise.all([
  db.select({ email: waitlistEntries.email, name: waitlistEntries.name, marketingEmailOptIn: waitlistEntries.marketingEmailOptIn })
    .from(waitlistEntries)
    .where(eq(waitlistEntries.marketingEmailOptIn, true)),
  db.select({ email: users.email, marketingEmailOptIn: users.marketingEmailOptIn })
    .from(users)
    .where(and(eq(users.marketingEmailOptIn, true), isNull(users.dateDeleted))),
])
const recipients = mergeRecipients(entries, accounts.map(u => ({ ...u, name: null })))

console.log(`${dryRun ? 'DRY RUN: nothing will be sent to Resend\n' : ''}Recipients: ${recipients.length} (entries ${entries.length}, users ${accounts.length}, before dedupe)`)
const summary = await runSync({ recipients, dryRun, add: (r) => addContact(r) })
if (!dryRun) {
  console.log(`Added ${summary.added}, already there ${summary.exists}, left unsubscribed ${summary.unsubscribed}, skipped ${summary.skipped}, failed ${summary.failed}`)
  if (summary.failed > 0) console.log('Some contacts failed; re-run to retry them (safe to repeat).')
}
process.exit(summary.failed > 0 ? 1 : 0)
