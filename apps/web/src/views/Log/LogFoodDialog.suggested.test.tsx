import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import LogFoodDialog from './LogFoodDialog'
import type { Food } from '@forkful/core/types/Food'
import type { Product } from '@forkful/core/types/Product'
import type { LoggablePantryItem, LoggableSuggestion } from '@forkful/core/types/FoodLogEntry'

const { apiCreateFoodLogEntry, apiSearchLoggables } = vi.hoisted(() => ({
  apiCreateFoodLogEntry: vi.fn(),
  apiSearchLoggables: vi.fn(),
}))
vi.mock('@forkful/core/lib/api/foodLog', () => ({ apiCreateFoodLogEntry, apiSearchLoggables }))

const oats: Food = {
  id: 2, name: 'Oats', calories: 380, protein: 13, carbs: 66, fat: 7, fiber: 10,
  servingSize: 1, servingUnit: 'cup', measurements: [{ unit: 'cup' }, { unit: 'g' }],
}
const bar: Product = {
  id: 90, name: 'Granola bar', calories: 120, protein: 3, carbs: 20, fat: 4, fiber: 2,
  servingSize: 1, servingUnit: 'bar', measurements: [{ unit: 'bar' }],
}
const oatsSuggestion: LoggableSuggestion = { name: 'Oats', food: oats, product: null, lastAmount: 40, lastUnit: 'g', lastLogDate: '2026-12-03', pantry: null, pantryTotal: null }
const barSuggestion: LoggableSuggestion = { name: 'Granola bar', food: null, product: bar, lastAmount: 2, lastUnit: 'bar', lastLogDate: '2026-12-04', pantry: null, pantryTotal: null }
const yogurtRow: LoggablePantryItem = {
  pantryItemId: 10, name: 'Yogurt', amountLeft: 2, unit: 'cup', expirationDate: null, frozen: false, product: null,
  food: { id: 1, name: 'Yogurt', calories: 59, protein: 10, carbs: 4, fat: 0, fiber: 0, servingSize: 1, servingUnit: 'cup', measurements: [{ unit: 'cup' }] },
}

function answer(over: { suggested?: LoggableSuggestion[]; pantry?: LoggablePantryItem[]; foods?: Food[]; products?: Product[] }) {
  apiSearchLoggables.mockResolvedValue({ suggested: [], pantry: [], foods: [], products: [], ...over })
}

function open() {
  render(<LogFoodDialog visible mealSlot="Breakfast" mealSlots={['Breakfast']} logDate="2026-12-04" onHide={() => {}} onLogged={() => {}} />)
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  apiCreateFoodLogEntry.mockReset().mockResolvedValue({ id: 1 })
  apiSearchLoggables.mockReset()
})

describe('LogFoodDialog suggestions', () => {
  it('asks for suggestions for the slot being logged', async () => {
    answer({})
    open()
    await waitFor(() => expect(apiSearchLoggables).toHaveBeenCalled())
    expect(apiSearchLoggables.mock.calls[0][0]).toBe('')
    expect(apiSearchLoggables.mock.calls[0][2]).toBe('Breakfast')
  })

  it('shows the Suggested group first on an empty search box, above In your pantry', async () => {
    answer({ suggested: [oatsSuggestion, barSuggestion], pantry: [yogurtRow] })
    open()
    const suggested = await screen.findByRole('group', { name: 'Suggested for Breakfast' })
    expect(within(suggested).getByText('Oats')).toBeTruthy()
    expect(within(suggested).getByText('Granola bar')).toBeTruthy()
    const pantry = screen.getByRole('group', { name: 'In your pantry' })
    expect(suggested.compareDocumentPosition(pantry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('shows only the pantry when there are no suggestions', async () => {
    answer({ pantry: [yogurtRow] })
    open()
    await screen.findByRole('group', { name: 'In your pantry' })
    expect(screen.queryByRole('group', { name: 'Suggested for Breakfast' })).toBeNull()
  })

  it('shows nothing when there are no suggestions and no pantry', async () => {
    answer({})
    open()
    await waitFor(() => expect(apiSearchLoggables).toHaveBeenCalled())
    expect(screen.queryByRole('group')).toBeNull()
    expect(screen.queryByText(/No foods found/)).toBeNull()
  })

  it('shows the matching suggestions on top when typing, above the other groups', async () => {
    answer({ suggested: [oatsSuggestion], pantry: [yogurtRow], foods: [{ ...oats, id: 3, name: 'Oat milk' }] })
    open()
    fireEvent.change(screen.getByLabelText('Search foods'), { target: { value: 'oat' } })
    const suggested = await screen.findByRole('group', { name: 'Suggested for Breakfast' }, { timeout: 2000 })
    const pantry = screen.getByRole('group', { name: 'In your pantry' })
    expect(suggested.compareDocumentPosition(pantry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(apiSearchLoggables.mock.calls.at(-1)?.[0]).toBe('oat')
  })

  it('prefills the last amount and unit when a suggested Food is picked', async () => {
    answer({ suggested: [oatsSuggestion] })
    open()
    fireEvent.click(await screen.findByText('Oats'))
    fireEvent.click(screen.getByRole('button', { name: 'Log to Breakfast' }))
    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalled())
    expect(apiCreateFoodLogEntry.mock.calls[0][0]).toMatchObject({ foodId: 2, amount: 40, unit: 'g', mealSlot: 'Breakfast' })
  })

  it('prefills the last amount and unit when a suggested Product is picked', async () => {
    answer({ suggested: [barSuggestion] })
    open()
    fireEvent.click(await screen.findByText('Granola bar'))
    fireEvent.click(screen.getByRole('button', { name: 'Log to Breakfast' }))
    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalled())
    expect(apiCreateFoodLogEntry.mock.calls[0][0]).toMatchObject({ productId: 90, amount: 2, unit: 'bar' })
  })

  it('falls back to the first unit when the last unit is no longer offered', async () => {
    answer({ suggested: [{ ...oatsSuggestion, lastUnit: 'tsp', lastAmount: 3 }] })
    open()
    fireEvent.click(await screen.findByText('Oats'))
    fireEvent.click(screen.getByRole('button', { name: 'Log to Breakfast' }))
    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalled())
    expect(apiCreateFoodLogEntry.mock.calls[0][0]).toMatchObject({ foodId: 2, amount: 1, unit: 'cup' })
  })

  it('shows the last entry as "Last entered: <amount> <unit> · <relative>", singular at exactly 1', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 4, 12, 0, 0))
    try {
      answer({ suggested: [
        { ...oatsSuggestion, lastAmount: 1, lastUnit: 'cup', lastLogDate: '2026-12-03' },
        { ...barSuggestion, lastAmount: 2, lastUnit: 'cup', lastLogDate: '2026-12-01' },
      ] })
      open()
      expect(await screen.findByText('Last entered: 1 cup · yesterday')).toBeTruthy()
      expect(screen.getByText('Last entered: 2 cups · 3 days ago')).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not prefill a zero last amount', async () => {
    answer({ suggested: [{ ...oatsSuggestion, lastAmount: 0, lastUnit: 'g' }] })
    open()
    fireEvent.click(await screen.findByText('Oats'))
    fireEvent.click(screen.getByRole('button', { name: 'Log to Breakfast' }))
    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalled())
    expect(apiCreateFoodLogEntry.mock.calls[0][0]).toMatchObject({ amount: 1, unit: 'cup' })
  })

  it('shows no "Last entered" note for a zero last amount', async () => {
    answer({ suggested: [{ ...oatsSuggestion, lastAmount: 0, lastUnit: 'g' }] })
    open()
    await screen.findByText('Oats')
    expect(screen.queryByText(/Last entered/)).toBeNull()
  })
})

describe('LogFoodDialog stocked suggestions', () => {
  const oatsPantry: LoggablePantryItem = {
    pantryItemId: 77, name: 'Oats', amountLeft: 3, unit: 'cup', expirationDate: null, frozen: false, product: null, food: oats,
  }
  const stocked: LoggableSuggestion = { ...oatsSuggestion, lastAmount: 1, lastUnit: 'cup', pantry: oatsPantry, pantryTotal: 3 }

  it('shows a stocked suggestion once, with what is left', async () => {
    answer({ suggested: [stocked], pantry: [yogurtRow] })
    open()
    const suggested = await screen.findByRole('group', { name: 'Suggested for Breakfast' })
    expect(within(suggested).getByText(/3 cups in pantry/)).toBeTruthy()
    expect(screen.getAllByText('Oats')).toHaveLength(1)
  })

  it('shows the total across all batches, not just the soonest one', async () => {
    answer({ suggested: [{ ...stocked, pantryTotal: 4 }] })
    open()
    const suggested = await screen.findByRole('group', { name: 'Suggested for Breakfast' })
    expect(within(suggested).getByText('4 cups in pantry')).toBeTruthy()
  })

  it('ticks Take from pantry, takes the pantry item and prefills the last amount when picked', async () => {
    answer({ suggested: [{ ...stocked, lastAmount: 2, lastUnit: 'cup' }] })
    open()
    fireEvent.click(await screen.findByText('Oats'))
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Log to Breakfast' }))
    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalled())
    expect(apiCreateFoodLogEntry.mock.calls[0][0]).toMatchObject({ foodId: 2, pantryItemId: 77, amount: 2, unit: 'cup' })
  })

  it('converts the last amount into the pantry unit when the last unit is not offered for the pantry item', async () => {
    // Oats are calibrated: 1 cup = 80 g, and a "scoop" is 20 g. The pantry holds cups; the last entry was 4 scoops.
    const calibrated: Food = { ...oats, measurements: [{ unit: 'cup', gramsPerUnit: 80 }, { unit: 'scoop', gramsPerUnit: 20 }] }
    const pantryItem: LoggablePantryItem = { ...oatsPantry, food: calibrated }
    answer({ suggested: [{ ...stocked, food: calibrated, lastAmount: 4, lastUnit: 'scoop', pantry: pantryItem }] })
    open()
    fireEvent.click(await screen.findByText('Oats'))
    fireEvent.click(screen.getByRole('button', { name: 'Log to Breakfast' }))
    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalled())
    expect(apiCreateFoodLogEntry.mock.calls[0][0]).toMatchObject({ pantryItemId: 77, amount: 1, unit: 'cup' })
  })

  it('takes from the pantry without a prefill when the last amount cannot be converted', async () => {
    // Oats have no density, so ounces cannot become cups.
    answer({ suggested: [{ ...stocked, lastAmount: 40, lastUnit: 'oz' }] })
    open()
    fireEvent.click(await screen.findByText('Oats'))
    fireEvent.click(screen.getByRole('button', { name: 'Log to Breakfast' }))
    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalled())
    expect(apiCreateFoodLogEntry.mock.calls[0][0]).toMatchObject({ pantryItemId: 77, amount: 1, unit: 'cup' })
  })

  it('unticking leaves the item logged without the pantry', async () => {
    answer({ suggested: [{ ...stocked, lastAmount: 2, lastUnit: 'cup' }] })
    open()
    fireEvent.click(await screen.findByText('Oats'))
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'Log to Breakfast' }))
    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalled())
    const body = apiCreateFoodLogEntry.mock.calls[0][0]
    expect(body).toMatchObject({ foodId: 2, amount: 2, unit: 'cup' })
    expect(body.pantryItemId).toBeUndefined()
  })

  it('leaves a suggestion that is not stocked unchanged: no tick, no pantry item', async () => {
    answer({ suggested: [oatsSuggestion] })
    open()
    fireEvent.click(await screen.findByText('Oats'))
    expect(screen.queryByRole('checkbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Log to Breakfast' }))
    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalled())
    const body = apiCreateFoodLogEntry.mock.calls[0][0]
    expect(body).toMatchObject({ foodId: 2, amount: 40, unit: 'g' })
    expect(body.pantryItemId).toBeUndefined()
  })
})
