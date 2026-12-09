import { formatAmountWithUnit } from '@/utils/unitConversion'
import { fillLevelLabel } from '@/utils/fillLevel'
import type { FillLevel } from '@/types/PantryItem'

const MS_PER_DAY = 24 * 60 * 60 * 1000

/**
 * The note under an "In your pantry" row in the Log dialog: Frozen, how long until it expires, or how
 * long ago it expired (an expired item can still be logged). Null when there is no date to report.
 * The expiry is a calendar date stored at UTC midnight, so it is compared with today's local date.
 */
export function pantryExpiryNote(expirationDate: string | null, frozen: boolean, today: Date): string | null {
  if (frozen) return 'Frozen'
  if (!expirationDate) return null
  const expires = new Date(expirationDate)
  const expiresDay = Date.UTC(expires.getUTCFullYear(), expires.getUTCMonth(), expires.getUTCDate())
  const todayDay = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
  const days = Math.round((expiresDay - todayDay) / MS_PER_DAY)
  if (days > 1) return `expires in ${days} days`
  if (days === 1) return 'expires tomorrow'
  if (days === 0) return 'expires today'
  if (days === -1) return 'Expired yesterday'
  return `Expired ${-days} days ago`
}

/** What is left of a Pantry Item, e.g. "2 cups left". Exactly one is singular ("1 cup left"). A Fill Level item shows its level instead. */
export function pantryLeftText(amount: number, unit: string | null, fillLevel?: FillLevel | null): string {
  if (fillLevel) return fillLevelLabel(fillLevel)
  return `${formatAmountWithUnit(amount, unit)} left`
}

/** The stock shown on a Suggested row, e.g. "3 cups in pantry"; a Fill Level item shows its level. */
export function pantryInText(amount: number, unit: string | null, fillLevel?: FillLevel | null): string {
  if (fillLevel) return fillLevelLabel(fillLevel)
  return `${formatAmountWithUnit(amount, unit)} in pantry`
}

function dayNumber(day: string): number {
  const [y, m, d] = day.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

/**
 * The note on a Suggested row: "Last entered: 2 cups · yesterday". `logDate` is the entry's user-local day
 * and `today` the user's local today (both YYYY-MM-DD). Null for a zero amount (legacy rows).
 */
export function lastEnteredNote(amount: number, unit: string | null, logDate: string, today: string): string | null {
  if (!(amount > 0)) return null
  const days = Math.max(0, Math.round((dayNumber(today) - dayNumber(logDate)) / MS_PER_DAY))
  const when = days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`
  return `Last entered: ${formatAmountWithUnit(amount, unit)} · ${when}`
}
