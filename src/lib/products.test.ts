import { describe, it, expect, vi, beforeEach } from 'vitest'

const set = vi.fn()
vi.mock('@/db', () => ({
  db: { update: () => ({ set: (v: unknown) => { set(v); return { where: () => ({ returning: async () => [] }) } } }) },
}))

import { updateProduct } from './products'

beforeEach(() => set.mockReset())

describe('updateProduct nutrition nulls', () => {
  it('writes 0 for a null macro instead of the string "null", like createProduct', async () => {
    await updateProduct(1, { calories: null, protein: null, carbs: null, fat: null, fiber: null })
    expect(set).toHaveBeenCalledWith({ calories: 0, protein: '0', carbs: '0', fat: '0', fiber: '0' })
  })

  it('keeps real values', async () => {
    await updateProduct(1, { protein: 2.5 })
    expect(set).toHaveBeenCalledWith({ protein: '2.5' })
  })
})
