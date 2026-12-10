import { describe, it, expect } from 'vitest'
import { sumMacros, ZERO_MACROS } from './macros'
import type { Macros } from '../types/FoodLogEntry'

const m = (calories: number, protein = 0, carbs = 0, fat = 0, fiber = 0): Macros => ({
  calories,
  protein,
  carbs,
  fat,
  fiber,
})

describe('sumMacros', () => {
  it('returns all zeros for empty input', () => {
    expect(sumMacros([])).toEqual({ calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 })
  })

  it('returns a fresh object, not the shared ZERO_MACROS constant', () => {
    const result = sumMacros([])
    expect(result).not.toBe(ZERO_MACROS)
    result.calories = 99
    expect(ZERO_MACROS.calories).toBe(0)
  })

  it('returns the single entry unchanged', () => {
    expect(sumMacros([m(100, 10, 20, 5, 3)])).toEqual(m(100, 10, 20, 5, 3))
  })

  it('sums each of the five macros independently', () => {
    expect(sumMacros([m(100, 10, 20, 5, 3), m(50, 1, 2, 3, 4)])).toEqual(m(150, 11, 22, 8, 7))
  })

  it('does not mutate its input', () => {
    const entries = [m(1, 2, 3, 4, 5)]
    sumMacros(entries)
    expect(entries).toEqual([m(1, 2, 3, 4, 5)])
  })

  it('removes binary float noise (0.1 + 0.2)', () => {
    expect(sumMacros([m(0.1), m(0.2)]).calories).toBe(0.3)
  })

  it('rounds to two decimal places', () => {
    expect(sumMacros([m(1.004)]).calories).toBe(1)
    expect(sumMacros([m(1.006)]).calories).toBe(1.01)
  })

  it('rounds after each addition, not only at the end', () => {
    // 0.004 three times: rounding each step gives 0, an end-only round would give 0.01.
    expect(sumMacros([m(0.004), m(0.004), m(0.004)]).calories).toBe(0)
  })

  it('handles negative values', () => {
    expect(sumMacros([m(100), m(-30)]).calories).toBe(70)
  })

  it('handles many entries', () => {
    const entries = Array.from({ length: 100 }, () => m(0.1))
    expect(sumMacros(entries).calories).toBe(10)
  })

  it('treats a null macro as zero', () => {
    const entry = { calories: null, protein: 5, carbs: 0, fat: 0, fiber: 0 } as unknown as Macros
    expect(sumMacros([entry, m(10)]).calories).toBe(10)
  })

  // NOTE: current behavior. A missing (undefined) macro poisons that field with NaN instead of counting as 0.
  it('turns a missing macro into NaN for that field only', () => {
    const entry = { protein: 5, carbs: 0, fat: 0, fiber: 0 } as unknown as Macros
    const result = sumMacros([entry, m(10, 1)])
    expect(result.calories).toBeNaN()
    expect(result.protein).toBe(6)
  })

  it('coerces a single string number', () => {
    const entry = { ...m(0), calories: '5' } as unknown as Macros
    expect(sumMacros([entry]).calories).toBe(5)
  })

  // NOTE: current behavior. Strings are concatenated by `+` before rounding ("5" then "3" gives "53"),
  // so string-typed macros (e.g. raw numeric columns) sum wrongly. Callers must pass numbers.
  it('concatenates, not adds, when several entries carry string numbers', () => {
    const a = { ...m(0), calories: '5' } as unknown as Macros
    const b = { ...m(0), calories: '3' } as unknown as Macros
    expect(sumMacros([a, b]).calories).toBe(53)
  })

  // NOTE: current behavior. Same concatenation when a string follows a numeric total.
  it('concatenates a string number onto an earlier numeric total', () => {
    const b = { ...m(0), calories: '3' } as unknown as Macros
    expect(sumMacros([m(5), b]).calories).toBe(53)
  })
})
