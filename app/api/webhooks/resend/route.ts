import { NextResponse } from 'next/server'
import { Resend } from 'resend'
import { captureError, logInfo, logWarn } from '@/lib/logger'
import { normalizeEmail } from '@/lib/waitlist'
import { optOutMarketingByEmail } from '@/lib/waitlistUnsubscribe'

export const dynamic = 'force-dynamic'

// A contact event is well under 2 KB; anything bigger is not from Resend.
const MAX_BODY_BYTES = 64 * 1024

const unauthorized = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
const ok = () => NextResponse.json({ ok: true })

type ContactEvent = { type?: unknown; data?: { email?: unknown; unsubscribed?: unknown } }

/**
 * Resend webhook (#384, ADR-0032). Clicking Unsubscribe in a Resend broadcast sets the contact's
 * `unsubscribed` to true (global); the topic subscription is untouched, so only that flag counts.
 * Svix verifies the signature and rejects timestamps more than five minutes off.
 * contact.deleted is deliberately ignored: our own leave flow deletes contacts, and that must
 * not change a User's opt-in. unsubscribed=false (re-subscribe in Resend) is ignored too.
 */
export async function POST(request: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET?.trim()
  const id = request.headers.get('svix-id')
  const timestamp = request.headers.get('svix-timestamp')
  const signature = request.headers.get('svix-signature')
  if (!secret || !id || !timestamp || !signature) {
    logWarn('Resend webhook rejected', { reason: !secret ? 'no-secret' : 'missing-headers' })
    return unauthorized()
  }
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) return unauthorized()

  const body = await request.text()
  if (body.length > MAX_BODY_BYTES) return unauthorized()

  let event: ContactEvent
  try {
    // verify() does no network call, so the key is a placeholder.
    event = new Resend('re_verify_only').webhooks.verify({
      payload: body,
      headers: { id, timestamp, signature },
      webhookSecret: secret,
    }) as unknown as ContactEvent
  } catch {
    logWarn('Resend webhook rejected', { reason: 'bad-signature' })
    return unauthorized()
  }

  const type = typeof event.type === 'string' ? event.type : 'unknown'
  const email = event.data?.email
  if (type !== 'contact.updated' || event.data?.unsubscribed !== true || typeof email !== 'string' || !email.trim()) {
    logInfo('Resend webhook ignored', { type })
    return ok()
  }

  try {
    const matched = await optOutMarketingByEmail(normalizeEmail(email))
    logInfo('Resend unsubscribe applied', { type, entries: matched.entries, users: matched.users })
    return ok()
  } catch (err) {
    captureError(err, { area: 'waitlist-contacts', attributes: { action: 'unsubscribe-webhook' } })
    // 500 so Resend retries; the update is idempotent.
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
