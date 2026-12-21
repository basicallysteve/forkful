import { describe, it, expect, vi, beforeEach, Mock } from 'vitest'
import { POST } from './route'
import { getSessionUser } from '@/lib/auth'
import { createFoodLogEntry, createPreparedMealLogEntry } from '@/lib/foodLog'
import { DomainError } from '@/lib/http/errors'

vi.mock('@/lib/auth', () => ({ getSessionUser: vi.fn() }))
vi.mock('@/lib/foodLog', () => ({ createFoodLogEntry: vi.fn(), createPreparedMealLogEntry: vi.fn(), getDailyLog: vi.fn() }))
vi.mock('@/lib/TaskRunner', () => ({
  taskRunner: { run: vi.fn((fn: () => unknown) => fn()) },
}))

function post(extra: Record<string, unknown>) {
  return POST(new Request('http://localhost/api/log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ foodId: 1, amount: 2, unit: 'g', logDate: '2026-11-16', mealSlot: 'Breakfast', ...extra }),
  }))
}

describe('POST /api/log mealSlot', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (getSessionUser as Mock).mockResolvedValue({ userId: 7 });
    (createFoodLogEntry as Mock).mockResolvedValue({ id: 1 })
  })

  it.each([
    ['empty', ''],
    ['whitespace only', '   '],
    ['over 50 characters', 'a'.repeat(51)],
    ['not a string', 123],
  ])('returns 400 for a mealSlot that is %s', async (_label, value) => {
    const res = await post({ mealSlot: value })
    expect(res.status).toBe(400)
    expect(createFoodLogEntry).not.toHaveBeenCalled()
  })

  it('returns 201 and passes the trimmed slot through', async () => {
    const res = await post({ mealSlot: '  Brunch ' })
    expect(res.status).toBe(201)
    expect(createFoodLogEntry).toHaveBeenCalledWith(expect.objectContaining({ mealSlot: 'Brunch' }))
  })

  it('accepts exactly 50 characters', async () => {
    const res = await post({ mealSlot: 'a'.repeat(50) })
    expect(res.status).toBe(201)
  })

  it.each([['omitted', { mealSlot: undefined }], ['null', { mealSlot: null }]])('returns 400 with a clear message when mealSlot is %s', async (_l, extra) => {
    const res = await post(extra)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('mealSlot is required: a 1-50 character Meal Slot label')
    expect(createFoodLogEntry).not.toHaveBeenCalled()
    expect(createPreparedMealLogEntry).not.toHaveBeenCalled()
  })

  it('returns 400 for a prepared meal entry with no mealSlot', async () => {
    const res = await post({ sourceType: 'prepared_meal', foodId: undefined, pantryItemId: 3, mealSlot: undefined })
    expect(res.status).toBe(400)
    expect(createPreparedMealLogEntry).not.toHaveBeenCalled()
  })

  it('still accepts a label that is not in the User current set', async () => {
    const res = await post({ mealSlot: 'Midnight snack' })
    expect(res.status).toBe(201)
  })
})

describe('POST /api/log product source', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (getSessionUser as Mock).mockResolvedValue({ userId: 7 });
    (createFoodLogEntry as Mock).mockResolvedValue({ id: 1 })
  })

  function postRaw(body: Record<string, unknown>) {
    return POST(new Request('http://localhost/api/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: 2, unit: 'g', logDate: '2026-11-16', mealSlot: 'Breakfast', ...body }),
    }))
  }

  it('passes a productId through to createFoodLogEntry and returns 201', async () => {
    const res = await postRaw({ sourceType: 'product', productId: 5 })
    expect(res.status).toBe(201)
    expect(createFoodLogEntry).toHaveBeenCalledWith(expect.objectContaining({ productId: 5 }))
  })

  it('returns 400 when both foodId and productId are sent', async () => {
    const res = await postRaw({ foodId: 1, productId: 5 })
    expect(res.status).toBe(400)
    expect(createFoodLogEntry).not.toHaveBeenCalled()
  })

  it('returns 400 for sourceType product without a valid productId', async () => {
    const res = await postRaw({ sourceType: 'product', productId: 'x' })
    expect(res.status).toBe(400)
    expect(createFoodLogEntry).not.toHaveBeenCalled()
  })

  it('returns 404 when the product is not found', async () => {
    (createFoodLogEntry as Mock).mockRejectedValue(new DomainError('not_found', 'Product not found'))
    const res = await postRaw({ sourceType: 'product', productId: 5 })
    expect(res.status).toBe(404)
  })

  it('returns 400 "Invalid unit" for a unit the product does not offer', async () => {
    (createFoodLogEntry as Mock).mockRejectedValue(new DomainError('invalid', 'Invalid unit'))
    const res = await postRaw({ sourceType: 'product', productId: 5 })
    expect(res.status).toBe(400)
  })

  it.each([
    ['food with only a productId', { sourceType: 'food', productId: 5 }],
    ['product with only a foodId', { sourceType: 'product', foodId: 1 }],
    ['an omitted sourceType (food) with only a productId', { productId: 5 }],
    ['an unknown sourceType', { sourceType: 'prepared_meal', foodId: 1 }],
  ])('returns 400 for %s', async (_label, body) => {
    const res = await postRaw(body)
    expect(res.status).toBe(400)
    expect(createFoodLogEntry).not.toHaveBeenCalled()
  })

  it('keeps an omitted sourceType working as food', async () => {
    const res = await postRaw({ foodId: 1 })
    expect(res.status).toBe(201)
    expect(createFoodLogEntry).toHaveBeenCalledWith(expect.objectContaining({ foodId: 1 }))
  })
})

describe('POST /api/log prepared_meal with no servings made', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (getSessionUser as Mock).mockResolvedValue({ userId: 7 });
    (createPreparedMealLogEntry as Mock).mockRejectedValue(new DomainError('invalid', 'This prepared meal has no servings made. Edit it in your pantry before logging it.'))
  })

  it('returns a 400 with a clear message instead of logging 0 kcal', async () => {
    const res = await POST(new Request('http://localhost/api/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceType: 'prepared_meal', pantryItemId: 3, amount: 2, unit: 'serving', logDate: '2026-11-16', mealSlot: 'Breakfast' }),
    }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toContain('servings made')
  })
})

describe('POST /api/log pantryRemainingAmount (#565 slice B)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (getSessionUser as Mock).mockResolvedValue({ userId: 7 });
    (createFoodLogEntry as Mock).mockResolvedValue({ id: 1 });
    (createPreparedMealLogEntry as Mock).mockResolvedValue({ id: 2 })
  })

  it.each([
    ['negative', -1],
    ['a string', '1'],
    ['null-like text', 'abc'],
    ['an object', {}],
    ['very large', 1e12],
    ['Infinity as a string', 'Infinity'],
  ])('returns 400 for a remaining amount that is %s', async (_label, value) => {
    const res = await post({ pantryItemId: 3, pantryRemainingAmount: value })
    expect(res.status).toBe(400)
    expect(createFoodLogEntry).not.toHaveBeenCalled()
  })

  it('returns 400 when a remaining amount is sent without a pantry item', async () => {
    const res = await post({ pantryRemainingAmount: 1 })
    expect(res.status).toBe(400)
    expect(createFoodLogEntry).not.toHaveBeenCalled()
  })

  it('passes a valid remaining amount (including 0) to the Food log entry', async () => {
    expect((await post({ pantryItemId: 3, pantryRemainingAmount: 0.5 })).status).toBe(201)
    expect(createFoodLogEntry).toHaveBeenCalledWith(expect.objectContaining({ pantryItemId: 3, pantryRemainingAmount: 0.5 }))
    expect((await post({ pantryItemId: 3, pantryRemainingAmount: 0 })).status).toBe(201)
    expect(createFoodLogEntry).toHaveBeenLastCalledWith(expect.objectContaining({ pantryRemainingAmount: 0 }))
  })

  it('passes it to the Prepared Meal log entry', async () => {
    const res = await post({ sourceType: 'prepared_meal', foodId: undefined, pantryItemId: 3, unit: 'serving', pantryRemainingAmount: 2 })
    expect(res.status).toBe(201)
    expect(createPreparedMealLogEntry).toHaveBeenCalledWith(expect.objectContaining({ pantryItemId: 3, pantryRemainingAmount: 2 }))
  })

  it('leaves it undefined when not sent', async () => {
    await post({ pantryItemId: 3 })
    expect(createFoodLogEntry).toHaveBeenCalledWith(expect.objectContaining({ pantryRemainingAmount: undefined }))
  })
})
