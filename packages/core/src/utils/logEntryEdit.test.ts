import { describe, it, expect } from 'vitest'
import { planPantryChange, planPantryRestore, roundedMacrosFor } from './logEntryEdit'
import type { Food } from '../types/Food'

// 100 kcal per 100 g.
const oats: Food = {
  id: 1, name: 'Oats', calories: 100, protein: 10, carbs: 20, fat: 1.005, fiber: 3,
  servingSize: 100, servingUnit: 'g', measurements: [{ unit: 'g' }, { unit: 'scoop', gramsPerUnit: 80 }],
}

describe('roundedMacrosFor', () => {
  it('scales the current nutrition and rounds to two decimals', () => {
    expect(roundedMacrosFor(oats, 150, 'g')).toEqual({ calories: 150, protein: 15, carbs: 30, fat: 1.51, fiber: 4.5 })
  })
  it('is null when the unit cannot be resolved', () => {
    expect(roundedMacrosFor(oats, 1, 'slice')).toBeNull()
  })
})

describe('planPantryChange', () => {
  const pantry = (amount: number) => ({ amount, unit: 'g' })

  it('takes the extra when the amount goes up', () => {
    expect(planPantryChange(oats, { amount: 200, unit: 'g' }, { amount: 300, unit: 'g' }, pantry(450)))
      .toEqual({ delta: 100, newAmount: 350, shortBy: 0 })
  })

  it('puts the difference back when the amount goes down', () => {
    expect(planPantryChange(oats, { amount: 300, unit: 'g' }, { amount: 200, unit: 'g' }, pantry(350)))
      .toEqual({ delta: -100, newAmount: 450, shortBy: 0 })
  })

  it('takes what is left and reports the shortfall when the pantry is short', () => {
    expect(planPantryChange(oats, { amount: 200, unit: 'g' }, { amount: 300, unit: 'g' }, pantry(40)))
      .toEqual({ delta: 100, newAmount: 0, shortBy: 60 })
  })

  it('converts a changed unit into the pantry unit', () => {
    // 1 scoop = 80 g, so 200 g -> 2 scoops (160 g) gives 40 g back.
    expect(planPantryChange(oats, { amount: 200, unit: 'g' }, { amount: 2, unit: 'scoop' }, pantry(100)))
      .toEqual({ delta: -40, newAmount: 140, shortBy: 0 })
  })

  it('is null when a unit does not convert to the pantry unit', () => {
    expect(planPantryChange(oats, { amount: 200, unit: 'g' }, { amount: 2, unit: 'slice' }, pantry(100))).toBeNull()
  })
})

describe('planPantryRestore', () => {
  it('adds back the stored deduction as is', () => {
    expect(planPantryRestore({ deducted: 0.5, legacyAmount: null, current: 0, original: 2 })).toBe(0.5)
  })
  it('does not cap a stored deduction at the original size', () => {
    expect(planPantryRestore({ deducted: 1, legacyAmount: null, current: 2, original: 2 })).toBe(3)
  })
  it('puts back the recomputed amount for an entry logged before the amount was stored', () => {
    expect(planPantryRestore({ deducted: null, legacyAmount: 1, current: 0.5, original: 2 })).toBe(1.5)
  })
  it('caps a recomputed amount at the original size', () => {
    expect(planPantryRestore({ deducted: null, legacyAmount: 1, current: 1.5, original: 2 })).toBe(2)
  })
  it('never lowers a stock that is already above the original size', () => {
    expect(planPantryRestore({ deducted: null, legacyAmount: 1, current: 3, original: 2 })).toBe(3)
  })
  it('changes nothing when an old entry cannot be converted to the pantry unit', () => {
    expect(planPantryRestore({ deducted: null, legacyAmount: null, current: 1, original: 2 })).toBe(1)
  })
})
