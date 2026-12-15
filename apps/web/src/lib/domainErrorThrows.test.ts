import { describe, it, expect, vi, beforeEach } from 'vitest'

// Every select resolves to the next queued result; transactions run their callback with the same builder.
const queue: unknown[][] = []
function builder(): Record<string, unknown> {
  const b: Record<string, unknown> = {}
  for (const m of ['select', 'selectDistinct', 'from', 'where', 'limit', 'innerJoin', 'leftJoin', 'for']) b[m] = () => b
  b.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
    Promise.resolve(queue.shift() ?? []).then(resolve, reject)
  b.transaction = (cb: (tx: unknown) => unknown) => cb(b)
  return b
}
vi.mock('@/db', () => ({ db: builder() }))

import { DomainError } from './http/domainError'
import { createFoodLogEntry, createPreparedMealLogEntry } from './foodLog'
import { deleteProduct } from './products'
import { createPreparedMeal } from './pantry'

const logBase = { userId: 1, amount: 1, unit: 'g', logDate: '2026-12-01', mealSlot: 'Lunch' }

async function thrown(p: Promise<unknown>) {
  const err = await p.then(() => null, (e: unknown) => e)
  expect(err).toBeInstanceOf(DomainError)
  return err as DomainError
}

beforeEach(() => { queue.length = 0 })

describe('library functions throw DomainError with the right kind (#497)', () => {
  it('createFoodLogEntry: a missing Food is not_found', async () => {
    queue.push([])
    const err = await thrown(createFoodLogEntry({ ...logBase, foodId: 9 }))
    expect(err.kind).toBe('not_found')
    expect(err.publicMessage).toBe('Food not found')
  })

  it('createFoodLogEntry: a missing Product is not_found', async () => {
    queue.push([])
    const err = await thrown(createFoodLogEntry({ ...logBase, productId: 9 }))
    expect(err.kind).toBe('not_found')
    expect(err.publicMessage).toBe('Product not found')
  })

  it('createPreparedMealLogEntry: a unit other than serving is invalid', async () => {
    const err = await thrown(createPreparedMealLogEntry({ ...logBase, pantryItemId: 3 }))
    expect(err.kind).toBe('invalid')
    expect(err.publicMessage).toBe('Invalid unit')
  })

  it('createPreparedMealLogEntry: a missing Pantry Item is not_found', async () => {
    queue.push([])
    const err = await thrown(createPreparedMealLogEntry({ ...logBase, unit: 'serving', pantryItemId: 3 }))
    expect(err.kind).toBe('not_found')
    expect(err.publicMessage).toBe('Pantry item not found')
  })

  it('createPreparedMealLogEntry: no servings made is invalid, keeping its internal message', async () => {
    queue.push([{ id: 3, recipeId: 5, originalSizeAmount: '0' }])
    const err = await thrown(createPreparedMealLogEntry({ ...logBase, unit: 'serving', pantryItemId: 3 }))
    expect(err.kind).toBe('invalid')
    expect(err.message).toBe('Prepared meal has no servings made')
    expect(err.publicMessage).toBe('This prepared meal has no servings made. Edit it in your pantry before logging it.')
  })

  it('deleteProduct: a product still in a pantry is a conflict', async () => {
    queue.push([{ id: 1 }])
    const err = await thrown(deleteProduct(5))
    expect(err.kind).toBe('conflict')
    expect(err.publicMessage).toBe('Cannot delete a product that is currently in the pantry')
  })

  it('createPreparedMeal: an unknown recipe is not_found', async () => {
    queue.push([])
    const err = await thrown(createPreparedMeal({ userId: 1, recipeShortId: 'nope', servings: 2, expirationDate: null, deductions: [], levelOnlyPantryItemIds: [] }))
    expect(err.kind).toBe('not_found')
    expect(err.publicMessage).toBe('Recipe not found')
  })
})
