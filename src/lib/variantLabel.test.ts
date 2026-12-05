import { describe, it, expect } from 'vitest'
import { variantLabel } from './variantLabel'

describe('variantLabel (#574)', () => {
  it('returns no label for one variant or a missing count', () => {
    expect(variantLabel(1)).toBeNull()
    expect(variantLabel(undefined)).toBeNull()
  })

  it('returns "N variants" from 2 to 10', () => {
    expect(variantLabel(2)).toBe('2 variants')
    expect(variantLabel(10)).toBe('10 variants')
  })

  it('caps larger counts as "10 or more variants"', () => {
    expect(variantLabel(11)).toBe('10 or more variants')
    expect(variantLabel(500)).toBe('10 or more variants')
  })
})
