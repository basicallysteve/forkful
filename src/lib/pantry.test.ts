import { describe, it, expect, vi } from 'vitest'

vi.mock('server-only', () => ({}))

vi.mock('@/db', () => {
  const row = {
    pantry_items: {
      id: 1, sourceType: 'food', originalSizeAmount: '1', currentSizeAmount: '1',
      originalSizeUnit: 'l', currentSizeUnit: 'l', expirationDate: null, addedDate: new Date(),
    },
    foods: {
      id: 1, name: 'Milk', calories: 60, protein: '3.30', carbs: '4.80', fat: '3.30', fiber: '0.00',
      servingSize: '100', servingUnit: 'ml', measurements: [], density: '1.0300',
    },
    products: null,
    recipes: null,
    shopping_list_items: null,
  }
  const chain: Record<string, unknown> = {}
  for (const m of ['select', 'from', 'leftJoin', 'where']) chain[m] = () => chain
  chain.orderBy = async () => [row]
  return { db: chain }
})

import { getPantryItems } from '@/lib/pantry'

describe('getPantryItems', () => {
  it("keeps the Food's density so mass and volume convert", async () => {
    const [item] = await getPantryItems(1)
    expect(item.food?.density).toBe(1.03)
  })
})
