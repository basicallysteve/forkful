import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { users } from '@/db/schema'
import { revokeAccessTokens } from '@/lib/accessTokenRevoke'
import { taskRunner } from '@/lib/TaskRunner'

type Executor = Pick<typeof db, 'update'>

/** How long after a revocation the browser that caused it may refresh its own cookie session. */
const REFRESH_WINDOW_MS = 2 * 60 * 1000

/**
 * Cuts off a User's other sessions (ADR-0043, ADR-0040): every cookie session that started before
 * now (`users.sessions_revoked_at`, read by `getAccountGate`) and every live Access Token except
 * `keepTokenId` (the App device that made the request). The browser that made a web change keeps
 * its cookie by calling the session `update()`, which re-stamps it (see `canRefreshSession`).
 */
export async function revokeSessions(
  userId: number,
  { keepTokenId, tx }: { keepTokenId?: string; tx?: Executor } = {},
): Promise<void> {
  const executor = tx ?? db
  await taskRunner.run(
    () => executor.update(users).set({ sessionsRevokedAt: new Date() }).where(eq(users.id, userId)),
    'auth.sessions_revoke',
  )
  await revokeAccessTokens(userId, { exceptTokenId: keepTokenId, tx })
}

/**
 * Whether the cookie session of this user may re-stamp `sessionStartedAt` (the jwt `update`
 * trigger). True only within 2 minutes of a revocation, so a session that was cut off long ago
 * cannot bring itself back by calling `update()`.
 */
export async function canRefreshSession(userId: number): Promise<boolean> {
  const [row] = await db.select({ at: users.sessionsRevokedAt }).from(users).where(eq(users.id, userId)).limit(1)
  return Boolean(row?.at && Date.now() - row.at.getTime() <= REFRESH_WINDOW_MS)
}
