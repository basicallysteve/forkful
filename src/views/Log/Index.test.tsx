import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import Log from './Index'
import { UnauthorizedError } from '@/lib/api/errors'
import { resetFoodLogStore } from '@/stores/foodLog'
import type { FoodLogEntry } from '@/types/FoodLogEntry'

const { apiFetchDailyLog, apiDeleteFoodLogEntry, apiRestoreFoodLogEntry } = vi.hoisted(() => ({
  apiFetchDailyLog: vi.fn(),
  apiDeleteFoodLogEntry: vi.fn(),
  apiRestoreFoodLogEntry: vi.fn(),
}))
vi.mock('@/lib/api/foodLog', () => ({ apiFetchDailyLog, apiCreateFoodLogEntry: vi.fn(), apiDeleteFoodLogEntry, apiRestoreFoodLogEntry }))
vi.mock('@/lib/api/foods', () => ({ apiFetchFoods: vi.fn().mockResolvedValue([]) }))
vi.mock('@/hooks/useMediaQuery', () => ({ useIsMobile: () => false }))

const SLOTS = ['Breakfast', 'Brunch']

function entry(id: number, name: string, mealSlot: string | null): FoodLogEntry {
  return {
    id, sourceType: 'food', foodId: id, food: { id, name } as FoodLogEntry['food'],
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

  it('files each entry under its slot, with Other and Unsorted groups when needed', async () => {
    apiFetchDailyLog.mockResolvedValue(dailyLog([
      entry(1, 'Test Pancakes', 'Brunch'),
      entry(2, 'Test Toast', 'Breakfast'),
      entry(3, 'Test Soup', 'Lunch'),
      entry(4, 'Test Apple', null),
    ]))
    render(<Log mealSlots={SLOTS} />)
    await screen.findByText('Test Pancakes')
    expect(sectionTitles()).toEqual(['Breakfast', 'Brunch', 'Other', 'Unsorted'])
    const section = (title: string) =>
      screen.getByText(title, { selector: '.daily-log-meal-title' }).closest('section') as HTMLElement
    expect(within(section('Breakfast')).getByText('Test Toast')).toBeTruthy()
    expect(within(section('Brunch')).getByText('Test Pancakes')).toBeTruthy()
    expect(within(section('Other')).getByText('Test Soup')).toBeTruthy()
    expect(within(section('Unsorted')).getByText('Test Apple')).toBeTruthy()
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
