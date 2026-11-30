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

describe('prepareCiDb out-of-order guard', () => {
  const tagged = (n: number, tag: string): MigrationMeta & { tag: string } => ({ ...mig(n, [tag]), tag })

  it('fails naming the tag and the fix when a new migration is not newer than the base newest', async () => {
    const { runner, executed } = fakeRunner()
    const old = tagged(1.5, '0039_old_branch')
    await expect(prepareCiDb(runner, base, [...base, old], () => {})).rejects.toThrow(/0039_old_branch.*regenerate/s)
    expect(executed).toEqual([])
  })

  it('also rejects a new migration whose timestamp equals the base newest', async () => {
    const { runner } = fakeRunner()
    const same = { ...tagged(2, '0039_same'), hash: 'hash-same' }
    await expect(prepareCiDb(runner, base, [...base, same], () => {})).rejects.toThrow('0039_same')
  })

  it('accepts a new migration newer than the base newest', async () => {
    const { runner } = fakeRunner()
    await expect(prepareCiDb(runner, base, [...base, tagged(3, '0039_ok')], () => {})).resolves.toBe(1)
  })
})
