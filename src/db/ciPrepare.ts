import type { MigrateRunner, MigrationMeta } from './migrate'

// Stub: replaced by the real implementation in the next commit.
export async function prepareCiDb(
  _runner: MigrateRunner,
  _base: MigrationMeta[],
  _pr: MigrationMeta[],
  _out: (m: string) => void,
): Promise<number> {
  return -1
}
