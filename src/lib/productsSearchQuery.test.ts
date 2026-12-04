import { describe, it, expect, vi, beforeEach } from 'vitest'
import { PgDialect } from 'drizzle-orm/pg-core'
import type { SQL } from 'drizzle-orm'

const orderBy = vi.fn()
const limit = vi.fn()
vi.mock('@/lib/sentry/dbSpan', () => ({ dbSpan: (_n: string, fn: () => unknown) => fn() }))
vi.mock('@/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          orderBy: (...args: unknown[]) => {
            orderBy(...args)
            return { limit: async (n: number) => { limit(n); return [] } }
          },
        }),
      }),
    }),
  },
}))

import { getProducts } from './products'

const dialect = new PgDialect()
const render = (s: unknown) => dialect.sqlToQuery(s as SQL)

beforeEach(() => { orderBy.mockReset(); limit.mockReset() })

describe('getProducts search ordering (#574)', () => {
  it('orders a search by trigram distance to the term (parameterized), then name', async () => {
    await getProducts({ search: 'milk' })
    const [first, second] = orderBy.mock.calls[0]
    const q = render(first)
    expect(q.sql).toContain('<->')
    expect(q.sql).toContain('"products"."name"')
    expect(q.params).toEqual(['milk'])
    expect(render(second).sql).toContain('"name"')
    expect(render(second).sql).not.toContain('<->')
  })

  it('caps a search at 20 rows', async () => {
    await getProducts({ search: 'milk' })
    expect(limit).toHaveBeenCalledWith(20)
  })

  it('caps a listing with no search at 20 rows and keeps the requested sort', async () => {
    await getProducts({ sortBy: 'calories', sortDir: 'desc' })
    expect(limit).toHaveBeenCalledWith(20)
    expect(render(orderBy.mock.calls[0][0]).sql).toContain('"calories"')
  })
})
