import { timingSafeEqual } from 'node:crypto'

/**
 * Whether a cron request carries the shared CRON_SECRET as a bearer token.
 * Fails closed: a missing or empty secret rejects everything, so `Authorization: Bearer undefined`
 * never passes on a deployment without the variable (previews share production's database, ADR-0031).
 */
export function isCronAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  const given = Buffer.from(request.headers.get('authorization') ?? '')
  const expected = Buffer.from(`Bearer ${secret}`)
  return given.length === expected.length && timingSafeEqual(given, expected)
}
