/**
 * Read-only `db:migrations:status` (ADR-0033, #468). Lists journal entries newer than the newest
 * `drizzle.__drizzle_migrations` row, with a ready-to-run baseline INSERT for each and a hint on whether the
 * entry's tables/columns/types already exist, so Steve can tell which INSERTs are safe. Writes nothing: the
 * whole run is one `SET TRANSACTION READ ONLY` transaction. Reuses the connection rules of `migrate.ts`.
 */
import postgres from 'postgres'
import { redactor, sslFor, type MigrationMeta, type SslOption } from './migrate'
import { resolveDrizzleEnv } from './resolveDrizzleEnv'

/** Existence checks cover the `public` schema only (every Forkful table, type and index lives there). */
export interface Catalog {
  tables: Set<string>
  /** `table.column` */
  columns: Set<string>
  types: Set<string>
  indexes: Set<string>
  constraints: Set<string>
  /** `table.column` for columns that are NOT NULL */
  notNull: Set<string>
}

export interface StatusTx {
  newestCreatedAt(): Promise<number | undefined>
  catalog(): Promise<Catalog>
  /** Raw query inside the read-only transaction; exists so tests can prove a write is rejected. */
  query(text: string): Promise<unknown[]>
}

export interface StatusRunner {
  readOnly<T>(fn: (tx: StatusTx) => Promise<T>): Promise<T>
  close(): Promise<void>
}

export interface StatusCliDeps {
  env: Record<string, string | undefined>
  readFile: (name: string) => string | undefined
  readCert: () => string
  connect: (url: string, ssl: SslOption) => StatusRunner
  migrations: MigrationMeta[]
  /** Journal tags, same order as `migrations`. */
  tags: string[]
  out: (message: string) => void
  err: (message: string) => void
}

export interface Target {
  kind: 'table' | 'column' | 'type' | 'index' | 'constraint' | 'notnull' | 'nullable'
  name: string
}

const IDENT = '"?(\\w+)"?'
const QUALIFIED = `(?:"?\\w+"?\\.)?${IDENT}`

export function parseTargets(sql: string[]): Target[] {
  const targets: Target[] = []
  for (const statement of sql) {
    const create = statement.match(new RegExp(`CREATE TABLE\\s+(?:IF NOT EXISTS\\s+)?${QUALIFIED}`, 'i'))
    if (create) targets.push({ kind: 'table', name: create[1] })
    const type = statement.match(new RegExp(`CREATE TYPE\\s+${QUALIFIED}`, 'i'))
    if (type) targets.push({ kind: 'type', name: type[1] })
    const alter = statement.match(new RegExp(`ALTER TABLE\\s+(?:ONLY\\s+)?${QUALIFIED}`, 'i'))
    const index = statement.match(new RegExp(`CREATE (?:UNIQUE )?INDEX\\s+(?:IF NOT EXISTS\\s+)?${IDENT}`, 'i'))
    if (index) targets.push({ kind: 'index', name: index[1] })
    if (alter) {
      const rename = statement.match(new RegExp(`RENAME COLUMN\\s+${IDENT}\\s+TO\\s+${IDENT}`, 'i'))
      if (rename) targets.push({ kind: 'column', name: `${alter[1]}.${rename[2]}` })
      const constraint = statement.match(new RegExp(`ADD CONSTRAINT\\s+${IDENT}`, 'i'))
      if (constraint) targets.push({ kind: 'constraint', name: constraint[1] })
      const nullability = statement.match(new RegExp(`ALTER COLUMN\\s+${IDENT}\\s+(DROP|SET) NOT NULL`, 'i'))
      if (nullability) {
        targets.push({ kind: nullability[2].toUpperCase() === 'SET' ? 'notnull' : 'nullable', name: `${alter[1]}.${nullability[1]}` })
      }
      for (const col of statement.matchAll(new RegExp(`ADD COLUMN\\s+(?:IF NOT EXISTS\\s+)?${IDENT}`, 'gi'))) {
        targets.push({ kind: 'column', name: `${alter[1]}.${col[1]}` })
      }
    }
  }
  return targets
}

/** Objects a statement removes. A target that a LATER journal entry drops is superseded, not missing. */
export function parseDrops(sql: string[]): Target[] {
  const drops: Target[] = []
  for (const statement of sql) {
    const table = statement.match(new RegExp(`DROP TABLE\\s+(?:IF EXISTS\\s+)?${QUALIFIED}`, 'i'))
    if (table) drops.push({ kind: 'table', name: table[1] })
    const index = statement.match(new RegExp(`DROP INDEX\\s+(?:IF EXISTS\\s+)?${QUALIFIED}`, 'i'))
    if (index) drops.push({ kind: 'index', name: index[1] })
    const alter = statement.match(new RegExp(`ALTER TABLE\\s+(?:ONLY\\s+)?${QUALIFIED}`, 'i'))
    if (alter) {
      for (const c of statement.matchAll(new RegExp(`DROP CONSTRAINT\\s+(?:IF EXISTS\\s+)?${IDENT}`, 'gi'))) {
        drops.push({ kind: 'constraint', name: c[1] })
      }
      for (const c of statement.matchAll(new RegExp(`DROP COLUMN\\s+(?:IF EXISTS\\s+)?${IDENT}`, 'gi'))) {
        drops.push({ kind: 'column', name: `${alter[1]}.${c[1]}` })
      }
    }
  }
  return drops
}

function has(c: Catalog, t: Target): boolean {
  switch (t.kind) {
    case 'table':
      return c.tables.has(t.name)
    case 'column':
      return c.columns.has(t.name)
    case 'type':
      return c.types.has(t.name)
    case 'index':
      return c.indexes.has(t.name)
    case 'constraint':
      return c.constraints.has(t.name)
    case 'notnull':
      return c.notNull.has(t.name)
    case 'nullable':
      return c.columns.has(t.name) && !c.notNull.has(t.name)
  }
}

const UNCHECKED: Array<[RegExp, string]> = [
  [/^\s*UPDATE\b/i, 'UPDATE'],
  [/^\s*INSERT\b/i, 'INSERT'],
  [/^\s*DELETE\b/i, 'DELETE'],
  [/\bDROP COLUMN\b/i, 'DROP COLUMN'],
  [/\bDROP CONSTRAINT\b/i, 'DROP CONSTRAINT'],
  [/^\s*DROP (TYPE|TABLE|INDEX)\b/i, 'DROP'],
  [/\bSET DATA TYPE\b/i, 'SET DATA TYPE'],
  [/\b(SET|DROP) DEFAULT\b/i, 'SET DEFAULT'],
  [/\bALTER TYPE\b/i, 'ALTER TYPE'],
]

/** Kinds of statements the hint does not verify (data changes, drops, type and default changes, anything unrecognised). */
export function uncheckedKinds(sql: string[]): string[] {
  const kinds = new Set<string>()
  for (const statement of sql) {
    const matched = UNCHECKED.filter(([re]) => re.test(statement)).map(([, kind]) => kind)
    matched.forEach((k) => kinds.add(k))
    if (matched.length === 0 && parseTargets([statement]).length === 0) kinds.add('other')
  }
  return [...kinds]
}

export function hintFor(sql: string[], catalog: Catalog, laterSql: string[] = []): string {
  const base = baseHint(sql, catalog, laterSql)
  const unchecked = uncheckedKinds(sql)
  return unchecked.length ? `${base}; unchecked statements: ${unchecked.join(', ')} — verify by hand before inserting` : base
}

function baseHint(sql: string[], catalog: Catalog, laterSql: string[]): string {
  const dropped = new Set(parseDrops(laterSql).map((d) => `${d.kind}:${d.name}`))
  const targets = parseTargets(sql).filter((t) => !dropped.has(`${t.kind}:${t.name}`))
  if (targets.length === 0) return 'nothing checkable (no table, column, type, index, constraint or nullability change) (inspect the SQL by hand)'
  const present = targets.filter((t) => has(catalog, t)).map((t) => t.name)
  const missing = targets.filter((t) => !has(catalog, t)).map((t) => t.name)
  if (missing.length === 0) return `already applied (tables/columns exist: ${present.join(', ')})`
  if (present.length === 0) return `not applied (missing: ${missing.join(', ')})`
  return `partially present (tables/columns exist: ${present.join(', ')}; missing: ${missing.join(', ')})`
}

export function createStatusRunner(url: string, ssl: SslOption): StatusRunner {
  const sql = postgres(url, { prepare: false, ssl, max: 1, onnotice: () => {} })
  return {
    readOnly: (fn) =>
      sql.begin(async (tx) => {
        await tx`SET TRANSACTION READ ONLY`
        return fn({
          newestCreatedAt: async () => {
            const [{ exists }] = await tx`select to_regclass('drizzle.__drizzle_migrations') is not null as exists`
            if (!exists) return undefined
            const rows = await tx`select created_at from drizzle.__drizzle_migrations order by created_at desc limit 1`
            return rows.length ? Number(rows[0].created_at) : undefined
          },
          catalog: async () => {
            const tables = await tx`select table_name from information_schema.tables where table_schema = 'public'`
            const columns = await tx`select table_name, column_name from information_schema.columns where table_schema = 'public'`
            const types = await tx`select t.typname from pg_type t join pg_namespace n on n.oid = t.typnamespace where n.nspname = 'public'`
            const indexes = await tx`select indexname from pg_indexes where schemaname = 'public'`
            const constraints = await tx`select c.conname from pg_constraint c join pg_namespace n on n.oid = c.connamespace where n.nspname = 'public'`
            const nulls = await tx`select table_name, column_name from information_schema.columns where table_schema = 'public' and is_nullable = 'NO'`
            return {
              indexes: new Set(indexes.map((r) => String(r.indexname))),
              constraints: new Set(constraints.map((r) => String(r.conname))),
              notNull: new Set(nulls.map((r) => `${r.table_name}.${r.column_name}`)),
              tables: new Set(tables.map((r) => String(r.table_name))),
              columns: new Set(columns.map((r) => `${r.table_name}.${r.column_name}`)),
              types: new Set(types.map((r) => String(r.typname))),
            }
          },
          query: async (text) => [...(await tx.unsafe(text))],
        })
      }) as Promise<never>,
    close: () => sql.end({ timeout: 5 }),
  }
}

/** The CLI behind `db:migrations:status` / `db:migrations:status:prod`. Returns the process exit code. */
export async function runStatusCli(deps: StatusCliDeps): Promise<number> {
  const { env } = deps
  let url: string | undefined
  let runner: StatusRunner | undefined
  const redact = (text: string) => redactor(url)(text)
  try {
    if (env.VERCEL) {
      deps.err('Refusing to run: migrations status is a manual command and never runs on Vercel (ADR-0033).')
      return 1
    }
    const resolved = resolveDrizzleEnv({ env, readFile: deps.readFile })
    url = resolved.url
    runner = deps.connect(url, sslFor(url, deps.readCert(), env.DRIZZLE_ENV === 'ci'))
    const { newest, catalog } = await runner.readOnly(async (tx) => ({
      newest: await tx.newestCreatedAt(),
      catalog: await tx.catalog(),
    }))
    const pending = deps.migrations
      .map((m, i) => ({ m, i, tag: deps.tags[i] ?? `(entry ${i})` }))
      .filter(({ m }) => newest === undefined || newest < m.folderMillis)
    deps.out(`Target: ${resolved.source}. Newest history row created_at: ${newest ?? '(none)'}`)
    deps.out(`Migrations: ${pending.length} pending`)
    if (pending.length > 0) {
      deps.out('Baseline history as a contiguous prefix: a row for a newer entry makes the migrator skip every older entry that has not been run.')
    }
    for (const { m, i, tag } of pending) {
      deps.out('')
      deps.out(tag)
      deps.out(`  hash:       ${m.hash}`)
      deps.out(`  created_at: ${m.folderMillis}`)
      deps.out(`  state:      ${hintFor(m.sql, catalog, deps.migrations.slice(i + 1).flatMap((later) => later.sql))}`)
      deps.out(`  INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ('${m.hash}', ${m.folderMillis});`)
    }
    const firstUnapplied = pending.find(({ m, i }) => /^(not applied|partially present)/.test(hintFor(m.sql, catalog, deps.migrations.slice(i + 1).flatMap((l) => l.sql))))
    if (firstUnapplied) {
      deps.out('')
      deps.out(`Stop at the first entry that is not applied: ${firstUnapplied.tag}. Do not insert it or any entry after it.`)
    }
    return 0
  } catch (error) {
    deps.err(redact(`Migrations status failed: ${error instanceof Error ? error.message : String(error)}`))
    return 1
  } finally {
    await runner?.close().catch(() => {})
  }
}
