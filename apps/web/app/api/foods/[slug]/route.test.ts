import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockSession = vi.fn()
const mockGet = vi.fn()
const mockUpdate = vi.fn()

vi.mock('@/lib/auth', () => ({
  getSessionUser: () => mockSession(),
  isAdmin: (id: number) => id === 1,
}))
vi.mock('@/lib/foods', async () => {
  const { FoodValidationError } = await import('@/lib/foodErrors')
  class FoodHierarchyError extends FoodValidationError {}
  return {
    FoodHierarchyError,
    getFoodBySlug: (...a: unknown[]) => mockGet(...a),
    updateFood: (...a: unknown[]) => mockUpdate(...a),
    deleteFood: vi.fn(),
  }
})

import { PUT } from './route'
import { FoodHierarchyError } from '@/lib/foods'

const put = (body: unknown) =>
  PUT(new Request('http://x/api/foods/oats', { method: 'PUT', body: JSON.stringify(body) }), { params: Promise.resolve({ slug: 'oats' }) })

beforeEach(() => {
  mockSession.mockReset().mockResolvedValue({ userId: 2 })
  mockGet.mockReset().mockResolvedValue({ id: 5, name: 'Oats', isParent: false, calories: 100, protein: 1, carbs: 2, fat: 3, fiber: 4 })
  mockUpdate.mockReset().mockImplementation(async (id, d) => ({ id, ...d }))
})

describe('PUT /api/foods/[slug]', () => {
  it('still lets a non-admin edit a normal food', async () => {
    const res = await put({ name: 'Rolled Oats', calories: 120, protein: 5 })
    expect(res.status).toBe(200)
  })

  // apiUpdateFood PUTs the whole Food, so unchanged hierarchy fields must not count as a change.
  it('lets a non-admin save a whole food whose hierarchy fields are unchanged', async () => {
    mockGet.mockResolvedValue({ id: 5, name: 'Oats', isParent: false, parentFoodId: 3, calories: 100, protein: 1, carbs: 2, fat: 3, fiber: 4 })
    const res = await put({ name: 'Oats', isParent: false, parentFoodId: 3, defaultChildFoodId: null, calories: 100 })
    expect(res.status).toBe(200)
  })

  it('returns 403 when a non-admin detaches a food from its parent', async () => {
    mockGet.mockResolvedValue({ id: 5, name: 'Oats', isParent: false, parentFoodId: 3 })
    const res = await put({ parentFoodId: null })
    expect(res.status).toBe(403)
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('returns 403 when a non-admin sends isParent false for a stored Parent Food', async () => {
    mockGet.mockResolvedValue({ id: 5, name: 'Chicken', isParent: true, calories: null })
    const res = await put({ isParent: false })
    expect(res.status).toBe(403)
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it.each([
    ['isParent', { isParent: true }],
    ['parentFoodId', { parentFoodId: 3 }],
    ['defaultChildFoodId', { defaultChildFoodId: 3 }],
    ['null calories', { calories: null }],
    ['null protein', { protein: null }],
    ['null carbs', { carbs: null }],
    ['null fat', { fat: null }],
    ['null fiber', { fiber: null }],
  ])('returns 403 for a non-admin sending %s and updates nothing', async (_n, body) => {
    const res = await put(body)
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'Forbidden' })
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('lets an admin change the hierarchy fields', async () => {
    mockSession.mockResolvedValue({ userId: 1 })
    const res = await put({ parentFoodId: 3, defaultChildFoodId: null })
    expect(res.status).toBe(200)
    expect(mockUpdate).toHaveBeenCalledWith(5, { parentFoodId: 3, defaultChildFoodId: null })
  })

  it('returns 400 with the message for a FoodHierarchyError', async () => {
    mockSession.mockResolvedValue({ userId: 1 })
    mockUpdate.mockRejectedValue(new FoodHierarchyError('A food cannot be its own parent.'))
    const res = await put({ parentFoodId: 5 })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'A food cannot be its own parent.' })
  })

  it('returns 400 for a Postgres check violation', async () => {
    mockSession.mockResolvedValue({ userId: 1 })
    mockUpdate.mockRejectedValue(Object.assign(new Error('violates check'), { code: '23514', constraint_name: 'foods_nutrition_null_only_for_parent' }))
    const res = await put({ calories: null })
    expect(res.status).toBe(400)
  })
})
