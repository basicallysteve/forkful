#!/usr/bin/env bun
/**
 * CI only (DRIZZLE_ENV=ci, the workflow's service Postgres). Usage: bun scripts/ci-prepare-db.ts <base-checkout-dir>
 * Records the base checkout's journal as applied, then applies this checkout's new migrations.
 * The logic lives in src/db/ciPrepare.ts so it can be tested.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { createPostgresRunner, sslFor } from '../src/db/migrate'
import { prepareCiDb } from '../src/db/ciPrepare'
import { resolveDrizzleEnv } from '../src/db/resolveDrizzleEnv'

if (process.env.DRIZZLE_ENV !== 'ci') {
  console.error('ci-prepare-db only runs with DRIZZLE_ENV=ci.')
  process.exit(1)
}
const baseDir = process.argv[2]
if (!baseDir) {
  console.error('Usage: bun scripts/ci-prepare-db.ts <base-checkout-dir>')
  process.exit(1)
}

const { url } = resolveDrizzleEnv({ env: process.env, readFile: () => undefined })
// Only the CI service Postgres (localhost, no TLS) is acceptable here.
if (sslFor(url, '', false) !== false) {
  console.error('ci-prepare-db refuses a non-local database URL.')
  process.exit(1)
}
const runner = createPostgresRunner(url, false)
try {
  // The base checkout may predate the move into apps/web (#651), so accept either layout.
  const baseApp = existsSync(join(resolve(baseDir), 'apps/web/drizzle')) ? join(resolve(baseDir), 'apps/web') : resolve(baseDir)
  const base = readMigrationFiles({ migrationsFolder: join(baseApp, 'drizzle') })
  const prFolder = join(process.cwd(), 'drizzle')
  // readMigrationFiles returns entries in journal order; attach tags so errors name the file.
  const tags = (JSON.parse(readFileSync(join(prFolder, 'meta/_journal.json'), 'utf8')) as { entries: { tag: string }[] }).entries
  const pr = readMigrationFiles({ migrationsFolder: prFolder }).map((m, i) => ({ ...m, tag: tags[i]?.tag }))
  await prepareCiDb(runner, base, pr, (m) => console.log(m))
} catch (error) {
  console.error(`CI migration failed: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
} finally {
  await runner.close().catch(() => {})
}
