/**
 * CI database preparation (ADR-0033, decision A). The journal cannot replay from an empty database, so CI
 * builds its test DB from the base commit's schema (`db:push`), records the base journal as applied here,
 * then applies only the migrations the PR adds, through the same locked runner as `db:migrate`.
 */
import { applyMigrations, type MigrateRunner, type MigrationMeta } from './migrate'

/** Records the base journal's entries as applied (without running their SQL) when no history exists yet. */
async function recordBaseHistory(runner: MigrateRunner, base: MigrationMeta[]): Promise<void> {
  await runner.transaction(async (tx) => {
    await tx.lock()
    await tx.ensureHistory()
    if ((await tx.newestCreatedAt()) !== undefined) return
    for (const migration of base) await tx.record(migration.hash, migration.folderMillis)
  })
}

/** A journal entry, optionally with its tag (the journal file name) for error messages. */
export type TaggedMigration = MigrationMeta & { tag?: string }

/**
 * drizzle skips any migration whose journal `when` is not newer than the newest applied one, silently,
 * here and later in production. Fail loudly instead for PR migrations at or below the base's newest.
 */
function assertNewerThanBase(base: TaggedMigration[], pr: TaggedMigration[]): void {
  const baseHashes = new Set(base.map((m) => m.hash))
  const newest = Math.max(...base.map((m) => m.folderMillis))
  const stale = pr.filter((m) => !baseHashes.has(m.hash) && m.folderMillis <= newest)
  if (stale.length === 0) return
  const names = stale.map((m) => m.tag ?? m.hash).join(', ')
  throw new Error(
    `Out-of-order migration(s): ${names}. Journal timestamp is not newer than the newest migration on the base branch, ` +
      `so drizzle would silently skip it. Merge the base branch into this one, delete the migration and regenerate it ` +
      `(bun db:generate) so it gets a newer timestamp.`,
  )
}

/** Returns how many of the PR's new migrations were applied; rejects if one fails. */
export async function prepareCiDb(
  runner: MigrateRunner,
  base: TaggedMigration[],
  pr: TaggedMigration[],
  out: (message: string) => void,
): Promise<number> {
  assertNewerThanBase(base, pr)
  await recordBaseHistory(runner, base)
  const applied = await applyMigrations(runner, pr, out)
  if (applied > 0) out(`Migrations: ${applied} applied`)
  return applied
}
