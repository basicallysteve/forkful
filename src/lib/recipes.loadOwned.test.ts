import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('recipe-scrapers', () => ({ scrapeRecipe: vi.fn() }))
vi.mock('@/lib/auth', () => ({ isAdmin: vi.fn() }))

// Each db.select() chain resolves to the next queued result set; later selects (ingredients,
// steps) resolve to [].
const queue = vi.hoisted(() => ({ results: [] as unknown[][], selects: 0 }))
vi.mock('@/db', () => ({
  db: {
    select: () => {
      queue.selects += 1
      const rows = queue.results.shift() ?? []
      const chain: Record<string, unknown> = {}
      for (const m of ['from', 'where', 'innerJoin', 'leftJoin', 'orderBy', 'limit']) chain[m] = () => chain
      chain.then = (res: (v: unknown) => void) => res(rows)
      return chain
    },
  },
}))

import { loadOwnedRecipe } from './recipes'
import { isAdmin } from '@/lib/auth'

function row(userId: number | null) {
  return { id: 5, shortId: 'abc', name: 'ITest Recipe', userId, isPublic: 1 }
}

describe('loadOwnedRecipe', () => {
  beforeEach(() => {
    queue.results = []
    queue.selects = 0
    vi.mocked(isAdmin).mockReset().mockReturnValue(false)
  })

  it('answers 401 without a session and never touches the database', async () => {
    expect(await loadOwnedRecipe('abc', null)).toEqual({ status: 401, error: 'Unauthorized' })
    expect(queue.selects).toBe(0)
  })

  it('answers 404 when the recipe is missing', async () => {
    queue.results = [[]]
    expect(await loadOwnedRecipe('abc', { userId: 1 })).toEqual({ status: 404, error: 'Not found' })
  })

  it('returns the recipe to its owner', async () => {
    queue.results = [[row(1)]]
    const result = await loadOwnedRecipe('abc', { userId: 1 })
    expect(result).toMatchObject({ recipe: { id: 5, userId: 1 } })
  })

  it('answers 403 to a non-owner of an owned recipe', async () => {
    queue.results = [[row(2)]]
    expect(await loadOwnedRecipe('abc', { userId: 1 })).toEqual({ status: 403, error: 'Forbidden' })
  })

  it('answers 403 to a non-admin on an owner-less recipe', async () => {
    queue.results = [[row(null)]]
    expect(await loadOwnedRecipe('abc', { userId: 1 })).toEqual({ status: 403, error: 'Forbidden' })
  })

  it('lets an admin through on an owner-less recipe', async () => {
    vi.mocked(isAdmin).mockReturnValue(true)
    queue.results = [[row(null)]]
    expect(await loadOwnedRecipe('abc', { userId: 9 })).toMatchObject({ recipe: { id: 5, userId: null } })
  })

  it('does not let an admin through on someone else\'s owned recipe', async () => {
    vi.mocked(isAdmin).mockReturnValue(true)
    queue.results = [[row(2)]]
    expect(await loadOwnedRecipe('abc', { userId: 9 })).toEqual({ status: 403, error: 'Forbidden' })
  })
})
