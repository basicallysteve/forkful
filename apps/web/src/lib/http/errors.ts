import { NextResponse } from 'next/server'
import { DomainError, type DomainErrorKind } from './domainError'
import { captureError, type LogAttributes } from '@/lib/logger'

export { DomainError, type DomainErrorKind } from './domainError'

const STATUS: Record<DomainErrorKind, number> = { invalid: 400, not_found: 404, conflict: 409 }

interface ErrorResponseOptions {
  /** Body for an unknown error, when the route has approved wording of its own. Defaults to 'Something went wrong'. */
  fallbackMessage?: string
  /** IDs and counts for the Sentry event, never personal data. */
  attributes?: LogAttributes
}

/**
 * The one place a route turns a thrown error into a response. A `DomainError` becomes 400, 404 or 409
 * with its public message. Anything else is unexpected: it goes to Sentry (ADR-0004) and the client gets
 * a generic 500 JSON body, never the raw driver message.
 */
export function errorResponse(err: unknown, area: string, options: ErrorResponseOptions = {}): NextResponse {
  if (err instanceof DomainError) {
    return NextResponse.json({ error: err.publicMessage }, { status: STATUS[err.kind] })
  }
  captureError(err, { area, attributes: options.attributes })
  return NextResponse.json({ error: options.fallbackMessage ?? 'Something went wrong' }, { status: 500 })
}

/** Parses the request body, or hands back a 400 for the route to return when it is not valid JSON. */
export async function readJson<T>(request: Request): Promise<{ ok: true; body: T } | { ok: false; response: NextResponse }> {
  try {
    return { ok: true, body: (await request.json()) as T }
  } catch {
    return { ok: false, response: NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }) }
  }
}
