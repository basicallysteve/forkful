/**
 * Whether `remaining` is a usable "I still have some left" amount for a Pantry Item that holds `current`:
 * a finite number from 0 up to what the item holds now (#565 slice B). Both are in the Pantry Item's unit.
 */
export function isValidRemainingAmount(remaining: unknown, current: number): remaining is number {
  return typeof remaining === 'number' && Number.isFinite(remaining) && remaining >= 0 && remaining <= current
}

/** The amount typed for "I still have some left", or null when it is blank or not a usable number (#843). */
export function parseRemaining(value: string, amountLeft: number): number | null {
  if (value.trim() === '') return null
  const n = Number(value)
  return isValidRemainingAmount(n, amountLeft) ? n : null
}
