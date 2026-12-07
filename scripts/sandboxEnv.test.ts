import { describe, it, expect } from 'vitest'
import { setEnvVars, clearEnvVars, readEnvVar, assertSandboxScriptAllowed, absoluteBaseUrl } from './sandboxEnv'

describe('setEnvVars', () => {
  it('replaces existing lines in place and appends missing ones, keeping everything else', () => {
    const before = '# keep\nDATABASE_URL=postgres://x\nRESEND_BASE_URL=old\nOTHER=1\n'
    const after = setEnvVars(before, { RESEND_BASE_URL: 'https://twin.test/', RESEND_SANDBOX_API_KEY: 'k1' })
    expect(after).toBe('# keep\nDATABASE_URL=postgres://x\nRESEND_BASE_URL=https://twin.test/\nOTHER=1\nRESEND_SANDBOX_API_KEY=k1\n')
  })
  it('adds a newline before appending to a file without a trailing one', () => {
    expect(setEnvVars('A=1', { B: '2' })).toBe('A=1\nB=2\n')
  })
  it('works on an empty file', () => {
    expect(setEnvVars('', { B: '2' })).toBe('B=2\n')
  })
  it('does not touch a similarly prefixed key or a commented-out line', () => {
    const out = setEnvVars('# RESEND_BASE_URL=x\nRESEND_BASE_URL_EXTRA=y\n', { RESEND_BASE_URL: 'z' })
    expect(out).toBe('# RESEND_BASE_URL=x\nRESEND_BASE_URL_EXTRA=y\nRESEND_BASE_URL=z\n')
  })
  it('replaces every duplicate with a single line', () => {
    expect(setEnvVars('A=1\nB=2\nA=3\n', { A: '9' })).toBe('A=9\nB=2\n')
  })
})

describe('clearEnvVars', () => {
  it('removes the named lines only', () => {
    const out = clearEnvVars('A=1\nRESEND_BASE_URL=x\nB=2\nFETCHSANDBOX_SANDBOX_ID=abc\n', ['RESEND_BASE_URL', 'FETCHSANDBOX_SANDBOX_ID'])
    expect(out).toBe('A=1\nB=2\n')
  })
  it('is a no-op when the keys are absent', () => {
    expect(clearEnvVars('A=1\n', ['B'])).toBe('A=1\n')
  })
})

describe('readEnvVar', () => {
  it('reads a value, stripping optional quotes, and returns undefined when missing or empty', () => {
    const c = 'A=1\nB="two"\nC=\n# D=4\n'
    expect(readEnvVar(c, 'A')).toBe('1')
    expect(readEnvVar(c, 'B')).toBe('two')
    expect(readEnvVar(c, 'C')).toBeUndefined()
    expect(readEnvVar(c, 'D')).toBeUndefined()
    expect(readEnvVar(c, 'E')).toBeUndefined()
  })
})

describe('assertSandboxScriptAllowed', () => {
  it('requires .env.local', () => {
    expect(() => assertSandboxScriptAllowed({}, false)).toThrow(/\.env\.local/)
    expect(() => assertSandboxScriptAllowed({}, true)).not.toThrow()
  })
  it('refuses on Vercel or in production', () => {
    expect(() => assertSandboxScriptAllowed({ VERCEL: '1' }, true)).toThrow(/Refusing/)
    expect(() => assertSandboxScriptAllowed({ VERCEL_ENV: 'production' }, true)).toThrow(/Refusing/)
    expect(() => assertSandboxScriptAllowed({ NODE_ENV: 'production' }, true)).toThrow(/Refusing/)
  })
})

describe('absoluteBaseUrl', () => {
  it('prefixes the FetchSandbox origin to the relative base_url the API returns', () => {
    expect(absoluteBaseUrl('/sandbox/abc123')).toBe('https://fetchsandbox.com/sandbox/abc123')
  })
  it('leaves an absolute URL unchanged', () => {
    expect(absoluteBaseUrl('https://twin.test/sandbox/x')).toBe('https://twin.test/sandbox/x')
  })
})
