import type { FillLevel } from '@/types/PantryItem'
import { convertUnit } from '@/utils/unitConversion'

// Fill Level rules (CONTEXT.md, ADR-0038). 'empty' is a suggestion only: it is never stored.
export type SuggestedLevel = FillLevel | 'empty'

const SHARE: Record<FillLevel, number> = {
  full: 1,
  partially_used: 0.5,
  almost_empty: 0.15,
}

const round2 = (n: number) => Math.round(n * 100) / 100

const LABEL: Record<FillLevel, string> = {
  full: 'Full',
  partially_used: 'Partially used',
  almost_empty: 'Almost empty',
}

/** The words a screen shows for a level, instead of the estimated amount (ADR-0038). */
export function fillLevelLabel(level: FillLevel): string {
  return LABEL[level]
}

/** The Fill Level Estimate: the level's share of the original size. */
export function estimateForLevel(originalAmount: number, level: FillLevel): number {
  return round2(originalAmount * SHARE[level])
}

/** Suggested level from the remaining share: untouched (at or above the original) full, over 25% partially used, 0-25% almost empty, 0 or less empty. */
export function suggestLevel(currentAmount: number, originalAmount: number): SuggestedLevel {
  if (currentAmount <= 0) return 'empty'
  if (originalAmount > 0 && currentAmount >= originalAmount) return 'full'
  if (currentAmount / originalAmount > 0.25) return 'partially_used'
  return 'almost_empty'
}

/**
 * suggestLevel for sizes that may be in different units (the editor allows a separate current unit).
 * Current is converted into the original's unit. When it cannot be, Full is only suggested for equal units.
 */
export function suggestLevelForSizes(current: { size: number; unit?: string }, original: { size: number; unit?: string }): SuggestedLevel {
  if (current.unit === original.unit) return suggestLevel(current.size, original.size)
  const converted = current.unit && original.unit
    ? convertUnit({ value: current.size, fromUnit: current.unit, toUnit: original.unit })
    : null
  if (converted !== null) return suggestLevel(converted, original.size)
  const raw = suggestLevel(current.size, original.size)
  return raw === 'full' ? 'partially_used' : raw
}

/** The suggestion when a use can't be measured (units don't convert): one level down, Almost empty stays (A2, #611). */
export function levelOneDown(level: FillLevel): FillLevel {
  return level === 'full' ? 'partially_used' : 'almost_empty'
}

const STORED_LEVELS: readonly string[] = ['full', 'partially_used', 'almost_empty']

export function isFillLevel(value: unknown): value is FillLevel {
  return typeof value === 'string' && STORED_LEVELS.includes(value)
}

/** A level an API request may set: a stored level, or 'empty' (the use-it-up action, #555). */
export function isSettableLevel(value: unknown): value is SuggestedLevel {
  return value === 'empty' || isFillLevel(value)
}

/** A Fill Level request the data layer rejects (a Prepared Meal, or Exact without an amount). Routes map it to 400. */
export class FillLevelRequestError extends Error {}

/** Level after a use. A Full item drops exactly one step; otherwise the suggestion applies. */
export function levelAfterUse(level: FillLevel, currentAfterUse: number, originalAmount: number): SuggestedLevel {
  if (level === 'full') return currentAfterUse <= 0 ? 'empty' : 'partially_used'
  return suggestLevel(currentAfterUse, originalAmount)
}

/**
 * The level a Fill Level item takes after a use, and whether the User should check it (ADR-0038).
 * A Full item drops to Partially used on its own (no check); the other levels get a suggestion the User
 * confirms. Null when the use leaves nothing: the item is removed instead (#555).
 */
export function levelChangeAfterUse(from: FillLevel, currentAfterUse: number, originalAmount: number): { to: FillLevel; needsCheck: boolean } | null {
  const to = levelAfterUse(from, currentAfterUse, originalAmount)
  if (to === 'empty') return null
  return { to, needsCheck: from !== 'full' }
}
