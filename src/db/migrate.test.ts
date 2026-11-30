import { describe, it, expect, vi } from 'vitest'
import { X509Certificate } from 'node:crypto'
import { readFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import net from 'node:net'
import tls from 'node:tls'
import {
  applyMigrations,
  createPostgresRunner,
  runMigrateCli,
  sslFor,
  type MigrateCliDeps,
  type MigrateRunner,
  type MigrationMeta,
} from './migrate'

const PROD = 'postgres://prod_user:prodpass@aws-0.pooler.supabase.com:6543/postgres'
const DEV = 'postgres://dev_user:devpass@aws-1.pooler.supabase.com:6543/postgres'
const LOCAL = 'postgres://u:p@localhost:5432/db'

const mig = (n: number, sql: string[]): MigrationMeta => ({ sql, folderMillis: n * 1000, hash: `hash-${n}`, bps: true })

/** In-memory runner: history rows roll back when the transaction throws, like Postgres. */
function fakeRunner(opts: { failOn?: string; history?: Array<{ hash: string; created_at: number }> } = {}) {
  let history = [...(opts.history ?? [])]
  const executed: string[] = []
  const events: string[] = []
  const runner: MigrateRunner = {
    async transaction(fn) {
      const snapshot = [...history]
      try {
        return await fn({
          lock: async () => void events.push('lock'),
          ensureHistory: async () => void events.push('ensure'),
          newestCreatedAt: async () => {
            events.push('read')
            return history.reduce<number | undefined>((m, r) => (m === undefined || r.created_at > m ? r.created_at : m), undefined)
          },
          exec: async (stmt) => {
            if (opts.failOn && stmt === opts.failOn) throw new Error('relation "foods" already exists')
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
  return { runner, executed, events, history: () => history }
}

function deps(over: Partial<MigrateCliDeps> = {}, runner: MigrateRunner = fakeRunner().runner) {
  const out: string[] = []
  const err: string[] = []
  const connect = vi.fn<MigrateCliDeps['connect']>(() => runner)
  const d: MigrateCliDeps = {
    env: {},
    readFile: () => undefined,
    readCert: () => 'CERT-PEM',
    connect,
    migrations: [mig(1, ['create table a ()'])],
    out: (m) => out.push(m),
    err: (m) => err.push(m),
    ...over,
  }
  return { d, out, err, connect }
}

describe('applyMigrations', () => {
  it('locks before reading history, then applies each statement and records the hash', async () => {
    const f = fakeRunner()
    const applied = await applyMigrations(f.runner, [mig(1, ['a', 'b']), mig(2, ['c'])], () => {})
    expect(applied).toBe(2)
    expect(f.executed).toEqual(['a', 'b', 'c'])
    expect(f.events.slice(0, 3)).toEqual(['lock', 'ensure', 'read'])
    expect(f.history().map((r) => [r.hash, r.created_at])).toEqual([
      ['hash-1', 1000],
      ['hash-2', 2000],
    ])
  })

  it('only applies entries newer than the newest history row (drizzle semantics)', async () => {
    const f = fakeRunner({ history: [{ hash: 'hash-1', created_at: 1000 }] })
    const lines: string[] = []
    const applied = await applyMigrations(f.runner, [mig(1, ['a']), mig(2, ['b'])], (m) => lines.push(m))
    expect(applied).toBe(1)
    expect(f.executed).toEqual(['b'])
    expect(lines.join('\n')).toContain('1 pending')
  })

  it('prints "0 pending" and applies nothing when up to date', async () => {
    const f = fakeRunner({ history: [{ hash: 'hash-2', created_at: 2000 }] })
    const lines: string[] = []
    expect(await applyMigrations(f.runner, [mig(1, ['a']), mig(2, ['b'])], (m) => lines.push(m))).toBe(0)
    expect(f.executed).toEqual([])
    expect(lines.join('\n')).toContain('0 pending')
  })

  it('records no history row for a migration whose statement 2 throws, and rolls back the rest', async () => {
    const f = fakeRunner({ failOn: 'stmt-2' })
    await expect(applyMigrations(f.runner, [mig(1, ['ok']), mig(2, ['stmt-1', 'stmt-2'])], () => {})).rejects.toThrow(
      'relation "foods" already exists',
    )
    expect(f.history()).toEqual([])
  })
})

describe('runMigrateCli', () => {
  it('exits 1, prints the real error and records no row for the failing migration', async () => {
    const f = fakeRunner({ failOn: 'stmt-2' })
    const { d, err } = deps({ env: { DRIZZLE_ENV: 'ci', DATABASE_URL: LOCAL }, migrations: [mig(1, ['stmt-1', 'stmt-2'])] }, f.runner)
    expect(await runMigrateCli(d)).toBe(1)
    expect(err.join('\n')).toContain('relation "foods" already exists')
    expect(f.history()).toEqual([])
  })

  it('exits 0 and reports the pending count on success', async () => {
    const { d, out } = deps({ env: { DRIZZLE_ENV: 'ci', DATABASE_URL: LOCAL } })
    expect(await runMigrateCli(d)).toBe(0)
    expect(out.join('\n')).toContain('1 pending')
  })

  describe('Vercel refusal', () => {
    it.each([['preview'], ['development'], [undefined]])('refuses on Vercel with VERCEL_ENV=%s before connecting', async (vercelEnv) => {
      const { d, err, connect } = deps({ env: { VERCEL: '1', VERCEL_ENV: vercelEnv, DATABASE_URL: PROD } })
      expect(await runMigrateCli(d)).not.toBe(0)
      expect(err.join('\n')).toMatch(/vercel/i)
      expect(connect).not.toHaveBeenCalled()
    })

    it('proceeds on Vercel with VERCEL_ENV=production', async () => {
      const { d, connect } = deps({ env: { VERCEL: '1', VERCEL_ENV: 'production', DATABASE_URL: PROD } })
      expect(await runMigrateCli(d)).toBe(0)
      expect(connect).toHaveBeenCalledTimes(1)
    })
  })

  describe('command guards', () => {
    it('db:migrate:prod without .env.production exits non-zero with a clear message', async () => {
      const { d, err, connect } = deps({ env: { DRIZZLE_ENV: 'production' }, readFile: () => undefined })
      expect(await runMigrateCli(d)).not.toBe(0)
      expect(err.join('\n')).toContain('.env.production')
      expect(connect).not.toHaveBeenCalled()
    })

    it('db:migrate refuses when .env.local holds the production URL', async () => {
      const files: Record<string, string> = { '.env.local': `DATABASE_URL=${PROD}`, '.env.production': `DATABASE_URL=${PROD}` }
      const { d, err, connect } = deps({ env: {}, readFile: (n) => files[n] })
      expect(await runMigrateCli(d)).not.toBe(0)
      expect(err.join('\n')).toContain('production')
      expect(connect).not.toHaveBeenCalled()
    })

    it('db:migrate uses .env.local, not the production URL bun loaded from .env', async () => {
      const files: Record<string, string> = { '.env.local': `DATABASE_URL=${DEV}`, '.env.production': `DATABASE_URL=${PROD}` }
      const { d, connect } = deps({ env: { DATABASE_URL: PROD }, readFile: (n) => files[n] })
      expect(await runMigrateCli(d)).toBe(0)
      expect(connect.mock.calls[0][0]).toBe(DEV)
    })
  })

  describe('URL lookup', () => {
    const run = async (vars: Record<string, string>) => {
      const { d, connect } = deps({ env: { DRIZZLE_ENV: 'ci', ...vars } })
      await runMigrateCli(d)
      return connect.mock.calls[0]?.[0]
    }
    it('prefers DATABASE_URL, then POSTGRES_URL, then DATABASE_POSTGRES_URL', async () => {
      const a = 'postgres://u:p@localhost/a'
      const b = 'postgres://u:p@localhost/b'
      const c = 'postgres://u:p@localhost/c'
      expect(await run({ DATABASE_URL: a, POSTGRES_URL: b, DATABASE_POSTGRES_URL: c })).toBe(a)
      expect(await run({ POSTGRES_URL: b, DATABASE_POSTGRES_URL: c })).toBe(b)
      expect(await run({ DATABASE_POSTGRES_URL: c })).toBe(c)
    })
    it('uses POSTGRES_URL when it is the only one set', async () => {
      expect(await run({ POSTGRES_URL: 'postgres://u:p@localhost/only' })).toBe('postgres://u:p@localhost/only')
    })
  })

  describe('SSL choice', () => {
    it('Supabase URL gets ssl { ca } with verification on', async () => {
      const { d, connect } = deps({ env: { VERCEL: '1', VERCEL_ENV: 'production', DATABASE_URL: PROD } })
      await runMigrateCli(d)
      expect(connect.mock.calls[0][1]).toEqual({ ca: 'CERT-PEM', rejectUnauthorized: true })
    })
    it.each([['localhost'], ['127.0.0.1'], ['[::1]'], ['postgres']])('host %s gets no SSL with DRIZZLE_ENV=ci', async (host) => {
      const { d, connect } = deps({ env: { DRIZZLE_ENV: 'ci', DATABASE_URL: `postgres://u:p@${host}:5432/db` } })
      await runMigrateCli(d)
      expect(connect.mock.calls[0][1]).toBe(false)
    })
    it('a single-label host gets verified SSL outside CI', async () => {
      const files: Record<string, string> = { '.env.local': 'DATABASE_URL=postgres://u:p@postgres:5432/db' }
      const { d, connect } = deps({ env: {}, readFile: (n) => files[n] })
      await runMigrateCli(d)
      expect(connect.mock.calls[0][1]).toEqual({ ca: 'CERT-PEM', rejectUnauthorized: true })
    })
    it('production with a single-label host gets verified SSL', async () => {
      const files: Record<string, string> = { '.env.production': 'DATABASE_URL=postgres://u:p@postgres:5432/db' }
      const { d, connect } = deps({ env: { DRIZZLE_ENV: 'production' }, readFile: (n) => files[n] })
      await runMigrateCli(d)
      expect(connect.mock.calls[0][1]).toEqual({ ca: 'CERT-PEM', rejectUnauthorized: true })
    })
    it('sslFor never disables verification for a remote host', () => {
      expect(sslFor('postgres://u:p@db.example.com/x', 'PEM')).toEqual({ ca: 'PEM', rejectUnauthorized: true })
    })
  })

  describe('no secrets in output', () => {
    it('never prints the connection string or password, even when the driver error contains it', async () => {
      const url = 'postgres://secret_user:s3cr3tpass@db.example.com:5432/db'
      const { d, out, err } = deps({
        env: { DRIZZLE_ENV: 'ci', DATABASE_URL: url },
        connect: () => {
          throw new Error(`could not connect to ${url}`)
        },
      })
      expect(await runMigrateCli(d)).toBe(1)
      const all = [...out, ...err].join('\n')
      expect(all).not.toContain(url)
      expect(all).not.toContain('s3cr3tpass')
      expect(all).toContain('could not connect')
    })
  })
})

describe('committed Supabase CA', () => {
  it('certs/supabase-root-2021.crt is the Supabase Root 2021 CA', () => {
    const cert = new X509Certificate(readFileSync(join(process.cwd(), 'certs/supabase-root-2021.crt')))
    expect(cert.subject).toContain('Supabase Root 2021 CA')
  })
})

describe('TLS verification', () => {
  it('rejects a server whose certificate is not signed by the configured CA', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'migrate-tls-'))
    const key = join(dir, 'k.pem')
    const crt = join(dir, 'c.pem')
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', crt, '-subj', '/CN=localhost', '-days', '1'], {
      stdio: 'ignore',
    })
    // Minimal Postgres server: answer the SSLRequest with 'S', then handshake with the self-signed cert.
    const server = net.createServer((socket) => {
      socket.once('data', () => {
        socket.write('S')
        const t = new tls.TLSSocket(socket, { isServer: true, key: readFileSync(key), cert: readFileSync(crt) })
        t.on('error', () => {})
      })
      socket.on('error', () => {})
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const port = (server.address() as net.AddressInfo).port
    const supabaseCa = readFileSync(join(process.cwd(), 'certs/supabase-root-2021.crt'), 'utf8')
    const runner = createPostgresRunner(`postgres://u:pw@localhost:${port}/db`, sslFor('postgres://u:pw@db.example.com/db', supabaseCa))
    try {
      await expect(runner.transaction(async (tx) => tx.lock())).rejects.toThrow(/certificate|self[- ]signed|unable to verify/i)
    } finally {
      await runner.close().catch(() => {})
      server.close()
    }
  })
})
