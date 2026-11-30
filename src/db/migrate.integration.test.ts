import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import postgres from 'postgres'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { createPostgresRunner, runMigrateCli } from './migrate'

/**
 * Runs against a throwaway database created on a LOCAL Postgres only (CI service or localhost).
 * It never touches dev or production: any non-local URL skips the suite.
 */
const baseUrl = process.env.DATABASE_URL ?? process.env.POSTGRES_URL
const isLocal = baseUrl !== undefined && ['localhost', '127.0.0.1'].includes(new URL(baseUrl).hostname)

describe.skipIf(!isLocal)('migrate against a throwaway Postgres', () => {
  const dbName = `itest_migrate_${Date.now()}_${Math.floor(Math.random() * 1e6)}`
  const migrations = readMigrationFiles({ migrationsFolder: './drizzle' })
  let admin: ReturnType<typeof postgres>
  let url: string

  const run = async () => {
    const out: string[] = []
    const err: string[] = []
    const code = await runMigrateCli({
      env: { DRIZZLE_ENV: 'ci', DATABASE_URL: url },
      readFile: () => undefined,
      readCert: () => '',
      connect: createPostgresRunnerFactory,
      migrations,
      out: (m) => out.push(m),
      err: (m) => err.push(m),
    })
    return { code, out: out.join('\n'), err: err.join('\n') }
  }
  const createPostgresRunnerFactory = (u: string, ssl: Parameters<typeof createPostgresRunner>[1]) => createPostgresRunner(u, ssl)

  const history = async () => {
    const sql = postgres(url, { prepare: false, ssl: false })
    try {
      return await sql<{ hash: string; created_at: string }[]>`select hash, created_at from drizzle.__drizzle_migrations order by id`
    } finally {
      await sql.end()
    }
  }

  beforeAll(async () => {
    admin = postgres(baseUrl!, { prepare: false, ssl: false, max: 1 })
    await admin.unsafe(`create database ${dbName}`)
    const u = new URL(baseUrl!)
    u.pathname = `/${dbName}`
    url = u.toString()
  })

  afterAll(async () => {
    if (admin) {
      await admin.unsafe(`drop database if exists ${dbName} with (force)`)
      await admin.end()
    }
  })

  it('applies every journal entry on an empty database with matching history rows', async () => {
    const r = await run()
    expect(r.code).toBe(0)
    const rows = await history()
    expect(rows.map((x) => x.hash)).toEqual(migrations.map((m) => m.hash))
    expect(rows.map((x) => Number(x.created_at))).toEqual(migrations.map((m) => m.folderMillis))
  })

  it('a second run prints "0 pending" and applies nothing', async () => {
    const before = await history()
    const r = await run()
    expect(r.code).toBe(0)
    expect(r.out).toContain('0 pending')
    expect(await history()).toEqual(before)
  })

  it('two runs started at once both succeed with no duplicate history hashes', async () => {
    const fresh = `${dbName}_conc`
    await admin.unsafe(`create database ${fresh}`)
    const u = new URL(baseUrl!)
    u.pathname = `/${fresh}`
    const freshUrl = u.toString()
    try {
      const start = () => {
        const out: string[] = []
        const err: string[] = []
        return runMigrateCli({
          env: { DRIZZLE_ENV: 'ci', DATABASE_URL: freshUrl },
          readFile: () => undefined,
          readCert: () => '',
          connect: createPostgresRunnerFactory,
          migrations,
          out: (m) => out.push(m),
          err: (m) => err.push(m),
        }).then((code) => ({ code, err: err.join('\n') }))
      }
      const [a, b] = await Promise.all([start(), start()])
      expect([a.code, b.code]).toEqual([0, 0])
      const sql = postgres(freshUrl, { prepare: false, ssl: false })
      try {
        const rows = await sql<{ hash: string }[]>`select hash from drizzle.__drizzle_migrations`
        expect(rows).toHaveLength(migrations.length)
        expect(new Set(rows.map((x) => x.hash)).size).toBe(migrations.length)
      } finally {
        await sql.end()
      }
    } finally {
      await admin.unsafe(`drop database if exists ${fresh} with (force)`)
    }
  })
})
