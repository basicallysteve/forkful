import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import Log from './Index'
import { UnauthorizedError, HttpError } from '@forkful/core/lib/api/errors'
import { resetFoodLogStore } from '@forkful/core/stores/foodLog'
import type { FoodLogEntry } from '@forkful/core/types/FoodLogEntry'

const { apiFetchDailyLog, apiDeleteFoodLogEntry, apiRestoreFoodLogEntry } = vi.hoisted(() => ({
  apiFetchDailyLog: vi.fn(),
  apiDeleteFoodLogEntry: vi.fn(),
  apiRestoreFoodLogEntry: vi.fn(),
}))
vi.mock('@forkful/core/lib/api/foodLog', () => ({ apiFetchDailyLog, apiFetchLoggedDays: vi.fn().mockResolvedValue([]), apiCreateFoodLogEntry: vi.fn(), apiSearchLoggables: vi.fn().mockResolvedValue({ pantry: [], foods: [], products: [] }), apiDeleteFoodLogEntry, apiRestoreFoodLogEntry }))
vi.mock('@/hooks/useMediaQuery', () => ({ useIsMobile: () => false }))

const SLOTS = ['Breakfast', 'Brunch']

function entry(id: number, name: string, mealSlot: string): FoodLogEntry {
  return {
    id, sourceType: 'food', foodId: id, food: { id, name } as FoodLogEntry['food'],
    productId: null, product: null, nutritionStatus: 'complete',
    amount: 2, unit: 'g', calories: 120, protein: 5, carbs: 10, fat: 3, fiber: 1,
    logDate: '2026-11-16', dateAdded: new Date(2026, 10, 16, 8, id), mealSlot,
  }
}

function dailyLog(entries: FoodLogEntry[]) {
  return { logDate: '2026-11-16', entries, total: { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 } }
}

describe('Log view load failures', () => {
  beforeEach(() => {
    resetFoodLogStore()
    apiFetchDailyLog.mockReset()
  })

  it('shows a sign-in prompt, not "Could not load", on a 401', async () => {
    apiFetchDailyLog.mockRejectedValue(new UnauthorizedError())
    render(<Log mealSlots={SLOTS} />)
    const link = await screen.findByRole('link', { name: /sign in/i })
    expect(link.getAttribute('href')).toBe('/login')
    expect(screen.queryByText(/Could not load today/i)).toBeNull()
  })

  it('still shows the generic error for other failures', async () => {
    apiFetchDailyLog.mockRejectedValue(new Error('500'))
    render(<Log mealSlots={SLOTS} />)
    expect(await screen.findByText(/Could not load today/i)).toBeTruthy()
    expect(screen.queryByRole('link', { name: /sign in/i })).toBeNull()
  })
})

describe('Log view amount and unit', () => {
  beforeEach(() => {
    resetFoodLogStore()
    apiFetchDailyLog.mockReset()
  })

  it('shows the singular unit name at exactly 1 and the plural otherwise', async () => {
    apiFetchDailyLog.mockResolvedValue(dailyLog([
      { ...entry(1, 'Test Milk', 'Breakfast'), amount: 1, unit: 'cup' },
      { ...entry(2, 'Test Oats', 'Brunch'), amount: 2, unit: 'cup' },
    ]))
    render(<Log mealSlots={SLOTS} />)
    await screen.findByText('Test Milk')
    const amounts = Array.from(document.querySelectorAll('.daily-log-row-amount')).map((el) => el.textContent?.trim())
    expect(amounts).toEqual(['1 cup', '2 cups'])
  })
})

describe('Log view meal slot grouping', () => {
  beforeEach(() => {
    resetFoodLogStore()
    apiFetchDailyLog.mockReset()
  })

  function sectionTitles() {
    return Array.from(document.querySelectorAll('.daily-log-meal-title')).map((el) => el.textContent)
  }

  it('shows exactly the user\'s slots, in order, not the hard-coded three', async () => {
    apiFetchDailyLog.mockResolvedValue(dailyLog([]))
    render(<Log mealSlots={SLOTS} />)
    await screen.findByText(/Nothing logged yet/i)
    expect(sectionTitles()).toEqual(['Breakfast', 'Brunch'])
  })

  it('files each entry under its slot, with an Other group for a label no longer in the set, and no Unsorted group', async () => {
    apiFetchDailyLog.mockResolvedValue(dailyLog([
      entry(1, 'Test Pancakes', 'Brunch'),
      entry(2, 'Test Toast', 'Breakfast'),
      entry(3, 'Test Soup', 'Lunch'),
    ]))
    render(<Log mealSlots={SLOTS} />)
    await screen.findByText('Test Pancakes')
    expect(sectionTitles()).toEqual(['Breakfast', 'Brunch', 'Other'])
    const section = (title: string) =>
      screen.getByText(title, { selector: '.daily-log-meal-title' }).closest('section') as HTMLElement
    expect(within(section('Breakfast')).getByText('Test Toast')).toBeTruthy()
    expect(within(section('Brunch')).getByText('Test Pancakes')).toBeTruthy()
    expect(within(section('Other')).getByText('Test Soup')).toBeTruthy()
    expect(screen.queryByText('Unsorted')).toBeNull()
  })

  it('renders rows, not the 7-column table', async () => {
    apiFetchDailyLog.mockResolvedValue(dailyLog([entry(1, 'Test Toast', 'Breakfast')]))
    render(<Log mealSlots={SLOTS} />)
    await screen.findByText('Test Toast')
    expect(document.querySelector('table')).toBeNull()
    const row = screen.getByText('Test Toast').closest('li') as HTMLElement
    expect(row.textContent).toContain('120')
    expect(row.textContent).toMatch(/Protein 5g/)
    expect(row.textContent).toMatch(/Carbs 10g/)
    expect(row.textContent).toMatch(/Fat 3g/)
    expect(row.textContent).toMatch(/Fiber 1g/)
  })

  it('labels an entry taken from the pantry "From pantry" (D12), and only that one', async () => {
    apiFetchDailyLog.mockResolvedValue(dailyLog([
      { ...entry(1, 'Test Yogurt', 'Breakfast'), pantryItemId: 9 },
      entry(2, 'Test Toast', 'Breakfast'),
    ]))
    render(<Log mealSlots={SLOTS} />)
    await screen.findByText('Test Yogurt')
    const yogurtRow = screen.getByText('Test Yogurt').closest('li') as HTMLElement
    const toastRow = screen.getByText('Test Toast').closest('li') as HTMLElement
    expect(within(yogurtRow).getByText('From pantry')).toBeTruthy()
    expect(within(toastRow).queryByText('From pantry')).toBeNull()
  })
})

describe('Log view Nutrition Status', () => {
  beforeEach(() => {
    resetFoodLogStore()
    apiFetchDailyLog.mockReset()
  })

  function rowFor(name: string) {
    return screen.getByText(name).closest('.daily-log-row') as HTMLElement
  }

  it('tags an Estimated row "Est." and an Incomplete row "Nutrition incomplete", and leaves Complete rows plain', async () => {
    apiFetchDailyLog.mockResolvedValue(dailyLog([
      { ...entry(1, 'Test Pasta', 'Breakfast'), nutritionStatus: 'estimated' },
      { ...entry(2, 'Test Soup', 'Breakfast'), nutritionStatus: 'incomplete' },
      entry(3, 'Test Banana', 'Breakfast'),
    ]))
    render(<Log mealSlots={SLOTS} />)
    await screen.findByText('Test Pasta')

    expect(within(rowFor('Test Pasta')).getByText('Est.')).toBeTruthy()
    expect(within(rowFor('Test Soup')).getByText('Nutrition incomplete')).toBeTruthy()
    expect(within(rowFor('Test Banana')).queryByText('Est.')).toBeNull()
    expect(within(rowFor('Test Banana')).queryByText('Nutrition incomplete')).toBeNull()
  })

  it('shows an Incomplete row with partial calories as its kcal, and one with nothing computed as a dash', async () => {
    const zero = { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 }
    apiFetchDailyLog.mockResolvedValue(dailyLog([
      { ...entry(1, 'Test Partial', 'Breakfast'), nutritionStatus: 'incomplete', calories: 500 },
      { ...entry(2, 'Test Pinch', 'Breakfast'), nutritionStatus: 'incomplete', ...zero },
      { ...entry(3, 'Test Water', 'Breakfast'), nutritionStatus: 'complete', ...zero },
    ]))
    render(<Log mealSlots={SLOTS} />)
    await screen.findByText('Test Partial')

    expect(within(rowFor('Test Partial')).getByText('500 kcal')).toBeTruthy()
    const pinch = rowFor('Test Pinch')
    expect(within(pinch).getByText('—')).toBeTruthy()
    expect(within(pinch).queryByText('0 kcal')).toBeNull()
    expect(within(pinch).getByText('Nutrition incomplete')).toBeTruthy()
    expect(within(pinch).queryByText(/Protein 0g/)).toBeNull()
    expect(within(rowFor('Test Water')).getByText('0 kcal')).toBeTruthy()
  })

  it('says the day total includes estimates when any Estimated row exists', async () => {
    apiFetchDailyLog.mockResolvedValue(dailyLog([
      { ...entry(1, 'Test Pasta', 'Breakfast'), nutritionStatus: 'estimated' },
      entry(3, 'Test Banana', 'Breakfast'),
    ]))
    render(<Log mealSlots={SLOTS} />)
    await screen.findByText('Test Pasta')

    expect(screen.getByRole('button', { name: 'Includes estimates' })).toBeTruthy()
    expect(screen.queryByText('includes estimates')).toBeNull()
  })

  it('says the day total is incomplete when any Incomplete row exists, and both when both do', async () => {
    apiFetchDailyLog.mockResolvedValue(dailyLog([
      { ...entry(1, 'Test Pasta', 'Breakfast'), nutritionStatus: 'estimated' },
      { ...entry(2, 'Test Soup', 'Breakfast'), nutritionStatus: 'incomplete' },
    ]))
    render(<Log mealSlots={SLOTS} />)
    await screen.findByText('Test Pasta')

    expect(screen.getByRole('button', { name: 'Includes estimates. Some entries are missing nutrition' })).toBeTruthy()
    expect(screen.queryByText('includes estimates · incomplete')).toBeNull()
  })

  it('names only the missing-nutrition reason when a day has only Incomplete rows', async () => {
    apiFetchDailyLog.mockResolvedValue(dailyLog([{ ...entry(2, 'Test Soup', 'Breakfast'), nutritionStatus: 'incomplete' }]))
    render(<Log mealSlots={SLOTS} />)
    await screen.findByText('Test Soup')

    expect(screen.getByRole('button', { name: 'Some entries are missing nutrition' })).toBeTruthy()
  })

  it('shows the tooltip lines on the icon when it gets keyboard focus', async () => {
    apiFetchDailyLog.mockResolvedValue(dailyLog([
      { ...entry(1, 'Test Pasta', 'Breakfast'), nutritionStatus: 'estimated' },
      { ...entry(2, 'Test Soup', 'Breakfast'), nutritionStatus: 'incomplete' },
    ]))
    render(<Log mealSlots={SLOTS} />)
    await screen.findByText('Test Pasta')

    // PrimeReact binds the tooltip listeners a tick after mount; a person cannot focus sooner.
    await new Promise((r) => setTimeout(r, 50))
    fireEvent.focus(screen.getByRole('button', { name: /Includes estimates/ }))

    expect((await screen.findAllByText('Includes estimates')).length).toBeGreaterThan(0)
    expect((await screen.findAllByText('Some entries are missing nutrition')).length).toBeGreaterThan(0)
  })

  describe('status icon tooltip', () => {
    const renderWithEstimate = async () => {
      apiFetchDailyLog.mockResolvedValue(dailyLog([{ ...entry(1, 'Test Pasta', 'Breakfast'), nutritionStatus: 'estimated' }]))
      render(<Log mealSlots={SLOTS} />)
      await screen.findByText('Test Pasta')
      return screen.getByRole('button', { name: /Includes estimates/ })
    }

    it('hides the open tooltip on Escape and leaves focus on the icon', async () => {
      const icon = await renderWithEstimate()
      icon.focus()
      expect((await screen.findAllByText('Includes estimates')).length).toBeGreaterThan(0)

      fireEvent.keyDown(document, { key: 'Escape' })

      await waitFor(() => expect(screen.queryAllByText('Includes estimates')).toHaveLength(0))
      expect(document.activeElement).toBe(icon)
    })

    it('toggles the tooltip on click: shows it when hidden, hides it when shown', async () => {
      const icon = await renderWithEstimate()
      expect(screen.queryAllByText('Includes estimates')).toHaveLength(0)

      fireEvent.click(icon)
      expect((await screen.findAllByText('Includes estimates')).length).toBeGreaterThan(0)

      fireEvent.click(icon)
      await waitFor(() => expect(screen.queryAllByText('Includes estimates')).toHaveLength(0))
    })

    it('closes the open tooltip when the page is tapped elsewhere', async () => {
      const icon = await renderWithEstimate()
      fireEvent.click(icon)
      expect((await screen.findAllByText('Includes estimates')).length).toBeGreaterThan(0)

      fireEvent.pointerDown(document.body)

      await waitFor(() => expect(screen.queryAllByText('Includes estimates')).toHaveLength(0))
    })

    it('keeps a tooltip that opened on mouse hover open when the mouse then clicks', async () => {
      const icon = await renderWithEstimate()
      fireEvent.pointerEnter(icon, { pointerType: 'mouse' })
      expect((await screen.findAllByText('Includes estimates')).length).toBeGreaterThan(0)

      fireEvent.click(icon)

      expect(screen.queryAllByText('Includes estimates').length).toBeGreaterThan(0)
    })

    it('opens on a touch tap (pointerdown, pointerup, focus, click) and closes on the next tap', async () => {
      const icon = await renderWithEstimate()
      // The real touch order: the focus event arrives after pointerup, just before the click.
      fireEvent.pointerDown(icon, { pointerType: 'touch' })
      fireEvent.pointerUp(icon, { pointerType: 'touch' })
      fireEvent.focus(icon)
      fireEvent.click(icon)
      expect((await screen.findAllByText('Includes estimates')).length).toBeGreaterThan(0)

      fireEvent.click(icon)

      await waitFor(() => expect(screen.queryAllByText('Includes estimates')).toHaveLength(0))
    })

    it('opens on keyboard focus after a pointer press that never became a click', async () => {
      const icon = await renderWithEstimate()
      fireEvent.pointerDown(icon)
      fireEvent.pointerUp(icon)

      fireEvent.focus(icon)

      expect((await screen.findAllByText('Includes estimates')).length).toBeGreaterThan(0)
    })
  })

  it('shows no total note when every row is Complete', async () => {
    apiFetchDailyLog.mockResolvedValue(dailyLog([entry(3, 'Test Banana', 'Breakfast')]))
    render(<Log mealSlots={SLOTS} />)
    await screen.findByText('Test Banana')

    expect(screen.queryByRole('button', { name: /Includes estimates|missing nutrition/ })).toBeNull()
  })
})

describe('Log view section state', () => {
  beforeEach(() => {
    resetFoodLogStore()
    apiFetchDailyLog.mockReset()
  })

  it('does not collapse the synthetic Other group when a user slot is also named "Other"', async () => {
    apiFetchDailyLog.mockResolvedValue(dailyLog([
      entry(1, 'Test Soup', 'Lunch'),
      entry(2, 'Test Tea', 'Other'),
    ]))
    render(<Log mealSlots={['Other']} />)
    await screen.findByText('Test Soup')
    const toggles = Array.from(document.querySelectorAll<HTMLElement>('.daily-log-meal-toggle'))
    expect(toggles).toHaveLength(2)
    fireEvent.click(toggles[0])
    expect(screen.queryByText('Test Tea')).toBeNull()
    expect(screen.getByText('Test Soup')).toBeTruthy()
  })
})

describe('Log view delete with undo', () => {
  beforeEach(() => {
    resetFoodLogStore()
    apiFetchDailyLog.mockReset()
    apiDeleteFoodLogEntry.mockReset().mockResolvedValue(undefined)
    apiRestoreFoodLogEntry.mockReset()
  })

  async function renderLog() {
    apiFetchDailyLog.mockResolvedValue(dailyLog([
      entry(1, 'Test Toast', 'Breakfast'),
      entry(2, 'Test Pancakes', 'Brunch'),
    ]))
    render(<Log mealSlots={SLOTS} />)
    await screen.findByText('Test Toast')
  }

  const total = () => document.querySelector('.daily-log-total .macro-stat-value')?.textContent

  it('gives every row a keyboard-reachable Delete button with an accessible name', async () => {
    await renderLog()
    const btn = screen.getByRole('button', { name: 'Delete Test Toast' })
    expect(btn.tagName).toBe('BUTTON')
    expect(btn.getAttribute('tabindex')).not.toBe('-1')
  })

  it('deletes immediately with no confirm, drops the row and the day total, and offers Undo', async () => {
    await renderLog()
    expect(total()).toBe('240')
    fireEvent.click(screen.getByRole('button', { name: 'Delete Test Toast' }))
    await waitFor(() => expect(screen.queryByText('Test Toast')).toBeNull())
    expect(apiDeleteFoodLogEntry).toHaveBeenCalledWith(1)
    expect(total()).toBe('120')
    expect(await screen.findByRole('button', { name: 'Undo' })).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('Undo restores the entry through the API, in place, and the total returns', async () => {
    await renderLog()
    apiRestoreFoodLogEntry.mockResolvedValue(entry(1, 'Test Toast', 'Breakfast'))
    fireEvent.click(screen.getByRole('button', { name: 'Delete Test Toast' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    await screen.findByText('Test Toast')
    expect(apiRestoreFoodLogEntry).toHaveBeenCalledWith(1)
    expect(total()).toBe('240')
  })

  it('puts the row back and says so when the delete request fails', async () => {
    await renderLog()
    apiDeleteFoodLogEntry.mockRejectedValue(new Error('500'))
    fireEvent.click(screen.getByRole('button', { name: 'Delete Test Toast' }))
    await screen.findByText(/Could not delete/i)
    expect(screen.getByText('Test Toast')).toBeTruthy()
    expect(total()).toBe('240')
  })

  it('treats a 404 on delete (already deleted elsewhere) as success: row gone, total updated, no error, no Undo', async () => {
    await renderLog()
    apiDeleteFoodLogEntry.mockRejectedValue(new HttpError('Failed to delete food log entry', 404))
    fireEvent.click(screen.getByRole('button', { name: 'Delete Test Toast' }))
    await waitFor(() => expect(screen.queryByText('Test Toast')).toBeNull())
    expect(screen.queryByText(/Could not delete/i)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    expect(total()).toBe('120')
  })

  it('keeps an Undo toast, with the error, when the restore fails so the user can retry', async () => {
    await renderLog()
    apiRestoreFoodLogEntry.mockRejectedValueOnce(new Error('500')).mockResolvedValueOnce(entry(1, 'Test Toast', 'Breakfast'))
    fireEvent.click(screen.getByRole('button', { name: 'Delete Test Toast' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    await screen.findByText(/Could not restore/i)
    await new Promise((r) => setTimeout(r, 600)) // let the first toast finish leaving
    expect(screen.getAllByRole('button', { name: 'Undo' })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await screen.findByText('Test Toast')
    expect(apiRestoreFoodLogEntry).toHaveBeenCalledTimes(2)
  })

  it('shows the product name on a product entry row and in the Undo toast', async () => {
    const productEntry: FoodLogEntry = {
      ...entry(3, 'unused', 'Breakfast'),
      sourceType: 'product', foodId: null, food: null, productId: 9,
      product: { id: 9, name: 'Test Granola Bar' } as FoodLogEntry['product'],
    }
    apiFetchDailyLog.mockResolvedValue(dailyLog([productEntry]))
    render(<Log mealSlots={SLOTS} />)
    await screen.findByText('Test Granola Bar')
    expect(screen.queryByText('Deleted food')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Delete Test Granola Bar' }))
    expect(await screen.findByText('Deleted Test Granola Bar \u00b7 2 g')).toBeTruthy()
  })

  it('shows the name snapshot on the row and in the Undo toast, not the live name', async () => {
    const renamed: FoodLogEntry = { ...entry(4, 'Test Renamed Food', 'Breakfast'), nameSnapshot: 'Test Old Food' }
    apiFetchDailyLog.mockResolvedValue(dailyLog([renamed]))
    render(<Log mealSlots={SLOTS} />)
    await screen.findByText('Test Old Food')
    expect(screen.queryByText('Test Renamed Food')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Delete Test Old Food' }))
    expect(await screen.findByText('Deleted Test Old Food \u00b7 2 g')).toBeTruthy()
  })

  it('shows the name snapshot when the Food has been deleted', async () => {
    const orphan: FoodLogEntry = { ...entry(5, 'unused', 'Breakfast'), food: null, foodId: null, nameSnapshot: 'Test Gone Food' }
    apiFetchDailyLog.mockResolvedValue(dailyLog([orphan]))
    render(<Log mealSlots={SLOTS} />)
    await screen.findByText('Test Gone Food')
    expect(screen.queryByText('Deleted food')).toBeNull()
  })

  it('keeps the product name on a product entry after Undo', async () => {
    const productEntry: FoodLogEntry = {
      ...entry(3, 'unused', 'Breakfast'),
      sourceType: 'product', foodId: null, food: null, productId: 9,
      product: { id: 9, name: 'Test Granola Bar' } as FoodLogEntry['product'],
    }
    apiFetchDailyLog.mockResolvedValue(dailyLog([productEntry]))
    apiRestoreFoodLogEntry.mockResolvedValue(productEntry)
    render(<Log mealSlots={SLOTS} />)
    await screen.findByText('Test Granola Bar')
    fireEvent.click(screen.getByRole('button', { name: 'Delete Test Granola Bar' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    expect(await screen.findByText('Test Granola Bar')).toBeTruthy()
    expect(screen.queryByText('Deleted food')).toBeNull()
  })

  it('names the amount and unit in the toast so two deletes are distinguishable', async () => {
    await renderLog()
    fireEvent.click(screen.getByRole('button', { name: 'Delete Test Toast' }))
    expect(await screen.findByText('Deleted Test Toast \u00b7 2 g')).toBeTruthy()
  })

  it('does not re-insert an undone entry that belongs to a different day than the one shown', async () => {
    await renderLog()
    apiRestoreFoodLogEntry.mockResolvedValue({ ...entry(1, 'Test Toast', 'Breakfast'), logDate: '2026-11-15' })
    fireEvent.click(screen.getByRole('button', { name: 'Delete Test Toast' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(apiRestoreFoodLogEntry).toHaveBeenCalledWith(1))
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByText('Test Toast')).toBeNull()
    expect(total()).toBe('120')
  })

  it('moves keyboard focus to the next row Delete button after a keyboard delete, else the section Log food button', async () => {
    await renderLog()
    const first = screen.getByRole('button', { name: 'Delete Test Toast' })
    first.focus()
    fireEvent.click(first) // detail 0, like Enter or Space
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Delete Test Pancakes' })))
    const last = screen.getByRole('button', { name: 'Delete Test Pancakes' })
    fireEvent.click(last)
    await waitFor(() => expect(screen.queryByText('Test Pancakes')).toBeNull())
    await waitFor(() => expect(document.activeElement?.className).toContain('daily-log-meal-add'))
  })
})

describe('Log view swipe reveals Delete without deleting', () => {
  beforeEach(() => {
    resetFoodLogStore()
    apiFetchDailyLog.mockReset()
    apiDeleteFoodLogEntry.mockReset().mockResolvedValue(undefined)
  })

  function swipeLeft(el: HTMLElement) {
    const t = (x: number) => ({ clientX: x, clientY: 10 })
    fireEvent.touchStart(el, { touches: [t(300)] })
    fireEvent.touchMove(el, { touches: [t(200)] })
    fireEvent.touchMove(el, { touches: [t(50)] })
    fireEvent.touchEnd(el, { changedTouches: [t(50)] })
  }

  it('a swipe (even two, or a long one) only reveals the button and never deletes', async () => {
    apiFetchDailyLog.mockResolvedValue(dailyLog([entry(1, 'Test Toast', 'Breakfast')]))
    render(<Log mealSlots={SLOTS} />)
    const row = (await screen.findByText('Test Toast')).closest('li') as HTMLElement
    swipeLeft(row)
    expect(row.className).toContain('is-open')
    swipeLeft(row)
    expect(apiDeleteFoodLogEntry).not.toHaveBeenCalled()
    expect(screen.getByText('Test Toast')).toBeTruthy()
  })

  it('tapping elsewhere hides the revealed button', async () => {
    apiFetchDailyLog.mockResolvedValue(dailyLog([entry(1, 'Test Toast', 'Breakfast')]))
    render(<Log mealSlots={SLOTS} />)
    const row = (await screen.findByText('Test Toast')).closest('li') as HTMLElement
    swipeLeft(row)
    expect(row.className).toContain('is-open')
    fireEvent.pointerDown(document.body)
    expect(row.className).not.toContain('is-open')
  })

  // The slide and the full-height, edge-flush button are CSS (jsdom has no layout); these check the structure it relies on.
  it('the revealed Delete button sits beside the row content (not over it) with the trash icon and a Delete label', async () => {
    apiFetchDailyLog.mockResolvedValue(dailyLog([entry(1, 'Test Toast', 'Breakfast')]))
    render(<Log mealSlots={SLOTS} />)
    const row = (await screen.findByText('Test Toast')).closest('li') as HTMLElement
    const content = row.querySelector('.daily-log-row-content') as HTMLElement
    const button = row.querySelector('.daily-log-row-delete') as HTMLElement
    expect(content.contains(button)).toBe(false)
    expect(button.parentElement).toBe(row)
    expect(button.querySelector('i.pi.pi-trash')).toBeTruthy()
    expect(button.querySelector('.daily-log-row-delete-label')?.textContent).toBe('Delete')
    expect(row.className).not.toContain('is-open')
    swipeLeft(row)
    expect(row.className).toContain('is-open')
    expect(content.textContent).toContain('kcal')
  })
})

describe('Log view revealed row accessibility', () => {
  beforeEach(() => {
    resetFoodLogStore()
    apiFetchDailyLog.mockReset().mockResolvedValue(dailyLog([entry(1, 'Test Toast', 'Breakfast')]))
  })

  it('declares touch-action pan-y so a horizontal swipe does not scroll the page', async () => {
    render(<Log mealSlots={SLOTS} />)
    const row = (await screen.findByText('Test Toast')).closest('li') as HTMLElement
    expect(row.style.touchAction).toBe('pan-y')
  })

  it('closes a row opened by focus when focus leaves the row, but not when it moves onto its own Delete button', async () => {
    render(<Log mealSlots={SLOTS} />)
    const row = (await screen.findByText('Test Toast')).closest('li') as HTMLElement
    const button = screen.getByRole('button', { name: 'Delete Test Toast' })
    fireEvent.focus(button)
    expect(row.className).toContain('is-open')
    fireEvent.blur(row, { relatedTarget: button })
    expect(row.className).toContain('is-open')
    fireEvent.blur(button, { relatedTarget: document.body })
    expect(row.className).not.toContain('is-open')
  })
})
