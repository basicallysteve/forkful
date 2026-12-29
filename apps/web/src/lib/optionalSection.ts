import { captureError } from '@/lib/logger'

/**
 * For a page section that can fail without taking the page down (ADR-0004): a rejected read is reported
 * to Sentry and the section falls back to `fallback`. The promise is returned still pending, so the page
 * keeps streaming it behind Suspense (#625) instead of waiting for it.
 */
export function optionalSection<T>(read: Promise<T>, fallback: T, area: string): Promise<T> {
  return read.catch((err: unknown) => {
    captureError(err, { area })
    return fallback
  })
}
