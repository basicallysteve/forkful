import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import PantryList from './Index'
import { resetPantryStore } from '@forkful/core/stores/pantry'
import type { PantryItem } from '@forkful/core/types/PantryItem'
import type { Food } from '@forkful/core/types/Food'

vi.mock('@forkful/core/lib/api/pantry', () => ({
  apiFetchPantryItems: vi.fn(),
  apiDeletePantryItem: vi.fn(),
  apiDeletePantryItems: vi.fn(),
  apiUpdatePantryItem: vi.fn(),
  apiRestorePantryItem: vi.fn(),
}))
const { apiCreateFoodLogEntry, apiSearchLoggables } = vi.hoisted(() => ({
  apiCreateFoodLogEntry: vi.fn(),
  apiSearchLoggables: vi.fn(),
}))
vi.mock('@forkful/core/lib/api/foodLog', () => ({ apiCreateFoodLogEntry, apiSearchLoggables }))

import { apiFetchPantryItems } from '@forkful/core/lib/api/pantry'

const rice: Food = {
  id: 2, name: 'Brown Rice', calories: 216, protein: 5, carbs: 45, fat: 1.8, fiber: 3.5,
  servingSize: 1, servingUnit: 'cup', measurements: [{ unit: 'cup' }, { unit: 'g' }],
}
const chicken: Food = {
  id: 1, name: 'Chicken', calories: null, protein: null, carbs: null, fat: null, fiber: null,
  servingSize: 100, servingUnit: 'g', measurements: [{ unit: 'g' }], isParent: true,
}

function item(over: Partial<PantryItem> & { id: number }): PantryItem {
  return {
    sourceType: 'food',
    food: rice,
    originalSize: { size: 3, unit: 'cup' },
    currentSize: { size: 3, unit: 'cup' },
    expirationDate: null,
    addedDate: new Date(),
    status: 'good',
    frozenDate: null,
    ...over,
  }
}

function setup(items: PantryItem[]) {
  resetPantryStore()
  apiSearchLoggables.mockResolvedValue({ pantry: [], foods: [], products: [] })
  vi.mocked(apiFetchPantryItems).mockResolvedValue(items)
  return render(<PantryList />)
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 7, 12, 0, 0))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('Pantry "Log"', () => {
  it('opens the Log dialog on that item with Take from pantry ticked', async () => {
    setup([item({ id: 5 })])
    const [button] = await screen.findAllByRole('button', { name: 'Log Brown Rice' })
    fireEvent.click(button)

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Brown Rice')).toBeInTheDocument()
    expect(within(dialog).getByRole('checkbox', { name: /Take from pantry/ })).toBeChecked()
    expect(within(dialog).getByRole('button', { name: 'Log to Breakfast' })).toBeInTheDocument()
  })

  it('logs 1 cup against the pantry item for today and lowers the card without a reload', async () => {
    setup([item({ id: 5 })])
    apiCreateFoodLogEntry.mockResolvedValue({ id: 1, logDate: '2026-12-07', clearedPantryItems: [] })
    const [button] = await screen.findAllByRole('button', { name: 'Log Brown Rice' })
    fireEvent.click(button)
    const dialog = await screen.findByRole('dialog')

    // The server lowers the stock; the next pantry fetch returns it.
    vi.mocked(apiFetchPantryItems).mockResolvedValue([item({ id: 5, currentSize: { size: 2, unit: 'cup' } })])
    fireEvent.click(within(dialog).getByRole('button', { name: 'Log to Breakfast' }))

    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalledTimes(1))
    expect(apiCreateFoodLogEntry).toHaveBeenCalledWith(
      expect.objectContaining({ foodId: 2, pantryItemId: 5, amount: 1, unit: 'cup', logDate: '2026-12-07', mealSlot: 'Breakfast' }),
    )
    await waitFor(() => expect(screen.getAllByText(/3\.00 cup \/ 2\.00 cup/).length).toBeGreaterThan(0))
    expect(screen.queryAllByText(/3\.00 cup \/ 3\.00 cup/)).toHaveLength(0)
  })

  it('ignores an older refresh that resolves after a newer one (Level Check save)', async () => {
    setup([item({ id: 5 })])
    apiCreateFoodLogEntry.mockResolvedValue({
      id: 1, logDate: '2026-12-07', clearedPantryItems: [],
      levelChanges: [{ pantryItemId: 5, name: 'Brown Rice', from: 'full', to: 'partially_used', needsCheck: true }],
    })
    const { apiUpdatePantryItem } = await import('@forkful/core/lib/api/pantry')
    vi.mocked(apiUpdatePantryItem).mockResolvedValue(item({ id: 5 }))
    const [button] = await screen.findAllByRole('button', { name: 'Log Brown Rice' })
    fireEvent.click(button)
    const dialog = await screen.findByRole('dialog')

    // Refresh after the log answers late with the pre-save list; the refresh after Save answers first.
    let resolveOld: (items: PantryItem[]) => void = () => {}
    vi.mocked(apiFetchPantryItems).mockReturnValueOnce(new Promise((resolve) => { resolveOld = resolve }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Log to Breakfast' }))
    const check = await screen.findByRole('dialog', { name: "Check what's left" })

    vi.mocked(apiFetchPantryItems).mockResolvedValueOnce([item({ id: 5, currentSize: { size: 1, unit: 'cup' } })])
    fireEvent.click(within(within(check).getByRole('radiogroup', { name: 'Level of Brown Rice' })).getByRole('radio', { name: 'Almost empty' }))
    fireEvent.click(within(check).getByRole('button', { name: 'Save levels' }))
    await waitFor(() => expect(screen.getAllByText(/3\.00 cup \/ 1\.00 cup/).length).toBeGreaterThan(0))

    resolveOld([item({ id: 5 })])
    await Promise.resolve()
    await Promise.resolve()
    expect(screen.queryAllByText(/3\.00 cup \/ 3\.00 cup/)).toHaveLength(0)
    expect(screen.getAllByText(/3\.00 cup \/ 1\.00 cup/).length).toBeGreaterThan(0)
  })

  it('clears Loading when the refresh after a log answers while a search fetch is still pending', async () => {
    setup([item({ id: 5 })])
    apiCreateFoodLogEntry.mockResolvedValue({ id: 1, logDate: '2026-12-07', clearedPantryItems: [] })
    const [button] = await screen.findAllByRole('button', { name: 'Log Brown Rice' })
    fireEvent.click(button)
    const dialog = await screen.findByRole('dialog')

    // A search starts a fetch that never answers, so the list is in its loading state...
    vi.mocked(apiFetchPantryItems).mockReturnValueOnce(new Promise(() => {}))
    fireEvent.change(screen.getByPlaceholderText('Search pantry items...'), { target: { value: 'rice' } })
    await screen.findByText('Loading pantry...')

    // ...then the refresh after the log is the newest request and answers.
    vi.mocked(apiFetchPantryItems).mockResolvedValueOnce([item({ id: 5, currentSize: { size: 2, unit: 'cup' } })])
    fireEvent.click(within(dialog).getByRole('button', { name: 'Log to Breakfast' }))

    await waitFor(() => expect(screen.queryByText('Loading pantry...')).not.toBeInTheDocument())
    expect(screen.getAllByText(/3\.00 cup \/ 2\.00 cup/).length).toBeGreaterThan(0)
  })

  it('shows the used-up Undo toast and removes the card when the log empties the item', async () => {
    setup([item({ id: 5, currentSize: { size: 1, unit: 'cup' } })])
    apiCreateFoodLogEntry.mockResolvedValue({
      id: 1, logDate: '2026-12-07', clearedPantryItems: [{ id: 5, name: 'Brown Rice' }],
    })
    const [button] = await screen.findAllByRole('button', { name: 'Log Brown Rice' })
    fireEvent.click(button)
    const dialog = await screen.findByRole('dialog')

    vi.mocked(apiFetchPantryItems).mockResolvedValue([])
    fireEvent.click(within(dialog).getByRole('button', { name: 'Log to Breakfast' }))

    expect(await screen.findByText('Brown Rice used up, removed from pantry.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Log Brown Rice' })).not.toBeInTheDocument())
  })

  it('changes nothing on Cancel', async () => {
    setup([item({ id: 5 })])
    const [button] = await screen.findAllByRole('button', { name: 'Log Brown Rice' })
    fireEvent.click(button)
    const dialog = await screen.findByRole('dialog')
    const fetchesBefore = vi.mocked(apiFetchPantryItems).mock.calls.length

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(apiCreateFoodLogEntry).not.toHaveBeenCalled()
    expect(vi.mocked(apiFetchPantryItems).mock.calls.length).toBe(fetchesBefore)
    expect(screen.getAllByText(/3\.00 cup \/ 3\.00 cup/).length).toBeGreaterThan(0)
  })

  it('is not offered for a Parent Food', async () => {
    setup([item({ id: 6, food: chicken }), item({ id: 5 })])
    await screen.findAllByRole('button', { name: 'Log Brown Rice' })
    expect(screen.queryByRole('button', { name: 'Log Chicken' })).not.toBeInTheDocument()
  })

  it('is not offered for a Prepared Meal', async () => {
    setup([
      item({ id: 7, sourceType: 'recipe', food: undefined, recipeId: 3, recipeNameSnapshot: 'Chili', currentSize: { size: 2, unit: 'serving' } }),
      item({ id: 5 }),
    ])
    await screen.findAllByRole('button', { name: 'Log Brown Rice' })
    expect(screen.queryByRole('button', { name: /Log Chili/ })).not.toBeInTheDocument()
  })
})
