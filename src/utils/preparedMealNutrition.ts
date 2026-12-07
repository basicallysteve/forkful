import type { Macros } from '@/types/FoodLogEntry'
import { macrosFor, type NutritionSource } from '@/utils/foodNutrition'
import { ZERO_MACROS } from '@/utils/macros'
import { round2 } from '@/utils/number'

/**
 * A Recipe's total nutrition: the sum of every Ingredient's macros. An Ingredient whose unit can't be
 * resolved adds nothing, so a Recipe that isn't Nutrition Complete yields the partial total (D7).
 */
export function recipeTotalMacros(items: { source: NutritionSource; quantity: number; unit: string }[]): Macros {
  const total = { ...ZERO_MACROS }
  for (const { source, quantity, unit } of items) {
    const m = macrosFor(source, quantity, unit)
    if (m === null) continue
    total.calories += m.calories
    total.protein += m.protein
    total.carbs += m.carbs
    total.fat += m.fat
    total.fiber += m.fiber
  }
  return total
}

/**
 * The macros for `servings` of a Prepared Meal: the Recipe's total divided by the servings the User said
 * they made, not by the Recipe's Serves (ADR-0025 amendment, D4). Rounded to the ledger's two decimals.
 */
export function preparedMealServingMacros(total: Macros, servingsMade: number, servings: number): Macros {
  if (!(servingsMade > 0)) return { ...ZERO_MACROS }
  const scale = servings / servingsMade
  return {
    calories: round2(total.calories * scale),
    protein: round2(total.protein * scale),
    carbs: round2(total.carbs * scale),
    fat: round2(total.fat * scale),
    fiber: round2(total.fiber * scale),
  }
}
