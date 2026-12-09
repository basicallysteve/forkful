import 'server-only'
import { and, eq, isNull, lt, or } from 'drizzle-orm'
import { jwtVerify, SignJWT } from 'jose'
import { db } from '@/db'
import { accessTokens, users } from '@/db/schema'
import { taskRunner } from '@/lib/TaskRunner'

/**
 * Access Tokens (ADR-0040): signed JWTs for the native App, each backed by an `access_tokens` row
 * so a token can be revoked. The token is HS256 signed with `AUTH_SECRET` and pinned to its own
 * issuer and audience, so an Auth.js cookie or any other AUTH_SECRET-derived value is never
 * accepted as a bearer token (and the reverse).
 */
const ISSUER = 'forkful'
const AUDIENCE = 'forkful-access-token'
const TOKEN_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000
const LAST_USED_THROTTLE_MS = 60 * 1000

export type AccessTokenUser = {
  userId: number
  username: string
  avatarUrl: string | null
  needsOnboarding: boolean
}

function signingKey(): Uint8Array {
  const secret = process.env.AUTH_SECRET
  if (!secret) throw new Error('AUTH_SECRET is not set')
  return new TextEncoder().encode(secret)
}

/** Inserts the token row and returns the signed JWT. Never log the result: it is a credential. */
export async function issueAccessToken(userId: number): Promise<{ token: string; expiresAt: Date }> {
  const expiresAt = new Date(Date.now() + TOKEN_LIFETIME_MS)
  const [row] = await taskRunner.run(
    () => db.insert(accessTokens).values({ userId, expiresAt }).returning({ id: accessTokens.id }),
    'auth.token_issue',
  )
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(userId))
    .setJti(row.id)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
    .sign(signingKey())
  return { token, expiresAt }
}

/**
 * The user behind a bearer token, or null when the signature, expiry, row, revocation or account
 * state says no. The Access Lock (ADR-0032) is the caller's job (`getSessionUser`).
 */
export async function verifyAccessToken(token: string): Promise<AccessTokenUser | null> {
  let tokenId: string
  let userId: number
  try {
    const { payload } = await jwtVerify(token, signingKey(), { issuer: ISSUER, audience: AUDIENCE, algorithms: ['HS256'] })
    if (!payload.jti || !payload.sub) return null
    tokenId = payload.jti
    userId = Number(payload.sub)
  } catch {
    return null
  }
  if (!Number.isInteger(userId)) return null

  const [row] = await db
    .select({
      userId: accessTokens.userId,
      expiresAt: accessTokens.expiresAt,
      revokedAt: accessTokens.revokedAt,
      username: users.username,
      avatarUrl: users.avatarUrl,
      password: users.password,
      onboardingCompletedAt: users.onboardingCompletedAt,
      dateDeleted: users.dateDeleted,
    })
    .from(accessTokens)
    .innerJoin(users, eq(users.id, accessTokens.userId))
    .where(eq(accessTokens.id, tokenId))
  if (!row || row.userId !== userId || row.revokedAt || row.dateDeleted || row.expiresAt.getTime() <= Date.now()) return null

  // At most one write a minute per token.
  const staleBefore = new Date(Date.now() - LAST_USED_THROTTLE_MS)
  await taskRunner.run(
    () => db.update(accessTokens).set({ lastUsedAt: new Date() })
      .where(and(eq(accessTokens.id, tokenId), or(isNull(accessTokens.lastUsedAt), lt(accessTokens.lastUsedAt, staleBefore)))),
    'auth.token_touch',
  )

  return {
    userId,
    username: row.username,
    avatarUrl: row.avatarUrl ?? null,
    // Same rule as the Auth.js jwt callback: only OAuth-only accounts are sent through onboarding.
    needsOnboarding: !row.password && !row.onboardingCompletedAt,
  }
}

/**
 * Revokes the token row behind a bearer token (sign-out). Idempotent: an invalid, expired or
 * already revoked token is a no-op, so a caller learns nothing about the token's state. The
 * signature is checked but expiry is not, so an expired token's row is still marked revoked.
 */
export async function revokeAccessToken(token: string): Promise<void> {
  let tokenId: string
  try {
    const { payload } = await jwtVerify(token, signingKey(), {
      issuer: ISSUER, audience: AUDIENCE, algorithms: ['HS256'], clockTolerance: TOKEN_LIFETIME_MS / 1000,
    })
    if (!payload.jti) return
    tokenId = payload.jti
  } catch {
    return
  }
  await taskRunner.run(
    () => db.update(accessTokens).set({ revokedAt: new Date() })
      .where(and(eq(accessTokens.id, tokenId), isNull(accessTokens.revokedAt))),
    'auth.token_revoke',
  )
}

/** Revokes every active token of a user (Account Deactivation). */
export async function revokeAllAccessTokens(userId: number): Promise<void> {
  await taskRunner.run(
    () => db.update(accessTokens).set({ revokedAt: new Date() })
      .where(and(eq(accessTokens.userId, userId), isNull(accessTokens.revokedAt))),
    'auth.token_revoke_all',
  )
}
