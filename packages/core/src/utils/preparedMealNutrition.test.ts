import { describe, it, expect } from 'vitest'
import { recipeTotalMacros, preparedMealServingMacros } from './preparedMealNutrition'
import type { Food } from '../types/Food'

const stew: Food = {
  id: 1, name: 'Stew', calories: 500, protein: 20, carbs: 40, fat: 10, fiber: 4,
  servingSize: 1, servingUnit: 'cup', measurements: [{ unit: 'cup' }],
}

describe('recipeTotalMacros', () => {
  it('sums every ingredient that resolves', () => {
    const total = recipeTotalMacros([{ source: stew, quantity: 4, unit: 'cup' }, { source: stew, quantity: 2, unit: 'cup' }])
    expect(total.calories).toBe(3000)
    expect(total.protein).toBe(120)
  })

  it('counts an ingredient whose unit cannot be resolved as zero, keeping the partial total', () => {
    const total = recipeTotalMacros([{ source: stew, quantity: 4, unit: 'cup' }, { source: stew, quantity: 1, unit: 'pinch' }])
    expect(total.calories).toBe(2000)
  })
})

describe('preparedMealServingMacros', () => {
  const total = { calories: 2000, protein: 80, carbs: 160, fat: 40, fiber: 16 }

  it('divides by the servings made, not by anything else', () => {
    expect(preparedMealServingMacros(total, 8, 2).calories).toBe(500)
    expect(preparedMealServingMacros(total, 4, 2).calories).toBe(1000)
  })

  it('rounds to two decimals', () => {
    expect(preparedMealServingMacros({ ...total, calories: 100 }, 3, 1).calories).toBe(33.33)
  })

  it('returns zeros when no servings were made', () => {
    expect(preparedMealServingMacros(total, 0, 2).calories).toBe(0)
  })
})
