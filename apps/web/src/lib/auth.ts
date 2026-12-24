import 'server-only'
import { cache } from 'react'
import { headers } from 'next/headers'
import { auth } from '@/auth'
import { getAccountGate } from '@/lib/access'
import { verifyAccessToken } from '@/lib/accessTokens'
import { parseBearer } from '@/lib/bearer'
import { isSessionCutOff } from '@/lib/sessionCutoff'

export type SessionUser = {
  userId: number
  username: string
  avatarUrl: string | null
  needsOnboarding: boolean
  /** ADR-0043: from the database on every request, for cookie and bearer alike. */
  passwordResetRequired: boolean
  /** Set only on bearer requests: the jti of the Access Token that sent this one. */
  accessTokenId?: string
}

// The one definition lives in access.ts (which must not import auth.ts); re-exported for callers.
export { isAdmin } from '@/lib/access'

/** The token from an `Authorization: Bearer <token>` header, or null when there is none. */
async function readBearerToken(): Promise<string | null> {
  try {
    return parseBearer((await headers()).get('authorization'))
  } catch {
    // Outside a request scope (tests, scripts) there are no headers: fall back to the cookie.
    return null
  }
}

// Wrapped in React cache() so the layout and the page share one lookup per server request. The
// memo lives only for that request, so a revoked Invite still applies on the next one.
//
// A user with password_reset_required set (ADR-0043) gets no session user: the proxy already
// redirects or answers 403, and this is the second line of defence. Only the forced reset route
// passes `allowPasswordResetRequired` to see them.
export const getSessionUser = cache(async (options?: { allowPasswordResetRequired?: boolean }): Promise<SessionUser | null> => {
  const allowFlagged = options?.allowPasswordResetRequired === true
  const bearer = await readBearerToken()
  if (bearer) {
    // A bearer header never falls back to the cookie: a bad token is a 401 (ADR-0040).
    const tokenUser = await verifyAccessToken(bearer)
    if (!tokenUser) return null
    // Tokens are revoked by row (ADR-0040), so sessionsRevokedAt does not apply to them.
    const gate = await getAccountGate(tokenUser.userId)
    if (!gate || !gate.active || !gate.invited) return null
    if (gate.passwordResetRequired && !allowFlagged) return null
    return { ...tokenUser, passwordResetRequired: gate.passwordResetRequired }
  }

  const session = await auth()
  if (!session?.user?.id) return null
  const userId = Number(session.user.id)
  // One lookup per request. A deactivated or uninvited user (ADR-0032) has no session user, so
  // every API route answers 401 and pages treat them as signed out.
  const gate = await getAccountGate(userId)
  if (!gate || !gate.active || !gate.invited) return null
  if (gate.passwordResetRequired && !allowFlagged) return null
  // A cookie that started before the last revocation is signed out (see isSessionCutOff).
  if (isSessionCutOff((session.user as { sessionStartedAt?: number }).sessionStartedAt, gate.sessionsRevokedAt)) return null
  return {
    userId,
    username: session.user.name ?? '',
    avatarUrl: session.user.image ?? null,
    needsOnboarding: (session.user as { needsOnboarding?: boolean }).needsOnboarding ?? false,
    passwordResetRequired: gate.passwordResetRequired,
  }
})
