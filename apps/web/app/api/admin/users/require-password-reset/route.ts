import { NextResponse } from 'next/server'
import { getSessionUser, isAdmin } from '@/lib/auth'
import { requirePasswordReset } from '@/lib/users'
import { taskRunner } from '@/lib/TaskRunner'
import { captureError } from '@/lib/logger'

const MAX_USERNAME_LENGTH = 255

export async function POST(request: Request) {
  const session = await getSessionUser()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isAdmin(session.userId)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const body = await request.json().catch(() => null)
  const username = typeof body?.username === 'string' ? body.username.trim() : ''
  if (!username) return NextResponse.json({ error: 'Enter a username' }, { status: 400 })
  if (username.length > MAX_USERNAME_LENGTH) return NextResponse.json({ error: 'Username is too long' }, { status: 400 })

  try {
    const result = await taskRunner.run(() => requirePasswordReset(username), 'admin.requirePasswordReset')
    if (result === 'not_found') return NextResponse.json({ error: 'User not found' }, { status: 404 })
    if (result === 'no_password') {
      return NextResponse.json({ error: 'This account signs in with Google and has no password' }, { status: 409 })
    }
    return new NextResponse(null, { status: 204 })
  } catch (error) {
    captureError(error, { area: 'admin' })
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
