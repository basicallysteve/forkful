// @vitest-environment node
// jose rejects jsdom's Uint8Array realm, so this file runs in node.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { SignJWT } from 'jose'

vi.mock('server-only', () => ({}))
vi.mock('@/db', () => ({ db: {} }))

import { accessTokenKey } from './accessTokenSecret'
import { issueAccessToken, verifyAccessToken } from './accessTokens'

const enc = (s: string) => new TextEncoder().encode(s)

beforeEach(() => {
  vi.stubEnv('AUTH_SECRET', 'auth-secret-for-test')
  vi.stubEnv('ACCESS_TOKEN_SECRET', '')
})
afterEach(() => vi.unstubAllEnvs())

describe('accessTokenKey', () => {
  it('uses ACCESS_TOKEN_SECRET when it is set', () => {
    vi.stubEnv('ACCESS_TOKEN_SECRET', 'dedicated-secret')
    expect(accessTokenKey()).toEqual(enc('dedicated-secret'))
  })

  it('falls back to AUTH_SECRET when ACCESS_TOKEN_SECRET is empty', () => {
    expect(accessTokenKey()).toEqual(enc('auth-secret-for-test'))
  })

  it('falls back to AUTH_SECRET when ACCESS_TOKEN_SECRET is unset', () => {
    delete process.env.ACCESS_TOKEN_SECRET
    expect(accessTokenKey()).toEqual(enc('auth-secret-for-test'))
  })

  it('throws when neither secret is set', () => {
    vi.stubEnv('AUTH_SECRET', '')
    expect(() => accessTokenKey()).toThrow()
  })
})

describe('secret rotation', () => {
  async function signed(secret: string) {
    return new SignJWT({})
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('7').setJti('11111111-1111-1111-1111-111111111111')
      .setIssuer('forkful').setAudience('forkful-access-token')
      .setIssuedAt().setExpirationTime('30d')
      .sign(enc(secret))
  }

  it('rejects a token signed with AUTH_SECRET when ACCESS_TOKEN_SECRET is set', async () => {
    vi.stubEnv('ACCESS_TOKEN_SECRET', 'dedicated-secret')
    expect(await verifyAccessToken(await signed('auth-secret-for-test'))).toBeNull()
  })

  it('rejects a token signed with ACCESS_TOKEN_SECRET after it is rotated', async () => {
    vi.stubEnv('ACCESS_TOKEN_SECRET', 'dedicated-secret-v2')
    expect(await verifyAccessToken(await signed('dedicated-secret'))).toBeNull()
  })

  it('signs issued tokens with the same key verification uses', async () => {
    vi.stubEnv('ACCESS_TOKEN_SECRET', 'dedicated-secret')
    const { jwtVerify } = await import('jose')
    const { db } = await import('@/db')
    ;(db as unknown as Record<string, unknown>).insert = () => ({ values: () => ({ returning: async () => [{ id: '22222222-2222-2222-2222-222222222222' }] }) })
    const { token } = await issueAccessToken(7)
    await expect(jwtVerify(token, accessTokenKey(), { issuer: 'forkful', audience: 'forkful-access-token' })).resolves.toBeTruthy()
    await expect(jwtVerify(token, enc('auth-secret-for-test'))).rejects.toThrow()
  })
})
