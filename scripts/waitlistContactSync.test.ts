import { describe, it, expect, vi } from 'vitest'
import { mergeRecipients, runSync, assertSyncAllowed, assertResendKey } from './waitlistContactSync'

describe('mergeRecipients', () => {
  it('includes opted-in entries and opted-in users, excludes opt-in false', () => {
    const out = mergeRecipients(
      [
        { email: 'in@example.com', name: 'In', marketingEmailOptIn: true },
        { email: 'out@example.com', name: 'Out', marketingEmailOptIn: false },
      ],
      [
        { email: 'user-in@example.com', name: 'User In', marketingEmailOptIn: true },
        { email: 'user-out@example.com', name: 'User Out', marketingEmailOptIn: false },
      ],
    )
    expect(out.map((r) => r.email).sort()).toEqual(['in@example.com', 'user-in@example.com'])
  })

  it('dedupes case-insensitively, lowercases, and keeps the entry name', () => {
    const out = mergeRecipients(
      [{ email: 'Sam@Example.com', name: 'Sam', marketingEmailOptIn: true }],
      [{ email: 'sam@example.com', name: 'Samuel', marketingEmailOptIn: true }],
    )
    expect(out).toEqual([{ email: 'sam@example.com', name: 'Sam' }])
  })
})

const recipients = [
  { email: 'a@example.com', name: 'A' },
  { email: 'b@example.com', name: null },
  { email: 'c@example.com', name: null },
]

describe('runSync', () => {
  it('dry run calls nothing and only returns counts', async () => {
    const add = vi.fn()
    const summary = await runSync({ recipients, dryRun: true, add })
    expect(add).not.toHaveBeenCalled()
    expect(summary.total).toBe(3)
    expect(JSON.stringify(summary)).not.toContain('example.com')
  })

  it('adds each recipient once, in order, and tallies results', async () => {
    const add = vi.fn()
      .mockResolvedValueOnce('added')
      .mockResolvedValueOnce('exists')
      .mockResolvedValueOnce('unsubscribed')
    const summary = await runSync({ recipients, dryRun: false, add })
    expect(add.mock.calls.map((c) => c[0].email)).toEqual(['a@example.com', 'b@example.com', 'c@example.com'])
    expect(summary).toMatchObject({ total: 3, added: 1, exists: 1, unsubscribed: 1, failed: 0 })
  })

  it('one failure does not stop the run and is counted', async () => {
    const add = vi.fn()
      .mockResolvedValueOnce('added')
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce('added')
    const summary = await runSync({ recipients, dryRun: false, add })
    expect(add).toHaveBeenCalledTimes(3)
    expect(summary).toMatchObject({ added: 2, failed: 1 })
  })

  it('is safe to re-run: a second pass over existing contacts adds nothing', async () => {
    const add = vi.fn().mockResolvedValue('exists')
    const summary = await runSync({ recipients, dryRun: false, add })
    expect(summary).toMatchObject({ added: 0, exists: 3 })
  })
})

describe('assertSyncAllowed', () => {
  it('allows a dry run anywhere', () => {
    expect(() => assertSyncAllowed({ dryRun: true, env: {} })).not.toThrow()
  })

  it('refuses a real run unless explicitly targeted at production', () => {
    expect(() => assertSyncAllowed({ dryRun: false, env: {} })).toThrow(/production/i)
    expect(() => assertSyncAllowed({ dryRun: false, env: { SYNC_ALLOW_PRODUCTION: '1' } })).toThrow(/production/i)
    expect(() => assertSyncAllowed({ dryRun: false, env: { VERCEL_ENV: 'production' } })).toThrow(/production/i)
  })

  it('allows a real run with SYNC_ALLOW_PRODUCTION=1 and VERCEL_ENV=production', () => {
    expect(() => assertSyncAllowed({ dryRun: false, env: { SYNC_ALLOW_PRODUCTION: '1', VERCEL_ENV: 'production' } })).not.toThrow()
  })
})

describe('assertResendKey', () => {
  it('fails fast with a clear message when RESEND_API_KEY is missing or blank', () => {
    expect(() => assertResendKey({})).toThrow(/RESEND_API_KEY/)
    expect(() => assertResendKey({ RESEND_API_KEY: '  ' })).toThrow(/RESEND_API_KEY/)
  })
  it('passes when the key is set', () => {
    expect(() => assertResendKey({ RESEND_API_KEY: 're_x' })).not.toThrow()
  })
})
