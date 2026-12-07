import { captureError, logInfo } from '@/lib/logger'
import { selectResend } from '@/lib/resendClient'
import { absoluteUrl } from '@/lib/seo'
import { waitlistLeaveUrl } from '@/lib/waitlistLeaveLink'

/**
 * Resend contacts for Waitlist Updates (#383, ADR-0032). Contacts are team-wide, so the client
 * comes from selectResend() (#600): the live key only in production, the sandbox key elsewhere
 * and only with the FetchSandbox twin's RESEND_BASE_URL set; otherwise nothing.
 * Without a client the call is logged (no addresses) and skipped.
 */
export type ContactResult = 'added' | 'exists' | 'unsubscribed' | 'removed' | 'not-found' | 'skipped'
export type ContactCallOptions = {
  /** How many times to retry after a 429. The request path uses 0; the sync retries later anyway. */
  maxRetries?: number
}

// Resend allows 10 requests per second per team; stay well below it.
const MIN_INTERVAL_MS = 200
const DEFAULT_MAX_RETRIES = 3
const DEFAULT_RETRY_AFTER_SECONDS = 1
const MAX_RETRY_AFTER_SECONDS = 60

type ResendResult = {
  data: unknown
  error: { name: string; statusCode: number | null; message: string } | null
  headers?: Record<string, string> | null
}

let nextAllowedAt = 0

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Reserves the next request slot, so concurrent callers are spaced too. */
async function throttle(): Promise<void> {
  const now = Date.now()
  const at = Math.max(now, nextAllowedAt)
  nextAllowedAt = at + MIN_INTERVAL_MS
  if (at > now) await sleep(at - now)
}

function retryAfterMs(headers: ResendResult['headers']): number {
  const raw = Number(headers?.['retry-after'])
  const seconds = Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_RETRY_AFTER_SECONDS
  return Math.min(seconds, MAX_RETRY_AFTER_SECONDS) * 1000
}

/** Runs one Resend call through the throttle, waiting out a 429's retry-after up to maxRetries times. */
async function request(fn: () => Promise<ResendResult>, maxRetries: number): Promise<ResendResult> {
  for (let attempt = 0; ; attempt++) {
    await throttle()
    const result = await fn()
    if (result.error?.statusCode !== 429 || attempt >= maxRetries) return result
    const wait = retryAfterMs(result.headers)
    nextAllowedAt = Math.max(nextAllowedAt, Date.now() + wait)
  }
}

/** Fixed message plus status and code: Resend's own text can echo the address. */
function resendError(action: string, e: NonNullable<ResendResult['error']>): Error {
  return new Error(`Resend contact ${action} failed: ${e.name} (${e.statusCode ?? 'no status'})`)
}

const isNotFound = (e: NonNullable<ResendResult['error']>) => e.name === 'not_found' || e.statusCode === 404
const isAlreadyExists = (e: NonNullable<ResendResult['error']>) => /already exists/i.test(e.message)

function skipped(action: string): ContactResult {
  logInfo('Resend contact call skipped: no Resend client for this environment', { action })
  return 'skipped'
}

const LEAVE_URL_KEY = 'leave_url'
let leaveUrlPropertyReady = false
let leaveUrlPropertyPending: Promise<void> | null = null

/** For tests: forget that the leave_url property was ensured, and the throttle slot (fake clocks restart per test). */
export function resetLeaveUrlPropertyCache(): void {
  nextAllowedAt = 0
  leaveUrlPropertyReady = false
  leaveUrlPropertyPending = null
}

type Client = NonNullable<ReturnType<typeof selectResend>['resend']>

/**
 * Makes sure the `leave_url` contact property exists in Resend (#628), creating it with the site
 * home page as the fallback value (so a template tag never renders empty or broken). Returns whether the
 * property is confirmed. Runs once per
 * process once it succeeds; "already exists" races count as success. A failure is logged and
 * never thrown: the contact call carries on, and the next call tries again.
 */
async function ensureLeaveUrlProperty(resend: Client, retries: number): Promise<boolean> {
  if (leaveUrlPropertyReady) return true
  leaveUrlPropertyPending ??= (async () => {
    try {
      const listed = await request(() => resend.contactProperties.list() as Promise<ResendResult>, retries)
      if (listed.error) throw resendError('property lookup', listed.error)
      const rows = (listed.data as { data?: Array<{ key?: string }> } | null)?.data ?? []
      if (!rows.some((p) => p.key === LEAVE_URL_KEY)) {
        const created = await request(() => resend.contactProperties.create({
          key: LEAVE_URL_KEY,
          type: 'string',
          fallbackValue: absoluteUrl('/'),
        }) as Promise<ResendResult>, retries)
        if (created.error && !isAlreadyExists(created.error)) throw resendError('property create', created.error)
      }
      leaveUrlPropertyReady = true
    } catch (error) {
      captureError(error, { area: 'waitlist-contacts', attributes: { action: 'ensure-property' } })
    } finally {
      leaveUrlPropertyPending = null
    }
  })()
  await leaveUrlPropertyPending
  return leaveUrlPropertyReady
}

export async function addContact(
  input: { email: string; name?: string | null },
  options: ContactCallOptions = {},
): Promise<ContactResult> {
  const { resend } = selectResend({ requireTwin: true })
  if (!resend) return skipped('add')
  const retries = options.maxRetries ?? DEFAULT_MAX_RETRIES

  const leaveUrl = waitlistLeaveUrl(input.email)
  // Look first so a person who unsubscribed in Resend is never resubscribed.
  const found = await request(() => resend.contacts.get({ email: input.email }) as Promise<ResendResult>, retries)
  if (found.error) {
    if (!isNotFound(found.error)) throw resendError('lookup', found.error)
  } else {
    // Refresh leave_url only; `unsubscribed` is never sent, so nobody is resubscribed. An
    // unsubscribed contact still gets it: removing yourself from the waitlist is always allowed.
    const existing = found.data as { unsubscribed?: boolean; properties?: Record<string, unknown> } | null
    // contacts.get returns { type, value }; accept a bare string too in case the twin does.
    const stored = existing?.properties?.[LEAVE_URL_KEY]
    const storedUrl = typeof stored === 'object' && stored !== null ? (stored as { value?: unknown }).value : stored
    if (storedUrl !== leaveUrl) {
      await ensureLeaveUrlProperty(resend, retries)
      const updated = await request(() => resend.contacts.update({
        email: input.email,
        properties: { [LEAVE_URL_KEY]: leaveUrl },
      }) as Promise<ResendResult>, retries)
      if (updated.error) throw resendError('update', updated.error)
    }
    return existing?.unsubscribed ? 'unsubscribed' : 'exists'
  }

  const propertyReady = await ensureLeaveUrlProperty(resend, retries)
  const segmentId = process.env.RESEND_WAITLIST_SEGMENT_ID?.trim()
  // No `unsubscribed` flag: if Resend upserts in a lookup/create race it must not resubscribe anyone.
  const base = {
    email: input.email,
    ...(input.name ? { firstName: input.name } : {}),
    ...(segmentId ? { segments: [{ id: segmentId }] } : {}),
  }
  const create = (withProperty: boolean) => request(() => resend.contacts.create({
    ...base,
    ...(withProperty ? { properties: { [LEAVE_URL_KEY]: leaveUrl } } : {}),
  }) as Promise<ResendResult>, retries)
  let created = await create(true)
  // Adding the contact must never depend on the property: if it wasn't confirmed and Resend
  // rejected the create, try once more without it (the sync backfills leave_url later).
  if (created.error && !propertyReady && !isAlreadyExists(created.error)) created = await create(false)
  if (created.error) {
    if (isAlreadyExists(created.error)) return 'exists'
    throw resendError('create', created.error)
  }
  return 'added'
}

export async function removeContact(email: string, options: ContactCallOptions = {}): Promise<ContactResult> {
  const { resend } = selectResend({ requireTwin: true })
  if (!resend) return skipped('remove')
  const removed = await request(
    () => resend.contacts.remove({ email }) as Promise<ResendResult>,
    options.maxRetries ?? DEFAULT_MAX_RETRIES,
  )
  if (removed.error) {
    if (isNotFound(removed.error)) return 'not-found'
    throw resendError('remove', removed.error)
  }
  return 'removed'
}

/**
 * For request paths: a failing Resend call is logged and never thrown, and is not retried
 * here (the one-time sync picks up what was missed).
 */
export async function safeAddContact(input: { email: string; name?: string | null }): Promise<void> {
  try {
    await addContact(input, { maxRetries: 0 })
  } catch (error) {
    captureError(error, { area: 'waitlist-contacts', attributes: { action: 'add' } })
  }
}

export async function safeRemoveContact(email: string): Promise<void> {
  try {
    await removeContact(email, { maxRetries: 0 })
  } catch (error) {
    captureError(error, { area: 'waitlist-contacts', attributes: { action: 'remove' } })
  }
}
