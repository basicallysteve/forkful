// @vitest-environment node
// jose rejects jsdom's Uint8Array realm, so this file runs in node.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SignJWT } from 'jose'

vi.mock('server-only', () => ({}))
// A token that fails the signature or expiry check must never reach the database.
const dbSpy = vi.fn()
vi.mock('@/db', () => ({ db: new Proxy({}, { get: () => dbSpy }) }))

import { verifyAccessToken } from './accessTokens'

const SECRET = 'unit-test-auth-secret'
const key = new TextEncoder().encode(SECRET)

async function jwt({ exp, secret = key, aud = 'forkful-access-token' }: { exp: string | number; secret?: Uint8Array; aud?: string }) {
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject('7')
    .setJti('11111111-1111-1111-1111-111111111111')
    .setAudience(aud)
    .setIssuedAt()
    .setExpirationTime(exp)
    .sign(secret)
}

beforeEach(() => {
  vi.stubEnv('AUTH_SECRET', SECRET)
  dbSpy.mockReset()
})

describe('verifyAccessToken', () => {
  it('returns null for an expired token without touching the database', async () => {
    const token = await jwt({ exp: Math.floor(Date.now() / 1000) - 60 })
    expect(await verifyAccessToken(token)).toBeNull()
    expect(dbSpy).not.toHaveBeenCalled()
  })

  it('returns null for a token signed with another secret', async () => {
    const token = await jwt({ exp: '30d', secret: new TextEncoder().encode('other-secret') })
    expect(await verifyAccessToken(token)).toBeNull()
    expect(dbSpy).not.toHaveBeenCalled()
  })

  it('returns null for a tampered payload', async () => {
    const [h, , s] = (await jwt({ exp: '30d' })).split('.')
    const forged = Buffer.from(JSON.stringify({ sub: '1', jti: 'x', aud: 'forkful-access-token' })).toString('base64url')
    expect(await verifyAccessToken(`${h}.${forged}.${s}`)).toBeNull()
    expect(dbSpy).not.toHaveBeenCalled()
  })

  it('returns null for a token minted for another audience', async () => {
    const token = await jwt({ exp: '30d', aud: 'something-else' })
    expect(await verifyAccessToken(token)).toBeNull()
    expect(dbSpy).not.toHaveBeenCalled()
  })

  it('returns null for garbage', async () => {
    expect(await verifyAccessToken('not-a-jwt')).toBeNull()
    expect(await verifyAccessToken('')).toBeNull()
  })
})
