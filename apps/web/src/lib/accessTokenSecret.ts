/**
 * The one place the Access Token signing key is chosen (ADR-0040), so signing and verifying cannot
 * disagree. `ACCESS_TOKEN_SECRET` lets Access Tokens be rotated without signing out web sessions;
 * while it is unset or empty we fall back to `AUTH_SECRET` so the rollout needs no env change.
 * Never log the result: it is a credential.
 */
export function accessTokenKey(): Uint8Array {
  const secret = process.env.ACCESS_TOKEN_SECRET || process.env.AUTH_SECRET
  if (!secret) throw new Error('ACCESS_TOKEN_SECRET and AUTH_SECRET are both unset')
  return new TextEncoder().encode(secret)
}
