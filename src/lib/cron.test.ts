import { describe, it, expect, afterEach, vi } from 'vitest'
import { isCronAuthorized } from './cron'

const req = (auth?: string) => new Request('http://localhost/x', { headers: auth ? { authorization: auth } : {} })

describe('isCronAuthorized', () => {
  const original = process.env.CRON_SECRET
  afterEach(() => {
    vi.unstubAllEnvs()
    if (original === undefined) delete process.env.CRON_SECRET
    else process.env.CRON_SECRET = original
  })

  it('is false when the secret is unset, even for Bearer undefined', () => {
    delete process.env.CRON_SECRET
    expect(isCronAuthorized(req('Bearer undefined'))).toBe(false)
  })

  it('is false when the secret is empty', () => {
    vi.stubEnv('CRON_SECRET', '')
    expect(isCronAuthorized(req('Bearer '))).toBe(false)
    expect(isCronAuthorized(req())).toBe(false)
  })

  it('is false for a missing, wrong, shorter or longer bearer', () => {
    vi.stubEnv('CRON_SECRET', 'shh')
    expect(isCronAuthorized(req())).toBe(false)
    expect(isCronAuthorized(req('Bearer wrong'))).toBe(false)
    expect(isCronAuthorized(req('Bearer sh'))).toBe(false)
    expect(isCronAuthorized(req('Bearer shhh'))).toBe(false)
    expect(isCronAuthorized(req('shh'))).toBe(false)
  })

  it('is true for the correct bearer', () => {
    vi.stubEnv('CRON_SECRET', 'shh')
    expect(isCronAuthorized(req('Bearer shh'))).toBe(true)
  })
})
