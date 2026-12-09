import type { FoodLogEntry } from '../types/FoodLogEntry'

export type MealSlotGroup = {
  // 'slot' = one of the User's current Meal Slots; 'other' = entries whose label is no longer in the
  // set (see CONTEXT.md, Meal Slot).
  kind: 'slot' | 'other'
  label: string
  entries: FoodLogEntry[]
}

/**
 * Group a day's entries for the Daily Log: one group per current slot in the User's configured order
 * (kept even when empty so each can offer "+ Log food"), then "Other" for stale labels
 * (only when it has entries). Every entry has a slot (#637), so there is no Unsorted group. Entries keep their
 * stored `mealSlot` untouched: renaming or removing a slot never rewrites past entries.
 */
export function groupEntriesBySlot(entries: FoodLogEntry[], slots: string[]): MealSlotGroup[] {
  const known = new Set(slots)
  const groups: MealSlotGroup[] = slots.map((label) => ({
    kind: 'slot',
    label,
    entries: entries.filter((e) => e.mealSlot === label),
  }))
  const other = entries.filter((e) => !known.has(e.mealSlot))
  if (other.length > 0) groups.push({ kind: 'other', label: 'Other', entries: other })
  return groups
}

const TIME_BANDS = ['Breakfast', 'Lunch', 'Dinner', 'Snack'] as const

/** 4:00-10:59 Breakfast, 11:00-15:59 Lunch, 16:00-20:59 Dinner, 21:00-03:59 Snack (as a band index). */
function bandIndex(hour: number): number {
  if (hour >= 4 && hour < 11) return 0
  if (hour >= 11 && hour < 16) return 1
  if (hour >= 16 && hour < 21) return 2
  return 3
}

/**
 * The Meal Slot to preselect for a time of day (#638): the default name for that band when the User has it
 * (case-insensitive), else the slot at that band's position, else the last slot. Null only with no slots.
 */
export function pickSlotForTime(slots: string[], now: Date): string | null {
  if (slots.length === 0) return null
  const index = bandIndex(now.getHours())
  const byName = slots.find((s) => s.toLowerCase() === TIME_BANDS[index].toLowerCase())
  return byName ?? slots[Math.min(index, slots.length - 1)]
}

/** "12:40 PM", built explicitly (no locale joiner). */
export function formatClockTime(date: Date): string {
  const h = date.getHours()
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return `${h % 12 === 0 ? 12 : h % 12}:${minutes} ${h < 12 ? 'AM' : 'PM'}`
}
