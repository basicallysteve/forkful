import { and, eq, isNull, ne, type SQL } from 'drizzle-orm'
import { db } from '@/db'
import { accessTokens } from '@/db/schema'
import { taskRunner } from '@/lib/TaskRunner'

/**
 * The one place an Access Token row is marked revoked (ADR-0040). Not `server-only`, so users.ts
 * can import it without breaking unrelated test files; accessTokens.ts (server-only) re-uses it.
 */
type Executor = Pick<typeof db, 'update'>

async function markRevoked(where: SQL | undefined, name: string, executor: Executor): Promise<void> {
  await taskRunner.run(
    () => executor.update(accessTokens).set({ revokedAt: new Date() }).where(and(where, isNull(accessTokens.revokedAt))),
    name,
  )
}

/** Revokes one token row by id (sign-out). Idempotent. */
export function revokeAccessTokenById(tokenId: string, executor: Executor = db): Promise<void> {
  return markRevoked(eq(accessTokens.id, tokenId), 'auth.token_revoke', executor)
}

/**
 * Revokes every live token of a User. `exceptTokenId` keeps the token that made the request (an
 * in-App password change keeps the current device signed in). Pass `tx` to join a transaction.
 */
export function revokeAccessTokens(
  userId: number,
  { exceptTokenId, tx }: { exceptTokenId?: string; tx?: Executor } = {},
): Promise<void> {
  const where = exceptTokenId
    ? and(eq(accessTokens.userId, userId), ne(accessTokens.id, exceptTokenId))
    : eq(accessTokens.userId, userId)
  return markRevoked(where, 'auth.token_revoke_all', tx ?? db)
}
