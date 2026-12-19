import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  apiFetchPantryItems,
  apiFetchPantryItem,
  apiCreatePantryItem,
  apiUpdatePantryItem,
  apiDeletePantryItem,
  apiDeletePantryItems,
  apiUpdatePantryItemWithCleared,
  apiPrepareMeal,
  apiRestorePantryItem,
} from './pantry'
import type { PantryItem } from '../../types/PantryItem'

const mockFood = { id: 1, name: 'Chicken Breast', calories: 165, protein: 31, carbs: 0, fat: 3.6, fiber: 0, servingSize: 100, servingUnit: 'g', measurements: [{ unit: 'g' }, { unit: 'oz' }] }

// Raw shape returned by the API (dates as ISO strings, as JSON serialization produces)
const mockRawItem = {
  id: 1,
  sourceType: 'food' as const,
  food: mockFood,
  originalSize: { size: 16, unit: 'oz' },
  currentSize: { size: 8, unit: 'oz' },
  expirationDate: '2026-12-31T00:00:00.000Z',
  addedDate: '2026-01-01T00:00:00.000Z',
  status: 'good' as const,
  frozenDate: null,
}

// Parsed shape the API client should return (dates as Date objects)
const mockParsedItem: PantryItem = {
  ...mockRawItem,
  expirationDate: new Date('2026-12-31T00:00:00.000Z'),
  addedDate: new Date('2026-01-01T00:00:00.000Z'),
  frozenDate: null,
}

beforeEach(() => {
  vi.restoreAllMocks()
})

describe('apiFetchPantryItems', () => {
  it('fetches all pantry items and parses dates', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => [mockRawItem] } as Response)
    const result = await apiFetchPantryItems()
    expect(result).toEqual([mockParsedItem])
    expect(fetch).toHaveBeenCalledWith('/api/pantry', { signal: undefined })
  })

  it('throws on non-ok response', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500 } as Response)
    await expect(apiFetchPantryItems()).rejects.toThrow('Failed to fetch pantry items')
  })
})

describe('apiFetchPantryItem', () => {
  it('fetches a single pantry item by id and parses dates', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => mockRawItem } as Response)
    const result = await apiFetchPantryItem(1)
    expect(result).toEqual(mockParsedItem)
    expect(fetch).toHaveBeenCalledWith('/api/pantry/1')
  })

  it('parses frozenDate when present', async () => {
    const frozenRaw = { ...mockRawItem, frozenDate: '2026-03-01T00:00:00.000Z' }
    global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => frozenRaw } as Response)
    const result = await apiFetchPantryItem(1)
    expect(result!.frozenDate).toBeInstanceOf(Date)
  })

  it('returns null on 404', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 404 } as Response)
    const result = await apiFetchPantryItem(999)
    expect(result).toBeNull()
  })

  it('throws on other non-ok responses', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500 } as Response)
    await expect(apiFetchPantryItem(1)).rejects.toThrow('Failed to fetch pantry item')
  })
})

describe('apiCreatePantryItem', () => {
  it('posts item data and returns created item with parsed dates', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => mockRawItem } as Response)
    const result = await apiCreatePantryItem({
      foodId: 1,
      originalSizeAmount: 16,
      originalSizeUnit: 'oz',
      currentSizeAmount: 8,
      currentSizeUnit: 'oz',
    })
    expect(result).toEqual(mockParsedItem)
    expect(fetch).toHaveBeenCalledWith('/api/pantry', expect.objectContaining({ method: 'POST' }))
  })

  it('throws on non-ok response', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 400 } as Response)
    await expect(apiCreatePantryItem({ foodId: 1, originalSizeAmount: 1, currentSizeAmount: 1 })).rejects.toThrow('Failed to create pantry item')
  })
})

describe('apiUpdatePantryItem', () => {
  it('puts item data and returns updated item with parsed dates', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => mockRawItem } as Response)
    const result = await apiUpdatePantryItem(1, { currentSizeAmount: 4 })
    expect(result).toEqual(mockParsedItem)
    expect(fetch).toHaveBeenCalledWith('/api/pantry/1', expect.objectContaining({ method: 'PUT' }))
  })

  it('sends frozenDate in update payload', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => mockRawItem } as Response)
    await apiUpdatePantryItem(1, { frozenDate: '2026-05-01T00:00:00.000Z' })
    const body = JSON.parse((fetch as ReturnType<typeof vi.fn>).mock.calls[0][1].body)
    expect(body.frozenDate).toBe('2026-05-01T00:00:00.000Z')
  })

  it('throws on non-ok response', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500 } as Response)
    await expect(apiUpdatePantryItem(1, {})).rejects.toThrow('Failed to update pantry item')
  })
})

describe('apiDeletePantryItem', () => {
  it('sends DELETE request', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true, status: 204 } as Response)
    await expect(apiDeletePantryItem(1)).resolves.toBeUndefined()
    // keepalive lets the request finish even if the page is reloaded or closed mid-flight (#316)
    expect(fetch).toHaveBeenCalledWith('/api/pantry/1', { method: 'DELETE', keepalive: true })
  })

  it('accepts 204 as success even when ok is false', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 204 } as Response)
    await expect(apiDeletePantryItem(1)).resolves.toBeUndefined()
  })

  it('throws on non-204 error response', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500 } as Response)
    await expect(apiDeletePantryItem(1)).rejects.toThrow('Failed to delete pantry item')
  })
})

describe('apiDeletePantryItems', () => {
  it('sends the bulk DELETE with keepalive so it survives a reload', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ deletedIds: [1, 2] }) } as Response)
    await expect(apiDeletePantryItems([1, 2])).resolves.toEqual([1, 2])
    expect(fetch).toHaveBeenCalledWith('/api/pantry', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [1, 2] }),
      keepalive: true,
    })
  })
})

describe('remove at zero (#555) client wrappers', () => {
  const cleared = [{ id: 1, name: 'Chicken Breast' }]

  it('apiUpdatePantryItemWithCleared returns the item and the cleared list, without leaking the list into the item', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ ...mockRawItem, clearedPantryItems: cleared }), { status: 200 }))
    const result = await apiUpdatePantryItemWithCleared(1, { currentSizeAmount: 0 })
    expect(result.clearedPantryItems).toEqual(cleared)
    expect(result.item.id).toBe(1)
    expect(result.item).not.toHaveProperty('clearedPantryItems')
  })

  it('apiUpdatePantryItem still returns a plain item', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ ...mockRawItem, clearedPantryItems: [] }), { status: 200 }))
    const item = await apiUpdatePantryItem(1, { frozenDate: null })
    expect(item).not.toHaveProperty('clearedPantryItems')
  })

  it('apiPrepareMeal returns the cleared list', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ ...mockRawItem, clearedPantryItems: cleared }), { status: 201 }))
    const meal = await apiPrepareMeal({ recipeShortId: 'abc', servings: 2, skipDeduction: false, deductions: [] })
    expect(meal.clearedPantryItems).toEqual(cleared)
  })

  it('apiPrepareMeal returns levelChanges and keeps them off the item (#610)', async () => {
    const levelChanges = [{ pantryItemId: 3, name: 'Olive Oil', from: 'full', to: 'partially_used', needsCheck: false }]
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ ...mockRawItem, clearedPantryItems: [], levelChanges }), { status: 201 }))
    const { levelChanges: returned, clearedPantryItems, ...meal } = await apiPrepareMeal({ recipeShortId: 'abc', servings: 2, skipDeduction: false, deductions: [] })
    expect(returned).toEqual(levelChanges)
    expect(clearedPantryItems).toEqual([])
    expect(meal).not.toHaveProperty('levelChanges')
  })

  it('apiPrepareMeal defaults levelChanges to an empty list (#610)', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ ...mockRawItem, clearedPantryItems: [] }), { status: 201 }))
    const meal = await apiPrepareMeal({ recipeShortId: 'abc', servings: 2, skipDeduction: false, deductions: [] })
    expect(meal.levelChanges).toEqual([])
  })

  it('apiRestorePantryItem posts to the restore route and parses the item', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify(mockRawItem), { status: 200 }))
    const item = await apiRestorePantryItem(1)
    const [url, init] = vi.mocked(fetch).mock.calls.at(-1)!
    expect(url).toBe('/api/pantry/1/restore')
    expect(init?.method).toBe('POST')
    expect(item.addedDate).toEqual(new Date('2026-01-01T00:00:00.000Z'))
  })
})
