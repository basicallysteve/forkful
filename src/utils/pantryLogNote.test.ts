import { describe, it, expect } from 'vitest'
import { pantryExpiryNote, pantryLeftText, lastEnteredNote, pantryInText } from './pantryLogNote'

describe('Fill Level wording (#609)', () => {
  it('shows the level label instead of an amount for a Fill Level item', () => {
    expect(pantryLeftText(8, 'oz', 'partially_used')).toBe('Partially used')
    expect(pantryLeftText(8, 'oz', 'full')).toBe('Full')
    expect(pantryLeftText(1.2, 'oz', 'almost_empty')).toBe('Almost empty')
    expect(pantryInText(8, 'oz', 'partially_used')).toBe('Partially used')
  })

  it('keeps the amount for an Exact item (null or no level)', () => {
    expect(pantryLeftText(2, 'cup', null)).toBe('2 cups left')
    expect(pantryLeftText(2, 'cup')).toBe('2 cups left')
    expect(pantryInText(3, 'cup', null)).toBe('3 cups in pantry')
  })
})

// Local noon on 2026-12-04, so the day does not change across time zones.
const TODAY = new Date(2026, 11, 4, 12, 0, 0)

describe('pantryExpiryNote', () => {
  it('says Frozen for a frozen item, whatever its date', () => {
    expect(pantryExpiryNote('2020-01-01T00:00:00.000Z', true, TODAY)).toBe('Frozen')
    expect(pantryExpiryNote(null, true, TODAY)).toBe('Frozen')
  })

  it('has no note when there is no expiry date', () => {
    expect(pantryExpiryNote(null, false, TODAY)).toBeNull()
  })

  it('counts days ahead', () => {
    expect(pantryExpiryNote('2026-12-07T00:00:00.000Z', false, TODAY)).toBe('expires in 3 days')
    expect(pantryExpiryNote('2026-12-05T00:00:00.000Z', false, TODAY)).toBe('expires tomorrow')
    expect(pantryExpiryNote('2026-12-04T00:00:00.000Z', false, TODAY)).toBe('expires today')
  })

  it('counts days past, for an expired item that can still be logged', () => {
    expect(pantryExpiryNote('2026-12-01T00:00:00.000Z', false, TODAY)).toBe('Expired 3 days ago')
    expect(pantryExpiryNote('2026-12-03T00:00:00.000Z', false, TODAY)).toBe('Expired yesterday')
  })
})

describe('pantryLeftText', () => {
  it('writes the amount left with the unit named in full', () => {
    expect(pantryLeftText(2, 'cup')).toBe('2 cups left')
    expect(pantryLeftText(2, 'loaf')).toBe('2 loaves left')
    expect(pantryLeftText(250, 'g')).toBe('250 grams left')
  })

  it('keeps the singular for exactly one', () => {
    expect(pantryLeftText(1, 'cup')).toBe('1 cup left')
    expect(pantryLeftText(1, 'slice')).toBe('1 slice left')
  })

  it('leaves the unit out when there is none', () => {
    expect(pantryLeftText(1.5, null)).toBe('1.5 left')
  })
})

describe('lastEnteredNote', () => {
  it('says today, yesterday and N days ago from the entry day', () => {
    expect(lastEnteredNote(2, 'cup', '2026-12-04', '2026-12-04')).toBe('Last entered: 2 cups · today')
    expect(lastEnteredNote(2, 'cup', '2026-12-03', '2026-12-04')).toBe('Last entered: 2 cups · yesterday')
    expect(lastEnteredNote(2, 'cup', '2026-12-01', '2026-12-04')).toBe('Last entered: 2 cups · 3 days ago')
    expect(lastEnteredNote(2, 'cup', '2026-11-04', '2026-12-04')).toBe('Last entered: 2 cups · 30 days ago')
  })

  it('keeps the unit as stored at exactly 1', () => {
    expect(lastEnteredNote(1, 'cup', '2026-12-03', '2026-12-04')).toBe('Last entered: 1 cup · yesterday')
  })

  it('has no note for a zero amount (legacy rows)', () => {
    expect(lastEnteredNote(0, 'g', '2026-12-03', '2026-12-04')).toBeNull()
  })

  it('treats an entry day after the local today as today', () => {
    expect(lastEnteredNote(2, 'cup', '2026-12-05', '2026-12-04')).toBe('Last entered: 2 cups · today')
  })
})

describe('pantryInText', () => {
  it('says what is left in the pantry', () => {
    expect(pantryInText(3, 'cup')).toBe('3 cups in pantry')
    expect(pantryInText(1, 'cup')).toBe('1 cup in pantry')
  })
})
