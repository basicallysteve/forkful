import { describe, expect, it } from 'vitest'

describe('timezone configuration', () => {
  it('pins TZ to America/New_York and resolves EST/EDT offsets', () => {
    expect(process.env.TZ).toBe('America/New_York')
    expect(new Date().getTimezoneOffset()).not.toBe(0)
    expect(new Date('2026-01-15T12:00:00Z').getTimezoneOffset()).toBe(300)
    expect(new Date('2026-07-15T12:00:00Z').getTimezoneOffset()).toBe(240)
  })
})
