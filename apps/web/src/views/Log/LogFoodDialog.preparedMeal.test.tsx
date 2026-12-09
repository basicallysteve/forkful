import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import LogFoodDialog from './LogFoodDialog'
import type { LoggablePantryItem } from '@forkful/core/types/FoodLogEntry'

const { apiCreateFoodLogEntry, apiSearchLoggables } = vi.hoisted(() => ({
  apiCreateFoodLogEntry: vi.fn(),
  apiSearchLoggables: vi.fn(),
}))
vi.mock('@forkful/core/lib/api/foodLog', () => ({ apiCreateFoodLogEntry, apiSearchLoggables }))

function meal(over: Partial<NonNullable<LoggablePantryItem['preparedMeal']>> = {}): LoggablePantryItem {
  return {
    pantryItemId: 77, name: 'Lemon Chicken', food: null, product: null, amountLeft: 8, unit: 'serving',
    expirationDate: null, frozen: false,
    preparedMeal: {
      recipeId: 5, nutritionStatus: 'complete',
      perServing: { calories: 250, protein: 10, carbs: 20, fat: 5, fiber: 2 },
      ...over,
    },
  }
}

function open() {
  render(<LogFoodDialog visible mealSlot="Dinner" mealSlots={['Dinner']} logDate="2026-12-07" onHide={() => {}} onLogged={() => {}} />)
}

async function pickMeal(rowText = '250 kcal per serving · 8 servings left') {
  const group = await screen.findByRole('group', { name: 'In your pantry' })
  expect(within(group).getByText(rowText)).toBeTruthy()
  fireEvent.click(within(group).getByText('Lemon Chicken'))
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  apiCreateFoodLogEntry.mockReset().mockResolvedValue({ id: 1, clearedPantryItems: [] })
  apiSearchLoggables.mockReset().mockResolvedValue({ suggested: [], pantry: [meal()], foods: [], products: [] })
})

describe('LogFoodDialog with a Prepared Meal', () => {
  it('shows the per-serving kcal on the search row, and marks an incomplete Recipe as partial', async () => {
    apiSearchLoggables.mockResolvedValue({
      suggested: [],
      pantry: [meal({ nutritionStatus: 'incomplete', perServing: { calories: 100, protein: 1, carbs: 1, fat: 1, fiber: 0 } })],
      foods: [], products: [],
    })
    open()

    const group = await screen.findByRole('group', { name: 'In your pantry' })
    expect(within(group).getByText('100 kcal per serving (partial) · 8 servings left')).toBeTruthy()
  })

  it('shows the computed calories before saving and updates them with the servings', async () => {
    open()
    await pickMeal()

    expect(screen.getByText('Lemon Chicken')).toBeTruthy()
    expect(screen.getByText('250 kcal')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '2' } })
    expect(screen.getByText('500 kcal')).toBeTruthy()
  })

  it('has no unit picker and no Take from pantry checkbox: it is servings, always from the pantry', async () => {
    open()
    await pickMeal()

    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByLabelText('Unit')).toBeNull()
    expect(screen.getByText('serving')).toBeTruthy()
  })

  it('logs as a prepared_meal in servings, linked to the pantry item', async () => {
    open()
    await pickMeal()
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Log to Dinner' }))

    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalledTimes(1))
    expect(apiCreateFoodLogEntry).toHaveBeenCalledWith(expect.objectContaining({
      sourceType: 'prepared_meal', pantryItemId: 77, amount: 2, unit: 'serving', logDate: '2026-12-07', mealSlot: 'Dinner',
    }))
    expect(apiCreateFoodLogEntry.mock.calls[0][0]).not.toHaveProperty('foodId')
  })

  it('says so when the Recipe is not Nutrition Complete, with the partial calories', async () => {
    apiSearchLoggables.mockResolvedValue({ suggested: [], pantry: [meal({ nutritionStatus: 'incomplete' })], foods: [], products: [] })
    open()
    await pickMeal('250 kcal per serving (partial) · 8 servings left')

    expect(screen.getByText('250 kcal')).toBeTruthy()
    expect(screen.getByText('Some ingredients have no calories, so this is a partial count.')).toBeTruthy()
  })
})
