import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import LogFoodDialog from './LogFoodDialog'

vi.mock('@/lib/api/foodLog', () => ({
  apiCreateFoodLogEntry: vi.fn(),
  apiSearchLoggables: vi.fn().mockResolvedValue({ suggested: [], pantry: [], foods: [], products: [] }),
}))

const HINT = 'Picked for you from the time of day (12:40 PM). Change it if needed.'
const defaults = ['Breakfast', 'Lunch', 'Dinner', 'Snack']

function open(mealSlot: string | null, mealSlots = defaults) {
  render(<LogFoodDialog visible mealSlot={mealSlot} mealSlots={mealSlots} logDate="2026-12-08" onHide={() => {}} onLogged={() => {}} />)
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 8, 12, 40))
})
afterEach(() => vi.useRealTimers())

describe('LogFoodDialog time-of-day Meal Slot (#638)', () => {
  it('preselects by time of day with the hint when launched without a slot', () => {
    open(null)
    expect(screen.getByRole('dialog', { name: 'Log to Lunch' })).toBeInTheDocument()
    expect(screen.getByText(HINT)).toBeInTheDocument()
  })

  it('labels the picker "Meal slot" with a required marker and no "(optional)"', () => {
    open(null)
    expect(screen.getByText('Meal slot')).toBeInTheDocument()
    expect(screen.getByTestId('meal-slot-required')).toHaveTextContent('*')
    expect(screen.queryByText(/optional/i)).not.toBeInTheDocument()
  })

  it('keeps the launch slot with no hint', () => {
    open('Dinner')
    expect(screen.getByRole('dialog', { name: 'Log to Dinner' })).toBeInTheDocument()
    expect(screen.queryByText(/Picked for you/)).not.toBeInTheDocument()
  })

  it('uses position for custom slots', () => {
    open(null, ['Early', 'Midday'])
    expect(screen.getByRole('dialog', { name: 'Log to Midday' })).toBeInTheDocument()
  })

  it('drops the hint once the user changes the slot', () => {
    open(null)
    fireEvent.click(screen.getByRole('combobox', { name: /meal slot/i }))
    fireEvent.click(screen.getByRole('option', { name: 'Snack' }))
    expect(screen.getByRole('dialog', { name: 'Log to Snack' })).toBeInTheDocument()
    expect(screen.queryByText(/Picked for you/)).not.toBeInTheDocument()
  })
})
