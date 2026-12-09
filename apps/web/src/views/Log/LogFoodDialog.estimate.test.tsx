import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import LogFoodDialog from './LogFoodDialog'
import type { LoggablePantryItem } from '@forkful/core/types/FoodLogEntry'
import type { Food } from '@forkful/core/types/Food'

const { apiCreateFoodLogEntry, apiSearchLoggables } = vi.hoisted(() => ({
  apiCreateFoodLogEntry: vi.fn(),
  apiSearchLoggables: vi.fn(),
}))
vi.mock('@forkful/core/lib/api/foodLog', () => ({ apiCreateFoodLogEntry, apiSearchLoggables }))

function meal(status: 'complete' | 'incomplete'): LoggablePantryItem {
  return {
    pantryItemId: 77, name: 'Lemon Chicken', food: null, product: null, amountLeft: 8, unit: 'serving',
    expirationDate: null, frozen: false,
    preparedMeal: { recipeId: 5, nutritionStatus: status, perServing: { calories: 250, protein: 10, carbs: 20, fat: 5, fiber: 2 } },
  }
}

// A cup measurement with no weight or density: its calories cannot be computed.
const flour = {
  id: 9, name: 'Test Flour', calories: 364, protein: 10, carbs: 76, fat: 1, fiber: 3,
  servingSize: 100, servingUnit: 'g', measurements: [{ unit: 'cup' }],
} as unknown as Food

function open() {
  render(<LogFoodDialog visible mealSlot="Dinner" mealSlots={['Dinner']} logDate="2026-12-07" onHide={() => {}} onLogged={() => {}} />)
}

async function pickMeal() {
  const group = await screen.findByRole('group', { name: 'In your pantry' })
  fireEvent.click(within(group).getByText('Lemon Chicken'))
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  apiCreateFoodLogEntry.mockReset().mockResolvedValue({ id: 1, clearedPantryItems: [] })
  apiSearchLoggables.mockReset().mockResolvedValue({ suggested: [], pantry: [meal('incomplete')], foods: [], products: [] })
})

describe('LogFoodDialog Estimate nutrition', () => {
  it('offers Estimate nutrition for an incomplete Prepared Meal, prefilled with the partial macros for the amount', async () => {
    open()
    await pickMeal()
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Estimate nutrition' }))

    expect((screen.getByLabelText('Calories') as HTMLInputElement).value).toBe('500')
    expect((screen.getByLabelText('Protein (g)') as HTMLInputElement).value).toBe('20')
    expect((screen.getByLabelText('Carbs (g)') as HTMLInputElement).value).toBe('40')
    expect((screen.getByLabelText('Fat (g)') as HTMLInputElement).value).toBe('10')
    expect((screen.getByLabelText('Fiber (g)') as HTMLInputElement).value).toBe('4')
  })

  it('does not offer it for a Prepared Meal whose nutrition is complete', async () => {
    apiSearchLoggables.mockResolvedValue({ suggested: [], pantry: [meal('complete')], foods: [], products: [] })
    open()
    await pickMeal()

    expect(screen.queryByRole('button', { name: 'Estimate nutrition' })).toBeNull()
  })

  it('logs the typed 450 kcal as estimatedMacros, with blank macros sent as 0', async () => {
    open()
    await pickMeal()
    fireEvent.click(screen.getByRole('button', { name: 'Estimate nutrition' }))
    fireEvent.change(screen.getByLabelText('Calories'), { target: { value: '450' } })
    fireEvent.change(screen.getByLabelText('Protein (g)'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Log to Dinner' }))

    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalledTimes(1))
    expect(apiCreateFoodLogEntry).toHaveBeenCalledWith(expect.objectContaining({
      sourceType: 'prepared_meal', pantryItemId: 77,
      estimatedMacros: { calories: 450, protein: 0, carbs: 20, fat: 5, fiber: 2 },
    }))
  })

  it('disables Log while calories are cleared', async () => {
    open()
    await pickMeal()
    fireEvent.click(screen.getByRole('button', { name: 'Estimate nutrition' }))
    fireEvent.change(screen.getByLabelText('Calories'), { target: { value: '' } })

    expect((screen.getByRole('button', { name: 'Log to Dinner' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('skipping the estimate logs without estimatedMacros (the server records Incomplete)', async () => {
    open()
    await pickMeal()
    fireEvent.click(screen.getByRole('button', { name: 'Estimate nutrition' }))
    fireEvent.click(screen.getByRole('button', { name: 'Skip estimate' }))
    fireEvent.click(screen.getByRole('button', { name: 'Log to Dinner' }))

    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalledTimes(1))
    expect(apiCreateFoodLogEntry.mock.calls[0][0]).not.toHaveProperty('estimatedMacros')
  })

  it('offers it for a Food in a unit with no weight, with calories blank, and Log waits for calories', async () => {
    apiSearchLoggables.mockResolvedValue({ suggested: [], pantry: [], foods: [flour], products: [] })
    open()
    fireEvent.click(await screen.findByText('Test Flour'))
    fireEvent.click(document.body.querySelector('.p-dropdown') as HTMLElement)
    const items = await screen.findAllByText('cups')
    fireEvent.click(items[items.length - 1])
    fireEvent.click(screen.getByRole('button', { name: 'Estimate nutrition' }))

    expect((screen.getByLabelText('Calories') as HTMLInputElement).value).toBe('')
    expect((screen.getByRole('button', { name: 'Log to Dinner' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Calories'), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Log to Dinner' }))

    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalledTimes(1))
    expect(apiCreateFoodLogEntry).toHaveBeenCalledWith(expect.objectContaining({
      foodId: 9, estimatedMacros: { calories: 5, protein: 0, carbs: 0, fat: 0, fiber: 0 },
    }))
  })

  it('prefills blank, not zeros, when the amount is cleared', async () => {
    open()
    await pickMeal()
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Estimate nutrition' }))

    expect((screen.getByLabelText('Calories') as HTMLInputElement).value).toBe('')
    expect((screen.getByLabelText('Protein (g)') as HTMLInputElement).value).toBe('')
  })

  it('re-scales the prefill when the amount changes, but keeps fields the user edited', async () => {
    open()
    await pickMeal()
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Estimate nutrition' }))
    fireEvent.change(screen.getByLabelText('Protein (g)'), { target: { value: '7' } })

    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '4' } })

    expect((screen.getByLabelText('Calories') as HTMLInputElement).value).toBe('1000')
    expect((screen.getByLabelText('Carbs (g)') as HTMLInputElement).value).toBe('80')
    expect((screen.getByLabelText('Protein (g)') as HTMLInputElement).value).toBe('7')
  })

  it('keeps Log disabled and shows the limit when calories are above 99,999', async () => {
    open()
    await pickMeal()
    fireEvent.click(screen.getByRole('button', { name: 'Estimate nutrition' }))

    fireEvent.change(screen.getByLabelText('Calories'), { target: { value: '100000' } })
    expect((screen.getByRole('button', { name: 'Log to Dinner' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText(/99,999/)).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Calories'), { target: { value: '99999' } })
    expect((screen.getByRole('button', { name: 'Log to Dinner' }) as HTMLButtonElement).disabled).toBe(false)
  })
})
