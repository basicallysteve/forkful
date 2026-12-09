import { describe, it, expect } from 'vitest'
import { collapseProductVariants } from './productVariants'
import type { Product } from '@forkful/core/types/Product'

function p(id: number, name: string, externalId?: string): Product {
  return {
    id, name, externalId, calories: 100, protein: 1, carbs: 1, fat: 1, fiber: 0,
    servingSize: 1, servingUnit: 'cup', measurements: [{ unit: 'cup' }],
  }
}

describe('collapseProductVariants (#574)', () => {
  it('returns one row per lower-cased name, in the order of first appearance', () => {
    const out = collapseProductVariants([p(1, 'Milk', '10'), p(2, 'milk', '20'), p(3, 'Oat milk', '5')], new Set())
    expect(out.map((r) => r.name.toLowerCase())).toEqual(['milk', 'oat milk'])
  })

  it('counts the rows of each group as variantCount', () => {
    const out = collapseProductVariants([p(1, 'Milk', '10'), p(2, 'MILK', '20'), p(3, 'milk', '30'), p(4, 'Oat milk', '5')], new Set())
    expect(out.map((r) => r.variantCount)).toEqual([3, 1])
  })

  it('picks the newest record (highest numeric external id) when none is used', () => {
    const out = collapseProductVariants([p(1, 'Milk', '9'), p(2, 'Milk', '100'), p(3, 'Milk', '20')], new Set())
    expect(out[0].id).toBe(2)
  })

  it('compares external ids as numbers, not text', () => {
    const out = collapseProductVariants([p(1, 'Milk', '2'), p(2, 'Milk', '10')], new Set())
    expect(out[0].id).toBe(2)
  })

  it('treats a missing or non-numeric external id as the lowest, then the highest id wins', () => {
    const out = collapseProductVariants([p(1, 'Milk', 'abc'), p(2, 'Milk'), p(3, 'Milk', '7')], new Set())
    expect(out[0].id).toBe(3)
    const tie = collapseProductVariants([p(1, 'Milk', 'abc'), p(5, 'Milk'), p(3, 'Milk', 'zzz')], new Set())
    expect(tie[0].id).toBe(5)
  })

  it('prefers a variant the user has used over a newer one', () => {
    const out = collapseProductVariants([p(1, 'Milk', '10'), p(2, 'Milk', '999')], new Set([1]))
    expect(out[0].id).toBe(1)
    expect(out[0].variantCount).toBe(2)
  })

  it('among several used variants takes the newest of them', () => {
    const out = collapseProductVariants([p(1, 'Milk', '10'), p(2, 'Milk', '50'), p(3, 'Milk', '999')], new Set([1, 2]))
    expect(out[0].id).toBe(2)
  })

  it('returns at most the first `limit` groups', () => {
    const rows = Array.from({ length: 30 }, (_, i) => p(i + 1, `Item ${String(i).padStart(2, '0')}`, String(i)))
    expect(collapseProductVariants(rows, new Set(), 20)).toHaveLength(20)
    expect(collapseProductVariants(rows, new Set())).toHaveLength(20)
  })

  it('hides a whole name group when its lower-cased name is hidden, keeping other counts (#574)', () => {
    const pool = [p(1, 'Milk', '1'), p(2, 'MILK', '2'), p(3, 'Oat milk', '3'), p(4, 'Oat milk', '4'), p(5, 'Rice', '5')]
    const out = collapseProductVariants(pool, new Set(), 20, new Set(['milk']))
    expect(out.map((r) => r.name)).toEqual(['Oat milk', 'Rice'])
    expect(out.map((r) => r.variantCount)).toEqual([2, 1])
  })

  it('refills up to the limit from groups after the hidden ones (#574)', () => {
    const pool = Array.from({ length: 30 }, (_, i) => p(i + 1, `Item ${String(i).padStart(2, '0')}`, String(i)))
    const hidden = new Set(['item 00', 'item 01', 'item 02'])
    const out = collapseProductVariants(pool, new Set(), 20, hidden)
    expect(out).toHaveLength(20)
    expect(out[0].name).toBe('Item 03')
  })
})
