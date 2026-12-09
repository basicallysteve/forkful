// The single place that decides where API requests go and how they are authenticated.
// The web app never configures it (relative URLs, cookie session); the Expo App points it at the
// deployed origin with a bearer Access Token (ADR-0039, ADR-0040). No browser globals here: core stays portable.

type TokenResult = string | null | undefined
export type ApiClientOptions = {
  baseUrl: string
  getToken: () => TokenResult | Promise<TokenResult>
}

let options: ApiClientOptions | null = null

export function configureApiClient(next: ApiClientOptions): void {
  options = next
}

/** For tests: back to relative URLs and no Authorization header. */
export function resetApiClient(): void {
  options = null
}

/** fetch through the configured base URL and token. Unconfigured, it is plain `fetch`. */
export async function apiRequest(...args: Parameters<typeof fetch>): Promise<Response> {
  if (!options) return fetch(...args)
  const [input, init] = args
  const token = await options.getToken()
  const url = typeof input === 'string' && input.startsWith('/') ? options.baseUrl.replace(/\/+$/, '') + input : input
  const headers = new Headers(init?.headers)
  if (token) headers.set('Authorization', `Bearer ${token}`)
  return fetch(url, { ...init, headers })
}
