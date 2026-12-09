import { and, eq, inArray, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { ingredients, foods, recipes } from '@/db/schema'
import { mapFood } from '@/lib/foodMappers'
import { recipeTotalMacros } from '@forkful/core/utils/preparedMealNutrition'
import type { Macros } from '@forkful/core/types/FoodLogEntry'

export type RecipeTotal = { total: Macros; nutritionComplete: boolean }

/**
 * Total nutrition (and the Nutrition Complete flag) of each Recipe, computed live from its Ingredients'
 * Foods in two queries. A soft-deleted Recipe still counts: a Prepared Meal outlives its Recipe (ADR-0019),
 * and so do the Foods of its Ingredients (ADR-0034). Ids with no row are absent from the map.
 */
export async function loadRecipeTotals(recipeIds: number[]): Promise<Map<number, RecipeTotal>> {
  const result = new Map<number, RecipeTotal>()
  if (recipeIds.length === 0) return result
  const [recipeRows, ingredientRows] = await Promise.all([
    db.select({ id: recipes.id, nutritionComplete: recipes.nutritionComplete }).from(recipes).where(inArray(recipes.id, recipeIds)),
    db.select().from(ingredients)
      .innerJoin(foods, eq(ingredients.foodId, foods.id))
      .where(and(inArray(ingredients.recipeId, recipeIds), isNull(ingredients.dateDeleted))),
  ])
  for (const r of recipeRows) {
    const items = ingredientRows
      .filter((row) => row.ingredients.recipeId === r.id)
      .map((row) => {
        const food = mapFood(row.foods)
        return { source: food, quantity: Number(row.ingredients.quantity), unit: row.ingredients.servingUnit ?? food.servingUnit }
      })
    result.set(r.id, { total: recipeTotalMacros(items), nutritionComplete: r.nutritionComplete })
  }
  return result
}
