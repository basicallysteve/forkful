import { NextResponse } from 'next/server'
import { isValidWaitlistEmail } from '@/lib/waitlist'
import { checkWaitlistRateLimit } from '@/lib/waitlistLimits'
import { getClientIp } from '@/lib/ip'
import { respondJoinWaitlist } from '@/lib/waitlistResponse'

// One hour: the limiter's window (WAITLIST_WINDOW_MS in waitlistLimits.ts).
const RETRY_AFTER_SECONDS = '3600'

export async function POST(request: Request) {
  let body: { email?: unknown; name?: unknown; marketingEmailOptIn?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Enter a valid email' }, { status: 400 })
  }

  if (!isValidWaitlistEmail(body.email)) {
    return NextResponse.json({ error: 'Enter a valid email' }, { status: 400 })
  }

  // getClientIp says 'unknown' when neither x-forwarded-for nor x-real-ip is set; the limiter takes null then.
  const ip = getClientIp(request.headers)
  const { limited } = await checkWaitlistRateLimit({ ip: ip === 'unknown' ? null : ip, email: body.email })
  if (limited) {
    // A limit counts every request for an address, listed or not, so a 429 reveals nothing about membership (ADR-0032).
    return NextResponse.json(
      { error: 'Too many requests. Please try again later.' },
      { status: 429, headers: { 'Retry-After': RETRY_AFTER_SECONDS } },
    )
  }

  return respondJoinWaitlist({
    email: body.email,
    name: typeof body.name === 'string' ? body.name : null,
    marketingEmailOptIn: body.marketingEmailOptIn === true,
  })
}
