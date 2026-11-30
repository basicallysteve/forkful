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

/** Returns how many of the PR's new migrations were applied; rejects if one fails. */
export async function prepareCiDb(
  runner: MigrateRunner,
  base: MigrationMeta[],
  pr: MigrationMeta[],
  out: (message: string) => void,
): Promise<number> {
  await recordBaseHistory(runner, base)
  const applied = await applyMigrations(runner, pr, out)
  if (applied > 0) out(`Migrations: ${applied} applied`)
  return applied
}
