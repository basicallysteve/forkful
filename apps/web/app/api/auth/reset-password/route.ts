import { NextResponse } from 'next/server'
import { redeemPasswordResetToken, forceResetPassword } from '@/lib/users'
import { getSessionUser } from '@/lib/auth'
import { createRefreshProof } from '@/lib/sessionRevoke'
import { taskRunner } from '@/lib/TaskRunner'
import { isPasswordStrong, PASSWORD_RULE_ERROR } from '@forkful/core/utils/password'

export async function POST(request: Request) {
  try {
    const body: { token?: string; newPassword?: string } = await request.json()

    if (!body.newPassword || typeof body.newPassword !== 'string' || !isPasswordStrong(body.newPassword)) {
      return NextResponse.json(
        { error: PASSWORD_RULE_ERROR },
        { status: 400 },
      )
    }

    if (body.token !== undefined) {
      // Token mode: unauthenticated user arriving via email link
      if (typeof body.token !== 'string') {
        return NextResponse.json({ error: 'Invalid token' }, { status: 400 })
      }
      await taskRunner.run(() => redeemPasswordResetToken(body.token!, body.newPassword!), 'auth.reset-password')
      return NextResponse.json({ type: 'success' })
    }

    // Forced mode (ADR-0043): a signed-in user with password_reset_required set, by cookie or by
    // Access Token. The only route that may see a flagged user.
    const session = await getSessionUser({ allowPasswordResetRequired: true })
    if (!session || !session.passwordResetRequired) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    await taskRunner.run(() => forceResetPassword(session.userId, body.newPassword!, { keepTokenId: session.accessTokenId }), 'auth.force-reset-password')
    // A bearer keeps its own token; only a cookie session needs the proof to re-stamp itself.
    const refreshProof = session.accessTokenId ? undefined : await createRefreshProof(session.userId)
    return NextResponse.json({ type: 'success', passwordChangedAt: new Date().toISOString(), ...(refreshProof ? { refreshProof } : {}) })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Something went wrong'
    return NextResponse.json({ error: message }, { status: 400 })
  }
}
