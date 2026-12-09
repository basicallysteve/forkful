import { describe, expect, it } from 'vitest'
import { CUSTOM_UNITS, EACH_UNIT, canConvert, convertUnit, formatAmountWithUnit, getAllowedUnits, formatUnitForAmount, getUnitCategory, getUnitLabel, preferredShoppingUnit, shoppingUnitOptions } from './unitConversion'

describe('formatUnitForAmount', () => {
  it('leaves standard mass and volume symbols unchanged regardless of amount', () => {
    expect(formatUnitForAmount(6, 'g')).toBe('g')
    expect(formatUnitForAmount(1, 'g')).toBe('g')
    expect(formatUnitForAmount(2, 'oz')).toBe('oz')
    expect(formatUnitForAmount(3, 'ml')).toBe('ml')
    expect(formatUnitForAmount(4, 'cup')).toBe('cup')
    expect(formatUnitForAmount(5, 'fl-oz')).toBe('fl-oz')
  })

  it('pluralises custom units when the amount is not exactly one', () => {
    expect(formatUnitForAmount(6, 'fruit')).toBe('fruits')
    expect(formatUnitForAmount(2, 'piece')).toBe('pieces')
    expect(formatUnitForAmount(0, 'can')).toBe('cans')
  })

  it('keeps the singular form of a custom unit at exactly one', () => {
    expect(formatUnitForAmount(1, 'fruit')).toBe('fruit')
    expect(formatUnitForAmount(1, 'loaf')).toBe('loaf')
  })

  it('handles irregular plurals', () => {
    expect(formatUnitForAmount(3, 'loaf')).toBe('loaves')
    expect(formatUnitForAmount(2, 'box')).toBe('boxes')
  })

  it('treats fractional amounts other than one as plural', () => {
    expect(formatUnitForAmount(0.5, 'fruit')).toBe('fruits')
    expect(formatUnitForAmount(1.5, 'fruit')).toBe('fruits')
  })

  it('returns an empty string unchanged', () => {
    expect(formatUnitForAmount(2, '')).toBe('')
  })

  it('leaves the Each Count Unit invariant in the plural', () => {
    expect(formatUnitForAmount(1, EACH_UNIT)).toBe('each')
    expect(formatUnitForAmount(6, EACH_UNIT)).toBe('each')
    expect(formatUnitForAmount(0.5, EACH_UNIT)).toBe('each')
  })
})

describe('preferredShoppingUnit', () => {
  it('prefers the food’s first custom unit', () => {
    expect(preferredShoppingUnit(['g', 'piece'])).toBe('piece')
    expect(preferredShoppingUnit(['oz', 'slice', 'g'])).toBe('slice')
  })

  it('falls back to "each" when the food has only mass/volume units', () => {
    expect(preferredShoppingUnit(['g'])).toBe('each')
    expect(preferredShoppingUnit(['cup'])).toBe('each')
    expect(preferredShoppingUnit([])).toBe('each')
  })
})

describe('shoppingUnitOptions', () => {
  it('appends the Each Count Unit and lists custom units first', () => {
    expect(shoppingUnitOptions(['g', 'oz'])).toEqual(['each', 'g', 'oz'])
    expect(shoppingUnitOptions(['g', 'piece'])).toEqual(['piece', 'each', 'g'])
  })

  it('does not duplicate "each" when the food already lists it', () => {
    expect(shoppingUnitOptions(['each', 'g'])).toEqual(['each', 'g'])
  })
})

describe('more count units (#182)', () => {
  const NEW_UNITS = ['scoop', 'stick', 'tablet', 'pouch', 'punnet', 'bar', 'packet']

  it('lists the new units as built-in custom units', () => {
    for (const unit of NEW_UNITS) expect(CUSTOM_UNITS).toContain(unit)
  })

  it('categorises the new units as custom', () => {
    for (const unit of NEW_UNITS) expect(getUnitCategory(unit)).toBe('custom')
  })

  it('pluralises them by amount', () => {
    expect(formatUnitForAmount(2, 'scoop')).toBe('scoops')
    expect(formatUnitForAmount(1, 'stick')).toBe('stick')
    expect(formatUnitForAmount(0.5, 'stick')).toBe('sticks')
    expect(formatUnitForAmount(3, 'punnet')).toBe('punnets')
    expect(formatUnitForAmount(2, 'packet')).toBe('packets')
  })

  it('gives each a plural label', () => {
    expect(getUnitLabel('scoop')).toBe('scoops')
    expect(getUnitLabel('stick')).toBe('sticks')
    expect(getUnitLabel('tablet')).toBe('tablets')
    expect(getUnitLabel('pouch')).toBe('pouches')
    expect(getUnitLabel('punnet')).toBe('punnets')
    expect(getUnitLabel('bar')).toBe('bars')
    expect(getUnitLabel('packet')).toBe('packets')
  })
})

describe('formatAmountWithUnit', () => {
  it('uses the singular name at exactly 1', () => {
    expect(formatAmountWithUnit(1, 'cup')).toBe('1 cup')
    expect(formatAmountWithUnit(1, 'g')).toBe('1 gram')
  })

  it('uses the plural name otherwise, including fractions below 1', () => {
    expect(formatAmountWithUnit(2, 'cup')).toBe('2 cups')
    expect(formatAmountWithUnit(0.5, 'cup')).toBe('0.5 cups')
    expect(formatAmountWithUnit(200, 'g')).toBe('200 grams')
  })

  it('pluralises custom units by count', () => {
    expect(formatAmountWithUnit(1, 'slice')).toBe('1 slice')
    expect(formatAmountWithUnit(2, 'slice')).toBe('2 slices')
  })

  it('pluralises custom units that are not in the standard label map', () => {
    expect(formatAmountWithUnit(2, 'fruit')).toBe('2 fruits')
    expect(formatAmountWithUnit(1, 'fruit')).toBe('1 fruit')
    expect(formatAmountWithUnit(2, 'bunch')).toBe('2 bunches')
  })

  it('leaves the Each Count Unit invariant', () => {
    expect(formatAmountWithUnit(2, 'each')).toBe('2 each')
    expect(formatAmountWithUnit(1, 'each')).toBe('1 each')
  })

  it('returns just the amount when there is no unit', () => {
    expect(formatAmountWithUnit(3, null)).toBe('3')
    expect(formatAmountWithUnit(3, '')).toBe('3')
    expect(formatAmountWithUnit(3, undefined)).toBe('3')
  })
})

describe('US gallon, quart and pint (#725)', () => {
  it.each([
    ['gal', 3785.41, 16],
    ['qt', 946.353, 4],
    ['pt', 473.176, 2],
  ])('converts 1 %s to ml and cups', (unit, ml, cups) => {
    expect(convertUnit({ value: 1, fromUnit: unit, toUnit: 'ml' })).toBeCloseTo(ml, 1)
    expect(convertUnit({ value: 1, fromUnit: unit, toUnit: 'cup' })).toBeCloseTo(cups, 3)
    expect(convertUnit({ value: ml, fromUnit: 'ml', toUnit: unit })).toBeCloseTo(1, 4)
    expect(convertUnit({ value: cups, fromUnit: 'cup', toUnit: unit })).toBeCloseTo(1, 3)
  })

  it('treats them as volume units that convert to mass through density', () => {
    for (const unit of ['gal', 'qt', 'pt']) {
      expect(getUnitCategory(unit)).toBe('volume')
      expect(canConvert(unit, 'cup')).toBe(true)
      expect(getAllowedUnits(unit)).toContain('cup')
      expect(getAllowedUnits('cup')).toContain(unit)
    }
    expect(convertUnit({ value: 1, fromUnit: 'qt', toUnit: 'g', density: 1 })).toBeCloseTo(946.353, 1)
  })

  it('spells them out', () => {
    expect(getUnitLabel('gal')).toBe('gallons')
    expect(getUnitLabel('qt')).toBe('quarts')
    expect(getUnitLabel('pt')).toBe('pints')
    expect(formatAmountWithUnit(1, 'gal')).toBe('1 gallon')
    expect(formatAmountWithUnit(2, 'qt')).toBe('2 quarts')
    expect(formatAmountWithUnit(1, 'pt')).toBe('1 pint')
  })
})
