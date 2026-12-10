import * as Sentry from '@sentry/react-native';

/**
 * Error capture only, no PII, no session replay (ADR-0004). A no-op without a
 * DSN so local runs and CI never report. Returns whether Sentry was started.
 */
export function initSentry(dsn: string | undefined): boolean {
  if (!dsn) return false;
  Sentry.init({ dsn, sendDefaultPii: false });
  return true;
}
