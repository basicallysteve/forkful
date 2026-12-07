import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const get = vi.fn()
const create = vi.fn()
const remove = vi.fn()
const update = vi.fn()
const propList = vi.fn()
const propCreate = vi.fn()
const constructedWith: Array<string | undefined> = []
vi.mock('resend', () => ({
  Resend: class {
    contacts = { get, create, remove, update }
    contactProperties = { list: propList, create: propCreate }
    constructor(key?: string) {
      constructedWith.push(key)
    }
  },
}))
vi.mock('@/lib/logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), captureError: vi.fn() }))

import { addContact, removeContact, safeAddContact, safeRemoveContact, resetLeaveUrlPropertyCache } from '@/lib/resendContacts'
import { waitlistLeaveUrl } from '@/lib/waitlistLeaveLink'
import { logInfo, captureError } from '@/lib/logger'

const EMAIL = 'sam.private@example.com'
const ok = (data: unknown) => ({ data, error: null, headers: {} })
const fail = (name: string, statusCode: number, message = 'nope', headers: Record<string, string> = {}) => ({
  data: null, error: { name, statusCode, message }, headers,
})
const notFound = () => fail('not_found', 404, 'Contact not found')

/** Run a call to completion under fake timers (the throttle sleeps). */
async function settle<T>(p: Promise<T>): Promise<T> {
  const guarded = p.then((v) => ({ v }), (e) => ({ e }))
  await vi.advanceTimersByTimeAsync(10_000)
  const r = await guarded
  if ('e' in r) throw r.e
  return r.v
}

beforeEach(() => {
  vi.useFakeTimers()
  get.mockReset()
  create.mockReset()
  remove.mockReset()
  update.mockReset()
  propList.mockReset()
  propCreate.mockReset()
  propList.mockResolvedValue(ok({ data: [{ key: 'leave_url' }] }))
  propCreate.mockResolvedValue(ok({ id: 'p1' }))
  update.mockResolvedValue(ok({ id: 'c1' }))
  resetLeaveUrlPropertyCache()
  vi.stubEnv('AUTH_SECRET', 'test-secret-for-contacts')
  constructedWith.length = 0
  vi.mocked(logInfo).mockClear()
  vi.mocked(captureError).mockClear()
  vi.stubEnv('VERCEL_ENV', 'production')
  vi.stubEnv('RESEND_API_KEY', 'prod-key')
  vi.stubEnv('RESEND_SANDBOX_API_KEY', 'sandbox-key')
  vi.stubEnv('RESEND_WAITLIST_SEGMENT_ID', '')
  vi.stubEnv('RESEND_BASE_URL', '')
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('contact calls outside production', () => {
  it.each(['', 'preview', 'development', 'Production', 'unset'])(
    'VERCEL_ENV=%j without a sandbox key makes no Resend call, logs and skips',
    async (env) => {
      if (env === 'unset') delete process.env.VERCEL_ENV
      else vi.stubEnv('VERCEL_ENV', env)
      vi.stubEnv('RESEND_SANDBOX_API_KEY', '')
      expect(await settle(addContact({ email: EMAIL, name: 'Sam' }))).toBe('skipped')
      expect(await settle(removeContact(EMAIL))).toBe('skipped')
      expect(constructedWith).toEqual([])
      expect(get).not.toHaveBeenCalled()
      expect(create).not.toHaveBeenCalled()
      expect(remove).not.toHaveBeenCalled()
      expect(logInfo).toHaveBeenCalledTimes(2)
      expect(JSON.stringify(vi.mocked(logInfo).mock.calls)).not.toContain('example.com')
    },
  )

  it('with a sandbox key and the twin base URL, calls run against the sandbox client, never the live key', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview')
    vi.stubEnv('RESEND_BASE_URL', 'https://resend.fetchsandbox.com/')
    get.mockResolvedValue(notFound())
    create.mockResolvedValue(ok({ id: 'c1' }))
    expect(await settle(addContact({ email: EMAIL, name: 'Sam' }))).toBe('added')
    expect(constructedWith.length).toBeGreaterThan(0)
    expect(constructedWith.every((k) => k === 'sandbox-key')).toBe(true)
    expect(create).toHaveBeenCalledTimes(1)
  })

  it('with a sandbox key and the twin base URL, an existing unsubscribed contact is still never resubscribed', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview')
    vi.stubEnv('RESEND_BASE_URL', 'https://resend.fetchsandbox.com/')
    get.mockResolvedValue(ok({ unsubscribed: true }))
    expect(await settle(addContact({ email: EMAIL }))).toBe('unsubscribed')
    expect(create).not.toHaveBeenCalled()
  })

  it('with a sandbox key and the twin base URL, remove runs against the sandbox client', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview')
    vi.stubEnv('RESEND_BASE_URL', 'https://resend.fetchsandbox.com/')
    remove.mockResolvedValue(ok({}))
    expect(await settle(removeContact(EMAIL))).toBe('removed')
    expect(constructedWith.every((k) => k === 'sandbox-key')).toBe(true)
  })
})

describe('contact calls with a sandbox key but no twin base URL', () => {
  it.each(['', 'https://api.resend.com', 'https://api.resend.com/'])(
    'RESEND_BASE_URL=%j: skipped, no client, so contacts never reach the live account',
    async (url) => {
      vi.stubEnv('VERCEL_ENV', 'preview')
      vi.stubEnv('RESEND_BASE_URL', url)
      expect(await settle(addContact({ email: EMAIL }))).toBe('skipped')
      expect(await settle(removeContact(EMAIL))).toBe('skipped')
      expect(constructedWith).toEqual([])
      expect(get).not.toHaveBeenCalled()
      expect(remove).not.toHaveBeenCalled()
    },
  )
})

describe('contact calls in production with a non-default RESEND_BASE_URL', () => {
  it('are refused: skipped, no client, no call', async () => {
    vi.stubEnv('RESEND_BASE_URL', 'https://resend.fetchsandbox.com/')
    expect(await settle(addContact({ email: EMAIL }))).toBe('skipped')
    expect(await settle(removeContact(EMAIL))).toBe('skipped')
    expect(constructedWith).toEqual([])
    expect(get).not.toHaveBeenCalled()
    expect(remove).not.toHaveBeenCalled()
  })
})

describe('addContact in production', () => {
  it('creates a missing contact, without an unsubscribed flag, with the production key', async () => {
    get.mockResolvedValue(notFound())
    create.mockResolvedValue(ok({ id: 'c1' }))
    expect(await settle(addContact({ email: EMAIL, name: 'Sam' }))).toBe('added')
    expect(constructedWith.every((k) => k === 'prod-key')).toBe(true)
    expect(get).toHaveBeenCalledWith({ email: EMAIL })
    expect(create).toHaveBeenCalledTimes(1)
    const payload = create.mock.calls[0][0]
    expect(payload).toMatchObject({ email: EMAIL, firstName: 'Sam' })
    // Never send the flag: an upsert in a lookup/create race must not resubscribe anyone.
    expect(payload).not.toHaveProperty('unsubscribed')
    expect(payload).not.toHaveProperty('segments')
  })

  it('adds the contact to the segment when RESEND_WAITLIST_SEGMENT_ID is set', async () => {
    vi.stubEnv('RESEND_WAITLIST_SEGMENT_ID', 'seg_123')
    get.mockResolvedValue(notFound())
    create.mockResolvedValue(ok({ id: 'c1' }))
    await settle(addContact({ email: EMAIL }))
    expect(create.mock.calls[0][0].segments).toEqual([{ id: 'seg_123' }])
  })

  it('leaves a subscribed existing contact alone', async () => {
    get.mockResolvedValue(ok({ id: 'c1', email: EMAIL, unsubscribed: false }))
    expect(await settle(addContact({ email: EMAIL }))).toBe('exists')
    expect(create).not.toHaveBeenCalled()
  })

  it('never resubscribes a contact Resend has as unsubscribed', async () => {
    get.mockResolvedValue(ok({ id: 'c1', email: EMAIL, unsubscribed: true }))
    expect(await settle(addContact({ email: EMAIL }))).toBe('unsubscribed')
    expect(create).not.toHaveBeenCalled()
  })

  it('treats an "already exists" error on create as success', async () => {
    get.mockResolvedValue(notFound())
    create.mockResolvedValue(fail('validation_error', 409, 'A contact with this email already exists'))
    expect(await settle(addContact({ email: EMAIL }))).toBe('exists')
  })

  it('throws on any other Resend error', async () => {
    get.mockResolvedValue(notFound())
    create.mockResolvedValue(fail('internal_server_error', 500, 'boom'))
    await expect(settle(addContact({ email: EMAIL }))).rejects.toThrow('internal_server_error')
  })
})

describe('removeContact in production', () => {
  it('removes by email', async () => {
    remove.mockResolvedValue(ok({ object: 'contact', deleted: true, contact: 'c1' }))
    expect(await settle(removeContact(EMAIL))).toBe('removed')
    expect(remove).toHaveBeenCalledWith({ email: EMAIL })
  })

  it('treats a missing contact as success', async () => {
    remove.mockResolvedValue(notFound())
    expect(await settle(removeContact(EMAIL))).toBe('not-found')
  })

  it('throws on any other Resend error', async () => {
    remove.mockResolvedValue(fail('internal_server_error', 500, 'boom'))
    await expect(settle(removeContact(EMAIL))).rejects.toThrow('internal_server_error')
  })
})

describe('rate limits', () => {
  it('spaces requests so the team stays below 10 per second', async () => {
    const times: number[] = []
    remove.mockImplementation(async () => {
      times.push(Date.now())
      return ok({ object: 'contact', deleted: true, contact: 'c' })
    })
    await settle(Promise.all([removeContact('a@example.com'), removeContact('b@example.com'), removeContact('c@example.com')]))
    expect(times).toHaveLength(3)
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(150)
    expect(times[2] - times[1]).toBeGreaterThanOrEqual(150)
  })

  it('waits retry-after seconds on a 429, then retries', async () => {
    const times: number[] = []
    remove
      .mockImplementationOnce(async () => {
        times.push(Date.now())
        return fail('rate_limit_exceeded', 429, 'slow down', { 'retry-after': '3' })
      })
      .mockImplementationOnce(async () => {
        times.push(Date.now())
        return ok({ object: 'contact', deleted: true, contact: 'c' })
      })
    expect(await settle(removeContact(EMAIL))).toBe('removed')
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(3000)
  })

  it('does not retry when maxRetries is 0 (request path): the sync retries later', async () => {
    remove.mockResolvedValue(fail('rate_limit_exceeded', 429, 'slow down', { 'retry-after': '1' }))
    await expect(settle(removeContact(EMAIL, { maxRetries: 0 }))).rejects.toThrow('rate_limit_exceeded')
    expect(remove).toHaveBeenCalledTimes(1)
  })
})

describe('errors carry no address', () => {
  it('thrown errors use a fixed message plus status and code, not Resend\'s raw text', async () => {
    remove.mockResolvedValue(fail('validation_error', 422, `Invalid contact ${EMAIL}`))
    const err = await settle(removeContact(EMAIL)).catch((e: Error) => e)
    expect(err).toBeInstanceOf(Error)
    expect((err as Error).message).not.toContain('example.com')
    expect((err as Error).message).toContain('validation_error')
    expect((err as Error).message).toContain('422')
  })
})

describe('safe wrappers never throw', () => {
  it('safeAddContact logs a failure and resolves', async () => {
    get.mockResolvedValue(notFound())
    create.mockResolvedValue(fail('internal_server_error', 500, 'boom'))
    await expect(settle(safeAddContact({ email: EMAIL }))).resolves.toBeUndefined()
    expect(captureError).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(vi.mocked(captureError).mock.calls[0][1])).not.toContain('example.com')
  })

  it('safeRemoveContact logs a failure and resolves', async () => {
    remove.mockRejectedValue(new Error('network down'))
    await expect(settle(safeRemoveContact(EMAIL))).resolves.toBeUndefined()
    expect(captureError).toHaveBeenCalledTimes(1)
  })
})

describe('leave_url contact property (#628)', () => {
  it('sends the signed leave link when it creates a contact', async () => {
    get.mockResolvedValue(notFound())
    create.mockResolvedValue(ok({ id: 'c1' }))
    await settle(addContact({ email: EMAIL, name: 'Sam' }))
    expect(create.mock.calls[0][0].properties).toEqual({ leave_url: waitlistLeaveUrl(EMAIL) })
  })

  it('refreshes leave_url on an existing contact without touching unsubscribed', async () => {
    get.mockResolvedValue(ok({ unsubscribed: false, properties: {} }))
    expect(await settle(addContact({ email: EMAIL }))).toBe('exists')
    expect(update).toHaveBeenCalledTimes(1)
    const payload = update.mock.calls[0][0]
    expect(payload).toEqual({ email: EMAIL, properties: { leave_url: waitlistLeaveUrl(EMAIL) } })
    expect(payload).not.toHaveProperty('unsubscribed')
  })

  it('still updates leave_url for an unsubscribed contact, and never resubscribes it', async () => {
    get.mockResolvedValue(ok({ unsubscribed: true, properties: {} }))
    expect(await settle(addContact({ email: EMAIL }))).toBe('unsubscribed')
    expect(update).toHaveBeenCalledTimes(1)
    expect(update.mock.calls[0][0]).not.toHaveProperty('unsubscribed')
    expect(create).not.toHaveBeenCalled()
  })

  it('is idempotent: a contact that already has the same leave_url is not updated again', async () => {
    get.mockResolvedValue(ok({ unsubscribed: false, properties: { leave_url: { type: 'string', value: waitlistLeaveUrl(EMAIL) } } }))
    expect(await settle(addContact({ email: EMAIL }))).toBe('exists')
    expect(update).not.toHaveBeenCalled()
  })

  it('also accepts a bare string leave_url from the twin as already set', async () => {
    get.mockResolvedValue(ok({ unsubscribed: false, properties: { leave_url: waitlistLeaveUrl(EMAIL) } }))
    await settle(addContact({ email: EMAIL }))
    expect(update).not.toHaveBeenCalled()
  })

  it('updates when the stored value differs', async () => {
    get.mockResolvedValue(ok({ unsubscribed: false, properties: { leave_url: { type: 'string', value: 'https://old.example/x' } } }))
    await settle(addContact({ email: EMAIL }))
    expect(update).toHaveBeenCalledTimes(1)
  })

  it('retries the create without properties when the property is not confirmed to exist', async () => {
    propList.mockResolvedValue(fail('internal_server_error', 500))
    get.mockResolvedValue(notFound())
    create.mockResolvedValueOnce(fail('validation_error', 422, 'unknown property leave_url'))
    create.mockResolvedValueOnce(ok({ id: 'c1' }))
    expect(await settle(addContact({ email: EMAIL }))).toBe('added')
    expect(create).toHaveBeenCalledTimes(2)
    expect(create.mock.calls[1][0]).not.toHaveProperty('properties')
  })

  it('does not retry the create without properties when the property is confirmed', async () => {
    get.mockResolvedValue(notFound())
    create.mockResolvedValue(fail('internal_server_error', 500))
    await expect(settle(addContact({ email: EMAIL }))).rejects.toThrow('Resend contact create failed')
    expect(create).toHaveBeenCalledTimes(1)
  })

  it('throws a fixed message when the update fails, without the address', async () => {
    get.mockResolvedValue(ok({ unsubscribed: false, properties: {} }))
    update.mockResolvedValue(fail('internal_server_error', 500, `broke for ${EMAIL}`))
    await expect(settle(addContact({ email: EMAIL }))).rejects.toThrow('Resend contact update failed: internal_server_error (500)')
  })

  it('creates the property once per process when it is missing', async () => {
    propList.mockResolvedValue(ok({ data: [] }))
    get.mockResolvedValue(notFound())
    create.mockResolvedValue(ok({ id: 'c1' }))
    await settle(addContact({ email: EMAIL }))
    await settle(addContact({ email: 'other@example.com' }))
    expect(propCreate).toHaveBeenCalledTimes(1)
    expect(propCreate.mock.calls[0][0]).toMatchObject({ key: 'leave_url', type: 'string' })
    expect(typeof propCreate.mock.calls[0][0].fallbackValue).toBe('string')
    expect(propList).toHaveBeenCalledTimes(1)
    expect(propCreate.mock.invocationCallOrder[0]).toBeLessThan(create.mock.invocationCallOrder[0])
  })

  it('does not create the property when it already exists', async () => {
    get.mockResolvedValue(notFound())
    create.mockResolvedValue(ok({ id: 'c1' }))
    await settle(addContact({ email: EMAIL }))
    expect(propCreate).not.toHaveBeenCalled()
  })

  it('tolerates an "already exists" race when creating the property', async () => {
    propList.mockResolvedValue(ok({ data: [] }))
    propCreate.mockResolvedValue(fail('validation_error', 409, 'Property already exists'))
    get.mockResolvedValue(notFound())
    create.mockResolvedValue(ok({ id: 'c1' }))
    expect(await settle(addContact({ email: EMAIL }))).toBe('added')
    expect(vi.mocked(captureError)).not.toHaveBeenCalled()
  })

  it('a failing property setup is logged and never fails the contact call', async () => {
    propList.mockResolvedValue(fail('internal_server_error', 500))
    get.mockResolvedValue(notFound())
    create.mockResolvedValue(ok({ id: 'c1' }))
    expect(await settle(addContact({ email: EMAIL }))).toBe('added')
    expect(vi.mocked(captureError)).toHaveBeenCalled()
    expect(JSON.stringify(vi.mocked(captureError).mock.calls)).not.toContain('example.com')
  })

  it('a thrown property setup is also swallowed, and retried on the next call', async () => {
    propList.mockRejectedValueOnce(new Error('network'))
    get.mockResolvedValue(notFound())
    create.mockResolvedValue(ok({ id: 'c1' }))
    expect(await settle(addContact({ email: EMAIL }))).toBe('added')
    await settle(addContact({ email: EMAIL }))
    expect(propList).toHaveBeenCalledTimes(2)
  })

  it('makes no property or update call when no client is selected (dev without the twin)', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview')
    vi.stubEnv('RESEND_SANDBOX_API_KEY', '')
    expect(await settle(addContact({ email: EMAIL }))).toBe('skipped')
    expect(propList).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
  })

  it('never logs the link or token', async () => {
    get.mockResolvedValue(ok({ unsubscribed: false, properties: {} }))
    await settle(addContact({ email: EMAIL }))
    const logged = JSON.stringify([...vi.mocked(logInfo).mock.calls, ...vi.mocked(captureError).mock.calls])
    expect(logged).not.toContain('token=')
  })
})
