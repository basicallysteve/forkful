import type { foods, products } from '@/db/schema'
import type { Food, FoodSource, Measurement } from '@/types/Food'
import type { Product, ProductSource } from '@/types/Product'

export function parseMeasurements(raw: unknown): Measurement[] {
  if (!Array.isArray(raw)) return []
  return raw.map((m) => (typeof m === 'string' ? { unit: m } : m as Measurement))
}

// Coerces a numeric column. A null stays null (not 0) so a Parent Food with no nutrition data is not
// shown as 0 (#353). The exported Food type still says `number`; widening it to `number | null`
// ripples into views, so that is left for the #353 schema slice. The columns are NOT NULL today.
function nutrient(value: string | number | null | undefined): number {
  return (value == null ? null : Number(value)) as number
}

function optionalNumber(value: string | null | undefined): number | undefined {
  return value != null ? Number(value) : undefined
}

export function mapFood(row: typeof foods.$inferSelect): Food {
  return {
    id: row.id,
    name: row.name,
    calories: row.calories,
    protein: nutrient(row.protein),
    carbs: nutrient(row.carbs),
    fat: nutrient(row.fat),
    fiber: nutrient(row.fiber),
    saturatedFat: optionalNumber(row.saturatedFat),
    sugar: optionalNumber(row.sugar),
    sodium: optionalNumber(row.sodium),
    servingSize: Number(row.servingSize ?? 1),
    servingUnit: row.servingUnit ?? 'g',
    measurements: parseMeasurements(row.measurements),
    density: optionalNumber(row.density),
    externalId: row.externalId ?? undefined,
    source: (row.source as FoodSource) ?? 'manual',
  }
}

export function mapProduct(row: typeof products.$inferSelect): Product {
  return {
    id: row.id,
    slug: row.slug ?? undefined,
    name: row.name,
    barcode: row.barcode ?? undefined,
    externalId: row.externalId ?? undefined,
    parentFoodId: row.parentFoodId ?? undefined,
    calories: row.calories,
    protein: nutrient(row.protein),
    carbs: nutrient(row.carbs),
    fat: nutrient(row.fat),
    fiber: nutrient(row.fiber),
    saturatedFat: optionalNumber(row.saturatedFat),
    sugar: optionalNumber(row.sugar),
    sodium: optionalNumber(row.sodium),
    servingSize: Number(row.servingSize ?? 1),
    servingUnit: row.servingUnit ?? 'g',
    measurements: parseMeasurements(row.measurements),
    density: optionalNumber(row.density),
    source: (row.source as ProductSource) ?? 'manual',
  }
}
