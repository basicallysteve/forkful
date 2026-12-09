import postgres from 'postgres'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readMigrationFiles } from 'drizzle-orm/migrator'

/**
 * Shared by the migrate and migrations-status integration tests. Throwaway databases live on a LOCAL Postgres
 * only (CI service or localhost); any non-local URL means the suites skip. See migrate.integration.test.ts for
 * why they are built with `drizzle-kit push` (Decision A, #276/#467).
 */
export const baseUrl = process.env.DATABASE_URL ?? process.env.POSTGRES_URL
export const isLocal = baseUrl !== undefined && ['localhost', '127.0.0.1'].includes(new URL(baseUrl).hostname)

export const urlFor = (dbName: string) => {
  const u = new URL(baseUrl!)
  u.pathname = `/${dbName}`
  return u.toString()
}

/**
 * Create a throwaway database, push the current schema into it and baseline `recorded` journal entries.
 * Guards for `drizzle-kit push`: (1) the target must be a local host and an `itest_` database, checked
 * here before anything runs; (2) it uses an explicit config file whose URL is this throwaway database, so
 * drizzle.config.ts and resolveDrizzleEnv are not involved; (3) the child process gets a minimal env (no
 * DATABASE_URL, no DRIZZLE_ENV) and runs in an empty temp directory, so drizzle-kit's own `.env` loading finds nothing.
 */
export async function makeThrowawayDb(admin: ReturnType<typeof postgres>, created: string[], name: string, recorded: number) {
  const url = urlFor(name)
  const parsed = new URL(url)
  if (!['localhost', '127.0.0.1'].includes(parsed.hostname) || !parsed.pathname.startsWith('/itest_')) {
    throw new Error('Refusing to push: not a local throwaway database')
  }
  await admin.unsafe(`create database ${name}`)
  created.push(name)
  // Production gets pg_trgm from migration 0041, but a fresh database has none, and push aborts at the first
  // gin_trgm_ops index, silently skipping later ones (same cause as #562 in CI). Install it before pushing.
  const pre = postgres(url, { prepare: false, ssl: false, max: 1 })
  try {
    await pre.unsafe('CREATE EXTENSION IF NOT EXISTS pg_trgm')
  } finally {
    await pre.end()
  }
  const dir = mkdtempSync(join(tmpdir(), 'migrate-push-'))
  const config = join(dir, 'drizzle.config.mjs')
  writeFileSync(
    config,
    `export default ${JSON.stringify({
      schema: join(process.cwd(), 'src/db/schema.ts'),
      dialect: 'postgresql',
      dbCredentials: { url, ssl: false },
    })}`,
  )
  // Bun workspaces hoist the binary to the repo root (two levels up from apps/web, #651).
  const localBin = join(process.cwd(), 'node_modules/.bin/drizzle-kit')
  const drizzleKit = existsSync(localBin) ? localBin : join(process.cwd(), '../../node_modules/.bin/drizzle-kit')
  const push = spawnSync(drizzleKit, ['push', '--config', config, '--force'], {
    cwd: dir,
    env: { PATH: process.env.PATH, HOME: dir } as unknown as NodeJS.ProcessEnv,
    encoding: 'utf8',
  })
  if (push.status !== 0 || /^\s*error/im.test(push.stdout ?? '')) throw new Error(`drizzle-kit push failed (exit ${push.status})`)

  const migrations = readMigrationFiles({ migrationsFolder: './drizzle' })
  const sql = postgres(url, { prepare: false, ssl: false })
  try {
    await sql.unsafe('CREATE SCHEMA IF NOT EXISTS "drizzle"')
    await sql.unsafe('CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint)')
    for (const m of migrations.slice(0, recorded)) {
      await sql.unsafe('insert into "drizzle"."__drizzle_migrations" ("hash", "created_at") values($1, $2)', [m.hash, m.folderMillis])
    }
  } finally {
    await sql.end()
  }
  return url
}
