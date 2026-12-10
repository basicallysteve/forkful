import { describe, it, expect } from 'vitest'
import { mapFood, mapProduct, parseMeasurements } from '@/lib/foodMappers'
import type { foods, products } from '@/db/schema'
import type { Food } from '@forkful/core/types/Food'

const foodRow = {
  id: 1,
  name: 'Milk',
  slug: 'milk',
  calories: 60,
  protein: '3.30',
  carbs: '4.80',
  fat: '3.30',
  fiber: '0.00',
  servingSize: '100',
  servingUnit: 'ml',
  measurements: ['cup', { unit: 'tbsp', mlPerUnit: 15 }],
  density: '1.0300',
  saturatedFat: '1.90',
  sugar: '5.10',
  sodium: '43.0',
  externalId: 'usda-1',
  source: 'usda',
  dateAdded: null,
  dateUpdated: null,
  dateDeleted: null,
} as unknown as typeof foods.$inferSelect

describe('parseMeasurements', () => {
  it('turns string entries into units and passes objects through', () => {
    expect(parseMeasurements(['cup', { unit: 'tbsp', mlPerUnit: 15 }])).toEqual([
      { unit: 'cup' },
      { unit: 'tbsp', mlPerUnit: 15 },
    ])
  })
  it('returns [] for non-arrays', () => {
    expect(parseMeasurements(null)).toEqual([])
  })
})

describe('mapFood', () => {
  it('keeps density, the micronutrients, source and externalId', () => {
    const food = mapFood(foodRow)
    expect(food.density).toBe(1.03)
    expect(food.saturatedFat).toBe(1.9)
    expect(food.sugar).toBe(5.1)
    expect(food.sodium).toBe(43)
    expect(food.externalId).toBe('usda-1')
    expect(food.source).toBe('usda')
  })

  it('passes null nutrition columns through as null, not 0', () => {
    const food = mapFood({ ...foodRow, calories: null, protein: null } as unknown as typeof foods.$inferSelect)
    expect(food.calories).toBeNull()
    expect(food.protein).toBeNull()
  })

  it('returns null for every nutrition field of a Parent Food, with no cast', () => {
    const row = { ...foodRow, calories: null, protein: null, carbs: null, fat: null, fiber: null, isParent: true, parentFoodId: null, defaultChildFoodId: 9 }
    const food: Food = mapFood(row as unknown as typeof foods.$inferSelect)
    expect([food.calories, food.protein, food.carbs, food.fat, food.fiber]).toEqual([null, null, null, null, null])
    expect(food.isParent).toBe(true)
    expect(food.defaultChildFoodId).toBe(9)
  })

  it('maps the hierarchy columns of a Child Food', () => {
    const food = mapFood({ ...foodRow, isParent: false, parentFoodId: 4, defaultChildFoodId: null } as unknown as typeof foods.$inferSelect)
    expect(food.parentFoodId).toBe(4)
    expect(food.isParent).toBe(false)
  })
})

describe('mapProduct', () => {
  it('keeps density and parent food link', () => {
    const product = mapProduct({
      ...foodRow,
      barcode: '123',
      parentFoodId: 7,
    } as unknown as typeof products.$inferSelect)
    expect(product.density).toBe(1.03)
    expect(product.parentFoodId).toBe(7)
    expect(product.barcode).toBe('123')
  })
})
