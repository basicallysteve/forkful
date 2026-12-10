import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/ai', () => ({ complete: vi.fn(), Models: {}, AIBudgetExhaustedError: class extends Error {} }))

import { mapPortionsToData } from './usda'

describe('mapPortionsToData with US gallon, quart and pint portions (#725)', () => {
  it.each([
    ['gallon', 3785.41],
    ['quart', 946.353],
    ['pint', 473.176],
    ['pt', 473.176],
  ])('derives a density from a 1 %s portion', (name, ml) => {
    const r = mapPortionsToData([{ amount: 1, gramWeight: ml * 1.03, measureUnit: { name } }])
    expect(r.density).toBeCloseTo(1.03, 2)
    expect(r.measurements).toEqual([])
  })
})
