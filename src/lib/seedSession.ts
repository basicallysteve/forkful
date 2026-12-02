import type { Session } from 'next-auth'
import type { SessionUser } from '@/lib/auth'

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000

/**
 * Builds the session handed to next-auth's SessionProvider so the first load skips
 * GET /api/auth/session (#449). Built from the invite-checked SessionUser (ADR-0032), so a
 * Waitlisted User is seeded as signed out. Mirrors the fields the `session` callback in
 * src/auth.ts puts on the client session. `expires` is informational (no consumer reads it);
 * it matches Auth.js's 30-day default.
 */
export function toSeedSession(user: SessionUser | null): Session | null {
  if (!user) return null
  return {
    user: {
      id: String(user.userId),
      name: user.username,
      image: user.avatarUrl,
      needsOnboarding: user.needsOnboarding,
      needsPasswordReset: user.needsPasswordReset,
    },
    expires: new Date(Date.now() + THIRTY_DAYS_MS).toISOString(),
  } as Session
}
