// Test scaffold only: the real implementation lands in the next commit.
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
const notImplemented = (): never => {
  throw new Error('not implemented')
}
export function sslFor(_url: string, _ca: string): SslOption {
  return notImplemented()
}
export function createPostgresRunner(_url: string, _ssl: SslOption): MigrateRunner {
  return notImplemented()
}
export async function applyMigrations(_runner: MigrateRunner, _migrations: MigrationMeta[], _out: (m: string) => void): Promise<number> {
  return notImplemented()
}
export async function runMigrateCli(_deps: MigrateCliDeps): Promise<number> {
  return notImplemented()
}
