import type { Ingredient } from '@/types/Ingredient'

const FRACTIONS: [number, string][] = [[0, ''], [0.25, '¼'], [1 / 3, '⅓'], [0.5, '½'], [2 / 3, '⅔'], [0.75, '¾'], [1, '']]

/** Multiplier from the recipe's own servings to the chosen servings; 1 when the recipe has no usable serves. */
export function scaleFactor(target: number, base: number | null | undefined): number {
  return base != null && base > 0 ? target / base : 1
}

/** The nearest of ¼ ⅓ ½ ⅔ ¾ (or a whole), as a mixed number. A non-zero amount never shows as 0. */
export function formatFraction(n: number): string {
  const whole = Math.floor(n)
  const rest = n - whole
  const [value, glyph] = FRACTIONS.reduce((best, f) => (Math.abs(f[0] - rest) < Math.abs(best[0] - rest) ? f : best))
  const total = whole + (value === 1 ? 1 : 0)
  if (total === 0 && glyph === '') return '¼'
  return glyph === '' ? String(total) : `${total === 0 ? '' : total}${glyph}`
}

/** Grams: whole numbers, or the nearest 0.5 below 10 g. Every other unit: nearest fraction. */
export function formatScaledQuantity(quantity: number, unit: string): string {
  if (unit !== 'g') return formatFraction(quantity)
  if (quantity >= 10) return String(Math.round(quantity))
  return String(Math.max(0.5, Math.round(quantity * 2) / 2))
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
