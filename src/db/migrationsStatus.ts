// Stub so the tests in this commit fail on assertions; implemented in the next commit.
import type { MigrationMeta, SslOption } from './migrate'

export interface Catalog {
  tables: Set<string>
  columns: Set<string>
  types: Set<string>
}
export interface StatusTx {
  newestCreatedAt(): Promise<number | undefined>
  catalog(): Promise<Catalog>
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
  tags: string[]
  out: (message: string) => void
  err: (message: string) => void
}
export interface Target {
  kind: 'table' | 'column' | 'type'
  name: string
}
export function parseTargets(_sql: string[]): Target[] {
  return []
}
export async function runStatusCli(_deps: StatusCliDeps): Promise<number> {
  return 1
}
export function createStatusRunner(_url: string, _ssl: SslOption): StatusRunner {
  throw new Error('not implemented')
}
