import { describe, it, expect } from 'vitest'
import { hasNoComputedNutrition } from './nutritionStatus'

const zero = { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 }

describe('hasNoComputedNutrition', () => {
  it('is true for an incomplete entry whose calories and macros are all 0', () => {
    expect(hasNoComputedNutrition({ nutritionStatus: 'incomplete', ...zero })).toBe(true)
  })

  it('is false for an incomplete entry with partial calories', () => {
    expect(hasNoComputedNutrition({ nutritionStatus: 'incomplete', ...zero, calories: 500 })).toBe(false)
  })

  it('is false for an incomplete entry with only a macro computed', () => {
    expect(hasNoComputedNutrition({ nutritionStatus: 'incomplete', ...zero, protein: 3 })).toBe(false)
  })

  it('is false for complete and estimated entries, even at 0 kcal', () => {
    expect(hasNoComputedNutrition({ nutritionStatus: 'complete', ...zero })).toBe(false)
    expect(hasNoComputedNutrition({ nutritionStatus: 'estimated', ...zero })).toBe(false)
  })
})
