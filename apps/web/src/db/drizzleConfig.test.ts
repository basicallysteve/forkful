// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// drizzle.config.ts resolves its env files from process.cwd(), the app directory (apps/web once the
// repo is a workspace, #651). These tests load the real config so a move that stops it finding
// `.env.local` fails here instead of silently falling back to production.
let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'drizzle-config-'))
  vi.resetModules()
  vi.spyOn(process, 'cwd').mockReturnValue(dir)
  vi.stubEnv('VERCEL', '')
  vi.stubEnv('DRIZZLE_ENV', '')
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true })
})

describe('drizzle.config.ts env guard', () => {
  it('throws when .env.local is missing, instead of falling back to .env', async () => {
    writeFileSync(join(dir, '.env'), 'DATABASE_URL=postgres://prod-host/db\n')
    await expect(import('../../drizzle.config')).rejects.toThrow(/\.env\.local not found/)
  })

  it('refuses a .env.local that points at the production database', async () => {
    writeFileSync(join(dir, '.env.production'), 'DATABASE_URL=postgres://prod-host/db\n')
    writeFileSync(join(dir, '.env.local'), 'DATABASE_URL=postgres://prod-host/db\n')
    await expect(import('../../drizzle.config')).rejects.toThrow(/production database/)
  })

  it('uses the .env.local URL when it is a dev database', async () => {
    writeFileSync(join(dir, '.env.local'), 'DATABASE_URL=postgres://dev-host/db\n')
    const config = (await import('../../drizzle.config')).default
    expect((config as { dbCredentials?: unknown }).dbCredentials).toMatchObject({ url: 'postgres://dev-host/db' })
  })
})
