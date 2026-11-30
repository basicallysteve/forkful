import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { parseTargets, runStatusCli, type Catalog, type StatusCliDeps, type StatusRunner } from './migrationsStatus'

const DEV = 'postgres://dev_user:devpass@aws-1.pooler.supabase.com:6543/postgres'
const migrations = readMigrationFiles({ migrationsFolder: './drizzle' })
const tags: string[] = JSON.parse(readFileSync('./drizzle/meta/_journal.json', 'utf8')).entries.map((e: { tag: string }) => e.tag)
const idx = (prefix: string) => tags.findIndex((t) => t.startsWith(prefix))

/** Every table/column/type the journal creates, i.e. a database where all entries are already applied. */
function fullCatalog(): Catalog {
  const c: Catalog = { tables: new Set(), columns: new Set(), types: new Set() }
  for (const m of migrations) {
    for (const t of parseTargets(m.sql)) {
      if (t.kind === 'table') c.tables.add(t.name)
      else if (t.kind === 'column') c.columns.add(t.name)
      else c.types.add(t.name)
    }
  }
  return c
}

function fakeRunner(newest: number | undefined, catalog: Catalog = fullCatalog()) {
  const runner: StatusRunner = {
    readOnly: (fn) =>
      fn({
        newestCreatedAt: async () => newest,
        catalog: async () => catalog,
        query: async () => [],
      }),
    close: async () => {},
  }
  return runner
}

function setup(newest: number | undefined, catalog?: Catalog, over: Partial<StatusCliDeps> = {}) {
  const out: string[] = []
  const err: string[] = []
  const runner = fakeRunner(newest, catalog)
  const connect = vi.fn<StatusCliDeps['connect']>(() => runner)
  const d: StatusCliDeps = {
    env: { DRIZZLE_ENV: 'ci', DATABASE_URL: 'postgres://u:p@localhost:5432/db' },
    readFile: () => undefined,
    readCert: () => 'CERT',
    connect,
    migrations,
    tags,
    out: (m) => out.push(m),
    err: (m) => err.push(m),
    ...over,
  }
  return { d, out, err, connect, text: () => out.join('\n') }
}

describe('parseTargets', () => {
  it('finds CREATE TABLE, ADD COLUMN and CREATE TYPE targets', () => {
    const targets = parseTargets([
      'CREATE TABLE "invites" (\n\t"id" serial PRIMARY KEY NOT NULL\n)',
      'ALTER TABLE "users" ADD COLUMN "waitlist_notice_sent_at" timestamp',
      `CREATE TYPE "public"."food_source" AS ENUM('a')`,
      'CREATE INDEX "x" ON "invites" USING btree ("id")',
    ])
    expect(targets).toEqual([
      { kind: 'table', name: 'invites' },
      { kind: 'column', name: 'users.waitlist_notice_sent_at' },
      { kind: 'type', name: 'food_source' },
    ])
  })
})

describe('runStatusCli', () => {
  it('with newest row = 0035, lists 0036, 0037 and 0038 with hash, created_at and a ready INSERT', async () => {
    const { d, text } = setup(migrations[idx('0035')].folderMillis)
    expect(await runStatusCli(d)).toBe(0)
    expect(text()).toContain('3 pending')
    for (const prefix of ['0036', '0037', '0038']) {
      const m = migrations[idx(prefix)]
      expect(text()).toContain(tags[idx(prefix)])
      expect(text()).toContain(m.hash)
      expect(text()).toContain(
        `INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ('${m.hash}', ${m.folderMillis});`,
      )
    }
    expect(text()).not.toContain(tags[idx('0035')])
  })

  it('an empty history lists every journal entry', async () => {
    const { d, text } = setup(undefined)
    expect(await runStatusCli(d)).toBe(0)
    expect(text()).toContain(`${migrations.length} pending`)
    for (const tag of tags) expect(text()).toContain(tag)
  })

  it('prints "0 pending" and exits 0 when up to date', async () => {
    const { d, text } = setup(migrations[migrations.length - 1].folderMillis)
    expect(await runStatusCli(d)).toBe(0)
    expect(text()).toContain('0 pending')
    expect(text()).not.toContain('INSERT INTO')
  })

  describe('hints', () => {
    const newest = () => migrations[idx('0035')].folderMillis

    it('says "already applied" with the tables and columns found when they all exist', async () => {
      const { d, text } = setup(newest())
      await runStatusCli(d)
      expect(text()).toMatch(/already applied \(tables\/columns exist: [^)]*invites/)
      expect(text()).toContain('users.waitlist_notice_sent_at')
    })

    it('says "not applied" when none of the targets exist', async () => {
      const { d, text } = setup(newest(), { tables: new Set(), columns: new Set(), types: new Set() })
      await runStatusCli(d)
      expect(text()).toContain('not applied')
      expect(text()).not.toContain('already applied')
    })

    it('says "partially present" when only some targets exist', async () => {
      const c = fullCatalog()
      c.tables.delete('waitlist_entries') // 0036 creates invites and waitlist_entries
      const { d, text } = setup(newest(), c)
      await runStatusCli(d)
      expect(text()).toContain('partially present')
    })
  })

  it('refuses whenever VERCEL is set, before connecting', async () => {
    for (const vercelEnv of ['production', 'preview', undefined]) {
      const { d, err, connect } = setup(undefined, undefined, { env: { VERCEL: '1', VERCEL_ENV: vercelEnv, DATABASE_URL: DEV } })
      expect(await runStatusCli(d)).toBe(1)
      expect(err.join('\n')).toMatch(/vercel/i)
      expect(connect).not.toHaveBeenCalled()
    }
  })

  it('never prints the connection string or password, even in errors', async () => {
    const out: string[] = []
    const err: string[] = []
    const d: StatusCliDeps = {
      ...setup(undefined).d,
      env: { DATABASE_URL: DEV, DRIZZLE_ENV: 'ci' },
      connect: () => {
        throw new Error(`connect failed for ${DEV}`)
      },
      out: (m) => out.push(m),
      err: (m) => err.push(m),
    }
    expect(await runStatusCli(d)).toBe(1)
    const all = [...out, ...err].join('\n')
    expect(all).not.toContain('devpass')
    expect(all).not.toContain(DEV)
  })
})
