import { NextResponse } from 'next/server'
import { getSessionUser, isAdmin } from '@/lib/auth'
import { requirePasswordResetAll, previewPasswordResetAll } from '@/lib/users'
import { taskRunner } from '@/lib/TaskRunner'
import { RESET_ALL_PHRASE } from '@forkful/core/lib/api/adminUsers'
import { captureError, logInfo } from '@/lib/logger'

async function adminOrResponse() {
  const session = await getSessionUser()
  if (!session) return { response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  if (!isAdmin(session.userId)) return { response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  return { adminId: session.userId }
}

/** Count-only preview for the confirm step: changes nothing. */
export async function GET() {
  const { adminId, response } = await adminOrResponse()
  if (response) return response
  try {
    return NextResponse.json(await previewPasswordResetAll(adminId))
  } catch (error) {
    captureError(error, { area: 'admin' })
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}

/** Flags every user with a password except the caller and signs them out everywhere (#882). */
export async function POST(request: Request) {
  const { adminId, response } = await adminOrResponse()
  if (response) return response

  const body = await request.json().catch(() => null)
  if (body?.confirm !== RESET_ALL_PHRASE) {
    return NextResponse.json({ error: `Type ${RESET_ALL_PHRASE} to confirm` }, { status: 400 })
  }

  try {
    const result = await taskRunner.run(() => requirePasswordResetAll(adminId), 'admin.requirePasswordResetAll')
    logInfo('Admin required a password reset for all users', { adminUserId: adminId, ...result })
    return NextResponse.json(result)
  } catch (error) {
    captureError(error, { area: 'admin' })
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
