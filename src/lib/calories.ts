/** A calories value the API cannot store. `kind` matches the API's `invalid` error kind (a 400). */
export class InvalidCaloriesError extends Error {
  readonly kind = 'invalid' as const
  constructor() {
    super('Calories must be a number from 0 to 2,000,000,000.')
    this.name = 'InvalidCaloriesError'
  }
}

const MAX_CALORIES = 2_000_000_000

/**
 * The `calories` columns are integers, so a decimal is rounded to the nearest whole calorie before it is
 * stored (#633). null and undefined pass through; anything that is not a finite number in range throws.
 */
export function wholeCalories(value: number | string): number
export function wholeCalories(value: number | string | null): number | null
export function wholeCalories(value: number | string | null | undefined): number | null | undefined
export function wholeCalories(value: number | string | null | undefined): number | null | undefined {
  if (value == null) return value
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : typeof value === 'number' ? value : NaN
  const rounded = Math.round(n)
  if (!Number.isFinite(rounded) || rounded < 0 || rounded > MAX_CALORIES) throw new InvalidCaloriesError()
  return rounded
}
