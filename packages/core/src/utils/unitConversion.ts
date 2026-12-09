import convert from 'convert-units'
import pluralize from 'pluralize'
import type { Food } from '../types/Food'

/**
 * The synthetic, app-wide count unit meaning "one item / one package" (see ADR-0022). It is an
 * Uncalibrated Custom Unit that is never stored in a Food's Measurements; the shopping unit picker
 * offers it in addition to a Food's own units, and it is the default when a Food has no Custom Unit.
 * "each" is invariant in the plural, so register it as uncountable to stop "6 eaches".
 */
export const EACH_UNIT = 'each'
pluralize.addUncountableRule(EACH_UNIT)

// convert-units calls the US pint 'pnt'; the app says 'pt'.
const toLibraryUnit = (unit: string) => (unit === 'pt' ? 'pnt' : unit)

export type UnitCategory = 'mass' | 'volume' | 'custom'

export const MASS_UNITS = ['g', 'kg', 'oz', 'lb', 'mg'] as const
export type MassUnit = typeof MASS_UNITS[number]

export const VOLUME_UNITS = ['ml', 'l', 'cup', 'Tbs', 'tsp', 'fl-oz', 'gal', 'qt', 'pt'] as const
export type VolumeUnit = typeof VOLUME_UNITS[number]

export const CUSTOM_UNITS = ['slice', 'piece', 'serving', 'portion', 'loaf', 'can', 'bottle', 'package', 'scoop', 'stick', 'tablet', 'pouch', 'punnet', 'bar', 'packet'] as const
export type CustomUnit = typeof CUSTOM_UNITS[number]

export type FoodUnit = MassUnit | VolumeUnit | CustomUnit

export function getUnitCategory(unit: string): UnitCategory {
  if (MASS_UNITS.includes(unit as MassUnit)) return 'mass'
  if (VOLUME_UNITS.includes(unit as VolumeUnit)) return 'volume'
  return 'custom'
}

export function canConvert(fromUnit: string, toUnit: string, density?: number): boolean {
  const fromCat = getUnitCategory(fromUnit)
  const toCat = getUnitCategory(toUnit)
  if (fromCat === 'custom' || toCat === 'custom') return false
  if (fromCat === toCat) return true
  return !!(density && density > 0)
}

export function convertUnit({ value, fromUnit, toUnit, density }: { value: number; fromUnit: string; toUnit: string; density?: number }): number | null {
  if (fromUnit === toUnit) return value

  const fromCat = getUnitCategory(fromUnit)
  const toCat = getUnitCategory(toUnit)

  if (fromCat === 'custom' || toCat === 'custom') return null

  try {
    if (fromCat === toCat) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return convert(value).from(toLibraryUnit(fromUnit) as any).to(toLibraryUnit(toUnit) as any)
    }

    if (!density || density <= 0) return null

    if (fromCat === 'mass' && toCat === 'volume') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const grams = convert(value).from(toLibraryUnit(fromUnit) as any).to('g' as any)
      const ml = grams / density
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return convert(ml).from('ml' as any).to(toLibraryUnit(toUnit) as any)
    }

    // volume → mass
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ml = convert(value).from(toLibraryUnit(fromUnit) as any).to('ml' as any)
    const grams = ml * density
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return convert(grams).from('g' as any).to(toLibraryUnit(toUnit) as any)
  } catch {
    return null
  }
}

export function getAllowedUnits(baseUnit: string, density?: number): string[] {
  const category = getUnitCategory(baseUnit)
  const hasDensity = density != null && density > 0

  if (category === 'mass') {
    return hasDensity ? [...MASS_UNITS, ...VOLUME_UNITS] : [...MASS_UNITS]
  }
  if (category === 'volume') {
    return hasDensity ? [...VOLUME_UNITS, ...MASS_UNITS] : [...VOLUME_UNITS]
  }
  return [baseUnit, ...CUSTOM_UNITS.filter(u => u !== baseUnit)]
}

/** True when a unit is neither a standard mass nor volume unit — i.e. a natural "purchase" unit (piece, can, fruit, bunch, …). */
export function isCustomUnit(unit: string): boolean {
  return getUnitCategory(unit) === 'custom'
}

/**
 * The display form of a unit for a given amount. Custom Units are pluralised to read naturally
 * (e.g. "6 fruits", "2 loaves", "1 slice"); standard mass/volume symbols are always left unchanged
 * (e.g. "6 g", never "6 gs"). Pluralisation follows English count rules — singular only at exactly 1.
 */
export function formatUnitForAmount(amount: number, unit: string): string {
  if (!unit || !isCustomUnit(unit)) return unit
  return pluralize(unit, amount)
}

/** Order units so Custom Units come first (the natural purchase units), preserving each group's original order. */
export function sortUnitsCustomFirst(units: string[]): string[] {
  return [
    ...units.filter(isCustomUnit),
    ...units.filter((unit) => !isCustomUnit(unit)),
  ]
}

/**
 * The unit a shopping line defaults to when a Food is selected: the Food's first Custom Unit if it
 * has one (so you buy "5 limes", not "100 g of limes"), otherwise the Each Count Unit. The Serving
 * Unit is never used as a shopping default — a bare mass/volume anchor ("6 g") reads unnaturally on
 * a grocery list, so grams-only Foods fall back to a count ("6 each"). See ADR-0022.
 */
export function preferredShoppingUnit(units: string[]): string {
  return units.find(isCustomUnit) ?? EACH_UNIT
}

/**
 * The unit options offered by the shopping list's Advanced picker for a Food: the Food's own
 * Measurements plus the always-available Each Count Unit, Custom Units first.
 */
export function shoppingUnitOptions(foodUnits: string[]): string[] {
  return sortUnitsCustomFirst([...new Set([...foodUnits, EACH_UNIT])])
}

// The units a Food may be logged in: its own Measurements, always including its base serving unit
// (falling back to 'serving' when a Food defines neither). Shared by the client unit picker and the
// server-side reject check so the two can never disagree on what's valid.
export function allowedUnitsForFood(food: Pick<Food, 'measurements' | 'servingUnit'>): string[] {
  const units = food.measurements.map((m) => m.unit).filter(Boolean)
  if (food.servingUnit && !units.includes(food.servingUnit)) units.unshift(food.servingUnit)
  return units.length > 0 ? units : ['serving']
}

export function getUnitLabel(unit: string): string {
  const labels: Record<string, string> = {
    g: 'grams',
    kg: 'kilograms',
    oz: 'ounces',
    lb: 'pounds',
    mg: 'milligrams',
    ml: 'milliliters',
    l: 'liters',
    cup: 'cups',
    Tbs: 'tablespoons',
    tsp: 'teaspoons',
    'fl-oz': 'fluid ounces',
    gal: 'gallons',
    qt: 'quarts',
    pt: 'pints',
    slice: 'slices',
    piece: 'pieces',
    serving: 'servings',
    portion: 'portions',
    loaf: 'loaves',
    can: 'cans',
    bottle: 'bottles',
    package: 'packages',
    scoop: 'scoops',
    stick: 'sticks',
    tablet: 'tablets',
    pouch: 'pouches',
    punnet: 'punnets',
    bar: 'bars',
    packet: 'packets',
    each: 'each',
  }
  return labels[unit] || unit
}

const SINGULAR_UNIT_LABELS: Record<string, string> = {
  g: 'gram',
  kg: 'kilogram',
  oz: 'ounce',
  lb: 'pound',
  mg: 'milligram',
  ml: 'milliliter',
  l: 'liter',
  cup: 'cup',
  Tbs: 'tablespoon',
  tsp: 'teaspoon',
  'fl-oz': 'fluid ounce',
  gal: 'gallon',
  qt: 'quart',
  pt: 'pint',
}

/**
 * An amount with its unit spelled out, e.g. "1 cup", "2 cups", "200 grams", "1 slice". The singular
 * name is used at exactly 1, the plural otherwise (so 0.5 is "0.5 cups"). Custom Units go through
 * pluralize. With no unit, just the amount.
 */
export function formatAmountWithUnit(amount: number, unit: string | null | undefined): string {
  if (!unit) return `${amount}`
  const standard = SINGULAR_UNIT_LABELS[unit]
  // Mass and volume units have spelled-out names; every other (custom) unit goes through pluralize.
  const label = standard
    ? (amount === 1 ? standard : getUnitLabel(unit))
    : pluralize(unit, amount)
  return `${amount} ${label}`
}

export function getAllUnits(): { mass: string[]; volume: string[]; custom: string[] } {
  return {
    mass: [...MASS_UNITS],
    volume: [...VOLUME_UNITS],
    custom: [...CUSTOM_UNITS],
  }
}
