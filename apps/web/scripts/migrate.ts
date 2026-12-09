#!/usr/bin/env bun
/**
 * Locked migrate script (ADR-0033). `bun db:migrate` targets .env.local (dev);
 * `bun db:migrate:prod` sets DRIZZLE_ENV=production and targets .env.production.
 * The logic lives in src/db/migrate.ts so it can be tested.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { createPostgresRunner, runMigrateCli } from '../src/db/migrate'

const root = process.cwd()
const code = await runMigrateCli({
  env: process.env,
  readFile: (name) => (existsSync(join(root, name)) ? readFileSync(join(root, name), 'utf8') : undefined),
  readCert: () => readFileSync(join(root, 'certs/supabase-root-2021.crt'), 'utf8'),
  connect: createPostgresRunner,
  migrations: readMigrationFiles({ migrationsFolder: join(root, 'drizzle') }),
  out: (m) => console.log(m),
  err: (m) => console.error(m),
})
process.exit(code)
