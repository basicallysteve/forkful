import { describe, it, expect, vi, beforeAll } from 'vitest'
import { createHttpAdapter, selectAdapter, isPasswordPwned, fakeAdapter } from './pwnedPasswords'
import { FAKE_PWNED_PASSWORDS } from './pwnedPasswords.fake'

async function sha1(text: string) {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()
}
const HOST = 'https://api.pwnedpasswords.com/range/'

/** The range API answers `SUFFIX:COUNT` lines; with Add-Padding, fake lines carry a count of 0. */
function rangeBody(lines: string[]) {
  return lines.join('\r\n')
}

function respond(body: string, status = 200) {
  return vi.fn<typeof fetch>(async () => new Response(body, { status }))
}

describe('httpAdapter', () => {
  const password = 'Correct-Horse-9!'
  let hash: string, prefix: string, suffix: string
  beforeAll(async () => {
    hash = await sha1(password)
    prefix = hash.slice(0, 5)
    suffix = hash.slice(5)
  })

  it('puts only the 5 character prefix in the URL, and nothing else about the password anywhere in the request', async () => {
    const fetchMock = respond(rangeBody([`${'0'.repeat(35)}:3`]))
    await createHttpAdapter(fetchMock as unknown as typeof fetch).check(password)
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toBe(`${HOST}${prefix}`)
    const everything = JSON.stringify({ url: String(url), init })
    expect(everything).not.toContain(suffix)
    expect(everything).not.toContain(hash)
    expect(everything).not.toContain(password)
    expect(init?.body).toBeUndefined()
  })

  it('asks for padding, identifies itself without personal data, and caps the wait at 2 seconds', async () => {
    const fetchMock = respond(rangeBody([]))
    await createHttpAdapter(fetchMock as unknown as typeof fetch).check(password)
    const init = fetchMock.mock.calls[0][1]!
    const headers = new Headers(init.headers)
    expect(headers.get('Add-Padding')).toBe('true')
    expect(headers.get('User-Agent')).toMatch(/forkful/i)
    expect(headers.get('User-Agent')).not.toMatch(/@/)
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it('a response that contains the suffix with a real count is a match', async () => {
    const fetchMock = respond(rangeBody([`${'A'.repeat(35)}:0`, `${suffix}:42`, `${'B'.repeat(35)}:7`]))
    expect(await createHttpAdapter(fetchMock as unknown as typeof fetch).check(password)).toBe(true)
  })

  it('matches the suffix case-insensitively', async () => {
    const fetchMock = respond(rangeBody([`${suffix.toLowerCase()}:5`]))
    expect(await createHttpAdapter(fetchMock as unknown as typeof fetch).check(password)).toBe(true)
  })

  it('a response without the suffix is not a match', async () => {
    const fetchMock = respond(rangeBody([`${'A'.repeat(35)}:9`, `${'B'.repeat(35)}:0`]))
    expect(await createHttpAdapter(fetchMock as unknown as typeof fetch).check(password)).toBe(false)
  })

  it('a padded entry with a count of 0 is not a match, even with the same suffix', async () => {
    const fetchMock = respond(rangeBody([`${suffix}:0`]))
    expect(await createHttpAdapter(fetchMock as unknown as typeof fetch).check(password)).toBe(false)
  })

  it('a 503 is unknown', async () => {
    const fetchMock = respond('down', 503)
    expect(await createHttpAdapter(fetchMock as unknown as typeof fetch).check(password)).toBe('unknown')
  })

  it('a timeout (DOMException TimeoutError, as AbortSignal.timeout produces) is unknown', async () => {
    const fetchMock = vi.fn(async () => { throw new DOMException('The operation timed out.', 'TimeoutError') })
    expect(await createHttpAdapter(fetchMock as unknown as typeof fetch).check(password)).toBe('unknown')
  })

  it('a network error is unknown', async () => {
    const fetchMock = vi.fn(async () => { throw new TypeError('fetch failed') })
    expect(await createHttpAdapter(fetchMock as unknown as typeof fetch).check(password)).toBe('unknown')
  })
})

describe('fakeAdapter', () => {
  it('flags only passwords on the fixed list', async () => {
    expect(FAKE_PWNED_PASSWORDS).toContain('ForkfulPwned1!')
    expect(await fakeAdapter.check('ForkfulPwned1!')).toBe(true)
    expect(await fakeAdapter.check('Not-On-The-List-Zq7!')).toBe(false)
  })
})

describe('selectAdapter', () => {
  it('is the fake outside production and the real one in production', async () => {
    expect(selectAdapter({ NODE_ENV: 'test' })).toBe(fakeAdapter)
    expect(selectAdapter({ NODE_ENV: 'development' })).toBe(fakeAdapter)
    expect(selectAdapter({ NODE_ENV: 'production' })).not.toBe(fakeAdapter)
  })

  it('PWNED_PASSWORDS overrides NODE_ENV in both directions', () => {
    expect(selectAdapter({ NODE_ENV: 'production', PWNED_PASSWORDS: 'fake' })).toBe(fakeAdapter)
    expect(selectAdapter({ NODE_ENV: 'test', PWNED_PASSWORDS: 'real' })).not.toBe(fakeAdapter)
  })

  it('isPasswordPwned uses the fake list under test', async () => {
    expect(await isPasswordPwned('ForkfulPwned1!')).toBe(true)
    expect(await isPasswordPwned('Not-On-The-List-Zq7!')).toBe(false)
  })
})

describe('unit test setup', () => {
  it('fails any real fetch to api.pwnedpasswords.com so CI never calls it', async () => {
    await expect(fetch(`${HOST}ABCDE`)).rejects.toThrow(/pwnedpasswords/i)
  })
})

describe('selectAdapter production guard', () => {
  async function load() {
    vi.resetModules()
    const logWarn = vi.fn()
    vi.doMock('@/lib/logger', () => ({ logWarn }))
    const mod = await import('./pwnedPasswords')
    return { ...mod, logWarn }
  }

  it('ignores PWNED_PASSWORDS=fake in production, uses the real adapter and warns once per process', async () => {
    const { selectAdapter: select, fakeAdapter: fake, logWarn } = await load()
    const env = { NODE_ENV: 'production', PWNED_PASSWORDS: 'fake' }
    expect(select(env)).not.toBe(fake)
    expect(select(env)).not.toBe(fake)
    expect(select(env)).not.toBe(fake)
    expect(logWarn).toHaveBeenCalledTimes(1)
    expect(String(logWarn.mock.calls[0][0])).toContain('PWNED_PASSWORDS')
  })

  it('does not warn in production without the override', async () => {
    const { selectAdapter: select, fakeAdapter: fake, logWarn } = await load()
    expect(select({ NODE_ENV: 'production' })).not.toBe(fake)
    expect(select({ NODE_ENV: 'production', PWNED_PASSWORDS: 'real' })).not.toBe(fake)
    expect(logWarn).not.toHaveBeenCalled()
  })

  it('keeps the override behaviour outside production without warning', async () => {
    const { selectAdapter: select, fakeAdapter: fake, logWarn } = await load()
    expect(select({ NODE_ENV: 'test', PWNED_PASSWORDS: 'fake' })).toBe(fake)
    expect(select({ NODE_ENV: 'test', PWNED_PASSWORDS: 'real' })).not.toBe(fake)
    expect(select({ NODE_ENV: 'development' })).toBe(fake)
    expect(logWarn).not.toHaveBeenCalled()
  })
})
