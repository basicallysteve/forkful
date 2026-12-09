import { describe, it, expect } from 'vitest'
import { groupEntriesBySlot, pickSlotForTime, formatClockTime } from './mealSlots'
import type { FoodLogEntry } from '../types/FoodLogEntry'

function entry(id: number, mealSlot: string): FoodLogEntry {
  return {
    id, sourceType: 'food', foodId: 1, food: null, productId: null, product: null, nutritionStatus: 'complete', amount: 1, unit: 'g',
    calories: 10, protein: 1, carbs: 1, fat: 1, fiber: 1,
    logDate: '2026-11-16', dateAdded: new Date(2026, 10, 16, 8, id), mealSlot,
  }
}

describe('groupEntriesBySlot', () => {
  it('returns one group per configured slot, in the configured order, even when empty', () => {
    const groups = groupEntriesBySlot([entry(1, 'Brunch'), entry(2, 'Breakfast')], ['Breakfast', 'Brunch'])
    expect(groups.map((g) => g.label)).toEqual(['Breakfast', 'Brunch'])
    expect(groups[0].entries.map((e) => e.id)).toEqual([2])
    expect(groups[1].entries.map((e) => e.id)).toEqual([1])
  })

  it('follows a reordered slot list rather than a fixed order', () => {
    const groups = groupEntriesBySlot([], ['Dinner', 'Breakfast'])
    expect(groups.map((g) => g.label)).toEqual(['Dinner', 'Breakfast'])
  })

  it('puts entries whose label is no longer a slot under Other, after the slots', () => {
    const groups = groupEntriesBySlot([entry(1, 'Elevenses'), entry(2, 'Breakfast')], ['Breakfast'])
    expect(groups.map((g) => g.label)).toEqual(['Breakfast', 'Other'])
    expect(groups[1].kind).toBe('other')
    expect(groups[1].entries.map((e) => e.id)).toEqual([1])
  })

  it('has no Unsorted group: a slot is required, so only slot and other groups exist', () => {
    // A legacy slot-less row (cast: the type no longer allows it) must not resurrect an Unsorted group.
    const groups = groupEntriesBySlot([entry(1, null as unknown as string), entry(2, 'Elevenses')], ['Breakfast'])
    expect(groups.map((g) => g.label)).not.toContain('Unsorted')
    expect(groups.map((g) => g.kind).every((k) => k === 'slot' || k === 'other')).toBe(true)
  })

  it('omits Other when it would be empty', () => {
    const groups = groupEntriesBySlot([entry(1, 'Breakfast')], ['Breakfast'])
    expect(groups.map((g) => g.label)).toEqual(['Breakfast'])
  })

  it('never drops entries when the slot list is empty', () => {
    const groups = groupEntriesBySlot([entry(1, 'Dinner'), entry(2, 'Lunch')], [])
    expect(groups.flatMap((g) => g.entries.map((e) => e.id)).sort()).toEqual([1, 2])
  })

  it('keeps a renamed slot label on past entries (shown under Other), never rewriting it', () => {
    const groups = groupEntriesBySlot([entry(1, 'Lunch')], ['Midday'])
    const other = groups.find((g) => g.kind === 'other')!
    expect(other.entries[0].mealSlot).toBe('Lunch')
  })
})

describe('pickSlotForTime (#638)', () => {
  const at = (h: number, m = 0) => new Date(2026, 11, 8, h, m)
  const defaults = ['Breakfast', 'Lunch', 'Dinner', 'Snack']

  it.each([
    [4, 0, 'Breakfast'], [10, 59, 'Breakfast'],
    [11, 0, 'Lunch'], [15, 59, 'Lunch'],
    [16, 0, 'Dinner'], [20, 59, 'Dinner'],
    [21, 0, 'Snack'], [23, 30, 'Snack'], [0, 0, 'Snack'], [3, 59, 'Snack'],
  ])('default slots at %i:%i pick %s', (h, m, expected) => {
    expect(pickSlotForTime(defaults, at(h, m))).toBe(expected)
  })

  it('matches default names case-insensitively and returns the user spelling', () => {
    expect(pickSlotForTime(['snack', 'LUNCH'], at(12))).toBe('LUNCH')
  })

  it('uses position when the default name is missing', () => {
    const custom = ['Early', 'Midday', 'Evening', 'Late']
    expect(pickSlotForTime(custom, at(8))).toBe('Early')
    expect(pickSlotForTime(custom, at(12))).toBe('Midday')
    expect(pickSlotForTime(custom, at(18))).toBe('Evening')
    expect(pickSlotForTime(custom, at(22))).toBe('Late')
  })

  it('uses the last slot when there are fewer slots than the band position', () => {
    expect(pickSlotForTime(['Meal', 'Other'], at(18))).toBe('Other')
    expect(pickSlotForTime(['Only'], at(22))).toBe('Only')
    expect(pickSlotForTime(['Only'], at(8))).toBe('Only')
  })

  it('returns null when there are no slots', () => {
    expect(pickSlotForTime([], at(8))).toBeNull()
  })
})

describe('formatClockTime (#638)', () => {
  it('formats h:mm AM/PM explicitly', () => {
    expect(formatClockTime(new Date(2026, 11, 8, 12, 40))).toBe('12:40 PM')
    expect(formatClockTime(new Date(2026, 11, 8, 0, 5))).toBe('12:05 AM')
    expect(formatClockTime(new Date(2026, 11, 8, 9, 7))).toBe('9:07 AM')
    expect(formatClockTime(new Date(2026, 11, 8, 23, 59))).toBe('11:59 PM')
  })
})
