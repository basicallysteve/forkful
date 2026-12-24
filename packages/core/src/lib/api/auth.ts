import { ApiError, apiErrorFor, apiFetch, ensureOk } from './errors'

export type ForgotPasswordResult = { type: 'oauth'; providers: string[] } | { type: 'sent' }

async function postJson(url: string, body: unknown, extra: RequestInit = {}): Promise<Response> {
  return apiFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    ...extra,
  })
}

/** Reads the JSON body, throwing an ApiError carrying the server's `error` (else "Something went wrong") when not ok. */
async function jsonOrThrow<T>(res: Response): Promise<T> {
  const data = await res.json()
  if (!res.ok) throw apiErrorFor(res.status, data?.error ?? 'Something went wrong')
  return data
}

/** Asks for a reset link. Resolves with `type: 'oauth'` (plus providers) when the account signs in with a provider. */
export async function apiForgotPassword(email: string): Promise<ForgotPasswordResult> {
  return jsonOrThrow(await postJson('/api/auth/forgot-password', { email }))
}

/** Sets a new password: with a reset `token`, or (no token) for a signed-in user whose password is too old. */
export async function apiResetPassword(input: { token?: string; newPassword: string }): Promise<{ passwordChangedAt?: string; refreshProof?: string }> {
  return jsonOrThrow(await postJson('/api/auth/reset-password', input))
}

export type AccessToken = { token: string; expiresAt: string }

/**
 * App sign-in (ADR-0040): trades a username and password for an Access Token. Throws an ApiError carrying the server's message.
 * Redirects are refused (`redirect: 'manual'`): a 308 would re-send the password to whatever host it names. A redirect,
 * an unreadable reply or a reply without a token all become the generic ApiError, never a raw SyntaxError.
 */
export async function apiCreateToken(username: string, password: string): Promise<AccessToken> {
  const res = await postJson('/api/auth/token', { username, password }, { redirect: 'manual' })
  const isRedirect = res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400) || res.status === 0
  if (isRedirect) throw apiErrorFor(res.status || 502, GENERIC_AUTH_ERROR)
  let data: unknown
  try {
    data = await res.json()
  } catch {
    throw apiErrorFor(res.ok ? 502 : res.status, GENERIC_AUTH_ERROR)
  }
  const body = data as { token?: unknown; error?: unknown } | null
  if (!res.ok) throw apiErrorFor(res.status, typeof body?.error === 'string' && body.error ? body.error : 'Something went wrong')
  if (typeof body?.token !== 'string') throw apiErrorFor(502, GENERIC_AUTH_ERROR)
  return data as AccessToken
}

/** App sign-out: revokes the Access Token that the configured API client sends. */
export async function apiRevokeToken(): Promise<void> {
  await ensureOk(await apiFetch('/api/auth/token', { method: 'DELETE' }), GENERIC_AUTH_ERROR)
}

export type OnboardingInput = {
  cuisinePreferences: string[]
  dietaryRestrictions: string[]
  marketingEmailOptIn: boolean
}

/** Saves the Welcome-screen preferences for the signed-in user. */
export async function apiSubmitOnboarding(userId: string, input: OnboardingInput): Promise<void> {
  const res = await postJson(`/api/users/${userId}/onboarding`, input, { credentials: 'same-origin' })
  await ensureOk(res, 'Something went wrong. Please try again.')
}

export const GENERIC_AUTH_ERROR = 'Something went wrong. Please try again.'

/** The server's own message for a failed call; the generic one for network failures and unreadable replies. */
export function serverMessageOrGeneric(err: unknown): string {
  return err instanceof ApiError && err.kind !== 'network' ? err.message : GENERIC_AUTH_ERROR
}
