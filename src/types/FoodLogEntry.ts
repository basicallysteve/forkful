import type { Food } from './Food'
import type { Product } from './Product'

// The referent discriminator. Only 'food' is produced in the current slice; the wider union matches
// the DB enum so later slices (Product, Prepared Meal) need no type change here.
export type FoodLogSourceType = 'food' | 'product' | 'prepared_meal'

// The five core macros snapshotted onto every Food Log Entry (see ADR-0025 Decision 2).
export type Macros = {
  calories: number
  protein: number
  carbs: number
  fat: number
  fiber: number
}

// How trustworthy an entry's frozen macros are (ADR-0025). Food and Product entries are 'complete'.
export type NutritionStatus = 'complete' | 'estimated' | 'incomplete'

export type FoodLogEntry = Macros & {
  id: number
  sourceType: FoodLogSourceType
  foodId: number | null
  // The referent Food, resolved for display. Null when the referent has been deleted — the entry
  // still stands on its frozen macros.
  food: Food | null
  productId: number | null
  // The referent Product, resolved for display; null when absent or soft-deleted.
  product: Product | null
  nutritionStatus: NutritionStatus
  amount: number
  unit: string | null
  // The user-local calendar day, as a YYYY-MM-DD string (never a Date — it carries no time-of-day).
  logDate: string
  // The Meal Slot label at log time, a string snapshot (not a FK): renaming or removing a slot never
  // rewrites it. Null when logged without a slot.
  mealSlot: string | null
  dateAdded: Date
}

// The Daily Log is a derived view, not a stored entity: a day's entries plus their summed macro total.
export type DailyLog = {
  logDate: string
  entries: FoodLogEntry[]
  total: Macros
}

// One Log food search (#538): the Foods and Products matching a query, each flagged when the User has
// stock of that exact Food or Product in the pantry.
export type LoggableFood = Food & { inPantry: boolean }
export type LoggableProduct = Product & { inPantry: boolean }
export type LoggableSearchResult = { foods: LoggableFood[]; products: LoggableProduct[] }
