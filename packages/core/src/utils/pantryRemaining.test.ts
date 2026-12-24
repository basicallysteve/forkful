import { describe, it, expect } from 'vitest'
import { isValidRemainingAmount, parseRemaining } from './pantryRemaining'

describe('isValidRemainingAmount (#565 slice B)', () => {
  it.each([[0, 2], [0.5, 2], [2, 2], [1.25, 1.25]])('accepts %s of %s', (remaining, current) => {
    expect(isValidRemainingAmount(remaining, current)).toBe(true)
  })

  it.each([
    ['negative', -1],
    ['more than the item holds', 2.01],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['a numeric string', '1'],
    ['null', null],
    ['undefined', undefined],
    ['a very large number', 1e12],
  ])('rejects %s', (_label, value) => {
    expect(isValidRemainingAmount(value, 2)).toBe(false)
  })
})

describe('parseRemaining (#843)', () => {
  it.each([['0', 0], ['2', 2], [' 1.5 ', 1.5]])('reads %j as %s', (text, expected) => {
    expect(parseRemaining(text, 2)).toBe(expected)
  })

  it.each([[''], ['  '], ['abc'], ['-1'], ['2.01'], ['1e21'], ['Infinity'], ['NaN']])('rejects %j', (text) => {
    expect(parseRemaining(text, 2)).toBeNull()
  })
})
