export type FoodSource = 'manual' | 'open_food_facts' | 'usda'

export type Measurement = {
  unit: string
  gramsPerUnit?: number
  mlPerUnit?: number // volume calibration for a unit with no weight (ADR-0028); grams are tried first
}

export type Food = {
  id: number
  name: string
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
  externalId?: string
  source?: FoodSource
  // Hierarchy (ADR-0036). A Parent Food has isParent and null nutrition; a Child Food has a parentFoodId.
  isParent?: boolean
  parentFoodId?: number | null
  defaultChildFoodId?: number | null
}
