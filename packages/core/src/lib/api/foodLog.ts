import type { DailyLog, FoodLogEntry, LoggableSearchResult, Macros } from '../../types/FoodLogEntry'
import type { ClearedPantryItem, FillLevelChange } from '../../types/PantryItem'
import { apiFetch, ensureOk } from './errors'
import { getTodayDateString } from '../../utils/dateHelpers'

type RawFoodLogEntry = Omit<FoodLogEntry, 'dateAdded'> & { dateAdded: string }
type RawDailyLog = Omit<DailyLog, 'entries'> & { entries: RawFoodLogEntry[] }

function parseEntry(raw: RawFoodLogEntry): FoodLogEntry {
  return { ...raw, dateAdded: new Date(raw.dateAdded) }
}

export type CreateFoodLogEntryData = {
  // Exactly one source: a Food (default), a Product (sourceType 'product' with its productId) or a Prepared
  // Meal (sourceType 'prepared_meal' with its pantryItemId and unit 'serving').
  sourceType?: 'food' | 'product' | 'prepared_meal'
  foodId?: number
  productId?: number
  // Take from this Pantry Item (D2): the server deducts the converted amount, floored at 0.
  pantryItemId?: number
  // When the amount is more than the Pantry Item holds: what the user still has, in the item's unit (#565).
  // Omitted means they used it all up. Only valid together with pantryItemId.
  pantryRemainingAmount?: number
  amount: number
  unit: string
  logDate: string
  mealSlot: string
  // Estimated Nutrition for this entry only; allowed only when its nutrition could not be computed.
  estimatedMacros?: Macros
}

// Fetch the Daily Log for a user-local day. `logDate` is the client-derived YYYY-MM-DD (never UTC).
export async function apiFetchDailyLog(logDate: string, signal?: AbortSignal): Promise<DailyLog> {
  const res = await apiFetch(`/api/log?date=${encodeURIComponent(logDate)}`, { signal })
  await ensureOk(res, 'Failed to fetch daily log')
  const raw: RawDailyLog = await res.json()
  return { ...raw, entries: raw.entries.map(parseEntry) }
}

// The days in [from, to] (YYYY-MM-DD) that have at least one entry, for the calendar's dots.
export async function apiFetchLoggedDays(from: string, to: string): Promise<string[]> {
  const res = await apiFetch(`/api/log/days?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)
  await ensureOk(res, 'Failed to fetch logged days')
  const body: { dates: string[] } = await res.json()
  return body.dates
}

// The entry plus the Pantry Items the log used up and removed (#555) and the Fill Level items whose level
// it changed (#608). Both lists are split off here so they never end up inside a stored entry.
export async function apiCreateFoodLogEntry(data: CreateFoodLogEntryData): Promise<FoodLogEntry & { clearedPantryItems: ClearedPantryItem[]; levelChanges: FillLevelChange[] }> {
  const res = await apiFetch('/api/log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
  await ensureOk(res, 'Failed to create food log entry')
  const { clearedPantryItems = [], levelChanges = [], ...rest }: RawFoodLogEntry & { clearedPantryItems?: ClearedPantryItem[]; levelChanges?: FillLevelChange[] } = await res.json()
  return { ...parseEntry(rest), clearedPantryItems, levelChanges }
}

export type UpdateFoodLogEntryData = {
  amount?: number
  unit?: string
  mealSlot?: string
  logDate?: string
  // Also take or give back the difference in the entry's Pantry Item (only for an entry taken from the pantry).
  updatePantry?: boolean
}

export type UpdatedFoodLogEntry = FoodLogEntry & { clearedPantryItems: ClearedPantryItem[]; levelChanges: FillLevelChange[] }

// Edits one entry. The server recomputes macros from the referent's current nutrition when amount or unit
// changes (the dialog's confirm step already showed them), and with `updatePantry` also moves the Pantry
// Item's stock. Resolves with the entry plus the pantry side effects, split off like on create.
export async function apiUpdateFoodLogEntry(id: number, data: UpdateFoodLogEntryData): Promise<UpdatedFoodLogEntry> {
  const res = await apiFetch(`/api/log/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
  await ensureOk(res, 'Failed to update food log entry')
  const { clearedPantryItems = [], levelChanges = [], ...rest }: RawFoodLogEntry & { clearedPantryItems?: ClearedPantryItem[]; levelChanges?: FillLevelChange[] } = await res.json()
  return { ...parseEntry(rest), clearedPantryItems, levelChanges }
}

export async function apiDeleteFoodLogEntry(id: number): Promise<void> {
  const res = await apiFetch(`/api/log/${id}`, { method: 'DELETE' })
  await ensureOk(res, 'Failed to delete food log entry')
}

// Undo for a delete: brings the soft-deleted entry back and returns it.
export async function apiRestoreFoodLogEntry(id: number): Promise<FoodLogEntry> {
  const res = await apiFetch(`/api/log/${id}/restore`, { method: 'POST' })
  await ensureOk(res, 'Failed to restore food log entry')
  const raw: RawFoodLogEntry = await res.json()
  return parseEntry(raw)
}

// One request for the Log food dialog: Foods and Products matching `q`, pantry items first.
// Pass a `signal` to cancel it when a newer search supersedes it (#554).
// `mealSlot` asks for that slot's suggestions in the same request (#525).
export async function apiSearchLoggables(q: string, signal?: AbortSignal, mealSlot?: string | null): Promise<LoggableSearchResult> {
  // The user's local today, so the server counts the suggestion window in the same days as `log_date`.
  const slot = mealSlot ? `&slot=${encodeURIComponent(mealSlot)}&today=${getTodayDateString()}` : ''
  const res = await apiFetch(`/api/log/search?q=${encodeURIComponent(q)}${slot}`, { signal })
  await ensureOk(res, 'Failed to search foods')
  return res.json()
}
