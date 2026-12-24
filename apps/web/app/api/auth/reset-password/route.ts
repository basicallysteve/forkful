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

    // Forced mode: authenticated user whose password is 90 days old
    const session = await getSessionUser()
    if (!session || !session.needsPasswordReset) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    await taskRunner.run(() => forceResetPassword(session.userId, body.newPassword!), 'auth.force-reset-password')
    const refreshProof = await createRefreshProof(session.userId)
    return NextResponse.json({ type: 'success', passwordChangedAt: new Date().toISOString(), ...(refreshProof ? { refreshProof } : {}) })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Something went wrong'
    return NextResponse.json({ error: message }, { status: 400 })
  }
}
