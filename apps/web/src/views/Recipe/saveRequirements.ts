import type { Recipe } from '@forkful/core/types/Recipe'
import type { Ingredient } from '@forkful/core/types/Ingredient'
import { hasValidQuantities } from './ingredientQuantities'

export type SaveBlockerField = 'name' | 'meal' | 'description' | 'quantities'

export interface SaveBlocker {
  field: SaveBlockerField
  hint: string
}

export const QUANTITIES_HINT = 'Fix the ingredient amounts to save'

/** The blocker for invalid ingredient quantities, or null. Shared with the recipe edit form. */
export function getQuantitiesBlocker(ingredients: Ingredient[] | undefined): SaveBlocker | null {
  // A stored row with invalid or zero quantity text has quantity 0; block saving it as "0 slice".
  return hasValidQuantities(ingredients) ? null : { field: 'quantities', hint: QUANTITIES_HINT }
}

/**
 * What stops a recipe from being saved. The single source of truth: Save is enabled exactly
 * when this is empty, and each entry is the inline hint shown for that field.
 */
export function getSaveBlockers(recipe: Partial<Recipe>): SaveBlocker[] {
  const blockers: SaveBlocker[] = []
  if (!recipe.name) blockers.push({ field: 'name', hint: 'Add a name to save' })
  if (!recipe.meal) blockers.push({ field: 'meal', hint: 'Choose a meal to save' })
  if (!recipe.description) blockers.push({ field: 'description', hint: 'Add a description to save' })
  const quantities = getQuantitiesBlocker(recipe.ingredients)
  if (quantities) blockers.push(quantities)
  return blockers
}
