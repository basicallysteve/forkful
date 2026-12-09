import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import LogFoodDialog from './LogFoodDialog'
import type { Product } from '@forkful/core/types/Product'

const { apiCreateFoodLogEntry, apiSearchLoggables } = vi.hoisted(() => ({
  apiCreateFoodLogEntry: vi.fn(),
  apiSearchLoggables: vi.fn(),
}))
vi.mock('@forkful/core/lib/api/foodLog', () => ({ apiCreateFoodLogEntry, apiSearchLoggables }))

const base: Product = {
  id: 1, name: '2% Reduced Fat Milk', calories: 120, protein: 8, carbs: 12, fat: 5, fiber: 0,
  servingSize: 1, servingUnit: 'cup', measurements: [{ unit: 'cup' }],
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  apiSearchLoggables.mockReset()
})

async function searchWith(products: Product[]) {
  apiSearchLoggables.mockResolvedValue({ pantry: [], foods: [], products })
  render(<LogFoodDialog visible mealSlot="Lunch" mealSlots={['Lunch']} onHide={() => {}} onLogged={() => {}} />)
  fireEvent.change(screen.getByLabelText('Search foods'), { target: { value: 'milk' } })
  await screen.findByText(products[0].name)
}

describe('LogFoodDialog product variants label (#574)', () => {
  it('shows "N variants" on a product with more than one variant', async () => {
    await searchWith([{ ...base, variantCount: 12 }])
    expect(screen.getByText('10+ variants')).toBeInTheDocument()
  })

  it('shows nothing for a single variant or when the count is absent', async () => {
    await searchWith([{ ...base, variantCount: 1 }, { ...base, id: 2, name: 'Oat milk' }])
    expect(screen.queryByText(/variants?$/)).not.toBeInTheDocument()
  })
})
