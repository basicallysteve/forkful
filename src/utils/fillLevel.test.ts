import { describe, it, expect } from 'vitest'
import { estimateForLevel, suggestLevel, suggestLevelForSizes, levelAfterUse, fillLevelLabel, levelChangeAfterUse } from './fillLevel'

describe('fillLevelLabel (#609)', () => {
  it('names each level for display', () => {
    expect(fillLevelLabel('full')).toBe('Full')
    expect(fillLevelLabel('partially_used')).toBe('Partially used')
    expect(fillLevelLabel('almost_empty')).toBe('Almost empty')
  })
})

describe('estimateForLevel', () => {
  it('returns the share of the original size for each level', () => {
    expect(estimateForLevel(16, 'full')).toBe(16)
    expect(estimateForLevel(16, 'partially_used')).toBe(8)
    expect(estimateForLevel(16, 'almost_empty')).toBe(2.4)
  })
})

describe('suggestLevel', () => {
  it('suggests full for an untouched item (current at or above the original size, #713)', () => {
    expect(suggestLevel(16, 16)).toBe('full')
    expect(suggestLevel(20, 16)).toBe('full')
  })
  it('suggests partially_used just under the original size', () => {
    expect(suggestLevel(12, 16)).toBe('partially_used')
    expect(suggestLevel(15.99, 16)).toBe('partially_used')
  })
  it('never suggests full when the original size is 0 or missing', () => {
    expect(suggestLevel(5, 0)).not.toBe('full')
    expect(suggestLevel(0, 0)).toBe('empty')
    expect(suggestLevel(5, Number.NaN)).not.toBe('full')
  })
  it('suggests partially_used above 25% of the original size', () => {
    expect(suggestLevel(5, 16)).toBe('partially_used')
  })
  it('suggests almost_empty at exactly 25% and below', () => {
    expect(suggestLevel(4, 16)).toBe('almost_empty')
    expect(suggestLevel(1, 16)).toBe('almost_empty')
  })
  it('suggests empty at 0 or less', () => {
    expect(suggestLevel(0, 16)).toBe('empty')
    expect(suggestLevel(-1, 16)).toBe('empty')
  })
})

describe('levelAfterUse', () => {
  it('drops a full item to partially_used, one step only', () => {
    expect(levelAfterUse('full', 12, 16)).toBe('partially_used')
    expect(levelAfterUse('full', 2, 16)).toBe('partially_used')
  })
  it('empties a full item that is used up', () => {
    expect(levelAfterUse('full', 0, 16)).toBe('empty')
  })
  it('suggests a level from the remaining share for partially_used and almost_empty items', () => {
    expect(levelAfterUse('partially_used', 6, 16)).toBe('partially_used')
    expect(levelAfterUse('partially_used', 3, 16)).toBe('almost_empty')
    expect(levelAfterUse('almost_empty', 0, 16)).toBe('empty')
  })
})

describe('a use never suggests full (#713)', () => {
  it('levelAfterUse and levelChangeAfterUse stay below full for any use that leaves less than the original', () => {
    for (const from of ['full', 'partially_used', 'almost_empty'] as const) {
      for (const left of [15.99, 12, 8, 4, 1]) {
        expect(levelAfterUse(from, left, 16)).not.toBe('full')
        expect(levelChangeAfterUse(from, left, 16)?.to).not.toBe('full')
      }
    }
  })
})

describe('levelChangeAfterUse (#608)', () => {
  it('drops a Full item to partially_used without a check', () => {
    expect(levelChangeAfterUse('full', 12, 16)).toEqual({ to: 'partially_used', needsCheck: false })
  })
  it('suggests a level for a Partially used item and asks for a check', () => {
    expect(levelChangeAfterUse('partially_used', 5, 16)).toEqual({ to: 'partially_used', needsCheck: true })
    expect(levelChangeAfterUse('partially_used', 2, 16)).toEqual({ to: 'almost_empty', needsCheck: true })
  })
  it('suggests a level for an Almost empty item and asks for a check', () => {
    expect(levelChangeAfterUse('almost_empty', 3, 16)).toEqual({ to: 'almost_empty', needsCheck: true })
  })
  it('returns null when nothing is left, whatever the level', () => {
    expect(levelChangeAfterUse('full', 0, 16)).toBeNull()
    expect(levelChangeAfterUse('partially_used', 0, 16)).toBeNull()
    expect(levelChangeAfterUse('almost_empty', 0, 16)).toBeNull()
  })
})

describe('suggestLevelForSizes (#713, units)', () => {
  it('converts current into the original unit before suggesting', () => {
    expect(suggestLevelForSizes({ size: 16, unit: 'g' }, { size: 16, unit: 'oz' })).toBe('almost_empty')
    expect(suggestLevelForSizes({ size: 1, unit: 'lb' }, { size: 16, unit: 'oz' })).toBe('full')
  })
  it('suggests full for the same unit at or above the original', () => {
    expect(suggestLevelForSizes({ size: 16, unit: 'oz' }, { size: 16, unit: 'oz' })).toBe('full')
  })
  it('never suggests full for units that cannot be converted, unless the units are equal', () => {
    expect(suggestLevelForSizes({ size: 16, unit: 'slice' }, { size: 16, unit: 'oz' })).not.toBe('full')
    expect(suggestLevelForSizes({ size: 16, unit: 'oz' }, { size: 16, unit: 'cup' })).not.toBe('full')
    expect(suggestLevelForSizes({ size: 12, unit: 'slice' }, { size: 12, unit: 'slice' })).toBe('full')
  })
})
