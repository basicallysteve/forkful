import type { Macros } from '../types/FoodLogEntry'
import { macrosFor, type NutritionSource } from './foodNutrition'
import { convertFoodAmount } from './convertFoodAmount'
import { round2 } from './number'

export type PantryChange = {
  // New stock minus old use, in the pantry unit: positive takes more, negative gives back.
  delta: number
  // What the pantry item holds afterwards.
  newAmount: number
  // How much of a take-more the pantry could not cover (pantry unit); 0 otherwise.
  shortBy: number
}

/** The most one Food Log Entry amount may be (the amount column is numeric(10,2); macros scale from it). */
export const MAX_LOG_AMOUNT = 1_000_000

const round6 = (n: number) => Math.round(n * 1e6) / 1e6

/**
 * The five macros for `amount` of `unit`, rounded to two decimals as they are stored on a Food Log Entry.
 * Null when the unit cannot be resolved. Shared by the confirm step's preview and the server's save, so
 * what the User confirms is what is stored (ADR-0025).
 */
export function roundedMacrosFor(source: NutritionSource, amount: number, unit: string): Macros | null {
  const m = macrosFor(source, amount, unit)
  if (m === null) return null
  return { calories: round2(m.calories), protein: round2(m.protein), carbs: round2(m.carbs), fat: round2(m.fat), fiber: round2(m.fiber) }
}

/**
 * What editing an entry's amount or unit does to the Pantry Item it took from: the difference between the
 * new and old amount, in the pantry's unit. More taken comes out of the pantry, floored at 0 with the
 * shortfall reported (like logging, ADR-0025 amendment); less taken goes back. Null when either amount
 * cannot be converted to the pantry unit.
 */
export function planPantryChange(
  source: NutritionSource,
  before: { amount: number; unit: string },
  after: { amount: number; unit: string },
  pantry: { amount: number; unit: string },
): PantryChange | null {
  const was = convertFoodAmount(source, before.amount, before.unit, pantry.unit)
  const now = convertFoodAmount(source, after.amount, after.unit, pantry.unit)
  if (was === null || now === null) return null
  const delta = round6(now - was)
  if (delta >= 0) {
    const taken = Math.min(delta, pantry.amount)
    return { delta, newAmount: round6(pantry.amount - taken), shortBy: round6(delta - taken) }
  }
  return { delta, newAmount: round6(pantry.amount - delta), shortBy: 0 }
}

/**
 * The Pantry Item's amount after a deleted log entry gives its stock back (#565). A stored deduction
 * goes back as is. An entry logged before it was stored passes `legacyAmount` (its amount converted to
 * the pantry unit, null when that is not possible) and is capped at the item's original size, but never
 * lowers a stock that is already above it.
 */
export function planPantryRestore(input: { deducted: number | null; legacyAmount: number | null; current: number; original: number }): number {
  const { deducted, legacyAmount, current, original } = input
  if (deducted !== null) return round6(current + deducted)
  if (legacyAmount === null) return current
  return round6(Math.max(current, Math.min(current + legacyAmount, original)))
}
