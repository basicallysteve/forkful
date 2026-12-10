import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import LogFoodDialog from './LogFoodDialog'
import type { LoggablePantryItem } from '@forkful/core/types/FoodLogEntry'

const { apiCreateFoodLogEntry, apiSearchLoggables } = vi.hoisted(() => ({
  apiCreateFoodLogEntry: vi.fn(),
  apiSearchLoggables: vi.fn(),
}))
vi.mock('@forkful/core/lib/api/foodLog', () => ({ apiCreateFoodLogEntry, apiSearchLoggables }))

// The Meal slot picker shows once an item is picked (a Prepared Meal here).
const meal: LoggablePantryItem = {
  pantryItemId: 77, name: 'Lemon Chicken', food: null, product: null, amountLeft: 8, unit: 'serving',
  expirationDate: null, frozen: false,
  preparedMeal: { recipeId: 5, nutritionStatus: 'complete', perServing: { calories: 250, protein: 10, carbs: 20, fat: 5, fiber: 2 } },
}

async function pickMeal() {
  const group = await screen.findByRole('group', { name: 'In your pantry' })
  fireEvent.click(within(group).getByText('Lemon Chicken'))
}

const HINT = 'Picked for you from the time of day (12:40 PM). Change it if needed.'
const defaults = ['Breakfast', 'Lunch', 'Dinner', 'Snack']

function open(mealSlot: string | null, mealSlots = defaults) {
  render(<LogFoodDialog visible mealSlot={mealSlot} mealSlots={mealSlots} logDate="2026-12-08" onHide={() => {}} onLogged={() => {}} />)
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  apiSearchLoggables.mockReset().mockResolvedValue({ suggested: [], pantry: [meal], foods: [], products: [] })
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 8, 12, 40))
})
afterEach(() => vi.useRealTimers())

describe('LogFoodDialog time-of-day Meal Slot (#638)', () => {
  it('preselects by time of day with the hint when launched without a slot', async () => {
    open(null)
    await pickMeal()
    expect(screen.getByRole('dialog', { name: 'Log to Lunch' })).toBeInTheDocument()
    expect(screen.getByText(HINT)).toBeInTheDocument()
  })

  it('labels the picker "Meal slot" with a required marker and no "(optional)"', async () => {
    open(null)
    await pickMeal()
    expect(screen.getByText('Meal slot')).toBeInTheDocument()
    expect(screen.getByTestId('meal-slot-required')).toHaveTextContent('*')
    expect(screen.queryByText(/optional/i)).not.toBeInTheDocument()
  })

  it('keeps the launch slot with no hint', async () => {
    open('Dinner')
    await pickMeal()
    expect(screen.getByRole('dialog', { name: 'Log to Dinner' })).toBeInTheDocument()
    expect(screen.queryByText(/Picked for you/)).not.toBeInTheDocument()
  })

  it('uses position for custom slots', async () => {
    open(null, ['Early', 'Midday'])
    await pickMeal()
    expect(screen.getByRole('dialog', { name: 'Log to Midday' })).toBeInTheDocument()
  })

  it('drops the hint once the user changes the slot', async () => {
    open(null)
    await pickMeal()
    fireEvent.click(document.body.querySelector('.p-dropdown')!)
    fireEvent.click(await screen.findByText('Snack'))
    expect(screen.getByRole('dialog', { name: 'Log to Snack' })).toBeInTheDocument()
    expect(screen.queryByText(/Picked for you/)).not.toBeInTheDocument()
  })

  // The focusable part of the Meal slot Dropdown (the hidden native select is not the control).
  const slotControl = () => document.body.querySelector('.p-dropdown [aria-haspopup="listbox"]') as HTMLElement

  it('tells screen readers the slot is required and links the auto-pick hint', async () => {
    open(null)
    await pickMeal()
    expect(slotControl()).toHaveAttribute('aria-required', 'true')
    const hint = screen.getByText(HINT)
    expect(hint.id).not.toBe('')
    expect(slotControl()).toHaveAttribute('aria-describedby', hint.id)
  })

  it('has no aria-describedby when the slot was not auto-picked', async () => {
    open('Dinner')
    await pickMeal()
    expect(slotControl()).toHaveAttribute('aria-required', 'true')
    expect(slotControl()).not.toHaveAttribute('aria-describedby')
  })
})
