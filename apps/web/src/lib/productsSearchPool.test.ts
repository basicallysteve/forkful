import { describe, it, expect, vi, beforeEach } from 'vitest'
import { PgDialect } from 'drizzle-orm/pg-core'
import type { SQL } from 'drizzle-orm'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// The pool of a product search (#822): a MATERIALIZED CTE of ids matched through products_name_trgm_idx
// (capped), sorted, then read narrow (id, name, external_id). Only the winners are read in full.
const execute = vi.fn()
const fullReads: SQL[] = []
vi.mock('@/lib/sentry/dbSpan', () => ({ dbSpan: (_n: string, fn: () => unknown) => fn() }))
vi.mock('@/db', () => {
  const chain: Record<string, unknown> = {
    from: () => chain,
    where: (w: SQL) => { fullReads.push(w); return chain },
    orderBy: () => chain,
    limit: () => chain,
    then: (res: (v: unknown) => unknown) => Promise.resolve([]).then(res),
  }
  return { db: { select: () => chain, selectDistinct: () => chain, execute: (s: SQL) => execute(s) } }
})

import { searchProductGroups } from './products'
import { PRODUCT_POOL_CAP } from './productVariants'

const dialect = new PgDialect()
const render = (s: unknown) => dialect.sqlToQuery(s as SQL)

beforeEach(() => { execute.mockReset(); execute.mockResolvedValue([]); fullReads.length = 0 })

describe('searchProductGroups pool query (#822)', () => {
  it('matches in a MATERIALIZED CTE capped at PRODUCT_POOL_CAP, then sorts by name and id', async () => {
    await searchProductGroups('milk')
    expect(execute).toHaveBeenCalledTimes(1)
    const q = render(execute.mock.calls[0][0])
    const sql = q.sql.toLowerCase()
    expect(sql).toContain('as materialized')
    expect(sql).toContain('ilike')
    expect(sql).toMatch(/order by[^)]*"?name"?[^)]*"?id"?/)
    expect(q.params).toContain('%milk%')
    expect(q.params).toContain(PRODUCT_POOL_CAP)
  })

  it('reads only id, name and external_id for the pool', async () => {
    await searchProductGroups('milk')
    const sql = render(execute.mock.calls[0][0]).sql.toLowerCase()
    expect(sql).not.toContain('select *')
    expect(sql).not.toContain('"calories"')
    expect(sql).not.toContain('"protein"')
    expect(sql).toContain('"external_id"')
  })

  it('keeps excludeIds out of the matching step', async () => {
    await searchProductGroups('milk', { excludeIds: [4, 5] })
    const q = render(execute.mock.calls[0][0])
    expect(q.sql.toLowerCase()).toContain('not in')
    expect(q.params).toEqual(expect.arrayContaining([4, 5]))
  })

  it('reads no full rows when nothing matches', async () => {
    await searchProductGroups('zzz')
    expect(fullReads).toHaveLength(0)
  })

  it('reads full rows by id for the winners only', async () => {
    execute.mockResolvedValue([
      { id: 1, name: 'Milk', external_id: '1' },
      { id: 2, name: 'Milk', external_id: '9' },
    ])
    await searchProductGroups('milk')
    expect(fullReads).toHaveLength(1)
    const q = render(fullReads[0])
    expect(q.sql.toLowerCase()).toContain('in (')
    expect(q.params).toEqual([2])
  })
})

describe('searchProductGroups starts-with pass (#823)', () => {
  it('matches names that start with the term first, through lower(name) LIKE', async () => {
    await searchProductGroups('milk')
    const q = render(execute.mock.calls[0][0])
    const sql = q.sql.toLowerCase()
    expect(sql).toContain('lower(')
    expect(sql).toMatch(/like \$\d+ escape/)
    expect(q.params).toContain('milk%')
    // starts-with rows come before contains-only rows in the pool order
    expect(sql).toMatch(/order by[^)]*rank[^)]*"?name"?[^)]*"?id"?/)
  })

  it('lower-cases the term for the starts-with pattern', async () => {
    await searchProductGroups('MiLk')
    expect(render(execute.mock.calls[0][0]).params).toContain('milk%')
  })

  it('escapes % _ and \\ so they match literally in the starts-with and contains patterns', async () => {
    await searchProductGroups('50%_a\\b')
    const params = render(execute.mock.calls[0][0]).params
    expect(params).toContain('50\\%\\_a\\\\b%')
    expect(params).toContain('%50\\%\\_a\\\\b%')
  })

  it('fills the pool from the contains match without repeating starts-with rows', async () => {
    await searchProductGroups('milk')
    const sql = render(execute.mock.calls[0][0]).sql.toLowerCase()
    expect(sql).toContain('not (lower(')
  })

  it('does not sort inside the starts-with pass, so its LIMIT stops after the cap (round 2)', async () => {
    await searchProductGroups('milk')
    const sql = render(execute.mock.calls[0][0]).sql.toLowerCase()
    expect(sql.match(/order by/g)).toHaveLength(1)
    expect(sql.indexOf('order by')).toBeGreaterThan(sql.indexOf('from pool'))
  })

  it('creates the pattern index idempotently, as it already exists in production', () => {
    const migration = readFileSync(join(__dirname, '../../drizzle/0051_products_name_lower_pattern_idx.sql'), 'utf8')
    expect(migration).toContain('CREATE INDEX IF NOT EXISTS "products_name_lower_pattern_idx"')
  })
})
