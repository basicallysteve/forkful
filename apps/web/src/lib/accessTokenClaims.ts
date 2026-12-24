import { jwtVerify } from 'jose'
import { accessTokenKey } from '@/lib/accessTokenSecret'

/**
 * The signature half of Access Token verification (ADR-0040), with no database and no
 * `server-only`, so `proxy.ts` can read the user id of a bearer without a lookup. The issuer and
 * audience pin a token to this use: an Auth.js cookie or any other AUTH_SECRET-derived value is
 * never accepted as a bearer token (and the reverse).
 */
export const ACCESS_TOKEN_ISSUER = 'forkful'
export const ACCESS_TOKEN_AUDIENCE = 'forkful-access-token'

/** The token id and user id of a correctly signed, unexpired Access Token, or null for anything else. Never throws. */
export async function readAccessTokenClaims(token: string): Promise<{ tokenId: string; userId: number } | null> {
  try {
    const { payload } = await jwtVerify(token, accessTokenKey(), {
      issuer: ACCESS_TOKEN_ISSUER, audience: ACCESS_TOKEN_AUDIENCE, algorithms: ['HS256'],
    })
    if (!payload.jti || !payload.sub) return null
    const userId = Number(payload.sub)
    return Number.isInteger(userId) ? { tokenId: payload.jti, userId } : null
  } catch {
    return null
  }
}
