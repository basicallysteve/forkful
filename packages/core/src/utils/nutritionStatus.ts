import type { FoodLogEntry } from '../types/FoodLogEntry'

/**
 * True for a stored entry whose nutrition could not be computed at all: Nutrition Incomplete with calories and
 * every macro at 0 (for example a Food logged in an unconvertible unit and not estimated). The Daily Log shows
 * a dash for it, not a real "0 kcal". An incomplete entry with any partial value is not this case.
 */
export function hasNoComputedNutrition(
  entry: Pick<FoodLogEntry, 'nutritionStatus' | 'calories' | 'protein' | 'carbs' | 'fat' | 'fiber'>,
): boolean {
  return entry.nutritionStatus === 'incomplete'
    && entry.calories === 0 && entry.protein === 0 && entry.carbs === 0 && entry.fat === 0 && entry.fiber === 0
}
