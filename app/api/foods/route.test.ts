import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockSession = vi.fn()
const mockCreate = vi.fn()

vi.mock('@/lib/auth', () => ({
  getSessionUser: () => mockSession(),
  isAdmin: (id: number) => id === 1,
}))
vi.mock('@/lib/foods', async () => {
  const { FoodValidationError } = await import('@/lib/foodErrors')
  class FoodHierarchyError extends FoodValidationError {}
  return { FoodHierarchyError, getFoods: vi.fn(), createFood: (...a: unknown[]) => mockCreate(...a) }
})

import { POST } from './route'
import { FoodHierarchyError } from '@/lib/foods'

const normal = { name: 'Oats', calories: 100, protein: 1, carbs: 2, fat: 3, fiber: 4, servingSize: 1, servingUnit: 'g' }
const post = (body: unknown) => POST(new Request('http://x/api/foods', { method: 'POST', body: JSON.stringify(body) }))

beforeEach(() => {
  mockSession.mockReset().mockResolvedValue({ userId: 2 })
  mockCreate.mockReset().mockImplementation(async (d) => ({ id: 9, ...d }))
})

describe('POST /api/foods', () => {
  it('still creates a normal food for a non-admin', async () => {
    const res = await post(normal)
    expect(res.status).toBe(201)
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
  ])('returns 403 for a non-admin sending %s and creates nothing', async (_n, extra) => {
    const res = await post({ ...normal, ...extra })
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'Forbidden' })
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('lets an admin create a Parent Food', async () => {
    mockSession.mockResolvedValue({ userId: 1 })
    const res = await post({ name: 'Chicken', isParent: true, calories: null, protein: null, carbs: null, fat: null, fiber: null })
    expect(res.status).toBe(201)
  })

  it('returns 400 with the message for a FoodHierarchyError', async () => {
    mockSession.mockResolvedValue({ userId: 1 })
    mockCreate.mockRejectedValue(new FoodHierarchyError('A Parent Food cannot have a parent.'))
    const res = await post({ ...normal, isParent: true, parentFoodId: 4 })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'A Parent Food cannot have a parent.' })
  })

  it.each(['foods_parent_has_no_parent', 'foods_nutrition_null_only_for_parent'])(
    'returns 400 for a Postgres check violation on %s',
    async (constraint) => {
      mockSession.mockResolvedValue({ userId: 1 })
      mockCreate.mockRejectedValue(Object.assign(new Error('violates check'), { code: '23514', constraint_name: constraint }))
      const res = await post({ ...normal, isParent: true })
      expect(res.status).toBe(400)
      expect((await res.json()).error).toBeTruthy()
    },
  )

  it('returns 400 when the check violation is wrapped as a cause', async () => {
    mockSession.mockResolvedValue({ userId: 1 })
    const cause = Object.assign(new Error('violates check'), { code: '23514', constraint_name: 'foods_parent_has_no_parent' })
    mockCreate.mockRejectedValue(new Error('Failed query', { cause }))
    const res = await post({ ...normal, isParent: true })
    expect(res.status).toBe(400)
  })
})
