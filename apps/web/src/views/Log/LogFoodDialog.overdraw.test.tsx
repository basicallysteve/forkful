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
const noteText = 'Your pantry will go to 0'

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  apiCreateFoodLogEntry.mockReset().mockResolvedValue({ id: 1, clearedPantryItems: [] })
  apiSearchLoggables.mockReset()
})

describe('LogFoodDialog overdraw note (#631)', () => {
  it('warns under Take from pantry when the amount is more than what is left', async () => {
    await openWith(stock({}))
    setAmount('3')
    const el = screen.getByText('Only 2 cups left. Your pantry will go to 0.')
    expect(el.className).toContain('log-food-warning')
    expect(el.getAttribute('role')).toBe('status')
    const box = screen.getByRole('checkbox', { name: /Take from pantry/ })
    expect(box.closest('label')!.nextElementSibling).toBe(el)
  })

  it('compares in the item unit', async () => {
    await openWith(stock({ food: pork, name: 'Pork Shoulder', amountLeft: 300, unit: 'g' }))
    setAmount('301')
    expect(screen.getByText('Only 300 grams left. Your pantry will go to 0.')).toBeTruthy()
    setAmount('300')
    expect(screen.queryByText(new RegExp(noteText))).toBeNull()
  })

  it('shows no note for an amount equal to or less than what is left', async () => {
    await openWith(stock({}))
    setAmount('2')
    expect(screen.queryByText(new RegExp(noteText))).toBeNull()
    setAmount('1')
    expect(screen.queryByText(new RegExp(noteText))).toBeNull()
  })

  it('updates as the amount changes', async () => {
    await openWith(stock({}))
    setAmount('5')
    expect(screen.getByText('Only 2 cups left. Your pantry will go to 0.')).toBeTruthy()
    setAmount('1')
    expect(screen.queryByText(new RegExp(noteText))).toBeNull()
  })

  it('shows no note when there is no amount to compare', async () => {
    await openWith(stock({}))
    setAmount('')
    expect(screen.queryByText(new RegExp(noteText))).toBeNull()
  })

  it('hides the note when Take from pantry is unticked', async () => {
    await openWith(stock({}))
    setAmount('3')
    expect(screen.getByText('Only 2 cups left. Your pantry will go to 0.')).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: /Take from pantry/ }))
    expect(screen.queryByText(new RegExp(noteText))).toBeNull()
  })

  it('does not block saving', async () => {
    await openWith(stock({}))
    setAmount('3')
    fireEvent.click(screen.getByRole('button', { name: 'Log to Lunch' }))
    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalledWith(expect.objectContaining({ pantryItemId: 10, amount: 3 })))
  })

  it('warns under the servings line for a Prepared Meal', async () => {
    await openWith(meal)
    setAmount('9')
    const el = screen.getByText('Only 8 servings left. Your pantry will go to 0.')
    expect(el.className).toContain('log-food-warning')
    expect(screen.getByText('8 servings left in your pantry').nextElementSibling).toBe(el)
    setAmount('8')
    expect(screen.queryByText(new RegExp(noteText))).toBeNull()
  })
})
