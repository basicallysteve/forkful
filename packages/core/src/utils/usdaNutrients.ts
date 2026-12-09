import type { USDANutrient } from '../types/Usda'

// USDA FoodData Central nutrient ids
export const KCAL_ID = 1008
export const PROTEIN_ID = 1003
export const CARBS_ID = 1005
export const FAT_ID = 1004
export const FIBER_ID = 1079
export const SAT_FAT_ID = 1258
export const SUGAR_ID = 2000
export const SODIUM_ID = 1093

export function getNutrientValue(nutrients: USDANutrient[], id: number): number {
  return nutrients.find(n => n.nutrientId === id)?.value ?? 0
}

export function getNutrientValueOrUndefined(nutrients: USDANutrient[], id: number): number | undefined {
  const nutrient = nutrients.find(n => n.nutrientId === id)
  return nutrient != null ? nutrient.value : undefined
}
