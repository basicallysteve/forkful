import { getUnitLabel } from '@/utils/unitConversion'

const MS_PER_DAY = 24 * 60 * 60 * 1000

function plural(days: number): string {
  return `${days} days`
}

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
  if (days > 1) return `expires in ${plural(days)}`
  if (days === 1) return 'expires tomorrow'
  if (days === 0) return 'expires today'
  if (days === -1) return 'Expired yesterday'
  return `Expired ${plural(-days)} ago`
}

/** What is left of a Pantry Item, e.g. "2 cups left". Exactly one keeps the unit as stored ("1 cup left"). */
export function pantryLeftText(amount: number, unit: string | null): string {
  if (!unit) return `${amount} left`
  return `${amount} ${amount === 1 ? unit : getUnitLabel(unit)} left`
}
