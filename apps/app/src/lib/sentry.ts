import * as Sentry from '@sentry/react-native';
import Constants from 'expo-constants';

/** Field names (any depth, any case) whose values must never leave the device. */
const SENSITIVE_KEYS = new Set(['authorization', 'token', 'password', 'username', 'email']);

function scrub(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) {
      if (!SENSITIVE_KEYS.has(key.toLowerCase())) out[key] = scrub(inner);
    }
    return out;
  }
  return value;
}

/** Removes the bearer token, credentials and email from the request, extras, user and contexts of an event. */
export function scrubEvent<T extends Sentry.ErrorEvent>(event: T): T {
  return scrub(event) as T;
}

/** Removes the same fields from a breadcrumb's data (fetch breadcrumbs carry headers and URLs). */
export function scrubBreadcrumb<T extends Sentry.Breadcrumb>(breadcrumb: T): T {
  return breadcrumb.data ? { ...breadcrumb, data: scrub(breadcrumb.data) as T['data'] } : breadcrumb;
}

/**
 * Error capture only, no PII, no tracing, no session replay (ADR-0004). A no-op without a
 * DSN so tests and CI never report. Returns whether Sentry was started.
 */
export function initSentry(dsn: string | undefined): boolean {
  if (!dsn) return false;
  Sentry.init({
    dsn,
    sendDefaultPii: false,
    environment: __DEV__ ? 'development' : 'production',
    release: `forkful-app@${Constants.expoConfig?.version ?? 'unknown'}`,
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  });
  return true;
}

/**
 * TEMPORARY (#768): fired by a long-press on the Profile heading in dev builds, to confirm an event
 * reaches Sentry. Remove once verified, unless Steve wants to keep it.
 */
export function sendTestSentryError(): void {
  Sentry.captureException(new Error(`Sentry test error ${new Date().toISOString()}`));
}
