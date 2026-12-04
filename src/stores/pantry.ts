import { create } from 'zustand'
import type { PantryItem, PantryItemStatus } from '@/types/PantryItem'
import { calculatePantryStatus } from '@/utils/pantryStatus'

type PantryStore = {
  items: PantryItem[]
  setItems: (items: PantryItem[]) => void
  addItem: (item: PantryItem) => void
  updateItem: (updatedItem: PantryItem) => void
  deleteItem: (id: number) => void
  calculateItemStatus: (expirationDate: Date | null) => PantryItemStatus
}

export const usePantryStore = create<PantryStore>((set) => ({
  items: [],
  setItems: (items: PantryItem[]) => {
    const itemsWithStatus = items.map(item => ({
      ...item,
      status: calculatePantryStatus(item.expirationDate)
    }))
    set({ items: itemsWithStatus })
  },
  addItem: (item: PantryItem) => {
    const itemWithStatus = {
      ...item,
      status: calculatePantryStatus(item.expirationDate)
    }
    set(state => ({ items: [...state.items, itemWithStatus] }))
  },
  updateItem: (updatedItem: PantryItem) => {
    const itemWithStatus = {
      ...updatedItem,
      status: calculatePantryStatus(updatedItem.expirationDate)
    }
    set(state => ({
      items: state.items.map(item =>
        item.id === updatedItem.id ? itemWithStatus : item
      )
    }))
  },
  deleteItem: (id: number) => set(state => ({
    items: state.items.filter(item => item.id !== id)
  })),
  calculateItemStatus: (expirationDate: Date | null) => {
    return calculatePantryStatus(expirationDate)
  }
}))

export const resetPantryStore = () => {
  usePantryStore.setState({ items: [] })
}
