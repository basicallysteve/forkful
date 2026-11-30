/**
 * Read-only `db:migrations:status` (ADR-0033, #468). Lists journal entries newer than the newest
 * `drizzle.__drizzle_migrations` row, with a ready-to-run baseline INSERT for each and a hint on whether the
 * entry's tables/columns/types already exist, so Steve can tell which INSERTs are safe. Writes nothing: the
 * whole run is one `SET TRANSACTION READ ONLY` transaction. Reuses the connection rules of `migrate.ts`.
 */
import postgres from 'postgres'
import { redactor, sslFor, type MigrationMeta, type SslOption } from './migrate'
import { resolveDrizzleEnv } from './resolveDrizzleEnv'

export interface Catalog {
  tables: Set<string>
  /** `table.column` */
  columns: Set<string>
  types: Set<string>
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
  kind: 'table' | 'column' | 'type'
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
    if (alter) {
      for (const col of statement.matchAll(new RegExp(`ADD COLUMN\\s+(?:IF NOT EXISTS\\s+)?${IDENT}`, 'gi'))) {
        targets.push({ kind: 'column', name: `${alter[1]}.${col[1]}` })
      }
    }
  }
  return targets
}

const has = (c: Catalog, t: Target) => (t.kind === 'table' ? c.tables : t.kind === 'column' ? c.columns : c.types).has(t.name)

export function hintFor(sql: string[], catalog: Catalog): string {
  const targets = parseTargets(sql)
  if (targets.length === 0) return 'no CREATE TABLE / ADD COLUMN / CREATE TYPE to check (inspect the SQL by hand)'
  const present = targets.filter((t) => has(catalog, t)).map((t) => t.name)
  const missing = targets.filter((t) => !has(catalog, t)).map((t) => t.name)
  if (missing.length === 0) return `already applied (tables/columns exist: ${present.join(', ')})`
  if (present.length === 0) return `not applied (missing: ${missing.join(', ')})`
  return `partially present (exist: ${present.join(', ')}; missing: ${missing.join(', ')})`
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
            return {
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
      .map((m, i) => ({ m, tag: deps.tags[i] ?? `(entry ${i})` }))
      .filter(({ m }) => newest === undefined || newest < m.folderMillis)
    deps.out(`Target: ${resolved.source}. Newest history row created_at: ${newest ?? '(none)'}`)
    deps.out(`Migrations: ${pending.length} pending`)
    for (const { m, tag } of pending) {
      deps.out('')
      deps.out(tag)
      deps.out(`  hash:       ${m.hash}`)
      deps.out(`  created_at: ${m.folderMillis}`)
      deps.out(`  state:      ${hintFor(m.sql, catalog)}`)
      deps.out(`  INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ('${m.hash}', ${m.folderMillis});`)
    }
    return 0
  } catch (error) {
    deps.err(redact(`Migrations status failed: ${error instanceof Error ? error.message : String(error)}`))
    return 1
  } finally {
    await runner?.close().catch(() => {})
  }
}
