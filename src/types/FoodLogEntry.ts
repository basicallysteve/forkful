import type { Food } from './Food'
import type { Product } from './Product'
import type { FillLevel } from './PantryItem'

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
  // The referent's name when logged (#544); null on older entries, which fall back to the live name.
  nameSnapshot?: string | null
  nutritionStatus: NutritionStatus
  amount: number
  unit: string | null
  // The user-local calendar day, as a YYYY-MM-DD string (never a Date — it carries no time-of-day).
  logDate: string
  // The Meal Slot label at log time, a string snapshot (not a FK): renaming or removing a slot never
  // rewrites it. Null when logged without a slot.
  mealSlot: string | null
  // The Pantry Item this entry was taken from (D12: the row reads "From pantry"); null/absent otherwise.
  pantryItemId?: number | null
  // The Recipe a Prepared Meal entry took its nutrition from (provenance); null otherwise.
  recipeId?: number | null
  dateAdded: Date
}

// The Daily Log is a derived view, not a stored entity: a day's entries plus their summed macro total.
export type DailyLog = {
  logDate: string
  entries: FoodLogEntry[]
  total: Macros
}

// One row of the Log dialog's "In your pantry" group (#539): one Pantry Item of this User with stock
// left, as a Food or a Product (exactly one is set). `expirationDate` is an ISO string.
export type LoggablePantryItem = {
  pantryItemId: number
  name: string
  food: Food | null
  product: Product | null
  amountLeft: number
  unit: string | null
  fillLevel?: FillLevel | null // set for a Fill Level item: shown instead of amountLeft (ADR-0038)
  expirationDate: string | null
  frozen: boolean
  // Set for a Prepared Meal (then `food` and `product` are both null and `unit` is 'serving'): what one
  // serving gives, so the dialog can show the calories before saving (#133).
  preparedMeal?: PreparedMealInfo | null
}

// A Prepared Meal's per-serving nutrition: its Recipe's total divided by the servings the User said they
// made. 'incomplete' when the Recipe is not Nutrition Complete, so `perServing` is a partial count.
export type PreparedMealInfo = {
  recipeId: number
  perServing: Macros
  nutritionStatus: 'complete' | 'incomplete'
}

// One row of the Log dialog's Suggested group (#525): a Food or a Product (exactly one is set) the User
// logged for the Meal Slot, with the amount and unit of its latest entry, used to prefill the form.
export type LoggableSuggestion = {
  name: string
  food: Food | null
  product: Product | null
  lastAmount: number
  lastUnit: string | null
  // The user-local day (YYYY-MM-DD) of that latest entry.
  lastLogDate: string
  // The soonest-expiring stocked Pantry Item of this Food or Product, or null when none has stock left.
  pantry: LoggablePantryItem | null
  // The stock across all stocked batches, in `pantry.unit`; null when `pantry` is null.
  pantryTotal: number | null
}

// One Log food search: the User's pantry items matching the query (soonest-expiring first), then the
// other Foods and Products matching it. A Food or Product the User has in stock appears only in `pantry`.
export type LoggableSearchResult = {
  suggested: LoggableSuggestion[]
  pantry: LoggablePantryItem[]
  foods: Food[]
  products: Product[]
}
