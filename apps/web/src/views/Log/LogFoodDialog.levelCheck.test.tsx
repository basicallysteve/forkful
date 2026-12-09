import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import LogFoodDialog from './LogFoodDialog'
import type { LoggablePantryItem } from '@forkful/core/types/FoodLogEntry'
import type { FillLevelChange } from '@forkful/core/types/PantryItem'

const { apiCreateFoodLogEntry, apiSearchLoggables } = vi.hoisted(() => ({
  apiCreateFoodLogEntry: vi.fn(),
  apiSearchLoggables: vi.fn(),
}))
vi.mock('@forkful/core/lib/api/foodLog', () => ({ apiCreateFoodLogEntry, apiSearchLoggables }))

const meal: LoggablePantryItem = {
  pantryItemId: 77, name: 'Lemon Chicken', food: null, product: null, amountLeft: 8, unit: 'serving',
  expirationDate: null, frozen: false,
  preparedMeal: { recipeId: 5, nutritionStatus: 'complete', perServing: { calories: 250, protein: 10, carbs: 20, fat: 5, fiber: 2 } },
}

const change: FillLevelChange = { pantryItemId: 9, name: 'Olive Oil', from: 'partially_used', to: 'almost_empty', needsCheck: true }

async function logIt(onLevelChanges: (c: FillLevelChange[]) => void, onLogged = vi.fn()) {
  render(<LogFoodDialog visible mealSlot="Lunch" mealSlots={['Lunch']} logDate="2026-12-07" onHide={() => {}} onLogged={onLogged} onLevelChanges={onLevelChanges} />)
  const group = await screen.findByRole('group', { name: 'In your pantry' })
  fireEvent.click(within(group).getByText('Lemon Chicken'))
  fireEvent.click(screen.getByRole('button', { name: 'Log to Lunch' }))
  return onLogged
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  apiSearchLoggables.mockReset().mockResolvedValue({ suggested: [], pantry: [meal], foods: [], products: [] })
})

describe('LogFoodDialog level changes (#610)', () => {
  it('hands a non-empty levelChanges list to onLevelChanges and keeps it off the entry it stores', async () => {
    apiCreateFoodLogEntry.mockReset().mockResolvedValue({ id: 1, clearedPantryItems: [], levelChanges: [change] })
    const onLevelChanges = vi.fn()
    const onLogged = await logIt(onLevelChanges)
    await waitFor(() => expect(onLevelChanges).toHaveBeenCalledWith([change]))
    expect(onLogged.mock.calls[0][0]).not.toHaveProperty('levelChanges')
  })

  it('does not call onLevelChanges when levelChanges is empty', async () => {
    apiCreateFoodLogEntry.mockReset().mockResolvedValue({ id: 1, clearedPantryItems: [], levelChanges: [] })
    const onLevelChanges = vi.fn()
    await logIt(onLevelChanges)
    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalled())
    expect(onLevelChanges).not.toHaveBeenCalled()
  })
})
