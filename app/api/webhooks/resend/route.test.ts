import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import crypto from 'crypto'

const mockOptOut = vi.fn()
vi.mock('@/lib/waitlistUnsubscribe', () => ({
  optOutMarketingByEmail: (...a: unknown[]) => mockOptOut(...a),
}))
vi.mock('@/lib/logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), captureError: vi.fn() }))

import { POST } from './route'
import { logInfo, logWarn } from '@/lib/logger'

const SECRET_BYTES = Buffer.from('unit-test-webhook-secret-bytes!!')
const SECRET = `whsec_${SECRET_BYTES.toString('base64')}`
const OTHER_BYTES = Buffer.from('another-secret-another-secret!!!')

/** Signs the way Svix (and so Resend) does: HMAC-SHA256 over `id.timestamp.body`. */
function signedRequest(
  payload: unknown,
  opts: { secret?: Buffer; id?: string; timestamp?: number; raw?: string; omit?: string[] } = {},
) {
  const body = opts.raw ?? JSON.stringify(payload)
  const id = opts.id ?? 'msg_1'
  const ts = String(opts.timestamp ?? Math.floor(Date.now() / 1000))
  const sig = crypto.createHmac('sha256', opts.secret ?? SECRET_BYTES).update(`${id}.${ts}.${body}`).digest('base64')
  const headers: Record<string, string> = { 'svix-id': id, 'svix-timestamp': ts, 'svix-signature': `v1,${sig}` }
  for (const h of opts.omit ?? []) delete headers[h]
  return new Request('http://localhost/api/webhooks/resend', { method: 'POST', headers, body })
}

const contactUpdated = (unsubscribed: boolean, email = 'Jane@Example.com') => ({
  type: 'contact.updated',
  created_at: '2026-12-07T12:00:00.000Z',
  data: { id: 'c1', audience_id: 'a1', email, unsubscribed },
})

beforeEach(() => {
  vi.stubEnv('RESEND_WEBHOOK_SECRET', SECRET)
  mockOptOut.mockReset().mockResolvedValue({ entries: 1, users: 1 })
  vi.mocked(logInfo).mockClear()
  vi.mocked(logWarn).mockClear()
})
afterEach(() => vi.unstubAllEnvs())

describe('POST /api/webhooks/resend', () => {
  it('opts out the matching email on a signed contact.updated with unsubscribed true', async () => {
    const res = await POST(signedRequest(contactUpdated(true)))
    expect(res.status).toBe(200)
    expect(mockOptOut).toHaveBeenCalledTimes(1)
    expect(mockOptOut).toHaveBeenCalledWith('jane@example.com')
  })

  it('401 and no change when the signature is wrong', async () => {
    const res = await POST(signedRequest(contactUpdated(true), { secret: OTHER_BYTES }))
    expect(res.status).toBe(401)
    expect(mockOptOut).not.toHaveBeenCalled()
  })

  it('401 and no change when the body was altered after signing', async () => {
    const good = signedRequest(contactUpdated(false))
    const forged = new Request(good.url, { method: 'POST', headers: good.headers, body: JSON.stringify(contactUpdated(true)) })
    expect((await POST(forged)).status).toBe(401)
    expect(mockOptOut).not.toHaveBeenCalled()
  })

  it.each(['svix-id', 'svix-timestamp', 'svix-signature'])('401 when the %s header is missing', async (header) => {
    const res = await POST(signedRequest(contactUpdated(true), { omit: [header] }))
    expect(res.status).toBe(401)
    expect(mockOptOut).not.toHaveBeenCalled()
  })

  it('401 when the timestamp is stale, even with a valid signature', async () => {
    const old = Math.floor(Date.now() / 1000) - 60 * 60
    const res = await POST(signedRequest(contactUpdated(true), { timestamp: old }))
    expect(res.status).toBe(401)
    expect(mockOptOut).not.toHaveBeenCalled()
  })

  it('401 and no change when RESEND_WEBHOOK_SECRET is not set', async () => {
    vi.stubEnv('RESEND_WEBHOOK_SECRET', '')
    const res = await POST(signedRequest(contactUpdated(true)))
    expect(res.status).toBe(401)
    expect(mockOptOut).not.toHaveBeenCalled()
  })

  it('401 for a body that is too large', async () => {
    const res = await POST(signedRequest(null, { raw: JSON.stringify({ pad: 'x'.repeat(70_000) }) }))
    expect(res.status).toBe(401)
    expect(mockOptOut).not.toHaveBeenCalled()
  })

  it('answers an unknown email exactly like a known one', async () => {
    const known = await POST(signedRequest(contactUpdated(true)))
    mockOptOut.mockResolvedValue({ entries: 0, users: 0 })
    const unknown = await POST(signedRequest(contactUpdated(true, 'nobody@example.com')))
    expect(unknown.status).toBe(200)
    expect(await unknown.json()).toEqual(await known.json())
  })

  it('ignores other event types with 200', async () => {
    const res = await POST(signedRequest({ type: 'email.delivered', data: { email: 'jane@example.com' } }))
    expect(res.status).toBe(200)
    expect(mockOptOut).not.toHaveBeenCalled()
  })

  it('ignores contact.deleted (our own leave flow deletes contacts and must not change a User opt-in)', async () => {
    const res = await POST(signedRequest({ type: 'contact.deleted', data: { email: 'jane@example.com', unsubscribed: true } }))
    expect(res.status).toBe(200)
    expect(mockOptOut).not.toHaveBeenCalled()
  })

  it('does not turn opt-in back on when the contact re-subscribes in Resend', async () => {
    const res = await POST(signedRequest(contactUpdated(false)))
    expect(res.status).toBe(200)
    expect(mockOptOut).not.toHaveBeenCalled()
  })

  it('ignores a contact.updated with no usable email', async () => {
    const res = await POST(signedRequest({ type: 'contact.updated', data: { unsubscribed: true } }))
    expect(res.status).toBe(200)
    expect(mockOptOut).not.toHaveBeenCalled()
  })

  it('a repeat event is harmless: both answer 200 and the second opt-out matches nothing', async () => {
    mockOptOut.mockResolvedValueOnce({ entries: 1, users: 1 }).mockResolvedValueOnce({ entries: 0, users: 0 })
    expect((await POST(signedRequest(contactUpdated(true)))).status).toBe(200)
    expect((await POST(signedRequest(contactUpdated(true)))).status).toBe(200)
  })

  it('logs the event type and matched counts, never the email address', async () => {
    await POST(signedRequest(contactUpdated(true)))
    await POST(signedRequest(contactUpdated(true), { secret: OTHER_BYTES }))
    const logged = JSON.stringify([...vi.mocked(logInfo).mock.calls, ...vi.mocked(logWarn).mock.calls])
    expect(logged).toContain('contact.updated')
    expect(logged).not.toContain('jane')
    expect(logged).not.toContain('example.com')
  })
})
