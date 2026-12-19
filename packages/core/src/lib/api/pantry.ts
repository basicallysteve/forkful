import { apiFetch, ensureOk } from './errors'
import type { PantryItem, ClearedPantryItem, FillLevel, FillLevelChange, PantryQueryOptions, IngredientMatch, PantryMatchOption, PreparedMealDeduction } from '../../types/PantryItem'

type RawPantryItem = Omit<PantryItem, 'expirationDate' | 'addedDate' | 'frozenDate'> & {
  expirationDate: string | null
  addedDate: string
  frozenDate: string | null
}

function parsePantryItem(raw: RawPantryItem): PantryItem {
  return {
    ...raw,
    expirationDate: raw.expirationDate ? new Date(raw.expirationDate) : null,
    addedDate: new Date(raw.addedDate),
    frozenDate: raw.frozenDate ? new Date(raw.frozenDate) : null,
  }
}

export type CreatePantryItemData = {
  sourceType?: 'food' | 'product'
  foodId?: number
  productId?: number
  expirationDate?: string | null
  originalSizeAmount: number
  originalSizeUnit?: string
  currentSizeAmount: number
  currentSizeUnit?: string
  fillLevel?: FillLevel | null // set to add the item tracked by Fill Level (ADR-0038)
}

export type UpdatePantryItemData = Partial<Omit<CreatePantryItemData, 'foodId' | 'fillLevel'>> & {
  frozenDate?: string | null
  // 'empty' uses the item up (the server removes it and answers with clearedPantryItems); null returns to Exact Tracking.
  fillLevel?: FillLevel | 'empty' | null
}

export async function apiFetchPantryItems(options: PantryQueryOptions = {}, signal?: AbortSignal): Promise<PantryItem[]> {
  const params = new URLSearchParams()
  if (options.search) params.set('search', options.search)
  if (options.status && options.status !== 'all') params.set('status', options.status)
  if (options.sortBy) params.set('sortBy', options.sortBy)
  if (options.sortDir) params.set('sortDir', options.sortDir)
  const query = params.toString()
  const res = await apiFetch(`/api/pantry${query ? `?${query}` : ''}`, signal ? { signal } : undefined)
  await ensureOk(res, 'Failed to fetch pantry items')
  const raw: RawPantryItem[] = await res.json()
  return raw.map(parsePantryItem)
}

export async function apiFetchPantryItem(id: number): Promise<PantryItem | null> {
  const res = await apiFetch(`/api/pantry/${id}`)
  if (res.status === 404) return null
  await ensureOk(res, 'Failed to fetch pantry item')
  const raw: RawPantryItem = await res.json()
  return parsePantryItem(raw)
}

export async function apiCreatePantryItem(data: CreatePantryItemData): Promise<PantryItem> {
  const res = await apiFetch('/api/pantry', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
  await ensureOk(res, 'Failed to create pantry item')
  const raw: RawPantryItem = await res.json()
  return parsePantryItem(raw)
}

// The server answers every write that can use an item up with `clearedPantryItems` (#555). It is split
// off here so it never ends up inside a store item.
function splitCleared(raw: RawPantryItem & { clearedPantryItems?: ClearedPantryItem[] }) {
  const { clearedPantryItems = [], ...rest } = raw
  return { item: parsePantryItem(rest), clearedPantryItems }
}

export async function apiUpdatePantryItemWithCleared(id: number, data: UpdatePantryItemData): Promise<{ item: PantryItem; clearedPantryItems: ClearedPantryItem[] }> {
  const res = await apiFetch(`/api/pantry/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
  await ensureOk(res, 'Failed to update pantry item')
  return splitCleared(await res.json())
}

export async function apiUpdatePantryItem(id: number, data: UpdatePantryItemData): Promise<PantryItem> {
  return (await apiUpdatePantryItemWithCleared(id, data)).item
}

// Undo for a used-up removal: brings the item back at the size it was left with.
export async function apiRestorePantryItem(id: number): Promise<PantryItem> {
  const res = await apiFetch(`/api/pantry/${id}/restore`, { method: 'POST' })
  await ensureOk(res, 'Failed to restore pantry item')
  const raw: RawPantryItem = await res.json()
  return parsePantryItem(raw)
}

// keepalive lets a delete finish even if the page is reloaded or closed while it is in flight.
export async function apiDeletePantryItem(id: number): Promise<void> {
  const res = await apiFetch(`/api/pantry/${id}`, { method: 'DELETE', keepalive: true })
  await ensureOk(res, 'Failed to delete pantry item', [204])
}

export async function apiDeletePantryItems(ids: number[]): Promise<number[]> {
  const res = await apiFetch('/api/pantry', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
    keepalive: true,
  })
  await ensureOk(res, 'Failed to delete pantry items')
  const result = await res.json()
  return result.deletedIds
}

export async function apiFetchIngredientPantryMatches(recipeShortId: string): Promise<IngredientMatch[]> {
  const res = await apiFetch(`/api/pantry/prepare?recipeShortId=${encodeURIComponent(recipeShortId)}`)
  await ensureOk(res, 'Failed to fetch ingredient pantry matches')
  const raw: (Omit<IngredientMatch, 'pantryMatches'> & {
    pantryMatches: (Omit<PantryMatchOption, 'expirationDate'> & { expirationDate: string | null })[]
  })[] = await res.json()
  return raw.map(ing => ({
    ...ing,
    pantryMatches: ing.pantryMatches.map(m => ({
      ...m,
      expirationDate: m.expirationDate ? new Date(m.expirationDate) : null,
    })),
  }))
}

export type PrepareMealData = {
  recipeShortId: string
  servings: number
  expirationDate?: string | null
  skipDeduction: boolean
  deductions: PreparedMealDeduction[]
  levelOnlyPantryItemIds?: number[]
}

export async function apiPrepareMeal(data: PrepareMealData): Promise<PantryItem & { clearedPantryItems: ClearedPantryItem[]; levelChanges: FillLevelChange[] }> {
  const res = await apiFetch('/api/pantry/prepare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
  await ensureOk(res, 'Failed to create prepared meal')
  const { levelChanges = [], ...rest }: RawPantryItem & { clearedPantryItems?: ClearedPantryItem[]; levelChanges?: FillLevelChange[] } = await res.json()
  const { item, clearedPantryItems } = splitCleared(rest)
  return { ...item, clearedPantryItems, levelChanges }
}
