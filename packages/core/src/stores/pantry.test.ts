import { describe, it, expect, beforeEach } from 'vitest'
import { usePantryStore, resetPantryStore } from './pantry'
import type { PantryItem } from '../types/PantryItem'
import type { Food } from '../types/Food'

const mockFood1: Food = {
  id: 1,
  name: 'Chicken Breast',
  calories: 165,
  protein: 31,
  carbs: 0,
  fat: 3.6,
  fiber: 0,
  servingSize: 100,
  servingUnit: 'g',
  measurements: [{ unit: 'g' }, { unit: 'oz' }],
}

const mockFood2: Food = {
  id: 2,
  name: 'Brown Rice',
  calories: 216,
  protein: 5,
  carbs: 45,
  fat: 1.8,
  fiber: 3.5,
  servingSize: 1,
  servingUnit: 'cup',
  measurements: [{ unit: 'cup' }, { unit: 'g' }],
}

const createPantryItem = (overrides: Partial<PantryItem> = {}): PantryItem => ({
  id: 1,
  sourceType: 'food',
  food: mockFood1,
  expirationDate: new Date('2025-12-20'),
  originalSize: { size: 2, unit: 'lb' },
  currentSize: { size: 1, unit: 'lb' },
  addedDate: new Date('2025-12-10'),
  status: 'good',
  frozenDate: null,
  ...overrides,
})

describe('Pantry Store', () => {
  beforeEach(() => {
    resetPantryStore()
  })

  describe('Initial State', () => {
    it('should have empty items array initially', () => {
      const { items } = usePantryStore.getState()
      expect(items).toEqual([])
    })
  })

  describe('addItem', () => {
    it('should add a new item to the pantry', () => {
      const newItem = createPantryItem()

      usePantryStore.getState().addItem(newItem)
      const { items } = usePantryStore.getState()

      expect(items).toHaveLength(1)
      expect(items[0].food!.id).toBe(1)
      expect(items[0].originalSize.size).toBe(2)
    })

    it('should calculate and set status when adding item', () => {
      const futureDate = new Date()
      futureDate.setDate(futureDate.getDate() + 30) // 30 days from now

      const newItem = createPantryItem({
        expirationDate: futureDate,
      })

      usePantryStore.getState().addItem(newItem)
      const { items } = usePantryStore.getState()

      expect(items[0].status).toBe('good')
    })

    it('should set status to expiring-soon for items expiring within 7 days', () => {
      const soonDate = new Date()
      soonDate.setDate(soonDate.getDate() + 5) // 5 days from now

      const newItem = createPantryItem({
        expirationDate: soonDate,
      })

      usePantryStore.getState().addItem(newItem)
      const { items } = usePantryStore.getState()

      expect(items[0].status).toBe('expiring-soon')
    })

    it('should set status to expired for items past expiration date', () => {
      const pastDate = new Date()
      pastDate.setDate(pastDate.getDate() - 5) // 5 days ago

      const newItem = createPantryItem({
        expirationDate: pastDate,
      })

      usePantryStore.getState().addItem(newItem)
      const { items } = usePantryStore.getState()

      expect(items[0].status).toBe('expired')
    })
  })

  describe('updateItem', () => {
    it('should update an existing item', () => {
      const item = createPantryItem()

      usePantryStore.getState().addItem(item)

      const updatedItem: PantryItem = {
        ...item,
        currentSize: { size: 0.5, unit: item.currentSize.unit },
      }

      usePantryStore.getState().updateItem(updatedItem)
      const { items } = usePantryStore.getState()

      expect(items[0].currentSize.size).toBe(0.5)
    })

    it('should recalculate status when updating expiration date', () => {
      const futureDate = new Date()
      futureDate.setDate(futureDate.getDate() + 30)

      const item = createPantryItem({ expirationDate: futureDate })

      usePantryStore.getState().addItem(item)

      const pastDate = new Date()
      pastDate.setDate(pastDate.getDate() - 1)

      const updatedItem: PantryItem = {
        ...item,
        expirationDate: pastDate,
      }

      usePantryStore.getState().updateItem(updatedItem)
      const { items } = usePantryStore.getState()

      expect(items[0].status).toBe('expired')
    })
  })

  describe('deleteItem', () => {
    it('should remove an item from the pantry', () => {
      const item1 = createPantryItem({ id: 1, food: mockFood1 })
      const item2 = createPantryItem({ id: 2, food: mockFood2 })

      usePantryStore.getState().addItem(item1)
      usePantryStore.getState().addItem(item2)

      usePantryStore.getState().deleteItem(1)
      const { items } = usePantryStore.getState()

      expect(items).toHaveLength(1)
      expect(items[0].id).toBe(2)
    })
  })

  describe('calculateItemStatus', () => {
    it('should calculate status for a given date', () => {
      const futureDate = new Date()
      futureDate.setDate(futureDate.getDate() + 30)

      const status = usePantryStore.getState().calculateItemStatus(futureDate)
      expect(status).toBe('good')
    })
  })

  describe('setItems', () => {
    it('should replace all items and calculate statuses', () => {
      const futureDate = new Date()
      futureDate.setDate(futureDate.getDate() + 30)

      const items: PantryItem[] = [
        createPantryItem({ id: 1, food: mockFood1, expirationDate: futureDate }),
        createPantryItem({ id: 2, food: mockFood2, expirationDate: futureDate }),
      ]

      usePantryStore.getState().setItems(items)
      const { items: storeItems } = usePantryStore.getState()

      expect(storeItems).toHaveLength(2)
      expect(storeItems[0].status).toBe('good')
      expect(storeItems[1].status).toBe('good')
    })
  })
})
