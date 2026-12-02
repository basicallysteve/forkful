import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import postgres from 'postgres'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { createPostgresRunner, runMigrateCli } from './migrate'
import { baseUrl, isLocal, makeThrowawayDb } from '@/test/throwawayDb'

/**
 * Runs against throwaway databases created on a LOCAL Postgres only (CI service or localhost).
 * It never touches dev or production: any non-local URL skips the suite.
 *
 * Decision A (#276/#467): the journal cannot be replayed on an empty database. No migration ever creates the
 * `food_source` enum, yet 0019 does `ALTER TYPE "public"."food_source" ADD VALUE 'usda'`, because the original
 * schema was built with `db:push`. So each throwaway database is built with `drizzle-kit push` (current schema),
 * then journal entries are recorded as applied, mirroring how dev and production get baselined. The tests cover
 * what the script does from there: pending detection, idempotence, locking and applying the newest entry.
 */

describe.skipIf(!isLocal)('migrate against a throwaway Postgres', () => {
  const prefix = `itest_migrate_${Date.now()}_${Math.floor(Math.random() * 1e6)}`
  const migrations = readMigrationFiles({ migrationsFolder: './drizzle' })
  const created: string[] = []
  let admin: ReturnType<typeof postgres>

  const makeDb = (name: string, recorded: number) => makeThrowawayDb(admin, created, name, recorded)

  const run = async (url: string, migs = migrations) => {
    const out: string[] = []
    const err: string[] = []
    const code = await runMigrateCli({
      env: { DRIZZLE_ENV: 'ci', DATABASE_URL: url },
      readFile: () => undefined,
      readCert: () => '',
      connect: createPostgresRunner,
      migrations: migs,
      out: (m) => out.push(m),
      err: (m) => err.push(m),
    })
    return { code, out: out.join('\n'), err: err.join('\n') }
  }

  const history = async (url: string) => {
    const sql = postgres(url, { prepare: false, ssl: false })
    try {
      return await sql<{ hash: string; created_at: string }[]>`select hash, created_at from drizzle.__drizzle_migrations order by id`
    } finally {
      await sql.end()
    }
  }

  beforeAll(() => {
    admin = postgres(baseUrl!, { prepare: false, ssl: false, max: 1 })
  })

  afterAll(async () => {
    if (!admin) return
    for (const name of created) await admin.unsafe(`drop database if exists ${name} with (force)`)
    await admin.end()
  })

  it('prints "0 pending" and applies nothing when every journal entry is recorded', async () => {
    const url = await makeDb(`${prefix}_a`, migrations.length)
    const before = await history(url)
    const r = await run(url)
    expect(r.code).toBe(0)
    expect(r.out).toContain('0 pending')
    expect(await history(url)).toEqual(before)
    expect(before.map((x) => x.hash)).toEqual(migrations.map((m) => m.hash))
  })

  it('is idempotent across repeated runs', async () => {
    const url = await makeDb(`${prefix}_b`, migrations.length)
    for (let i = 0; i < 2; i++) {
      const r = await run(url)
      expect(r.code).toBe(0)
      expect(r.out).toContain('0 pending')
    }
    expect(await history(url)).toHaveLength(migrations.length)
  })

  // A synthetic entry newer than the whole journal stands in for "the next migration", so these tests keep
  // working as the journal grows (the real latest entry is already satisfied by the pushed schema).
  const probe = {
    sql: ['create table itest_migrate_probe (id integer primary key)', 'insert into itest_migrate_probe values (1)'],
    folderMillis: migrations[migrations.length - 1].folderMillis + 1,
    hash: 'itest-probe-hash',
    bps: true,
  }
  const withProbe = [...migrations, probe]

  it('applies exactly one newer entry, adding one history row', async () => {
    const url = await makeDb(`${prefix}_c`, migrations.length)
    const r = await run(url, withProbe)
    expect(r.err).toBe('')
    expect(r.code).toBe(0)
    expect(r.out).toContain('1 pending')
    const rows = await history(url)
    expect(rows).toHaveLength(migrations.length + 1)
    expect(rows[rows.length - 1].hash).toBe(probe.hash)
    expect(Number(rows[rows.length - 1].created_at)).toBe(probe.folderMillis)
  })

  it('two runs started at once both succeed with no duplicate history hashes', async () => {
    const url = await makeDb(`${prefix}_d`, migrations.length)
    const [a, b] = await Promise.all([run(url, withProbe), run(url, withProbe)])
    expect([a.code, b.code]).toEqual([0, 0])
    const rows = await history(url)
    expect(rows).toHaveLength(migrations.length + 1)
    expect(new Set(rows.map((x) => x.hash)).size).toBe(migrations.length + 1)
    // The loser waited on the lock, re-read the newest row and found nothing pending.
    expect([a.out, b.out].filter((o) => o.includes('0 pending'))).toHaveLength(1)
  })
})
