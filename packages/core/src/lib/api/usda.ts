import { apiFetch } from './errors'
import type { Measurement } from '../../types/Food'
import type { Product } from '../../types/Product'
import type { USDABrandedItem } from '../../types/Usda'
import {
  KCAL_ID, PROTEIN_ID, CARBS_ID, FAT_ID, FIBER_ID, SAT_FAT_ID, SUGAR_ID, SODIUM_ID,
  getNutrientValue, getNutrientValueOrUndefined,
} from '../../utils/usdaNutrients'

export type UsdaBrandedSearch<T> = { products: T[]; unavailable?: boolean }

/**
 * Searches USDA branded products. Never throws on an HTTP failure: a 503 with `unavailable: true`
 * (no USDA API key) is reported as `unavailable`, any other failure as no products.
 */
export async function apiSearchUsdaBranded<T = unknown>(query: string): Promise<UsdaBrandedSearch<T>> {
  const res = await apiFetch(`/api/usda/search?q=${encodeURIComponent(query)}&type=branded`)
  if (res.ok) return res.json()
  if (res.status === 503) {
    const body = await res.json().catch(() => null)
    if (body?.unavailable) return { products: [], unavailable: true }
  }
  return { products: [] }
}

/**
 * Maps a USDA Branded food item to a Product.
 * Branded foods have their own serving size from the label.
 * Nutrients in the USDA Branded database are expressed per 100g and must be scaled.
 * Does not fetch portions — use importUSDABrandedProduct for full import.
 */
export function mapUSDABrandedToProduct(item: USDABrandedItem): Omit<Product, 'id'> {
  const n = item.foodNutrients
  const servingSize = item.servingSize ?? 100
  const servingUnit = item.servingSizeUnit ?? 'g'
  const isGramBased = /^g$/i.test(servingUnit)
  const scale = isGramBased ? servingSize / 100 : 1

  return {
    name: item.description,
    barcode: item.gtinUpc ?? undefined,
    externalId: String(item.fdcId),
    calories: Math.round(getNutrientValue(n, KCAL_ID) * scale),
    protein: Math.round(getNutrientValue(n, PROTEIN_ID) * scale * 10) / 10,
    carbs: Math.round(getNutrientValue(n, CARBS_ID) * scale * 10) / 10,
    fat: Math.round(getNutrientValue(n, FAT_ID) * scale * 10) / 10,
    fiber: Math.round(getNutrientValue(n, FIBER_ID) * scale * 10) / 10,
    saturatedFat: (() => {
      const v = getNutrientValueOrUndefined(n, SAT_FAT_ID)
      return v != null ? Math.round(v * scale * 10) / 10 : undefined
    })(),
    sugar: (() => {
      const v = getNutrientValueOrUndefined(n, SUGAR_ID)
      return v != null ? Math.round(v * scale * 10) / 10 : undefined
    })(),
    sodium: (() => {
      const v = getNutrientValueOrUndefined(n, SODIUM_ID)
      return v != null ? Math.round(v * scale) : undefined
    })(),
    servingSize,
    servingUnit,
    measurements: [{ unit: servingUnit }],
    source: 'usda_branded' as const,
  }
}

/**
 * Async import: maps a USDA Branded item to a Product, enriched with
 * Measurements and Density fetched via the internal /api/usda/food/[fdcId] route.
 * No USDA API key is used on the client. Falls back to the plain mapping on any failure.
 */
export async function importUSDABrandedProduct(item: USDABrandedItem): Promise<Omit<Product, 'id'>> {
  const base = mapUSDABrandedToProduct(item)
  try {
    const res = await apiFetch(`/api/usda/food/${item.fdcId}`)
    if (!res.ok) return base
    const { measurements, density } = await res.json() as { measurements: Measurement[]; density: number | null }
    return {
      ...base,
      measurements: [{ unit: base.servingUnit }, ...measurements],
      ...(density != null ? { density } : {}),
    }
  } catch {
    return base
  }
}
