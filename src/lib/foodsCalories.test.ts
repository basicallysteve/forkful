import { describe, it, expect, vi, beforeEach } from 'vitest'

const set = vi.fn()
const values = vi.fn()
vi.mock('@/db', () => ({
  db: {
    select: () => ({ from: () => ({ where: async () => [] }) }),
    update: () => ({ set: (v: unknown) => { set(v); return { where: () => ({ returning: async () => [] }) } } }),
    insert: () => ({ values: (v: unknown) => { values(v); return { returning: async () => [] } } }),
  },
}))

import { updateFood } from './foods'
import { updateProduct, createProduct } from './products'

beforeEach(() => {
  set.mockReset()
  values.mockReset()
})

describe('calories are stored as whole numbers (#633)', () => {
  it('updateFood rounds a decimal to the nearest whole calorie', async () => {
    await updateFood(1, { calories: 119.5 })
    expect(set).toHaveBeenCalledWith({ calories: 120 })
  })

  it('updateFood keeps null (a Parent Food has no nutrition)', async () => {
    await updateFood(1, { calories: null })
    expect(set).toHaveBeenCalledWith({ calories: null })
  })

  it('updateFood accepts a numeric string and rejects junk', async () => {
    await updateFood(1, { calories: '119.4' as never })
    expect(set).toHaveBeenCalledWith({ calories: 119 })
    await expect(updateFood(1, { calories: 'abc' as never })).rejects.toThrow(/calories/i)
  })

  it.each([[-1], [NaN], [Infinity], [3e9]])('updateFood rejects %s without touching the database', async (calories) => {
    await expect(updateFood(1, { calories })).rejects.toThrow(/calories/i)
    expect(set).not.toHaveBeenCalled()
  })

  it('updateProduct rounds a decimal', async () => {
    await updateProduct(1, { calories: 119.5 })
    expect(set).toHaveBeenCalledWith({ calories: 120 })
  })

  it('createProduct rounds a decimal', async () => {
    await createProduct({ name: 'X', calories: 119.5, servingUnit: 'g' } as never).catch(() => undefined)
    expect(values).toHaveBeenCalledWith(expect.objectContaining({ calories: 120 }))
  })

  it('updateProduct rejects a negative value', async () => {
    await expect(updateProduct(1, { calories: -5 })).rejects.toThrow(/calories/i)
  })
})

describe('foodErrorResponse (#633)', () => {
  it('maps every FoodValidationError subclass to a 400 with its message, and ignores other errors', async () => {
    const { foodErrorResponse } = await import('./foodApiGuards')
    const { FoodHierarchyError } = await import('./foods')
    const { InvalidCaloriesError } = await import('./calories')
    const { FoodValidationError } = await import('./foodErrors')
    for (const err of [new FoodHierarchyError('Nope.'), new InvalidCaloriesError()]) {
      expect(err).toBeInstanceOf(FoodValidationError)
      const res = foodErrorResponse(err)
      expect(res?.status).toBe(400)
      expect(await res?.json()).toEqual({ error: err.message })
    }
    expect(foodErrorResponse(new Error('boom'))).toBeNull()
  })
})
