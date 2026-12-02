import crypto from 'crypto'
import { and, count, eq, gte, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { login_attempts, waitlistEntries } from '@/db/schema'
import { taskRunner } from '@/lib/TaskRunner'
import { normalizeEmail } from '@/lib/waitlist'
import { captureError, logWarn } from '@/lib/logger'

/** Requests allowed per client IP, and per email address, in one window. */
export const WAITLIST_IP_LIMIT = 5
export const WAITLIST_EMAIL_LIMIT = 3
export const WAITLIST_WINDOW_MS = 60 * 60 * 1000
/** Admin notification emails sent per window; later entries are still recorded, just not emailed. */
export const WAITLIST_EMAIL_CAP = 5

/**
 * Reuses `login_attempts` (as password-reset throttling does) instead of adding a table. A request
 * is a row with successful=1 and no user, whose `ip_address` holds a hashed key, so it never
 * matches a real IP and never counts toward login or password-reset limits. The key is a hash so
 * the table holds neither the visitor's email nor, for the email bucket, anything readable.
 */
function key(prefix: 'wi' | 'we', value: string): string {
  return `${prefix}:${crypto.createHash('sha256').update(value).digest('hex').slice(0, 40)}`
}
export const waitlistIpKey = (ip: string) => key('wi', ip)
export const waitlistEmailKey = (email: string) => key('we', normalizeEmail(email))

async function countSince(key: string, since: Date): Promise<number> {
  const [row] = await db.select({ n: count() }).from(login_attempts).where(and(
    eq(login_attempts.ipAddress, key),
    eq(login_attempts.successful, 1),
    isNull(login_attempts.userId),
    gte(login_attempts.dateAdded, since),
  ))
  return row.n
}

/**
 * Counts this request against the visitor's IP and the email, or reports it limited (recording
 * nothing). The email is counted whether or not it is on the list, so a limit says nothing about
 * membership (ADR-0032). A null IP (no proxy header) skips the IP bucket rather than putting every
 * such visitor in one shared bucket; the email bucket still applies. If the limiter's own query
 * fails the request is allowed: a database blip must not lock people out of the list.
 */
export async function checkWaitlistRateLimit({ ip, email }: { ip: string | null; email: string }): Promise<{ limited: boolean }> {
  try {
    const since = new Date(Date.now() - WAITLIST_WINDOW_MS)
    const keys = [...(ip ? [{ key: waitlistIpKey(ip), limit: WAITLIST_IP_LIMIT }] : []), { key: waitlistEmailKey(email), limit: WAITLIST_EMAIL_LIMIT }]
    for (const bucket of keys) {
      if (await countSince(bucket.key, since) >= bucket.limit) {
        logWarn('Waitlist request rate limited', { area: 'waitlist' })
        return { limited: true }
      }
    }
    await taskRunner.run(
      () => db.insert(login_attempts).values(keys.map((bucket) => ({ ipAddress: bucket.key, successful: 1, userId: null }))),
      'waitlist.rate-limit',
    )
    return { limited: false }
  } catch (error) {
    captureError(error, { area: 'waitlist' })
    return { limited: false }
  }
}

/**
 * True once more than WAITLIST_EMAIL_CAP entries joined in the last hour (the entry just added
 * counts), so the admin gets the first few emails and not one per entry in a flood. Counts the
 * Waitlist itself, so it needs no state of its own. Fails open: if the count fails, send the email.
 */
export async function waitlistEmailCapReached(now: Date = new Date()): Promise<boolean> {
  try {
    const [row] = await db.select({ n: count() }).from(waitlistEntries)
      .where(gte(waitlistEntries.dateAdded, new Date(now.getTime() - WAITLIST_WINDOW_MS)))
    return row.n > WAITLIST_EMAIL_CAP
  } catch (error) {
    captureError(error, { area: 'waitlist' })
    return false
  }
}
