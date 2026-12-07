import type { Macros } from '@/types/FoodLogEntry'
import { round2 } from '@/utils/number'

// The five macros of Estimated Nutrition, in form order. Calories is the only required one.
export const ESTIMATE_FIELDS: readonly { key: keyof Macros; label: string }[] = [
  { key: 'calories', label: 'Calories' },
  { key: 'protein', label: 'Protein (g)' },
  { key: 'carbs', label: 'Carbs (g)' },
  { key: 'fat', label: 'Fat (g)' },
  { key: 'fiber', label: 'Fiber (g)' },
]

// Ceilings well under the numeric(10,2) log columns, so a typo is a 400 and never a 500.
export const ESTIMATE_MAX_CALORIES = 99_999
export const ESTIMATE_MAX_GRAMS = 9_999

const isAmount = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max

/**
 * Validates Estimated Nutrition (ADR-0025 amendment): an object whose calories is a number of 0 or more;
 * protein, carbs, fat and fiber are optional numbers of 0 or more, and an absent one counts as 0.
 * Calories are at most 99,999 and each gram macro at most 9,999.
 * Returns the five macros rounded to 2 decimals, or null when anything is missing, negative, too large or not a number.
 * Shared by the API route and the Log dialog so both reject the same input.
 */
export function parseEstimatedMacros(raw: unknown): Macros | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const input = raw as Record<string, unknown>
  if (!isAmount(input.calories, ESTIMATE_MAX_CALORIES)) return null
  const out: Macros = { calories: round2(input.calories), protein: 0, carbs: 0, fat: 0, fiber: 0 }
  for (const key of ['protein', 'carbs', 'fat', 'fiber'] as const) {
    const v = input[key]
    if (v === undefined || v === null) continue
    if (!isAmount(v, ESTIMATE_MAX_GRAMS)) return null
    out[key] = round2(v)
  }
  return out
}

/** The form's text fields as Estimated Nutrition: a blank macro is 0, a blank or invalid calories is null. */
export function estimateFromInputs(values: Record<keyof Macros, string>): Macros | null {
  const num = (s: string) => (s.trim() === '' ? undefined : Number(s))
  if (values.calories.trim() === '') return null
  return parseEstimatedMacros({
    calories: num(values.calories),
    protein: num(values.protein),
    carbs: num(values.carbs),
    fat: num(values.fat),
    fiber: num(values.fiber),
  })
}

/** The form fields' text for `macros`; every field is empty when there is nothing computed (null). */
export function toInputs(macros: Macros | null): Record<keyof Macros, string> {
  const s = (n: number | undefined) => (n === undefined ? '' : String(round2(n)))
  return { calories: s(macros?.calories), protein: s(macros?.protein), carbs: s(macros?.carbs), fat: s(macros?.fat), fiber: s(macros?.fiber) }
}
