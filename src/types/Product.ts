import type { Measurement } from './Food'

export type ProductSource = 'manual' | 'open_food_facts' | 'usda_branded'

export type Product = {
  id: number
  name: string
  slug?: string
  barcode?: string
  externalId?: string
  parentFoodId?: number
  calories: number | null
  protein: number | null
  carbs: number | null
  fat: number | null
  fiber: number | null
  saturatedFat?: number
  sugar?: number
  sodium?: number   // mg per serving
  servingSize: number
  servingUnit: string
  measurements: Measurement[]
  density?: number  // g/ml — enables mass↔volume conversion
  source?: ProductSource
  /** Search only: rows sharing this product's name; the row stands for the group (#574). */
  variantCount?: number
}
