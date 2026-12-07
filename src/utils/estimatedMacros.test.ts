import { describe, it, expect } from 'vitest'
import { parseEstimatedMacros, estimateFromInputs } from './estimatedMacros'

describe('parseEstimatedMacros upper bounds', () => {
  it('accepts calories at 99,999 and each gram macro at 9,999', () => {
    expect(parseEstimatedMacros({ calories: 99999, protein: 9999, carbs: 9999, fat: 9999, fiber: 9999 })).toEqual({
      calories: 99999, protein: 9999, carbs: 9999, fat: 9999, fiber: 9999,
    })
  })

  it('rejects calories just above 99,999, and absurd values', () => {
    expect(parseEstimatedMacros({ calories: 99999.01 })).toBeNull()
    expect(parseEstimatedMacros({ calories: 1e9 })).toBeNull()
    expect(parseEstimatedMacros({ calories: 1e30 })).toBeNull()
  })

  it.each(['protein', 'carbs', 'fat', 'fiber'])('rejects %s just above 9,999', (key) => {
    expect(parseEstimatedMacros({ calories: 100, [key]: 9999.01 })).toBeNull()
  })

  it('applies the same cap to the form text', () => {
    const base = { calories: '99999', protein: '', carbs: '', fat: '', fiber: '' }
    expect(estimateFromInputs(base)).not.toBeNull()
    expect(estimateFromInputs({ ...base, calories: '100000' })).toBeNull()
  })
})
