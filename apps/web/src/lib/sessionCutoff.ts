/**
 * Whether a cookie session was cut off by `users.sessions_revoked_at`. One rule for `getSessionUser`
 * and `proxy.ts`. A legacy cookie with no `sessionStartedAt` claim (signed in before #814) counts as
 * started before any revocation: it stays valid until `sessions_revoked_at` is first set, so the
 * deploy signs nobody out.
 */
export function isSessionCutOff(sessionStartedAt: number | undefined, sessionsRevokedAt: Date | null): boolean {
  if (!sessionsRevokedAt) return false
  return sessionStartedAt === undefined || sessionStartedAt < sessionsRevokedAt.getTime()
}
