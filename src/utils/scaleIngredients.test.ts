import { describe, it, expect } from 'vitest'
import { scaleIngredients, formatFraction, formatScaledQuantity, formatScaleLabel, scaleFactor } from '@/utils/scaleIngredients'
import type { Ingredient } from '@/types/Ingredient'
import type { Food } from '@/types/Food'

const food = { id: 1, name: 'Thing', calories: 100, protein: 0, carbs: 0, fat: 0, fiber: 0, servingSize: 1, servingUnit: 'g' } as Food
const ing = (quantity: number, servingUnit: string, calories = 100): Ingredient => ({ food, quantity, servingUnit, calories })

describe('scaleFactor', () => {
  it('is target over base', () => {
    expect(scaleFactor(6, 4)).toBe(1.5)
    expect(scaleFactor(4, 4)).toBe(1)
  })
  it('is 1 when the recipe has no usable serves', () => {
    expect(scaleFactor(3, null)).toBe(1)
    expect(scaleFactor(3, 0)).toBe(1)
  })
})

describe('formatFraction', () => {
  it('shows whole numbers as is', () => {
    expect(formatFraction(2)).toBe('2')
  })
  it('snaps to the nearest quarter, third or half', () => {
    expect(formatFraction(0.25)).toBe('¼')
    expect(formatFraction(0.5)).toBe('½')
    expect(formatFraction(0.75)).toBe('¾')
    expect(formatFraction(1 / 3)).toBe('⅓')
    expect(formatFraction(2 / 3)).toBe('⅔')
  })
  it('uses mixed numbers', () => {
    expect(formatFraction(1.5)).toBe('1½')
    expect(formatFraction(2 + 1 / 3)).toBe('2⅓')
    expect(formatFraction(3.7)).toBe('3⅔')
  })
  it('rounds up to the next whole when closest to it', () => {
    expect(formatFraction(7.9)).toBe('8')
  })
  it('shows the real decimal when a non-zero amount would round to 0', () => {
    expect(formatFraction(0.1)).toBe('0.1')
    expect(formatFraction(0.05)).toBe('0.05')
  })
  it('allows eighths when asked', () => {
    expect(formatFraction(0.125, { eighths: true })).toBe('⅛')
    expect(formatFraction(0.375, { eighths: true })).toBe('⅜')
    expect(formatFraction(0.625, { eighths: true })).toBe('⅝')
    expect(formatFraction(0.875, { eighths: true })).toBe('⅞')
  })
})

describe('formatScaledQuantity', () => {
  it('rounds grams to whole numbers from 10 g up', () => {
    expect(formatScaledQuantity(12.4, 'g')).toBe('12')
    expect(formatScaledQuantity(337.5, 'g')).toBe('338')
  })
  it('rounds grams to the nearest 0.5 below 10 g', () => {
    expect(formatScaledQuantity(7.3, 'g')).toBe('7.5')
    expect(formatScaledQuantity(7.1, 'g')).toBe('7')
    expect(formatScaledQuantity(0.1, 'g')).toBe('0.5')
  })
  it('shows up to 2 decimals, trailing zeros trimmed, for kg, l, oz, lb, ml and mg', () => {
    expect(formatScaledQuantity(2.3, 'kg')).toBe('2.3')
    expect(formatScaledQuantity(12.7, 'ml')).toBe('12.7')
    expect(formatScaledQuantity(1.456, 'oz')).toBe('1.46')
    expect(formatScaledQuantity(3, 'lb')).toBe('3')
    expect(formatScaledQuantity(0.5, 'l')).toBe('0.5')
    expect(formatScaledQuantity(250.004, 'mg')).toBe('250')
  })
  it('keeps eighths for amounts below 1 tsp or Tbs only', () => {
    expect(formatScaledQuantity(0.125, 'tsp')).toBe('⅛')
    expect(formatScaledQuantity(0.375, 'Tbs')).toBe('⅜')
    expect(formatScaledQuantity(1.125, 'tsp')).toBe('1')
    expect(formatScaledQuantity(0.125, 'cup')).toBe('0.13')
  })
  it('shows the decimal when a fraction unit amount would round to 0', () => {
    expect(formatScaledQuantity(0.05, 'cup')).toBe('0.05')
  })
  it('uses fractions for volume and count units', () => {
    expect(formatScaledQuantity(2 / 3, 'cup')).toBe('⅔')
    expect(formatScaledQuantity(3.25, 'fl-oz')).toBe('3¼')
    expect(formatScaledQuantity(1.5, 'cup')).toBe('1½')
    expect(formatScaledQuantity(0.75, 'tsp')).toBe('¾')
    expect(formatScaledQuantity(2.5, 'slice')).toBe('2½')
  })
})

describe('formatScaleLabel', () => {
  it('prints the factor with up to two decimals', () => {
    expect(formatScaleLabel(1.5)).toBe('(scaled ×1.5)')
    expect(formatScaleLabel(2)).toBe('(scaled ×2)')
    expect(formatScaleLabel(4 / 3)).toBe('(scaled ×1.33)')
  })
})

describe('scaleIngredients', () => {
  it('multiplies quantities by the factor without touching the input', () => {
    const input = [ing(2, 'cup')]
    const out = scaleIngredients(input, 1.5)
    expect(out[0].quantity).toBe(3)
    expect(input[0].quantity).toBe(2)
  })
  it('scales per-ingredient calories with the quantity', () => {
    expect(scaleIngredients([ing(2, 'cup', 120)], 2)[0].calories).toBe(240)
  })
  it('keeps units as written', () => {
    expect(scaleIngredients([ing(500, 'g')], 4)[0].servingUnit).toBe('g')
  })
  it('leaves to-taste and amount-less items unchanged', () => {
    const out = scaleIngredients([ing(0, 'g', 0), ing(NaN, 'g', 0)], 3)
    expect(out[0].quantity).toBe(0)
    expect(out[1].quantity).toBeNaN()
    expect(out[0].calories).toBe(0)
  })
  it('returns the ingredients unchanged at factor 1', () => {
    const input = [ing(2, 'cup')]
    expect(scaleIngredients(input, 1)).toEqual(input)
  })
})
