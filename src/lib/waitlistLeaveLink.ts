import crypto from 'crypto'
import { absoluteUrl } from '@/lib/seo'

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

function authSecret(): string {
  const secret = process.env.AUTH_SECRET
  if (!secret) throw new Error('AUTH_SECRET is not set')
  return secret
}

function sign(payload: string): string {
  return crypto.createHmac('sha256', authSecret()).update(`waitlist-leave:${payload}`).digest('base64url')
}

/** Signed, non-expiring token for the "leave the Waitlist" link. Carries the normalized email. */
export function signWaitlistLeaveToken(email: string): string {
  const payload = Buffer.from(normalizeEmail(email)).toString('base64url')
  return `${payload}.${sign(payload)}`
}

/** Returns the email the token was signed for, or null when it is malformed or tampered with. */
export function verifyWaitlistLeaveToken(token: string | undefined): string | null {
  if (typeof token !== 'string') return null
  const parts = token.split('.')
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null
  const [payload, signature] = parts
  const expected = Buffer.from(sign(payload))
  const actual = Buffer.from(signature)
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return null
  const email = Buffer.from(payload, 'base64url').toString('utf8')
  return email || null
}

/**
 * The per-person "leave the Waitlist" link: used in the waitlist notice email and stored as the
 * Resend contact's `leave_url` so broadcasts can show "Remove me" (#628). Deterministic, so
 * refreshing it never changes the value. The token is a credential: never log the result.
 */
export function waitlistLeaveUrl(email: string): string {
  return absoluteUrl(`/waitlist/leave?${new URLSearchParams({ token: signWaitlistLeaveToken(email) })}`)
}
