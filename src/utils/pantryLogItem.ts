import type { PantryItem } from '@/types/PantryItem'
import type { LoggablePantryItem } from '@/types/FoodLogEntry'

// A Pantry item as the Log dialog's In your pantry row, for "I ate this" (#540). Null when it can't be
// logged this way: a Prepared Meal (its per-serving nutrition isn't on the Pantry list) or a Parent Food.
export function toLoggablePantryItem(item: PantryItem): LoggablePantryItem | null {
  if (item.sourceType === 'recipe') return null
  const source = item.food ?? item.product
  if (!source || (item.food && item.food.isParent)) return null
  return {
    pantryItemId: item.id,
    name: source.name,
    food: item.food ?? null,
    product: item.product ?? null,
    amountLeft: item.currentSize.size,
    unit: item.currentSize.unit ?? null,
    fillLevel: item.fillLevel ?? null,
    expirationDate: item.expirationDate ? new Date(item.expirationDate).toISOString() : null,
    frozen: Boolean(item.frozenDate),
  }
}
