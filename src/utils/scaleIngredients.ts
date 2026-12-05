import type { Ingredient } from '@/types/Ingredient'

// Stub: real implementation lands in the next commit.
export const scaleFactor = (_t: number, _b: number | null | undefined): number => 0
export const formatFraction = (n: number): string => String(n)
export const formatScaledQuantity = (n: number, _u: string): string => String(n)
export const formatScaleLabel = (_f: number): string => ''
export const scaleIngredients = (i: Ingredient[], _f: number): Ingredient[] => i.map((x) => ({ ...x, quantity: -1 }))
