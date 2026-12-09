import { FoodValidationError } from '@/lib/foodErrors'

/** A calories value the API cannot store. */
export class InvalidCaloriesError extends FoodValidationError {
  constructor() {
    super('Calories must be a number from 0 to 2,000,000,000.')
    this.name = 'InvalidCaloriesError'
  }
}

const MAX_CALORIES = 2_000_000_000

/**
 * The `calories` columns are integers, so a decimal is rounded to the nearest whole calorie before it is
 * stored (#633). Anything that is not a finite number in range throws. Callers handle null themselves.
 */
export function wholeCalories(value: number | string): number {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : typeof value === 'number' ? value : NaN
  const rounded = Math.round(n)
  if (!Number.isFinite(rounded) || rounded < 0 || rounded > MAX_CALORIES) throw new InvalidCaloriesError()
  return rounded
}
