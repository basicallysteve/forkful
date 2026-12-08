import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apiFillPantryGapFromRecipe } from './shoppingList'

function body(): Record<string, unknown> {
  const init = vi.mocked(global.fetch).mock.calls[0][1] as RequestInit
  return JSON.parse(init.body as string)
}

describe('apiFillPantryGapFromRecipe (#613)', () => {
  beforeEach(() => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true, status: 201, json: async () => ({ items: [], skippedFullyStocked: 2 }) } as Response)
  })

  it('omits include when it is not given', async () => {
    await apiFillPantryGapFromRecipe('abc12345')
    expect(body()).toEqual({ recipeShortId: 'abc12345' })
    expect('include' in body()).toBe(false)
  })

  it('sends an empty include when given []', async () => {
    await apiFillPantryGapFromRecipe('abc12345', [])
    expect(body()).toEqual({ recipeShortId: 'abc12345', include: [] })
  })

  it('sends the chosen (Food, unit) pairs', async () => {
    const include = [{ foodId: 3, unit: 'cup' }, { foodId: 3, unit: 'Tbs' }]
    await apiFillPantryGapFromRecipe('abc12345', include)
    expect(body().include).toEqual(include)
  })

  it('returns a Gap-Fill Check as is', async () => {
    const check = { needsCheck: true, missingCount: 1, check: [] }
    global.fetch = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => check } as Response)
    expect(await apiFillPantryGapFromRecipe('abc12345')).toEqual(check)
  })
})
