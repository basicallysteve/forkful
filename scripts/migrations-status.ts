#!/usr/bin/env bun
/**
 * Read-only migrations status (ADR-0033). `bun db:migrations:status` targets .env.local (dev);
 * `bun db:migrations:status:prod` sets DRIZZLE_ENV=production and targets .env.production (Steve only).
 * The logic lives in src/db/migrationsStatus.ts so it can be tested.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { createStatusRunner, runStatusCli } from '../src/db/migrationsStatus'

const root = process.cwd()
const journal = JSON.parse(readFileSync(join(root, 'drizzle/meta/_journal.json'), 'utf8')) as { entries: { tag: string }[] }
const code = await runStatusCli({
  env: process.env,
  readFile: (name) => (existsSync(join(root, name)) ? readFileSync(join(root, name), 'utf8') : undefined),
  readCert: () => readFileSync(join(root, 'certs/supabase-root-2021.crt'), 'utf8'),
  connect: createStatusRunner,
  migrations: readMigrationFiles({ migrationsFolder: join(root, 'drizzle') }),
  tags: journal.entries.map((e) => e.tag),
  out: (m) => console.log(m),
  err: (m) => console.error(m),
})
process.exit(code)
