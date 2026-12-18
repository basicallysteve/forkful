import type { Food } from '../types/Food'
import type { Product } from '../types/Product'
import { MASS_UNITS, VOLUME_UNITS, allowedUnitsForFood, convertUnit, getUnitCategory } from './unitConversion'

type Kind = 'mass' | 'volume'
type Canonical = { kind: Kind; value: number }

/** A Custom Unit's calibration as grams or ml per unit, grams tried first (ADR-0028). */
function calibration(food: Pick<Food, 'measurements'>, unit: string): Canonical | null {
  const m = food.measurements.find((x) => x.unit === unit)
  if (m?.gramsPerUnit && m.gramsPerUnit > 0) return { kind: 'mass', value: m.gramsPerUnit }
  if (m?.mlPerUnit && m.mlPerUnit > 0) return { kind: 'volume', value: m.mlPerUnit }
  return null
}

/**
 * Convert `amount` of `from` into `to` for a Food: standard units directly, Calibrated Custom Units
 * through their grams/ml per unit, and mass<->volume through Density. Returns null when any step is
 * unresolvable (uncalibrated unit, or mass<->volume without Density). Pure and framework-free so the
 * iOS port can reuse it (ADR-0028).
 */
export function convertFoodAmount(
  food: Pick<Food, 'measurements' | 'density'>,
  amount: number,
  from: string,
  to: string,
): number | null {
  if (from === to) return amount

  const fromCat = getUnitCategory(from)
  const toCat = getUnitCategory(to)

  // Standard <-> standard needs no calibration.
  if (fromCat !== 'custom' && toCat !== 'custom') {
    return convertUnit({ value: amount, fromUnit: from, toUnit: to, density: food.density })
  }

  // Resolve the source to grams or ml.
  let source: Canonical
  if (fromCat === 'custom') {
    const cal = calibration(food, from)
    if (!cal) return null
    source = { kind: cal.kind, value: amount * cal.value }
  } else {
    const kind: Kind = fromCat === 'mass' ? 'mass' : 'volume'
    const base = convertUnit({ value: amount, fromUnit: from, toUnit: kind === 'mass' ? 'g' : 'ml' })
    if (base === null) return null
    source = { kind, value: base }
  }

  // Express it in the target's base kind (grams or ml), then size it to the target unit.
  let targetKind: Kind
  let perUnit = 1
  if (toCat === 'custom') {
    const cal = calibration(food, to)
    if (!cal) return null
    targetKind = cal.kind
    perUnit = cal.value
  } else {
    targetKind = toCat === 'mass' ? 'mass' : 'volume'
  }

  let inTargetKind = source.value
  if (source.kind !== targetKind) {
    const density = food.density
    if (!density || density <= 0) return null
    inTargetKind = source.kind === 'mass' ? source.value / density : source.value * density
  }

  if (toCat === 'custom') return inTargetKind / perUnit
  return convertUnit({ value: inTargetKind, fromUnit: targetKind === 'mass' ? 'g' : 'ml', toUnit: to })
}

/** A Product only offers its own Measurements (its Serving Definition unit when it has none). */
export function unitsForProduct(product: Pick<Product, 'measurements' | 'servingUnit'>): string[] {
  const units = product.measurements.map((m) => m.unit).filter(Boolean)
  return units.length > 0 ? units : [product.servingUnit || 'serving']
}

/**
 * The units a Food can be logged in against a Pantry Item stocked in `pantryUnit`, pantry unit first: that
 * unit's whole standard family, plus the Food's own units that convert to it through its Measurements and
 * Density. Shared by the Log dialog and POST /api/log, so a unit offered always deducts.
 */
export function unitsForPantryItem(
  food: Pick<Food, 'measurements' | 'servingUnit' | 'density'>,
  pantryUnit: string,
): string[] {
  const category = getUnitCategory(pantryUnit)
  const family: readonly string[] = category === 'mass' ? MASS_UNITS : category === 'volume' ? VOLUME_UNITS : []
  const own = allowedUnitsForFood(food).filter(
    (u) => u !== pantryUnit && !family.includes(u) && convertFoodAmount(food, 1, u, pantryUnit) !== null,
  )
  return [pantryUnit, ...family.filter((u) => u !== pantryUnit), ...own]
}
