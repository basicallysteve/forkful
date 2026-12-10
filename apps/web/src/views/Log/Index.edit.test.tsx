import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import Log from './Index'
import { resetFoodLogStore } from '@forkful/core/stores/foodLog'
import { getTodayDateString } from '@forkful/core/utils/dateHelpers'
import type { Food } from '@forkful/core/types/Food'
import type { FoodLogEntry } from '@forkful/core/types/FoodLogEntry'

const { apiFetchDailyLog, apiDeleteFoodLogEntry, apiUpdateFoodLogEntry, apiFetchPantryItems } = vi.hoisted(() => ({
  apiFetchDailyLog: vi.fn(),
  apiDeleteFoodLogEntry: vi.fn(),
  apiUpdateFoodLogEntry: vi.fn(),
  apiFetchPantryItems: vi.fn(),
}))
vi.mock('@forkful/core/lib/api/foodLog', () => ({
  apiFetchDailyLog, apiFetchLoggedDays: vi.fn().mockResolvedValue([]), apiCreateFoodLogEntry: vi.fn(),
  apiSearchLoggables: vi.fn().mockResolvedValue({ pantry: [], foods: [], products: [] }),
  apiDeleteFoodLogEntry, apiRestoreFoodLogEntry: vi.fn(), apiUpdateFoodLogEntry,
}))
vi.mock('@forkful/core/lib/api/pantry', () => ({ apiFetchPantryItems }))
vi.mock('@/hooks/useMediaQuery', () => ({ useIsMobile: () => false }))

const SLOTS = ['Breakfast', 'Brunch']

const oats: Food = {
  id: 1, name: 'Test Oats', calories: 100, protein: 10, carbs: 20, fat: 1, fiber: 2,
  servingSize: 100, servingUnit: 'g', measurements: [{ unit: 'g' }],
}

function entry(id: number, name: string, over: Partial<FoodLogEntry> = {}): FoodLogEntry {
  return {
    id, sourceType: 'food', foodId: 1, food: { ...oats, name }, productId: null, product: null, nameSnapshot: name, nutritionStatus: 'complete',
    amount: 200, unit: 'g', calories: 200, protein: 20, carbs: 40, fat: 2, fiber: 4,
    logDate: getTodayDateString(), dateAdded: new Date(2026, 10, 16, 8, id), mealSlot: 'Breakfast', ...over,
  }
}

async function renderLog(entries: FoodLogEntry[]) {
  apiFetchDailyLog.mockResolvedValue({ logDate: getTodayDateString(), entries, total: { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 } })
  render(<Log mealSlots={SLOTS} />)
  await screen.findByText(entries[0].nameSnapshot!)
}

function swipeLeft(el: HTMLElement) {
  const t = (x: number) => ({ clientX: x, clientY: 10 })
  fireEvent.touchStart(el, { touches: [t(300)] })
  fireEvent.touchMove(el, { touches: [t(200)] })
  fireEvent.touchMove(el, { touches: [t(50)] })
  fireEvent.touchEnd(el, { changedTouches: [t(50)] })
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  resetFoodLogStore()
  apiFetchDailyLog.mockReset()
  apiDeleteFoodLogEntry.mockReset().mockResolvedValue(undefined)
  apiFetchPantryItems.mockReset().mockResolvedValue([])
  apiUpdateFoodLogEntry.mockReset().mockImplementation(async (id: number, data: object) => ({ ...entry(id, 'Test Oats'), ...data, clearedPantryItems: [], levelChanges: [] }))
})

describe('Log row Edit button', () => {
  it('sits beside Delete, as a sibling of the row content, with a pencil icon and an Edit label', async () => {
    await renderLog([entry(1, 'Test Oats')])
    const row = screen.getByText('Test Oats').closest('li') as HTMLElement
    const edit = within(row).getByRole('button', { name: 'Edit Test Oats' })
    expect(edit.parentElement).toBe(row)
    expect(edit.querySelector('i.pi.pi-pencil')).toBeTruthy()
    expect(edit.querySelector('.daily-log-row-edit-label')?.textContent).toBe('Edit')
    expect(within(row).getByRole('button', { name: 'Delete Test Oats' })).toBeTruthy()
  })

  it('a swipe reveals both buttons and opens nothing; focusing Edit reveals the row too', async () => {
    await renderLog([entry(1, 'Test Oats')])
    const row = screen.getByText('Test Oats').closest('li') as HTMLElement
    swipeLeft(row)
    expect(row.className).toContain('is-open')
    expect(screen.queryByText('Edit log entry')).toBeNull()
    expect(apiDeleteFoodLogEntry).not.toHaveBeenCalled()
    fireEvent.pointerDown(document.body)
    expect(row.className).not.toContain('is-open')
    fireEvent.focus(screen.getByRole('button', { name: 'Edit Test Oats' }))
    expect(row.className).toContain('is-open')
  })

  it('closes the swiped-open row when Edit is tapped, and stays closed when focus returns after the dialog', async () => {
    await renderLog([entry(1, 'Test Oats')])
    const row = screen.getByText('Test Oats').closest('li') as HTMLElement
    const edit = screen.getByRole('button', { name: 'Edit Test Oats' })
    swipeLeft(row)
    expect(row.className).toContain('is-open')
    fireEvent.click(edit)
    expect(row.className).not.toContain('is-open')
    await screen.findByText('Edit log entry')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(document.activeElement).toBe(edit))
    expect(row.className).not.toContain('is-open')
  })

  it('keeps the row open when focus moves from Edit to Delete', async () => {
    await renderLog([entry(1, 'Test Oats')])
    const row = screen.getByText('Test Oats').closest('li') as HTMLElement
    const edit = screen.getByRole('button', { name: 'Edit Test Oats' })
    fireEvent.focus(edit)
    fireEvent.blur(edit, { relatedTarget: screen.getByRole('button', { name: 'Delete Test Oats' }) })
    expect(row.className).toContain('is-open')
  })
})

describe('Log row edit flow', () => {
  it('opens the edit dialog for the row and saves a new amount into the list and the day total', async () => {
    apiUpdateFoodLogEntry.mockResolvedValue({ ...entry(1, 'Test Oats'), amount: 300, calories: 300, clearedPantryItems: [], levelChanges: [] })
    await renderLog([entry(1, 'Test Oats')])
    fireEvent.click(screen.getByRole('button', { name: 'Edit Test Oats' }))
    expect(await screen.findByText('Edit log entry')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '300' } })
    fireEvent.click(screen.getByRole('button', { name: 'Review changes' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(apiUpdateFoodLogEntry).toHaveBeenCalledWith(1, { amount: 300 }))
    await waitFor(() => expect(screen.queryByText('Update this entry?')).toBeNull())
    const row = screen.getByText('Test Oats').closest('li') as HTMLElement
    expect(row.textContent).toContain('300 kcal')
    expect(document.querySelector('.daily-log-total .macro-stat-value')?.textContent).toBe('300')
  })

  it('moves a row out of the viewed day when its date is changed', async () => {
    apiUpdateFoodLogEntry.mockResolvedValue({ ...entry(1, 'Test Oats'), logDate: '2020-01-01', clearedPantryItems: [], levelChanges: [] })
    await renderLog([entry(1, 'Test Oats'), entry(2, 'Test Pancakes')])
    fireEvent.click(screen.getByRole('button', { name: 'Edit Test Oats' }))
    fireEvent.change(await screen.findByLabelText('Log date'), { target: { value: '2020-01-01' } })
    fireEvent.click(screen.getByRole('button', { name: 'Review changes' }))
    await waitFor(() => expect(screen.queryByText('Test Oats')).toBeNull())
    expect(screen.getByText('Test Pancakes')).toBeTruthy()
  })

  it('tells the User when the edit used up a pantry item', async () => {
    apiUpdateFoodLogEntry.mockResolvedValue({ ...entry(1, 'Test Oats'), amount: 300, clearedPantryItems: [{ id: 9, name: 'Test Oats' }], levelChanges: [] })
    await renderLog([entry(1, 'Test Oats', { pantryItemId: 9 })])
    fireEvent.click(screen.getByRole('button', { name: 'Edit Test Oats' }))
    fireEvent.change(await screen.findByLabelText('Amount'), { target: { value: '300' } })
    fireEvent.click(screen.getByRole('button', { name: 'Review changes' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Test Oats used up, removed from pantry.')).toBeTruthy()
  })

  it('Delete in the dialog deletes the entry with Undo, like the row button', async () => {
    await renderLog([entry(1, 'Test Oats'), entry(2, 'Test Pancakes')])
    fireEvent.click(screen.getByRole('button', { name: 'Edit Test Oats' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(apiDeleteFoodLogEntry).toHaveBeenCalledWith(1))
    await waitFor(() => expect(screen.queryByText('Edit log entry')).toBeNull())
    expect(screen.queryByText('Test Oats')).toBeNull()
    expect(await screen.findByRole('button', { name: 'Undo' })).toBeTruthy()
  })

  it('returns focus to the row Edit button that opened the dialog, after Cancel and after Save', async () => {
    apiUpdateFoodLogEntry.mockResolvedValue({ ...entry(1, 'Test Oats'), amount: 300, clearedPantryItems: [], levelChanges: [] })
    await renderLog([entry(1, 'Test Oats'), entry(2, 'Test Pancakes')])
    const edit = screen.getByRole('button', { name: 'Edit Test Oats' })
    fireEvent.click(edit)
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByText('Edit log entry')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(edit))

    ;(document.activeElement as HTMLElement).blur()
    fireEvent.click(edit)
    fireEvent.change(await screen.findByLabelText('Amount'), { target: { value: '300' } })
    fireEvent.click(screen.getByRole('button', { name: 'Review changes' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(screen.queryByText('Update this entry?')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit Test Oats' })))
  })
})
