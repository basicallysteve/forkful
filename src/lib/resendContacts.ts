import { captureError, logInfo } from '@/lib/logger'
import { selectResend } from '@/lib/resendClient'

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

export async function addContact(
  input: { email: string; name?: string | null },
  options: ContactCallOptions = {},
): Promise<ContactResult> {
  const { resend } = selectResend({ requireTwin: true })
  if (!resend) return skipped('add')
  const retries = options.maxRetries ?? DEFAULT_MAX_RETRIES

  // Look first so a person who unsubscribed in Resend is never resubscribed.
  const found = await request(() => resend.contacts.get({ email: input.email }) as Promise<ResendResult>, retries)
  if (found.error) {
    if (!isNotFound(found.error)) throw resendError('lookup', found.error)
  } else {
    return (found.data as { unsubscribed?: boolean } | null)?.unsubscribed ? 'unsubscribed' : 'exists'
  }

  const segmentId = process.env.RESEND_WAITLIST_SEGMENT_ID?.trim()
  // No `unsubscribed` flag: if Resend upserts in a lookup/create race it must not resubscribe anyone.
  const created = await request(() => resend.contacts.create({
    email: input.email,
    ...(input.name ? { firstName: input.name } : {}),
    ...(segmentId ? { segments: [{ id: segmentId }] } : {}),
  }) as Promise<ResendResult>, retries)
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

// Stub so the failing tests fail on assertions; the implementation follows in the next commit.
export function resetLeaveUrlPropertyCache(): void {}
