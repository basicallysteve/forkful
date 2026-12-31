import { describe, it, expect, beforeEach } from 'vitest'
import { useFoodLogStore, resetFoodLogStore, sumMacros } from './foodLog'
import type { FoodLogEntry } from '../types/FoodLogEntry'

function makeEntry(id: number, macros: Partial<FoodLogEntry>): FoodLogEntry {
  return {
    id,
    sourceType: 'food',
    foodId: id,
    food: null,
    productId: null,
    product: null,
    nutritionStatus: 'complete',
    amount: 1,
    unit: 'serving',
    calories: 0,
    protein: 0,
    carbs: 0,
    fat: 0,
    fiber: 0,
    logDate: '2026-08-19',
    mealSlot: 'Breakfast',
    dateAdded: new Date(),
    ...macros,
  }
}

describe('useFoodLogStore', () => {
  beforeEach(resetFoodLogStore)

  it('hydrates from a daily log', () => {
    const entries = [makeEntry(1, { calories: 100 })]
    useFoodLogStore.getState().setDailyLog({ logDate: '2026-08-19', entries, total: { calories: 100, protein: 0, carbs: 0, fat: 0, fiber: 0 } })
    expect(useFoodLogStore.getState().logDate).toBe('2026-08-19')
    expect(useFoodLogStore.getState().entries).toHaveLength(1)
  })

  it('appends a new entry and re-derives the running total', () => {
    const store = useFoodLogStore.getState()
    store.addEntry(makeEntry(1, { calories: 200, protein: 20, carbs: 10, fat: 5, fiber: 2 }))
    store.addEntry(makeEntry(2, { calories: 150, protein: 5, carbs: 30, fat: 3, fiber: 4 }))
    const total = sumMacros(useFoodLogStore.getState().entries)
    expect(total).toEqual({ calories: 350, protein: 25, carbs: 40, fat: 8, fiber: 6 })
  })
})

describe('sumMacros', () => {
  it('sums the five frozen macros and rounds to two places', () => {
    const total = sumMacros([
      makeEntry(1, { protein: 1.11 }),
      makeEntry(2, { protein: 2.22 }),
    ])
    expect(total.protein).toBe(3.33)
  })

  it('returns zeros for an empty day', () => {
    expect(sumMacros([])).toEqual({ calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 })
  })
})

describe('useFoodLogStore delete and restore', () => {
  beforeEach(resetFoodLogStore)

  const seed = () => {
    const entries = [
      makeEntry(1, { calories: 100, dateAdded: new Date(2026, 7, 19, 8) }),
      makeEntry(2, { calories: 250, dateAdded: new Date(2026, 7, 19, 12) }),
      makeEntry(3, { calories: 50, dateAdded: new Date(2026, 7, 19, 18) }),
    ]
    useFoodLogStore.getState().setDailyLog({ logDate: '2026-08-19', entries, total: sumMacros(entries) })
    return entries
  }

  it('removeEntry drops the entry and the total falls by its calories', () => {
    seed()
    useFoodLogStore.getState().removeEntry(2)
    expect(useFoodLogStore.getState().entries.map((e) => e.id)).toEqual([1, 3])
    expect(sumMacros(useFoodLogStore.getState().entries).calories).toBe(150)
  })

  it('removeEntry ignores an unknown id', () => {
    seed()
    useFoodLogStore.getState().removeEntry(99)
    expect(useFoodLogStore.getState().entries).toHaveLength(3)
  })

  it('restoreEntry puts the entry back in its original (dateAdded) position and the total returns', () => {
    const [, e2] = seed()
    useFoodLogStore.getState().removeEntry(2)
    useFoodLogStore.getState().restoreEntry(e2)
    expect(useFoodLogStore.getState().entries.map((e) => e.id)).toEqual([1, 2, 3])
    expect(sumMacros(useFoodLogStore.getState().entries).calories).toBe(400)
  })

  it('restoreEntry does not duplicate an entry that is already present', () => {
    const [, e2] = seed()
    useFoodLogStore.getState().restoreEntry(e2)
    expect(useFoodLogStore.getState().entries).toHaveLength(3)
  })
})

describe('useFoodLogStore updateEntry', () => {
  beforeEach(resetFoodLogStore)

  it('replaces the entry with the same id in place and the total follows', () => {
    const entries = [makeEntry(1, { calories: 100 }), makeEntry(2, { calories: 250 })]
    useFoodLogStore.getState().setDailyLog({ logDate: '2026-08-19', entries, total: sumMacros(entries) })
    useFoodLogStore.getState().updateEntry({ ...entries[0], calories: 400, mealSlot: 'Lunch' })
    const after = useFoodLogStore.getState().entries
    expect(after.map((e) => e.id)).toEqual([1, 2])
    expect(after[0].mealSlot).toBe('Lunch')
    expect(sumMacros(useFoodLogStore.getState().entries).calories).toBe(650)
  })

  it('ignores an entry that is not in the list', () => {
    useFoodLogStore.getState().setDailyLog({ logDate: '2026-08-19', entries: [makeEntry(1, {})], total: sumMacros([]) })
    useFoodLogStore.getState().updateEntry(makeEntry(9, { calories: 5 }))
    expect(useFoodLogStore.getState().entries.map((e) => e.id)).toEqual([1])
  })
})
