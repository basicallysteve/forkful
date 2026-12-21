import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import LogFoodDialog from './LogFoodDialog'
import type { Food } from '@forkful/core/types/Food'
import type { LoggablePantryItem } from '@forkful/core/types/FoodLogEntry'

const { apiCreateFoodLogEntry, apiSearchLoggables } = vi.hoisted(() => ({
  apiCreateFoodLogEntry: vi.fn(),
  apiSearchLoggables: vi.fn(),
}))
vi.mock('@forkful/core/lib/api/foodLog', () => ({ apiCreateFoodLogEntry, apiSearchLoggables }))

const yogurt: Food = {
  id: 1, name: 'Yogurt', calories: 59, protein: 10, carbs: 4, fat: 0, fiber: 0,
  servingSize: 1, servingUnit: 'cup', measurements: [{ unit: 'cup' }, { unit: 'ml' }, { unit: 'g' }],
}
const pork: Food = {
  id: 5, name: 'Pork Shoulder', calories: 250, protein: 20, carbs: 0, fat: 18, fiber: 0,
  servingSize: 100, servingUnit: 'g', measurements: [{ unit: 'g' }],
}

function stock(over: Partial<LoggablePantryItem>): LoggablePantryItem {
  return { pantryItemId: 10, name: 'Yogurt', food: yogurt, product: null, amountLeft: 2, unit: 'cup', expirationDate: null, frozen: false, ...over }
}

const meal: LoggablePantryItem = {
  pantryItemId: 77, name: 'Lemon Chicken', food: null, product: null, amountLeft: 8, unit: 'serving',
  expirationDate: null, frozen: false,
  preparedMeal: { recipeId: 5, nutritionStatus: 'complete', perServing: { calories: 250, protein: 10, carbs: 20, fat: 5, fiber: 2 } },
}

async function openWith(row: LoggablePantryItem) {
  apiSearchLoggables.mockResolvedValue({ suggested: [], pantry: [row], foods: [], products: [] })
  render(<LogFoodDialog visible mealSlot="Lunch" mealSlots={['Lunch']} logDate="2026-12-04" onHide={() => {}} onLogged={() => {}} />)
  fireEvent.click(await screen.findByText(row.name))
}

const setAmount = (v: string) => fireEvent.change(screen.getByLabelText('Amount'), { target: { value: v } })
const promptText = /Only .* left\./

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  apiCreateFoodLogEntry.mockReset().mockResolvedValue({ id: 1, clearedPantryItems: [] })
  apiSearchLoggables.mockReset()
})

describe('LogFoodDialog over-amount prompt (#565 slice B, replaces the #631 note)', () => {
  it('shows the two choices under Take from pantry when the amount is more than what is left', async () => {
    await openWith(stock({}))
    setAmount('3')
    expect(screen.getByText('Only 2 cups left.')).toBeTruthy()
    const used = screen.getByRole('radio', { name: 'I used it all up' }) as HTMLInputElement
    const some = screen.getByRole('radio', { name: /I still have some left/ }) as HTMLInputElement
    expect(used.checked).toBe(true)
    expect(some.checked).toBe(false)
    expect(screen.queryByText(/Your pantry will go to 0/)).toBeNull()
    const box = screen.getByRole('checkbox', { name: /Take from pantry/ })
    expect(box.closest('label')!.nextElementSibling!.contains(used)).toBe(true)
  })

  it('compares in the item unit', async () => {
    await openWith(stock({ food: pork, name: 'Pork Shoulder', amountLeft: 300, unit: 'g' }))
    setAmount('301')
    expect(screen.getByText('Only 300 grams left.')).toBeTruthy()
    setAmount('300')
    expect(screen.queryByRole('radio', { name: 'I used it all up' })).toBeNull()
  })

  it('shows no prompt for an amount equal to or less than what is left, or no amount', async () => {
    await openWith(stock({}))
    setAmount('2')
    expect(screen.queryByText(promptText)).toBeNull()
    setAmount('1')
    expect(screen.queryByText(promptText)).toBeNull()
    setAmount('')
    expect(screen.queryByText(promptText)).toBeNull()
  })

  it('hides the prompt when Take from pantry is unticked', async () => {
    await openWith(stock({}))
    setAmount('3')
    fireEvent.click(screen.getByRole('checkbox', { name: /Take from pantry/ }))
    expect(screen.queryByText(promptText)).toBeNull()
  })

  it('logs with no remaining amount when "I used it all up" is chosen', async () => {
    await openWith(stock({}))
    setAmount('3')
    fireEvent.click(screen.getByRole('button', { name: 'Log to Lunch' }))
    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalledTimes(1))
    const sent = apiCreateFoodLogEntry.mock.calls[0][0]
    expect(sent).toMatchObject({ pantryItemId: 10, amount: 3 })
    expect(sent.pantryRemainingAmount).toBeUndefined()
  })

  it('sends what is left, in the pantry unit, when "I still have some left" is chosen', async () => {
    await openWith(stock({}))
    setAmount('3')
    fireEvent.click(screen.getByRole('radio', { name: /I still have some left/ }))
    fireEvent.change(screen.getByLabelText('Amount left'), { target: { value: '0.5' } })
    expect(screen.getByText('cups', { selector: '.log-food-overdraw-unit' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Log to Lunch' }))
    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalledWith(expect.objectContaining({ pantryItemId: 10, amount: 3, pantryRemainingAmount: 0.5 })))
  })

  it.each([['blank', ''], ['negative', '-1'], ['more than the item holds', '2.5']])('blocks logging while the amount left is %s', async (_label, value) => {
    await openWith(stock({}))
    setAmount('3')
    fireEvent.click(screen.getByRole('radio', { name: /I still have some left/ }))
    fireEvent.change(screen.getByLabelText('Amount left'), { target: { value } })
    expect((screen.getByRole('button', { name: 'Log to Lunch' }) as HTMLButtonElement).disabled).toBe(true)
    if (value !== '') expect(screen.getByRole('alert').textContent).toContain('0 to 2')
    expect(apiCreateFoodLogEntry).not.toHaveBeenCalled()
  })

  it('goes back to "used it all up" when the amount no longer exceeds what is left', async () => {
    await openWith(stock({}))
    setAmount('3')
    fireEvent.click(screen.getByRole('radio', { name: /I still have some left/ }))
    fireEvent.change(screen.getByLabelText('Amount left'), { target: { value: '0.5' } })
    setAmount('1')
    setAmount('3')
    expect((screen.getByRole('radio', { name: 'I used it all up' }) as HTMLInputElement).checked).toBe(true)
  })

  it('offers the same choices for a Prepared Meal, in servings', async () => {
    await openWith(meal)
    setAmount('9')
    expect(screen.getByText('Only 8 servings left.')).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: /I still have some left/ }))
    fireEvent.change(screen.getByLabelText('Amount left'), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Log to Lunch' }))
    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalledWith(expect.objectContaining({ sourceType: 'prepared_meal', pantryItemId: 77, pantryRemainingAmount: 2 })))
    setAmount('8')
  })
})
