import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import postgres from 'postgres'
import { readFileSync } from 'node:fs'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { createStatusRunner, runStatusCli } from './migrationsStatus'
import { baseUrl, isLocal, makeThrowawayDb } from '@/test/throwawayDb'

/** Local throwaway databases only (see src/test/throwawayDb.ts); any non-local URL skips the suite. */
describe.skipIf(!isLocal)('migrations status against a throwaway Postgres', () => {
  const prefix = `itest_status_${Date.now()}_${Math.floor(Math.random() * 1e6)}`
  const migrations = readMigrationFiles({ migrationsFolder: './drizzle' })
  const tags: string[] = JSON.parse(readFileSync('./drizzle/meta/_journal.json', 'utf8')).entries.map((e: { tag: string }) => e.tag)
  const created: string[] = []
  let admin: ReturnType<typeof postgres>

  // Synthetic unrecorded tail, so this test does not depend on what the newest real migrations contain (#574):
  // one entry whose change is already in the pushed schema, one whose change is not.
  const fake = (sql: string, i: number, tag: string) => ({
    sql: [sql],
    bps: true,
    folderMillis: Math.max(...migrations.map((m) => m.folderMillis)) + i * 1000,
    hash: `fixture-${i}`,
    tag,
  })
  const tail = [
    fake('ALTER TABLE "users" ADD COLUMN "id" serial;', 1, '9998_fixture_applied'),
    fake('ALTER TABLE "users" ADD COLUMN "itest_missing_col" text;', 2, '9999_fixture_missing'),
  ]

  const run = async (url: string, withTail = false) => {
    const out: string[] = []
    const err: string[] = []
    const code = await runStatusCli({
      env: { DRIZZLE_ENV: 'ci', DATABASE_URL: url },
      readFile: () => undefined,
      readCert: () => '',
      connect: createStatusRunner,
      migrations: withTail ? [...migrations, ...tail] : migrations,
      tags: withTail ? [...tags, ...tail.map((t) => t.tag)] : tags,
      out: (m) => out.push(m),
      err: (m) => err.push(m),
    })
    return { code, out: out.join('\n'), err: err.join('\n') }
  }

  const counts = async (url: string) => {
    const sql = postgres(url, { prepare: false, ssl: false })
    try {
      const [h] = await sql`select count(*)::int as n from drizzle.__drizzle_migrations`
      const [u] = await sql`select count(*)::int as n from users`
      const [f] = await sql`select count(*)::int as n from foods`
      return { history: h.n, users: u.n, foods: f.n }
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

  it('lists the unrecorded tail with "already applied" hints (schema was pushed) and writes nothing', async () => {
    const url = await makeThrowawayDb(admin, created, `${prefix}_a`, migrations.length)
    const before = await counts(url)
    const r = await run(url, true)
    expect(r.err).toBe('')
    expect(r.code).toBe(0)
    expect(r.out).toContain('2 pending')
    const [applied, missing] = r.out.split('9999_fixture_missing')
    expect(applied).toContain('9998_fixture_applied')
    expect(applied).toContain('already applied')
    expect(missing).toContain('not applied (missing: ')
    expect(await counts(url)).toEqual(before)
  })

  it('prints "0 pending" for a fully recorded database', async () => {
    const url = await makeThrowawayDb(admin, created, `${prefix}_b`, migrations.length)
    const r = await run(url)
    expect(r.code).toBe(0)
    expect(r.out).toContain('0 pending')
  })

  it('treats a database with no history table as every entry pending', async () => {
    const url = await makeThrowawayDb(admin, created, `${prefix}_c`, 0)
    const sql = postgres(url, { prepare: false, ssl: false })
    try {
      await sql.unsafe('drop schema drizzle cascade')
    } finally {
      await sql.end()
    }
    const r = await run(url)
    expect(r.code).toBe(0)
    expect(r.out).toContain(`${migrations.length} pending`)
  })

  it('the READ ONLY transaction rejects a write, and nothing is written', async () => {
    const url = await makeThrowawayDb(admin, created, `${prefix}_d`, migrations.length)
    const before = await counts(url)
    const runner = createStatusRunner(url, false)
    try {
      await expect(
        runner.readOnly((tx) => tx.query(`insert into drizzle.__drizzle_migrations (hash, created_at) values ('x', 1)`)),
      ).rejects.toThrow(/read-only transaction/i)
      await expect(runner.readOnly((tx) => tx.query('create table itest_status_probe (id int)'))).rejects.toThrow(/read-only transaction/i)
    } finally {
      await runner.close()
    }
    expect(await counts(url)).toEqual(before)
  })
})
