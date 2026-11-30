import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

const script = join(process.cwd(), 'scripts/ci-prepare-db.ts')

function run(env: Record<string, string>) {
  const r = spawnSync('bun', [script, '/nonexistent'], { env: { ...process.env, DRIZZLE_ENV: '', POSTGRES_URL: '', DATABASE_URL: '', ...env }, encoding: 'utf8' })
  return { code: r.status, err: r.stderr }
}

describe('ci-prepare-db refusals', () => {
  it('refuses when DRIZZLE_ENV is not ci', () => {
    const r = run({ POSTGRES_URL: 'postgres://u:p@localhost:5432/db' })
    expect(r.code).toBe(1)
    expect(r.err).toContain('DRIZZLE_ENV=ci')
  })

  it('refuses a non-local database URL', () => {
    const r = run({ DRIZZLE_ENV: 'ci', POSTGRES_URL: 'postgres://u:p@db.example.supabase.com:5432/db' })
    expect(r.code).toBe(1)
    expect(r.err).toContain('non-local')
  })

  it('refuses a single-label host', () => {
    const r = run({ DRIZZLE_ENV: 'ci', POSTGRES_URL: 'postgres://u:p@postgres:5432/db' })
    expect(r.code).toBe(1)
    expect(r.err).toContain('non-local')
  })
})
