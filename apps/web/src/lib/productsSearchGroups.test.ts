import { describe, it, expect, vi, beforeEach } from 'vitest'
import { PgDialect } from 'drizzle-orm/pg-core'
import type { SQL } from 'drizzle-orm'

// Characterization of searchProductGroups (#822): what it returns, independent of how the pool is read.
// The fake db answers by reading the rendered SQL of each query: an ILIKE query is the candidate pool
// (honouring `not in` ids), an `in (...)` query without ILIKE reads rows by id, and the pantry / log
// queries answer from `usedIds`. It answers the pool either through `select()` (rows in the schema's
// camelCase shape) or `execute()` (raw rows in column names), so both ways of reading the pool work.
type Row = { id: number; name: string; externalId: string | null; deletedAt?: boolean }

const dialect = new PgDialect()
const render = (s: unknown) => dialect.sqlToQuery(s as SQL)

let fixture: Row[] = []
let usedIds: number[] = []
let wheres: SQL[] = []
let executed: SQL[] = []

function fullRow(r: Row) {
  return {
    id: r.id, name: r.name, slug: `s-${r.id}`, barcode: null, externalId: r.externalId, parentFoodId: null,
    calories: 100, protein: '1', carbs: '1', fat: '1', fiber: '0', servingSize: '1', servingUnit: 'cup',
    measurements: [], density: null, saturatedFat: null, sugar: null, sodium: null, source: 'usda',
  }
}

function answer(whereSql: SQL): Row[] {
  const q = render(whereSql)
  const text = q.sql.toLowerCase()
  const nums = q.params.filter((p): p is number => typeof p === 'number')
  const like = q.params.find((p): p is string => typeof p === 'string' && p.startsWith('%'))
  const sorted = [...fixture].filter((r) => !r.deletedAt).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id - b.id))
  if (text.includes('ilike')) {
    const needle = (like ?? '%%').slice(1, -1).toLowerCase()
    return sorted.filter((r) => r.name.toLowerCase().includes(needle) && !(text.includes('not in') && nums.includes(r.id)))
  }
  return sorted.filter((r) => nums.includes(r.id))
}

function chain(kind: 'select' | 'distinct') {
  let where: SQL | undefined
  const q: Record<string, unknown> = {
    from: () => q,
    where: (w: SQL) => { where = w; if (w) wheres.push(w); return q },
    orderBy: () => q,
    limit: () => q,
    then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => {
      let out: unknown
      if (kind === 'distinct') out = usedIds.map((id) => ({ id }))
      else out = answer(where as SQL).map(fullRow)
      return Promise.resolve(out).then(res, rej)
    },
  }
  return q
}

vi.mock('@/lib/sentry/dbSpan', () => ({ dbSpan: (_n: string, fn: () => unknown) => fn() }))
vi.mock('@/db', () => ({
  db: {
    select: () => chain('select'),
    selectDistinct: () => chain('distinct'),
    execute: async (s: SQL) => { executed.push(s); return answer(s).map((r) => ({ id: r.id, name: r.name, external_id: r.externalId })) },
  },
}))

import { searchProductGroups } from './products'

const row = (id: number, name: string, externalId: string | null = null): Row => ({ id, name, externalId })

beforeEach(() => { fixture = []; usedIds = []; wheres = []; executed = [] })

describe('searchProductGroups (#822 characterization)', () => {
  it('returns matches ordered by name then id, one per group', async () => {
    fixture = [row(3, 'Oat milk', '5'), row(2, 'Milk', '1'), row(1, 'Almond milk', '7')]
    const out = await searchProductGroups('milk')
    expect(out.map((p) => p.name)).toEqual(['Almond milk', 'Milk', 'Oat milk'])
  })

  it('matches case-insensitively anywhere in the name and ignores soft-deleted rows', async () => {
    fixture = [row(1, 'Whole MILK', '1'), row(2, 'Bread', '2'), { ...row(3, 'Old milk', '3'), deletedAt: true }]
    const out = await searchProductGroups('milk')
    expect(out.map((p) => p.id)).toEqual([1])
  })

  it('collapses names that differ only by case and counts the variants', async () => {
    fixture = [row(1, 'Milk', '10'), row(2, 'MILK', '20'), row(3, 'milk', '30'), row(4, 'Oat milk', '5')]
    const out = await searchProductGroups('milk')
    expect(out.map((p) => p.variantCount)).toEqual([3, 1])
  })

  it('represents a group by its newest variant (highest numeric external id) when the user has used none', async () => {
    fixture = [row(1, 'Milk', '9'), row(2, 'Milk', '100'), row(3, 'Milk', '20')]
    const out = await searchProductGroups('milk', { userId: 7 })
    expect(out[0].id).toBe(2)
  })

  it('represents a group by the variant the user has used, even when it is older', async () => {
    fixture = [row(1, 'Milk', '9'), row(2, 'Milk', '100'), row(3, 'Milk', '20')]
    usedIds = [1]
    const out = await searchProductGroups('milk', { userId: 7 })
    expect(out[0].id).toBe(1)
    expect(out[0].variantCount).toBe(3)
  })

  it('returns full product fields for the winners', async () => {
    fixture = [row(1, 'Milk', '9')]
    const [p] = await searchProductGroups('milk')
    expect(p).toMatchObject({ id: 1, name: 'Milk', slug: 's-1', externalId: '9', calories: 100, servingUnit: 'cup', source: 'usda' })
  })

  it('drops excludeIds from the pool', async () => {
    fixture = [row(1, 'Milk', '9'), row(2, 'Milk', '100'), row(3, 'Oat milk', '5')]
    const out = await searchProductGroups('milk', { excludeIds: [2, 3] })
    expect(out.map((p) => p.id)).toEqual([1])
    expect(out[0].variantCount).toBe(1)
  })

  it('hides groups whose lower-cased name is in hiddenNames', async () => {
    fixture = [row(1, 'Milk', '9'), row(2, 'Oat milk', '5')]
    const out = await searchProductGroups('milk', { hiddenNames: new Set(['milk']) })
    expect(out.map((p) => p.name)).toEqual(['Oat milk'])
  })

  it('returns an empty list when nothing matches', async () => {
    fixture = [row(1, 'Bread', '9')]
    expect(await searchProductGroups('milk')).toEqual([])
  })

  it('caps the result at 20 groups', async () => {
    fixture = Array.from({ length: 30 }, (_, i) => row(i + 1, `Milk ${String(i).padStart(2, '0')}`, String(i)))
    const out = await searchProductGroups('milk')
    expect(out).toHaveLength(20)
    expect(out[0].name).toBe('Milk 00')
  })
})
