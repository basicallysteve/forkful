import { createHmac, timingSafeEqual } from 'node:crypto'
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

/** Purpose prefix: keeps this HMAC apart from every other use of AUTH_SECRET (ADR-0040 tokens, Auth.js). */
const PROOF_CONTEXT = 'forkful:session-refresh:v1'

function proofFor(userId: number, revokedAtMs: number): string {
  const secret = process.env.AUTH_SECRET
  if (!secret) throw new Error('AUTH_SECRET is not set')
  return createHmac('sha256', secret).update(`${PROOF_CONTEXT}:${userId}:${revokedAtMs}`).digest('base64url')
}

async function readRevokedAt(userId: number): Promise<Date | null> {
  const [row] = await db.select({ at: users.sessionsRevokedAt }).from(users).where(eq(users.id, userId)).limit(1)
  return row?.at ?? null
}

/**
 * The proof that this browser is the one that just changed the password: HMAC of the user id and
 * the current `sessions_revoked_at`. Returned ONLY in the response of the in-app change and the
 * forced reset, after they succeed; never logged. A cut-off cookie never sees it. Null when the
 * user has no revocation yet.
 */
export async function createRefreshProof(userId: number): Promise<string | null> {
  const at = await readRevokedAt(userId)
  return at ? proofFor(userId, at.getTime()) : null
}

/**
 * Whether the cookie session of this user may re-stamp `sessionStartedAt` (the jwt `update`
 * trigger). Both must hold: the client sent the proof for the CURRENT `sessions_revoked_at`
 * (constant-time compare), and that revocation is under 2 minutes old. update() is a plain client
 * POST that runs on any cookie that decrypts, so the window alone would let a cut-off cookie
 * revive itself.
 */
export async function canRefreshSession(userId: number, proof?: unknown): Promise<boolean> {
  if (typeof proof !== 'string' || proof === '') return false
  const at = await readRevokedAt(userId)
  if (!at || Date.now() - at.getTime() > REFRESH_WINDOW_MS) return false
  let expected: Buffer
  try {
    expected = Buffer.from(proofFor(userId, at.getTime()))
  } catch {
    return false
  }
  const given = Buffer.from(proof)
  return given.length === expected.length && timingSafeEqual(given, expected)
}
