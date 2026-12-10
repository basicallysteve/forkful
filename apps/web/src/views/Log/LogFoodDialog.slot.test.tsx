import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import LogFoodDialog from './LogFoodDialog'
import type { LoggablePantryItem } from '@forkful/core/types/FoodLogEntry'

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

function open(mealSlots: string[], mealSlot: string | null) {
  render(<LogFoodDialog visible mealSlot={mealSlot} mealSlots={mealSlots} logDate="2026-12-07" onHide={() => {}} onLogged={() => {}} />)
}

async function pickMeal() {
  const group = await screen.findByRole('group', { name: 'In your pantry' })
  fireEvent.click(within(group).getByText('Lemon Chicken'))
}

afterEach(() => vi.useRealTimers())

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  apiCreateFoodLogEntry.mockReset().mockResolvedValue({ id: 1, clearedPantryItems: [] })
  apiSearchLoggables.mockReset().mockResolvedValue({ suggested: [], pantry: [meal], foods: [], products: [] })
})

// A Meal Slot is required (#637): a launch with no slot (the Pantry Log button) defaults to the first slot.
describe('LogFoodDialog Meal Slot is always sent', () => {
  it('defaults to a slot from the time of day when launched with no slot (#638: 8 AM, 1st slot)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 8, 8, 0))
    open(['Lunch', 'Dinner'], null)
    await pickMeal()
    fireEvent.click(screen.getByRole('button', { name: 'Log to Lunch' }))

    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalledTimes(1))
    expect(apiCreateFoodLogEntry).toHaveBeenCalledWith(expect.objectContaining({ mealSlot: 'Lunch' }))
  })

  it('keeps the slot it was launched from', async () => {
    open(['Lunch', 'Dinner'], 'Dinner')
    await pickMeal()
    fireEvent.click(screen.getByRole('button', { name: 'Log to Dinner' }))

    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalledTimes(1))
    expect(apiCreateFoodLogEntry).toHaveBeenCalledWith(expect.objectContaining({ mealSlot: 'Dinner' }))
  })

  it('falls back to Breakfast when the User has no slots', async () => {
    open([], null)
    await pickMeal()
    fireEvent.click(screen.getByRole('button', { name: 'Log to Breakfast' }))

    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalledTimes(1))
    expect(apiCreateFoodLogEntry).toHaveBeenCalledWith(expect.objectContaining({ mealSlot: 'Breakfast' }))
  })
})
