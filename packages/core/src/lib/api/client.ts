import { ApiError, PASSWORD_RESET_REQUIRED_CODE, PasswordResetRequiredError } from './errors'
// The single place that decides where API requests go and how they are authenticated.
// The web app never configures it (relative URLs, cookie session); the Expo App points it at the
// deployed origin with a bearer Access Token (ADR-0039, ADR-0040). No browser globals here: core stays portable.

type TokenResult = string | null | undefined
export type ApiClientOptions = {
  baseUrl: string
  getToken: () => TokenResult | Promise<TokenResult>
  /**
   * Called once per 401 response to a request that carried a token (expired or revoked): the App clears
   * it and returns to sign-in. A 401 without a token (a wrong password at sign-in) never calls it.
   */
  onUnauthorized?: (sentToken: string) => void
  /**
   * Called once per 403 whose body is `{"error":"password_reset_required"}` (the password is too old or breached):
   * the App shows its reset screen. It gets the token that was sent, so a late 403 for an old session can be ignored. The request also throws PasswordResetRequiredError. Other 403s are unchanged.
   */
  onPasswordResetRequired?: (sentToken: string | null | undefined) => void
}

let options: ApiClientOptions | null = null

/** How long a request from the configured (App) client may wait for the server before it is aborted. */
export const API_TIMEOUT_MS = 30_000
export const TIMEOUT_MESSAGE = 'The server took too long to respond. Please try again.'

export function configureApiClient(next: ApiClientOptions): void {
  options = next
}

/** For tests: back to relative URLs and no Authorization header. */
export function resetApiClient(): void {
  options = null
}

function isSameOrigin(input: Parameters<typeof fetch>[0], baseUrl: string): boolean {
  try {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    return new URL(raw).origin === new URL(baseUrl).origin
  } catch {
    return false
  }
}

/**
 * fetch with a timeout. The request is aborted (not just ignored) after API_TIMEOUT_MS and fails with a network
 * ApiError; the caller's own `signal` still aborts it and its abort is rethrown untouched, so a cancel never looks like a timeout.
 */
async function fetchWithTimeout(input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> {
  const controller = new AbortController()
  const callerSignal = init?.signal
  const onCallerAbort = () => controller.abort(callerSignal?.reason)
  if (callerSignal?.aborted) onCallerAbort()
  else callerSignal?.addEventListener('abort', onCallerAbort)
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, API_TIMEOUT_MS)
  try {
    return await fetch(input, { ...init, signal: controller.signal })
  } catch (err) {
    if (timedOut && !callerSignal?.aborted) throw new ApiError({ status: 0, kind: 'network', message: TIMEOUT_MESSAGE })
    throw err
  } finally {
    clearTimeout(timer)
    callerSignal?.removeEventListener('abort', onCallerAbort)
  }
}

/** fetch through the configured base URL and token. Unconfigured, it is plain `fetch`. */
export async function apiRequest(...args: Parameters<typeof fetch>): Promise<Response> {
  if (!options) return fetch(...args)
  const [input, init] = args
  const baseUrl = options.baseUrl.replace(/\/+$/, '')
  const isRelative = typeof input === 'string' && input.startsWith('/')
  // The token goes only to our own origin: a relative path, or an absolute URL on the configured origin.
  if (!isRelative && !isSameOrigin(input, baseUrl)) return fetchWithTimeout(input, init)
  const token = await options.getToken()
  const url = isRelative ? baseUrl + input : input
  const headers = new Headers(input instanceof Request ? input.headers : undefined)
  new Headers(init?.headers).forEach((value, key) => headers.set(key, value))
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const res = await fetchWithTimeout(url, { ...init, headers })
  if (res.status === 401 && token) options.onUnauthorized?.(token)
  if (res.status === 403 && (await isPasswordResetRequired(res))) {
    options.onPasswordResetRequired?.(token)
    throw new PasswordResetRequiredError()
  }
  return res
}

/** Reads a copy of the body, so the caller can still read the original. An unreadable body is not the reset gate. */
async function isPasswordResetRequired(res: Response): Promise<boolean> {
  try {
    const body = await res.clone().json()
    return body?.error === PASSWORD_RESET_REQUIRED_CODE
  } catch {
    return false
  }
}
