import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { calculatePantryStatus } from './pantryStatus'

const NOW = new Date('2026-06-15T12:00:00.000Z')
const DAY = 24 * 60 * 60 * 1000
const at = (offsetMs: number) => new Date(NOW.getTime() + offsetMs)

describe('calculatePantryStatus', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('is good when there is no expiration date', () => {
    expect(calculatePantryStatus(null)).toBe('good')
  })

  it('is good well beyond a week out', () => {
    expect(calculatePantryStatus(at(30 * DAY))).toBe('good')
    expect(calculatePantryStatus(at(10 * 365 * DAY))).toBe('good')
  })

  it('is expiring-soon exactly 7 days out', () => {
    expect(calculatePantryStatus(at(7 * DAY))).toBe('expiring-soon')
  })

  it('is expiring-soon just under 7 days out', () => {
    expect(calculatePantryStatus(at(7 * DAY - 1))).toBe('expiring-soon')
  })

  it('is good one millisecond past 7 days out (partial days round up to 8)', () => {
    expect(calculatePantryStatus(at(7 * DAY + 1))).toBe('good')
  })

  it('is expiring-soon for tomorrow and a few days out', () => {
    expect(calculatePantryStatus(at(DAY))).toBe('expiring-soon')
    expect(calculatePantryStatus(at(3 * DAY))).toBe('expiring-soon')
  })

  it('is expiring-soon at the exact current instant', () => {
    expect(calculatePantryStatus(at(0))).toBe('expiring-soon')
  })

  // NOTE: current behavior. Math.ceil rounds a negative fraction up to -0, so anything that expired
  // less than 24 hours ago is still "expiring-soon", not "expired".
  it('is still expiring-soon for up to 24 hours after the expiration instant', () => {
    expect(calculatePantryStatus(at(-1))).toBe('expiring-soon')
    expect(calculatePantryStatus(at(-12 * 60 * 60 * 1000))).toBe('expiring-soon')
    expect(calculatePantryStatus(at(-DAY + 1))).toBe('expiring-soon')
  })

  it('is expired once 24 hours or more past the expiration instant', () => {
    expect(calculatePantryStatus(at(-DAY))).toBe('expired')
    expect(calculatePantryStatus(at(-DAY - 1))).toBe('expired')
  })

  it('is expired for dates far in the past', () => {
    expect(calculatePantryStatus(at(-30 * DAY))).toBe('expired')
    expect(calculatePantryStatus(new Date('1970-01-01T00:00:00.000Z'))).toBe('expired')
  })

  it('reads the clock on every call', () => {
    const date = at(2 * DAY)
    expect(calculatePantryStatus(date)).toBe('expiring-soon')
    vi.setSystemTime(at(10 * DAY))
    expect(calculatePantryStatus(date)).toBe('expired')
  })

  // NOTE: current behavior. An Invalid Date gives NaN days, every comparison is false, so it is "good".
  it('treats an Invalid Date as good', () => {
    expect(calculatePantryStatus(new Date('not a date'))).toBe('good')
  })
})
