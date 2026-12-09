import type { Ingredient } from '@/types/Ingredient'
import { getUnitCategory } from '@/utils/unitConversion'

const FRACTIONS: [number, string][] = [[0, ''], [0.25, '¼'], [1 / 3, '⅓'], [0.5, '½'], [2 / 3, '⅔'], [0.75, '¾'], [1, '']]
const EIGHTHS: [number, string][] = [[0.125, '⅛'], [0.375, '⅜'], [0.625, '⅝'], [0.875, '⅞']]

// Up to 2 decimals, trailing zeros trimmed (2.30 -> "2.3").
const decimal = (n: number) => String(Number(n.toFixed(2)))

/** Multiplier from the recipe's own servings to the chosen servings; 1 when the recipe has no usable serves. */
export function scaleFactor(target: number, base: number | null | undefined): number {
  return base != null && base > 0 ? target / base : 1
}

/**
 * The nearest of ¼ ⅓ ½ ⅔ ¾ (plus ⅛ ⅜ ⅝ ⅞ below 1 when asked), as a mixed number. When a non-zero
 * amount would round to 0, its real decimal is shown instead.
 */
export function formatFraction(n: number, { eighths = false }: { eighths?: boolean } = {}): string {
  const whole = Math.floor(n)
  const rest = n - whole
  const options = eighths && whole === 0 ? [...FRACTIONS, ...EIGHTHS] : FRACTIONS
  const [value, glyph] = options.reduce((best, f) => (Math.abs(f[0] - rest) < Math.abs(best[0] - rest) ? f : best))
  const total = whole + (value === 1 ? 1 : 0)
  if (glyph !== '') return `${total === 0 ? '' : total}${glyph}`
  return total === 0 && n > 0 ? decimal(n) : String(total)
}

const FRACTION_UNITS = ['cup', 'Tbs', 'tsp', 'fl-oz', 'gal', 'qt', 'pt']

/**
 * Grams: whole numbers, or the nearest 0.5 below 10 g. Cups, spoons, fl-oz, gal, qt, pt and count/custom units:
 * nearest fraction. Every other mass or volume unit: up to 2 decimals.
 */
export function formatScaledQuantity(quantity: number, unit: string): string {
  if (unit === 'g') {
    if (quantity >= 10) return String(Math.round(quantity))
    return String(Math.max(0.5, Math.round(quantity * 2) / 2))
  }
  if (FRACTION_UNITS.includes(unit) || getUnitCategory(unit) === 'custom') {
    return formatFraction(quantity, { eighths: unit === 'tsp' || unit === 'Tbs' })
  }
  return decimal(quantity)
}

export function formatScaleLabel(factor: number): string {
  return `(scaled ×${Number(factor.toFixed(2))})`
}

const hasAmount = (quantity: number) => Number.isFinite(quantity) && quantity > 0

/** Scales quantities and calories; amount-less items (to taste) are left as they are. Does not mutate. */
export function scaleIngredients(ingredients: Ingredient[], factor: number): Ingredient[] {
  return ingredients.map((i) =>
    hasAmount(i.quantity) ? { ...i, quantity: i.quantity * factor, calories: (i.calories || 0) * factor } : { ...i },
  )
}
