import { describe, it, expect } from 'vitest'
import type { MigrateRunner, MigrationMeta } from './migrate'
import { prepareCiDb } from './ciPrepare'

const mig = (n: number, sql: string[]): MigrationMeta => ({ sql, folderMillis: n * 1000, hash: `hash-${n}`, bps: true })

/** In-memory runner: history rows roll back when the transaction throws, like Postgres. */
function fakeRunner(opts: { failOn?: string; history?: Array<{ hash: string; created_at: number }> } = {}) {
  let history = [...(opts.history ?? [])]
  const executed: string[] = []
  const runner: MigrateRunner = {
    async transaction(fn) {
      const snapshot = [...history]
      try {
        return await fn({
          lock: async () => {},
          ensureHistory: async () => {},
          newestCreatedAt: async () =>
            history.reduce<number | undefined>((m, r) => (m === undefined || r.created_at > m ? r.created_at : m), undefined),
          exec: async (stmt) => {
            if (opts.failOn && stmt === opts.failOn) throw new Error('boom')
            executed.push(stmt)
          },
          record: async (hash, created_at) => void history.push({ hash, created_at }),
        })
      } catch (e) {
        history = snapshot
        throw e
      }
    },
    close: async () => {},
  }
  return { runner, executed, history: () => history }
}

const base = [mig(1, ['A']), mig(2, ['B'])]

describe('prepareCiDb', () => {
  it('records the base journal as applied without running its SQL, then applies only the new migrations', async () => {
    const { runner, executed, history } = fakeRunner()
    const out: string[] = []
    const applied = await prepareCiDb(runner, base, [...base, mig(3, ['C'])], (m) => out.push(m))
    expect(applied).toBe(1)
    expect(executed).toEqual(['C'])
    expect(history()).toEqual([
      { hash: 'hash-1', created_at: 1000 },
      { hash: 'hash-2', created_at: 2000 },
      { hash: 'hash-3', created_at: 3000 },
    ])
    expect(out.join('\n')).toContain('1 applied')
  })

  it('reports 0 pending when the PR adds no migration', async () => {
    const { runner, executed } = fakeRunner()
    const out: string[] = []
    const applied = await prepareCiDb(runner, base, base, (m) => out.push(m))
    expect(applied).toBe(0)
    expect(executed).toEqual([])
    expect(out.join('\n')).toContain('0 pending')
  })

  it('does not record base entries twice when the history already exists', async () => {
    const { runner, history } = fakeRunner({ history: [{ hash: 'hash-1', created_at: 1000 }, { hash: 'hash-2', created_at: 2000 }] })
    await prepareCiDb(runner, base, base, () => {})
    expect(history()).toHaveLength(2)
  })

  it('rejects when a new migration fails and leaves the new migration unrecorded', async () => {
    const { runner, history } = fakeRunner({ failOn: 'C' })
    await expect(prepareCiDb(runner, base, [...base, mig(3, ['C'])], () => {})).rejects.toThrow('boom')
    expect(history().map((h) => h.hash)).toEqual(['hash-1', 'hash-2'])
  })
})
