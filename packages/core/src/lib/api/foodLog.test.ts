import { describe, it, expect, vi } from 'vitest'
import { apiFetchDailyLog, apiCreateFoodLogEntry, apiDeleteFoodLogEntry, apiRestoreFoodLogEntry, apiUpdateFoodLogEntry } from './foodLog'
import { UnauthorizedError } from './errors'

describe('apiFetchDailyLog server errors (#497 seam)', () => {
  it('carries the server { error } message on a 500', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ error: 'Database is down' }), { status: 500 }))
    const err = await apiFetchDailyLog('2026-11-12').catch((e) => e)
    expect(err.message).toBe('Database is down')
  })
})

describe('food log API 401 handling', () => {
  it('apiFetchDailyLog throws UnauthorizedError on 401', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('{}', { status: 401 }))
    await expect(apiFetchDailyLog('2026-11-12')).rejects.toBeInstanceOf(UnauthorizedError)
  })

  it('apiFetchDailyLog still throws a plain error on 500', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('{}', { status: 500 }))
    const err = await apiFetchDailyLog('2026-11-12').catch((e) => e)
    expect(err).toBeInstanceOf(Error)
    expect(err).not.toBeInstanceOf(UnauthorizedError)
  })

  it('apiCreateFoodLogEntry throws UnauthorizedError on 401', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('{}', { status: 401 }))
    await expect(
      apiCreateFoodLogEntry({ foodId: 1, amount: 1, unit: 'g', logDate: '2026-11-12', mealSlot: 'Breakfast' }),
    ).rejects.toBeInstanceOf(UnauthorizedError)
  })

  it('apiCreateFoodLogEntry sends the meal slot', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ id: 1, mealSlot: 'Brunch', dateAdded: '2026-11-12T10:00:00Z' }), { status: 201 }))
    const entry = await apiCreateFoodLogEntry({ foodId: 1, amount: 1, unit: 'g', logDate: '2026-11-12', mealSlot: 'Brunch' })
    const body = JSON.parse(vi.mocked(fetch).mock.calls.at(-1)![1]!.body as string)
    expect(body.mealSlot).toBe('Brunch')
    expect(entry.mealSlot).toBe('Brunch')
  })
})

describe('food log delete and restore wrappers', () => {
  it('apiDeleteFoodLogEntry sends DELETE to the entry', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 204 }))
    await apiDeleteFoodLogEntry(5)
    const [url, init] = vi.mocked(fetch).mock.calls.at(-1)!
    expect(url).toBe('/api/log/5')
    expect(init?.method).toBe('DELETE')
  })

  it('apiDeleteFoodLogEntry throws UnauthorizedError on 401 and an error on 404', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('{}', { status: 401 }))
    await expect(apiDeleteFoodLogEntry(5)).rejects.toBeInstanceOf(UnauthorizedError)
    vi.mocked(fetch).mockResolvedValueOnce(new Response('{}', { status: 404 }))
    await expect(apiDeleteFoodLogEntry(5)).rejects.toBeInstanceOf(Error)
  })

  it('apiRestoreFoodLogEntry POSTs to /restore and parses the entry dates', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ id: 5, dateAdded: '2026-11-12T10:00:00Z' }), { status: 200 }))
    const entry = await apiRestoreFoodLogEntry(5)
    const [url, init] = vi.mocked(fetch).mock.calls.at(-1)!
    expect(url).toBe('/api/log/5/restore')
    expect(init?.method).toBe('POST')
    expect(entry.dateAdded).toBeInstanceOf(Date)
  })
})

describe('apiCreateFoodLogEntry cleared pantry items (#555)', () => {
  it('returns the pantry items the log used up', async () => {
    const cleared = [{ id: 4, name: 'Oat Milk' }]
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ id: 1, dateAdded: '2026-12-03T10:00:00Z', clearedPantryItems: cleared }), { status: 201 }))
    const entry = await apiCreateFoodLogEntry({ foodId: 1, amount: 1, unit: 'g', logDate: '2026-12-03', mealSlot: 'Breakfast', pantryItemId: 4 })
    expect(entry.clearedPantryItems).toEqual(cleared)
  })
})

describe('apiCreateFoodLogEntry level changes (#610)', () => {
  it('returns levelChanges alongside the entry without leaving them or the cleared list on the entry', async () => {
    const levelChanges = [{ pantryItemId: 3, name: 'Olive Oil', from: 'partially_used', to: 'almost_empty', needsCheck: true }]
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ id: 1, dateAdded: '2026-12-03T10:00:00Z', clearedPantryItems: [], levelChanges }), { status: 201 }))
    const { clearedPantryItems, levelChanges: returned, ...entry } = await apiCreateFoodLogEntry({ foodId: 1, amount: 1, unit: 'g', logDate: '2026-12-03', mealSlot: 'Breakfast', pantryItemId: 3 })
    expect(returned).toEqual(levelChanges)
    expect(clearedPantryItems).toEqual([])
    expect(entry).not.toHaveProperty('levelChanges')
    expect(entry).not.toHaveProperty('clearedPantryItems')
  })

  it('defaults levelChanges to an empty list', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ id: 1, dateAdded: '2026-12-03T10:00:00Z' }), { status: 201 }))
    const entry = await apiCreateFoodLogEntry({ foodId: 1, amount: 1, unit: 'g', logDate: '2026-12-03', mealSlot: 'Breakfast' })
    expect(entry.levelChanges).toEqual([])
  })
})

describe('apiUpdateFoodLogEntry', () => {
  it('PATCHes the entry with the fields and returns it with the pantry side effects, dates parsed', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ id: 5, amount: 300, dateAdded: '2026-12-09T10:00:00Z', clearedPantryItems: [{ id: 9, name: 'Oats' }], levelChanges: [] }), { status: 200 }))
    const entry = await apiUpdateFoodLogEntry(5, { amount: 300, unit: 'g', updatePantry: true })
    const [url, init] = vi.mocked(fetch).mock.calls.at(-1)!
    expect(url).toBe('/api/log/5')
    expect(init?.method).toBe('PATCH')
    expect(JSON.parse(init?.body as string)).toEqual({ amount: 300, unit: 'g', updatePantry: true })
    expect(entry.dateAdded).toBeInstanceOf(Date)
    expect(entry.clearedPantryItems).toEqual([{ id: 9, name: 'Oats' }])
    expect(entry.levelChanges).toEqual([])
  })

  it('throws UnauthorizedError on 401 and an HttpError carrying the status on 404', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('{}', { status: 401 }))
    await expect(apiUpdateFoodLogEntry(5, { mealSlot: 'Lunch' })).rejects.toBeInstanceOf(UnauthorizedError)
    vi.mocked(fetch).mockResolvedValueOnce(new Response('{}', { status: 404 }))
    const err = await apiUpdateFoodLogEntry(5, { mealSlot: 'Lunch' }).catch((e) => e)
    expect((err as { status?: number }).status).toBe(404)
  })

  it('carries the server message and kind on a 400, so the dialog can show it', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ error: 'amount can be at most 1,000,000' }), { status: 400 }))
    const err = await apiUpdateFoodLogEntry(5, { amount: 99999999999 }).catch((e) => e)
    expect((err as Error).message).toBe('amount can be at most 1,000,000')
    expect((err as { kind?: string }).kind).toBe('invalid')
  })
})
