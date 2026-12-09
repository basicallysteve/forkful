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
}

let options: ApiClientOptions | null = null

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

/** fetch through the configured base URL and token. Unconfigured, it is plain `fetch`. */
export async function apiRequest(...args: Parameters<typeof fetch>): Promise<Response> {
  if (!options) return fetch(...args)
  const [input, init] = args
  const baseUrl = options.baseUrl.replace(/\/+$/, '')
  const isRelative = typeof input === 'string' && input.startsWith('/')
  // The token goes only to our own origin: a relative path, or an absolute URL on the configured origin.
  if (!isRelative && !isSameOrigin(input, baseUrl)) return fetch(input, init)
  const token = await options.getToken()
  const url = isRelative ? baseUrl + input : input
  const headers = new Headers(input instanceof Request ? input.headers : undefined)
  new Headers(init?.headers).forEach((value, key) => headers.set(key, value))
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const res = await fetch(url, { ...init, headers })
  if (res.status === 401 && token) options.onUnauthorized?.(token)
  return res
}
