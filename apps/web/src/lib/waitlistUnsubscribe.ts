import { eq, sql, and } from 'drizzle-orm'
import { db } from '@/db'
import { users, waitlistEntries } from '@/db/schema'
import { taskRunner } from '@/lib/TaskRunner'

/**
 * Turns off marketing opt-in for the Waitlist Entry and the User with this normalised email
 * (case-insensitive), after an unsubscribe in Resend (#384, ADR-0032). Only rows that are
 * currently opted in are touched, so a repeat changes nothing and reports zero. Never turns
 * anything on: consent comes only from our own UI.
 */
export async function optOutMarketingByEmail(email: string): Promise<{ entries: number; users: number }> {
  const entries = await taskRunner.run(
    () => db
      .update(waitlistEntries)
      .set({ marketingEmailOptIn: false })
      .where(and(eq(sql`lower(${waitlistEntries.email})`, email), eq(waitlistEntries.marketingEmailOptIn, true)))
      .returning({ id: waitlistEntries.id }),
    'waitlist.resend-unsubscribe-entry',
  )
  const matchedUsers = await taskRunner.run(
    () => db
      .update(users)
      .set({ marketingEmailOptIn: false })
      .where(and(eq(sql`lower(${users.email})`, email), eq(users.marketingEmailOptIn, true)))
      .returning({ id: users.id }),
    'waitlist.resend-unsubscribe-user',
  )
  return { entries: entries.length, users: matchedUsers.length }
}
