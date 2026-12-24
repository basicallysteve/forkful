import 'server-only'
import { cache } from 'react'
import { headers } from 'next/headers'
import { auth } from '@/auth'
import { hasAccess } from '@/lib/access'
import { verifyAccessToken } from '@/lib/accessTokens'
import { parseBearer } from '@/lib/bearer'

export type SessionUser = {
  userId: number
  username: string
  avatarUrl: string | null
  needsOnboarding: boolean
  needsPasswordReset: boolean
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
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const bearer = await readBearerToken()
  if (bearer) {
    // A bearer header never falls back to the cookie: a bad token is a 401 (ADR-0040).
    const tokenUser = await verifyAccessToken(bearer)
    if (!tokenUser) return null
    if (!(await hasAccess(tokenUser.userId))) return null
    return { ...tokenUser, needsPasswordReset: false }
  }

  const session = await auth()
  if (!session?.user?.id) return null
  const userId = Number(session.user.id)
  // Invite-only lock (ADR-0032): a signed-in user without an Invite has no session user, so
  // every API route answers 401 and pages treat them as signed out. Checked on every request.
  if (!(await hasAccess(userId))) return null
  return {
    userId,
    username: session.user.name ?? '',
    avatarUrl: session.user.image ?? null,
    needsOnboarding: (session.user as { needsOnboarding?: boolean }).needsOnboarding ?? false,
    needsPasswordReset: (session.user as { needsPasswordReset?: boolean }).needsPasswordReset ?? false,
  }
})
