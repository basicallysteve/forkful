import * as Sentry from '@sentry/nextjs'

// Wraps one database read in a Sentry span so a slow step shows up in the trace (#574).
// `name` must be a fixed label (e.g. 'log.search.products'): never put a query, a search
// phrase or any user value in it.
export function dbSpan<T>(name: string, read: () => Promise<T>): Promise<T> {
  return Sentry.startSpan({ op: 'db.query', name }, read)
}
