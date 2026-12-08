import { describe, it, expect, vi, beforeEach, Mock } from 'vitest'
import { POST } from './route'
import { fillPantryGapFromRecipe } from '@/lib/shoppingList'
import { getSessionUser } from '@/lib/auth'

vi.mock('@/lib/shoppingList', () => ({
  fillPantryGapFromRecipe: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({
  getSessionUser: vi.fn(),
}))

function postRequest(body: unknown) {
  return new Request('http://localhost/api/shopping-list/gap-fill', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  ;(getSessionUser as Mock).mockResolvedValue({ userId: 42, username: 'alice' })
})

describe('POST /api/shopping-list/gap-fill', () => {
  it('returns 401 when there is no session', async () => {
    (getSessionUser as Mock).mockResolvedValue(null)
    const res = await POST(postRequest({ recipeShortId: 'abc' }))
    expect(res.status).toBe(401)
  })

  it.each([
    ['not an array', 'rice'],
    ['bare Food ids', [7]],
    ['a missing unit', [{ foodId: 7 }]],
    ['a non-integer foodId', [{ foodId: 'x', unit: 'g' }]],
    ['an empty unit', [{ foodId: 7, unit: '' }]],
  ])('returns 400 when include is malformed (%s)', async (_label, include) => {
    const res = await POST(postRequest({ recipeShortId: 'abc', include }))
    expect(res.status).toBe(400)
    expect(fillPantryGapFromRecipe).not.toHaveBeenCalled()
  })

  it('returns 200 with the check list when a Gap-Fill Check is needed', async () => {
    const check = { needsCheck: true, missingCount: 4, check: [{ foodId: 7, name: 'Rice', amount: 0.5, unit: 'lb', fillLevel: 'almost_empty' }] }
    ;(fillPantryGapFromRecipe as Mock).mockResolvedValue(check)

    const res = await POST(postRequest({ recipeShortId: 'abc' }))

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(check)
    expect(fillPantryGapFromRecipe).toHaveBeenCalledWith(42, 'abc', { include: undefined })
  })

  it('returns 201 and passes include through when lines are written', async () => {
    ;(fillPantryGapFromRecipe as Mock).mockResolvedValue({ items: [], skippedFullyStocked: 0 })

    const res = await POST(postRequest({ recipeShortId: 'abc', include: [{ foodId: 7, unit: 'lb' }] }))

    expect(res.status).toBe(201)
    expect(fillPantryGapFromRecipe).toHaveBeenCalledWith(42, 'abc', { include: [{ foodId: 7, unit: 'lb' }] })
  })

  it('returns 404 when the recipe is not found', async () => {
    ;(fillPantryGapFromRecipe as Mock).mockResolvedValue(null)
    const res = await POST(postRequest({ recipeShortId: 'abc' }))
    expect(res.status).toBe(404)
  })
})
