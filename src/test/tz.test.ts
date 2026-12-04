import { describe, expect, it } from 'vitest'

describe('timezone configuration', () => {
  it('pins TZ to America/New_York and has a non-UTC offset', () => {
    expect(process.env.TZ).toBe('America/New_York')
    expect(new Date().getTimezoneOffset()).not.toBe(0)
  })
})
