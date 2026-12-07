/** Pure helpers for `bun sandbox:resend` (#600): rewriting `.env.local` and the run guard. */

const lineKey = (line: string) => /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(line)?.[1]

/** Replaces each key's line in place (dropping duplicates), appending keys that are missing. */
export function setEnvVars(content: string, vars: Record<string, string>): string {
  const pending = new Map(Object.entries(vars))
  const out: string[] = []
  for (const line of content.split('\n')) {
    const key = lineKey(line)
    if (key === undefined || !(key in vars)) {
      out.push(line)
    } else if (pending.has(key)) {
      out.push(`${key}=${pending.get(key)}`)
      pending.delete(key)
    }
  }
  while (out.length > 0 && out[out.length - 1] === '') out.pop()
  for (const [key, value] of pending) out.push(`${key}=${value}`)
  return out.length === 0 ? '' : out.join('\n') + '\n'
}

export function clearEnvVars(content: string, keys: string[]): string {
  const kept = content.split('\n').filter((line) => {
    const key = lineKey(line)
    return key === undefined || !keys.includes(key)
  })
  while (kept.length > 0 && kept[kept.length - 1] === '') kept.pop()
  return kept.length === 0 ? '' : kept.join('\n') + '\n'
}

export function readEnvVar(content: string, key: string): string | undefined {
  for (const line of content.split('\n')) {
    if (lineKey(line) !== key) continue
    const value = line.slice(key.length + 1).trim().replace(/^(["'])(.*)\1$/, '$2')
    return value || undefined
  }
  return undefined
}

/** The script writes keys into `.env.local`, so it only runs locally with that file present. */
export function assertSandboxScriptAllowed(env: Record<string, string | undefined>, envLocalExists: boolean): void {
  if (env.VERCEL || env.VERCEL_ENV === 'production' || env.NODE_ENV === 'production') {
    throw new Error('Refusing to run: bun sandbox:resend is for local development only (not Vercel or production).')
  }
  if (!envLocalExists) throw new Error('.env.local is missing. Create it first (copy .env.example).')
}

/** FetchSandbox returns base_url as a path (/sandbox/<id>); the Resend SDK needs an absolute URL. */
export function absoluteBaseUrl(baseUrl: string): string {
  return baseUrl.startsWith('/') ? `https://fetchsandbox.com${baseUrl}` : baseUrl
}
