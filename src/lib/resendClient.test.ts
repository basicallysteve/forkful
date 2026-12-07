import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const constructedWith: Array<string | undefined> = []
vi.mock('resend', () => ({
  Resend: class {
    constructor(key?: string) {
      constructedWith.push(key)
    }
  },
}))
vi.mock('@/lib/logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), captureError: vi.fn() }))

import { selectResend, hasTwinBaseUrl } from '@/lib/resendClient'
import { captureError } from '@/lib/logger'

beforeEach(() => {
  constructedWith.length = 0
  vi.mocked(captureError).mockClear()
  vi.stubEnv('RESEND_API_KEY', 'prod-key')
  vi.stubEnv('RESEND_SANDBOX_API_KEY', '')
  vi.stubEnv('RESEND_BASE_URL', '')
})
afterEach(() => {
  vi.unstubAllEnvs()
})

describe('selectResend', () => {
  it('production picks the live key and ignores the sandbox key', () => {
    vi.stubEnv('VERCEL_ENV', 'production')
    vi.stubEnv('RESEND_SANDBOX_API_KEY', 'sandbox-key')
    const sel = selectResend()
    expect(sel.mode).toBe('production')
    expect(sel.resend).not.toBeNull()
    expect(constructedWith).toEqual(['prod-key'])
  })

  it.each([undefined, 'preview', 'development', 'Production', ''])(
    'VERCEL_ENV=%j with a sandbox key picks the sandbox key, never the live one',
    (env) => {
      if (env === undefined) delete process.env.VERCEL_ENV
      else vi.stubEnv('VERCEL_ENV', env)
      vi.stubEnv('RESEND_SANDBOX_API_KEY', 'sandbox-key')
      const sel = selectResend()
      expect(sel.mode).toBe('sandbox')
      expect(constructedWith).toEqual(['sandbox-key'])
    },
  )

  it('outside production without a sandbox key returns no client', () => {
    vi.stubEnv('VERCEL_ENV', 'preview')
    const sel = selectResend()
    expect(sel.resend).toBeNull()
    expect(sel.mode).toBe('none')
    expect(constructedWith).toEqual([])
  })

  it.each(['https://api.resend.com', 'https://api.resend.com/', ''])(
    'production accepts RESEND_BASE_URL=%j',
    (url) => {
      vi.stubEnv('VERCEL_ENV', 'production')
      vi.stubEnv('RESEND_BASE_URL', url)
      expect(selectResend().resend).not.toBeNull()
      expect(captureError).not.toHaveBeenCalled()
    },
  )

  it.each(['https://resend.fetchsandbox.com/', 'https://api.resend.com.evil.test', 'http://api.resend.com'])(
    'production refuses RESEND_BASE_URL=%j: no client, reported, nothing constructed',
    (url) => {
      vi.stubEnv('VERCEL_ENV', 'production')
      vi.stubEnv('RESEND_BASE_URL', url)
      const sel = selectResend()
      expect(sel.resend).toBeNull()
      expect(sel.mode).toBe('refused')
      expect(constructedWith).toEqual([])
      expect(captureError).toHaveBeenCalledTimes(1)
      expect(JSON.stringify(vi.mocked(captureError).mock.calls)).not.toContain('prod-key')
    },
  )

  it('a non-default base URL is allowed outside production (the sandbox twin)', () => {
    vi.stubEnv('VERCEL_ENV', 'preview')
    vi.stubEnv('RESEND_SANDBOX_API_KEY', 'sandbox-key')
    vi.stubEnv('RESEND_BASE_URL', 'https://resend.fetchsandbox.com/')
    expect(selectResend().mode).toBe('sandbox')
    expect(captureError).not.toHaveBeenCalled()
  })

  it('requireTwin: outside production a sandbox key without a twin base URL returns no client', () => {
    vi.stubEnv('VERCEL_ENV', 'preview')
    vi.stubEnv('RESEND_SANDBOX_API_KEY', 'sandbox-key')
    expect(selectResend({ requireTwin: true }).resend).toBeNull()
    expect(selectResend({ requireTwin: true }).mode).toBe('none')
    expect(constructedWith).toEqual([])
    vi.stubEnv('RESEND_BASE_URL', 'https://resend.fetchsandbox.com/')
    expect(selectResend({ requireTwin: true }).mode).toBe('sandbox')
  })

  it('requireTwin does not change production', () => {
    vi.stubEnv('VERCEL_ENV', 'production')
    expect(selectResend({ requireTwin: true }).mode).toBe('production')
  })
})

describe('hasTwinBaseUrl', () => {
  it.each([
    undefined, '', '  ', 'https://api.resend.com', 'https://api.resend.com/', 'HTTPS://API.RESEND.COM',
    'https://api.resend.com:443', 'https://api.resend.com:443/', ' https://Api.Resend.com// ',
    'not a url', 'api.resend.com', '://broken',
  ])('%j is not a twin (default or unparseable)', (url) => {
    expect(hasTwinBaseUrl({ RESEND_BASE_URL: url })).toBe(false)
  })

  it.each(['https://resend.fetchsandbox.com/', 'https://resend.fetchsandbox.com', 'http://localhost:4010', 'https://api.resend.com.evil.test'])(
    '%j is a twin',
    (url) => {
      expect(hasTwinBaseUrl({ RESEND_BASE_URL: url })).toBe(true)
    },
  )

  it('contacts skip outside production when the base URL is only another spelling of the live API', () => {
    vi.stubEnv('VERCEL_ENV', 'preview')
    vi.stubEnv('RESEND_SANDBOX_API_KEY', 'sandbox-key')
    vi.stubEnv('RESEND_BASE_URL', 'HTTPS://API.RESEND.COM:443')
    expect(selectResend({ requireTwin: true }).resend).toBeNull()
  })
})
