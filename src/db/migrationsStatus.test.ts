import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { parseTargets, runStatusCli, type Catalog, type StatusCliDeps, type StatusRunner } from './migrationsStatus'

const DEV = 'postgres://dev_user:devpass@aws-1.pooler.supabase.com:6543/postgres'
const migrations = readMigrationFiles({ migrationsFolder: './drizzle' })
const tags: string[] = JSON.parse(readFileSync('./drizzle/meta/_journal.json', 'utf8')).entries.map((e: { tag: string }) => e.tag)
const idx = (prefix: string) => tags.findIndex((t) => t.startsWith(prefix))

const emptyCatalog = (): Catalog => ({
  tables: new Set(),
  columns: new Set(),
  types: new Set(),
  indexes: new Set(),
  constraints: new Set(),
  notNull: new Set(),
})

/** Every table/column/type the journal creates, i.e. a database where all entries are already applied. */
function fullCatalog(): Catalog {
  const c = emptyCatalog()
  for (const m of migrations) {
    for (const t of parseTargets(m.sql)) {
      if (t.kind === 'table') c.tables.add(t.name)
      else if (t.kind === 'column') c.columns.add(t.name)
      else if (t.kind === 'type') c.types.add(t.name)
      else if (t.kind === 'index') c.indexes.add(t.name)
      else if (t.kind === 'constraint') c.constraints.add(t.name)
      else if (t.kind === 'notnull') c.notNull.add(t.name)
      else c.columns.add(t.name) // nullable: the column exists and is not in notNull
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
      { kind: 'index', name: 'x' },
    ])
  })

  it('finds renamed columns, constraints and nullability changes', () => {
    expect(
      parseTargets([
        'ALTER TABLE "login_attempts" RENAME COLUMN "timestamp" TO "date_added";',
        'ALTER TABLE "users" ADD CONSTRAINT "users_username_unique" UNIQUE("username");',
        'ALTER TABLE "login_attempts" ALTER COLUMN "user_id" DROP NOT NULL;',
        'ALTER TABLE "account_feedback" ALTER COLUMN "user_id" SET NOT NULL;',
        'CREATE UNIQUE INDEX "u_idx" ON "invites" USING btree (lower("email"));',
      ]),
    ).toEqual([
      { kind: 'column', name: 'login_attempts.date_added' },
      { kind: 'constraint', name: 'users_username_unique' },
      { kind: 'nullable', name: 'login_attempts.user_id' },
      { kind: 'notnull', name: 'account_feedback.user_id' },
      { kind: 'index', name: 'u_idx' },
    ])
  })
})

describe('runStatusCli', () => {
  it('with newest row = 0035, lists 0036 to 0040 with hash, created_at and a ready INSERT', async () => {
    const { d, text } = setup(migrations[idx('0035')].folderMillis)
    expect(await runStatusCli(d)).toBe(0)
    expect(text()).toContain(`${migrations.length - 1 - idx('0035')} pending`)
    for (const prefix of ['0036', '0037', '0038', '0039', '0040']) {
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
      const { d, text } = setup(newest(), emptyCatalog())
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

  it('every journal entry has at least one checkable target, so a baseline can be judged from the hints', async () => {
    const { d, text } = setup(undefined)
    await runStatusCli(d)
    expect(text()).not.toContain('no CREATE TABLE')
    expect(text()).not.toContain('not applied')
    expect(text()).not.toContain('partially present')
  })

  it('reports a missing index or an unexpected nullable column as not applied', async () => {
    const c = fullCatalog()
    c.indexes.delete('review_likes_review_id_idx')
    c.notNull.delete('account_feedback.user_id')
    const { d, text } = setup(undefined, c)
    await runStatusCli(d)
    expect(text()).toContain('review_likes_review_id_idx')
    expect(text()).toContain('account_feedback.user_id')
    expect(text()).toMatch(/partially present[^\n]*review_likes_review_id_idx/)
    expect(text()).toMatch(/not applied[^\n]*account_feedback\.user_id/)
  })

  it('ignores a target that a later journal entry drops (0004 adds recipes_slug_unique, 0020 drops it)', async () => {
    const c = fullCatalog()
    c.constraints.delete('recipes_slug_unique')
    const { d, text } = setup(undefined, c)
    await runStatusCli(d)
    expect(text()).not.toContain('partially present')
    expect(text()).not.toContain('not applied')
  })

  describe('statements the hint cannot check', () => {
    const catalogWithT = () => ({ ...emptyCatalog(), tables: new Set(['t']) })
    const custom = (sql: string[]) => ({ sql, folderMillis: 1000, hash: 'custom-hash', bps: true })
    const runCustom = async (sql: string[], catalog = catalogWithT()) => {
      const s = setup(undefined, catalog, { migrations: [custom(sql)], tags: ['9999_custom'] })
      await runStatusCli(s.d)
      return s.text()
    }

    it('warns when an UPDATE sits next to a CREATE TABLE that exists', async () => {
      const text = await runCustom(['CREATE TABLE "t" ("id" serial)', `UPDATE "t" SET "id" = 1 WHERE "id" = 2`])
      expect(text).toContain('unchecked statements: UPDATE')
      expect(text).toContain('verify by hand before inserting')
    })

    it.each([
      ['ALTER TABLE "t" DROP COLUMN "x"', 'DROP COLUMN'],
      ['ALTER TABLE "t" ALTER COLUMN "x" SET DATA TYPE text', 'SET DATA TYPE'],
      [`ALTER TYPE "public"."e" ADD VALUE 'v'`, 'ALTER TYPE'],
      [`ALTER TABLE "t" ALTER COLUMN "x" SET DEFAULT 'a'`, 'SET DEFAULT'],
    ])('names %s as %s', async (statement, kind) => {
      const text = await runCustom(['CREATE TABLE "t" ("id" serial)', statement])
      expect(text).toContain(`unchecked statements: ${kind}`)
    })

    it('stays clean for entries 0036 to 0039', async () => {
      const { d, text } = setup(migrations[idx('0035')].folderMillis)
      await runStatusCli(d)
      // Only 0036 to 0039: later migrations (0041 creates an extension) can carry unchecked statements.
      for (const prefix of ['0036', '0037', '0038', '0039']) {
        const block = text().split('\n\n').find((b) => b.startsWith(tags[idx(prefix)]))
        expect(block, prefix).toBeDefined()
        expect(block, prefix).not.toContain('unchecked statements')
      }
    })

    it('warns for 0001, 0008, 0019 and 0027', async () => {
      const { d, text } = setup(undefined)
      await runStatusCli(d)
      for (const prefix of ['0001', '0008', '0019', '0027']) {
        const block = text().split('\n\n').find((b) => b.startsWith(tags[idx(prefix)]))
        expect(block, prefix).toContain('unchecked statements')
      }
    })
  })

  it('tells the reader to baseline a contiguous prefix when entries are pending', async () => {
    const { d, text } = setup(migrations[idx('0035')].folderMillis)
    await runStatusCli(d)
    expect(text()).toMatch(/contiguous/i)
  })

  it('does not print the contiguous-prefix note when nothing is pending', async () => {
    const { d, text } = setup(migrations[migrations.length - 1].folderMillis)
    await runStatusCli(d)
    expect(text()).not.toMatch(/contiguous/i)
  })

  it('says to stop at the first not-applied entry', async () => {
    const { d, text } = setup(migrations[idx('0035')].folderMillis, emptyCatalog())
    await runStatusCli(d)
    expect(text()).toContain(`Stop at the first entry that is not applied: ${tags[idx('0036')]}`)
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
