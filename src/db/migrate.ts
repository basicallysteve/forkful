/**
 * Locked migration runner (ADR-0033). Applies drizzle journal entries in ONE transaction guarded by
 * `pg_advisory_xact_lock`, recording each in `drizzle.__drizzle_migrations` exactly as drizzle-orm's
 * own `migrate()` does (same table, same sha256 hash, same `created_at` = journal `when`).
 *
 * Unlike drizzle-kit it prints the real error and exits non-zero, verifies the server certificate
 * (`ssl: { ca }`) and re-reads the newest history row only after taking the lock.
 */
import postgres from 'postgres'
import { resolveDrizzleEnv } from './resolveDrizzleEnv'

export interface MigrationMeta {
  sql: string[]
  folderMillis: number
  hash: string
  bps: boolean
}

export interface MigrateTx {
  lock(): Promise<void>
  ensureHistory(): Promise<void>
  newestCreatedAt(): Promise<number | undefined>
  exec(statement: string): Promise<void>
  record(hash: string, createdAt: number): Promise<void>
}

export interface MigrateRunner {
  transaction<T>(fn: (tx: MigrateTx) => Promise<T>): Promise<T>
  close(): Promise<void>
}

export type SslOption = false | { ca: string; rejectUnauthorized: true }

export interface MigrateCliDeps {
  env: Record<string, string | undefined>
  readFile: (name: string) => string | undefined
  readCert: () => string
  connect: (url: string, ssl: SslOption) => MigrateRunner
  migrations: MigrationMeta[]
  out: (message: string) => void
  err: (message: string) => void
}

const SCHEMA = 'drizzle'
const TABLE = '__drizzle_migrations'
const LOCK_KEY = 'forkful:migrate'

/**
 * Local Postgres (localhost, loopback) needs no TLS. A single-label host (a CI service such as `postgres`)
 * is treated as local only when `allowSingleLabel` is set, which the CLI does for DRIZZLE_ENV=ci alone.
 */
function isLocalHost(url: string, allowSingleLabel: boolean): boolean {
  try {
    const host = new URL(url).hostname
    if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') return true
    return allowSingleLabel && !host.includes('.')
  } catch {
    return false
  }
}

export function sslFor(url: string, ca: string, allowSingleLabel = false): SslOption {
  return isLocalHost(url, allowSingleLabel) ? false : { ca, rejectUnauthorized: true }
}

export function createPostgresRunner(url: string, ssl: SslOption): MigrateRunner {
  const sql = postgres(url, { prepare: false, ssl, max: 1, onnotice: () => {} })
  return {
    transaction: (fn) =>
      sql.begin((tx) =>
        fn({
          lock: async () => {
            await tx`select pg_advisory_xact_lock(hashtext(${LOCK_KEY}))`
          },
          ensureHistory: async () => {
            await tx.unsafe(`CREATE SCHEMA IF NOT EXISTS "${SCHEMA}"`)
            await tx.unsafe(
              `CREATE TABLE IF NOT EXISTS "${SCHEMA}"."${TABLE}" (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint)`,
            )
          },
          newestCreatedAt: async () => {
            const rows = await tx.unsafe(`select created_at from "${SCHEMA}"."${TABLE}" order by created_at desc limit 1`)
            return rows.length ? Number(rows[0].created_at) : undefined
          },
          exec: async (statement) => {
            await tx.unsafe(statement)
          },
          record: async (hash, createdAt) => {
            await tx.unsafe(`insert into "${SCHEMA}"."${TABLE}" ("hash", "created_at") values($1, $2)`, [hash, createdAt])
          },
        }),
      ) as Promise<never>,
    close: () => sql.end({ timeout: 5 }),
  }
}

/** Applies pending journal entries under the advisory lock. Returns how many were applied. */
export async function applyMigrations(runner: MigrateRunner, migrations: MigrationMeta[], out: (m: string) => void): Promise<number> {
  return runner.transaction(async (tx) => {
    await tx.lock()
    await tx.ensureHistory()
    // Same rule as drizzle's migrate(): compare against the newest row, read after the lock is held.
    const newest = await tx.newestCreatedAt()
    const pending = migrations.filter((m) => newest === undefined || newest < m.folderMillis)
    out(`Migrations: ${pending.length} pending`)
    for (const migration of pending) {
      for (const statement of migration.sql) await tx.exec(statement)
      await tx.record(migration.hash, migration.folderMillis)
    }
    return pending.length
  })
}

export function redactor(url: string | undefined) {
  const secrets = new Set<string>()
  if (url) {
    secrets.add(url)
    try {
      const u = new URL(url)
      if (u.password) {
        secrets.add(u.password)
        secrets.add(decodeURIComponent(u.password))
      }
    } catch {
      // not a parseable URL; the whole string is still redacted
    }
  }
  return (text: string) => [...secrets].reduce((t, s) => t.split(s).join('[redacted]'), text)
}

/** The CLI behind `db:migrate` / `db:migrate:prod`. Returns the process exit code. */
export async function runMigrateCli(deps: MigrateCliDeps): Promise<number> {
  const { env } = deps
  let url: string | undefined
  let runner: MigrateRunner | undefined
  const redact = (text: string) => redactor(url)(text)
  try {
    if (env.VERCEL && env.VERCEL_ENV !== 'production') {
      deps.err(`Refusing to migrate: running on Vercel with VERCEL_ENV=${env.VERCEL_ENV ?? '(unset)'}. Only production builds migrate (ADR-0031).`)
      return 1
    }
    const ci = env.DRIZZLE_ENV === 'ci'
    url = resolveDrizzleEnv({ env, readFile: deps.readFile }).url
    runner = deps.connect(url, sslFor(url, deps.readCert(), ci))
    await applyMigrations(runner, deps.migrations, deps.out)
    return 0
  } catch (error) {
    deps.err(redact(`Migration failed: ${error instanceof Error ? error.message : String(error)}`))
    return 1
  } finally {
    await runner?.close().catch(() => {})
  }
}
