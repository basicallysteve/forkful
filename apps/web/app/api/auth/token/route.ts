import { NextResponse } from 'next/server'
import { login, trackLoginAttempt } from '@/lib/users'
import { hasAccess } from '@/lib/access'
import { issueAccessToken, revokeAccessToken } from '@/lib/accessTokens'
import { getClientIp } from '@/lib/ip'
import { captureError, logInfo } from '@/lib/logger'

// Same wording as the web login (src/views/Login/Login.tsx).
const WAITLIST_MESSAGE = "Your account is on the waitlist. We'll email you when your invite is ready."
const INVALID_MESSAGE = 'Invalid username or password'

/** Native App sign-in (ADR-0040): username and password in, 30 day Access Token out. */
export async function POST(request: Request) {
  const ipAddress = getClientIp(request.headers)

  let body: { username?: unknown; password?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }
  if (typeof body?.username !== 'string' || typeof body?.password !== 'string' || !body.username || !body.password) {
    return NextResponse.json({ error: 'Username and password are required' }, { status: 400 })
  }

  try {
    // Same credential check, rate limit (login_attempts) and messages as the web login.
    const user = await login({ username: body.username, password: body.password, ipAddress })
    const userId = Number(user.id)
    // Only reached with the right password, so this reveals nothing a wrong password hides.
    if (!(await hasAccess(userId))) {
      logInfo('Token sign-in blocked: waitlisted', { area: 'auth' })
      return NextResponse.json({ error: WAITLIST_MESSAGE, code: 'WAITLISTED' }, { status: 403 })
    }
    await trackLoginAttempt({ userId, successful: true, ipAddress })
    const { token, expiresAt } = await issueAccessToken(userId)
    return NextResponse.json({ token, expiresAt: expiresAt.toISOString() })
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (message === 'ACCOUNT_DEACTIVATED') {
      return NextResponse.json({ error: 'This account is deactivated', code: 'ACCOUNT_DEACTIVATED' }, { status: 403 })
    }
    if (message === INVALID_MESSAGE) {
      return NextResponse.json({ error: INVALID_MESSAGE }, { status: 401 })
    }
    if (message.startsWith('Too many failed login attempts')) {
      return NextResponse.json({ error: message }, { status: 429 })
    }
    captureError(error, { area: 'auth' })
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}

/**
 * App sign-out: revokes the bearer token in the Authorization header. Always 204 (idempotent):
 * a missing, invalid or already revoked token answers the same, so this reveals nothing about
 * which tokens exist. Web sessions are cookies and are not touched here.
 */
export async function DELETE(request: Request) {
  const token = request.headers.get('authorization')?.match(/^Bearer +(\S+)$/i)?.[1]
  if (token) {
    try {
      await revokeAccessToken(token)
    } catch (error) {
      captureError(error, { area: 'auth' })
      return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
    }
  }
  return new NextResponse(null, { status: 204 })
}
