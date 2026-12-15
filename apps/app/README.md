# @forkful/app

Expo (React Native) app. Run `bun install` at the repo root, then `bun start` here.

## Environment

Expo loads env files by mode, and only `EXPO_PUBLIC_*` values reach the bundle. Jest and CI load neither file, so tests never report to Sentry.

| Variable | Where | Meaning |
| --- | --- | --- |
| `EXPO_PUBLIC_SENTRY_DSN` | `.env.development`, `.env.production` (committed) | Sentry project `forkful-i6/forkful-app`. A DSN is a public client key, not a secret. Dev events are tagged `environment: development`. Never commit a Sentry auth token. |
| `EXPO_PUBLIC_API_URL` | `.env.production` (committed); override in `.env.local` | `https://www.eatforkful.com` for release builds: use `www`, no trailing slash, because the apex 308-redirects. Dev falls back to `http://localhost:3000`. |

The production `EXPO_PUBLIC_API_URL` is `https://www.eatforkful.com`. Sign-in refuses redirects on purpose (the token POST uses `redirect: 'manual'`), so pointing the app at the apex `https://eatforkful.com` (which 308-redirects) shows "Something went wrong. Please try again." instead of re-sending the password to another host.

Sentry captures errors only: no tracing, no replay, no PII, and request headers, tokens, passwords, usernames and emails are scrubbed (ADR-0004, `src/lib/sentry.ts`).

## Confirming Sentry works (temporary)

In a dev build, long-press the "Profile" heading on the Profile tab. It sends `Sentry test error <timestamp>`; check the `forkful-app` project in Sentry.
