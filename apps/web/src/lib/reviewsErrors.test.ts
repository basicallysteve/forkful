import { describe, it, expect, vi, beforeEach } from 'vitest'

// Rows the next select() resolves with; the insert either works or throws what the test sets.
let selectRows: unknown[][] = []
let insertError: unknown = null
const select = vi.fn(() => {
  const rows = selectRows.shift() ?? []
  const chain: Record<string, unknown> = {}
  chain.from = () => chain
  chain.where = () => Object.assign(Promise.resolve(rows), chain)
  return chain
})
const insert = vi.fn(() => ({
  values: () => {
    const p = insertError ? Promise.reject(insertError) : Promise.resolve([{}])
    return Object.assign(p, { returning: () => p, onConflictDoNothing: () => p })
  },
}))
vi.mock('@/db', () => ({ db: { select: (...a: unknown[]) => select(...(a as [])), insert: (...a: unknown[]) => insert(...(a as [])), delete: vi.fn() } }))

import { createReviewReport, createReview, toggleReviewLike } from './reviews'
import { DomainError } from '@/lib/http/domainError'
import { drizzleQueryError } from '@/test/dbError'

const report = { userId: 1, reviewId: 5, reason: 'spam' as const }

beforeEach(() => {
  selectRows = []
  insertError = null
})

describe('createReviewReport', () => {
  it('throws a not_found DomainError when the review does not exist', async () => {
    selectRows = [[]]
    await expect(createReviewReport(report)).rejects.toMatchObject({ kind: 'not_found', publicMessage: 'Review not found' })
  })

  it("turns the unique violation of a duplicate report into a conflict with a friendly message", async () => {
    selectRows = [[{ id: 5 }]]
    insertError = drizzleQueryError()
    const err = await createReviewReport(report).catch((e) => e)
    expect(err).toBeInstanceOf(DomainError)
    expect(err).toMatchObject({ kind: 'conflict', publicMessage: "You've already reported this review" })
  })

  it('lets any other database error through untouched', async () => {
    selectRows = [[{ id: 5 }]]
    const other = Object.assign(new Error('connection terminated'), { code: '08006' })
    insertError = other
    await expect(createReviewReport(report)).rejects.toBe(other)
  })
})

describe('createReview', () => {
  it('throws an invalid DomainError for a private recipe', async () => {
    selectRows = [[{ isPublic: 0, userId: 2 }]]
    await expect(createReview({ userId: 1, recipeId: 9, rating: 5 })).rejects.toMatchObject({ kind: 'invalid', publicMessage: 'Reviews can only be submitted on public recipes' })
  })

  it('throws an invalid DomainError for your own recipe', async () => {
    selectRows = [[{ isPublic: 1, userId: 1 }]]
    await expect(createReview({ userId: 1, recipeId: 9, rating: 5 })).rejects.toMatchObject({ kind: 'invalid', publicMessage: 'Users cannot review their own recipes' })
  })

  it('turns a second review of the same recipe into a conflict', async () => {
    selectRows = [[{ isPublic: 1, userId: 2 }]]
    insertError = drizzleQueryError()
    await expect(createReview({ userId: 1, recipeId: 9, rating: 5 })).rejects.toMatchObject({ kind: 'conflict', publicMessage: "You've already reviewed this recipe" })
  })
})

describe('toggleReviewLike', () => {
  it('throws a not_found DomainError when the review does not exist', async () => {
    selectRows = [[]]
    await expect(toggleReviewLike(1, 5)).rejects.toMatchObject({ kind: 'not_found', publicMessage: 'Review not found' })
  })

  it('throws an invalid DomainError for your own review', async () => {
    selectRows = [[{ userId: 1 }]]
    await expect(toggleReviewLike(1, 5)).rejects.toMatchObject({ kind: 'invalid', publicMessage: 'Users cannot like their own reviews' })
  })
})
