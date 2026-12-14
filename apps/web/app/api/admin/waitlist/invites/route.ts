import { NextResponse } from 'next/server'
import { getSessionUser, isAdmin } from '@/lib/auth'
import { createInvite } from '@/lib/invites'
import { sendInviteEmail, sendExistingAccountInviteEmail } from '@/lib/email'
import { emailHasAccount } from '@/lib/users'
import { withTimeout } from '@/lib/withTimeout'
import { isValidWaitlistEmail } from '@/lib/waitlist'
import { isValidDbId } from '@/lib/dbId'
import { captureError } from '@/lib/logger'

const INVITE_EMAIL_TIMEOUT_MS = 10_000

export async function POST(request: Request) {
  const session = await getSessionUser()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isAdmin(session.userId)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  let body: { entryId?: unknown; email?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  }

  let input: Parameters<typeof createInvite>[0]
  if (isValidDbId(body.entryId)) {
    input = { entryId: body.entryId }
  } else if (body.email !== undefined) {
    if (!isValidWaitlistEmail(body.email)) {
      return NextResponse.json({ error: 'Enter a valid email' }, { status: 400 })
    }
    input = { email: body.email.trim() }
  } else {
    return NextResponse.json({ error: 'Provide an entryId or an email' }, { status: 400 })
  }

  try {
    const result = await createInvite(input)
    if (result.status === 'entry-not-found') return NextResponse.json({ error: 'Entry not found' }, { status: 404 })
    if (result.status === 'already-invited') return NextResponse.json({ error: 'Already invited' }, { status: 409 })
    // A failed send never rolls back the Invite; the admin sees emailSent: false. The error is
    // logged by area only: the address and the code must stay out of logs.
    let emailSent = true
    try {
      // An email that already has an account can't use the create-account link, so it gets the
      // sign-in email instead. The Invite is still created (row shows Invited, Revoke works).
      const send = (await emailHasAccount(result.email))
        ? sendExistingAccountInviteEmail({ to: result.email })
        : sendInviteEmail({ to: result.email, code: result.code })
      await withTimeout(send, INVITE_EMAIL_TIMEOUT_MS)
    } catch (error) {
      emailSent = false
      captureError(error, { area: 'waitlist' })
    }
    // The raw code is returned exactly once and must never be cached, stored or logged.
    return NextResponse.json(
      { inviteId: result.inviteId, email: result.email, code: result.code, emailSent },
      { status: 201, headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (error) {
    captureError(error, { area: 'waitlist' })
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
