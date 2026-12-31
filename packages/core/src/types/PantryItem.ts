import type { Food } from './Food'
import type { Product } from './Product'

export type FillLevel = 'full' | 'partially_used' | 'almost_empty'

// A Pantry Item the server removed because its size reached 0 (#555). Every write that can use an item
// up returns a list of these as `clearedPantryItems`, so the client can offer Undo.
// logEntryId is the Food Log Entry that used it up, when a log did (#844): Undo deletes that entry so the item
// comes back exactly as before. Absent for a use-up by an edit or an Empty (nothing to delete) and for Fill Level items.
export type ClearedPantryItem = { id: number; name: string; logEntryId?: number }

// A Fill Level item whose level a use changed (#608). `from` lets the client restore it ("No, keep it").
// needsCheck is false when the level dropped on its own (Full), true when it is a suggestion to confirm.
export type FillLevelChange = { pantryItemId: number; name: string; from: FillLevel; to: FillLevel; needsCheck: boolean }

export type PantryItemStatus = 'expired' | 'expiring-soon' | 'good'

type ServingSize = {
  size: number
  unit?: string
}

export type PantryItem = {
  id: number
  sourceType: 'food' | 'product' | 'recipe'
  food?: Food       // set when sourceType === 'food'
  product?: Product // set when sourceType === 'product'
  recipeId?: number | null            // set when sourceType === 'recipe'
  recipeNameSnapshot?: string | null  // set when sourceType === 'recipe'
  recipeShortId?: string | null       // non-null when the recipe still exists (not deleted)
  shoppingListItemId?: number | null   // provenance: the Shopping List Item this came from, if any
  // Purchase price read *through* the shoppingListItemId FK (the source line's Line Price) — never a
  // column on pantry_items. Null when the item wasn't bought on a trip, or the trip recorded no price.
  purchasePrice?: number | null
  expirationDate: Date | null
  originalSize: ServingSize
  currentSize: ServingSize
  addedDate: Date
  status: PantryItemStatus
  frozenDate: Date | null
  fillLevel?: FillLevel | null // null = Exact Tracking; never set for sourceType 'recipe'
}

// Pantry contract types shared by the server (src/lib/pantry.ts), the API wrapper and the UI.
export type PantryQueryOptions = {
  search?: string
  status?: 'all' | PantryItemStatus
  sortBy?: 'name' | 'expirationDate' | 'addedDate' | 'status'
  sortDir?: 'asc' | 'desc'
}

export type PantryMatchOption = {
  pantryItemId: number
  itemName: string
  currentSize: { size: number; unit: string }
  fillLevel?: FillLevel | null // set for a Fill Level item: shown instead of currentSize
  expirationDate: Date | null
  isExpiringSoon: boolean
  canAutoConvert: boolean
  suggestedDeductAmount: number | null
}

export type IngredientMatch = {
  ingredientFoodId: number
  ingredientFoodName: string
  ingredientQuantity: number
  ingredientUnit: string
  pantryMatches: PantryMatchOption[]
}

export type PreparedMealDeduction = {
  pantryItemId: number
  amount: number
}
