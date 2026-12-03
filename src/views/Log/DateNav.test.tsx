import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import Log from './Index'
import { resetFoodLogStore } from '@/stores/foodLog'
import type { FoodLogEntry } from '@/types/FoodLogEntry'

const { apiFetchDailyLog, apiFetchLoggedDays, apiDeleteFoodLogEntry, apiRestoreFoodLogEntry, push, nav } = vi.hoisted(() => ({
  apiFetchDailyLog: vi.fn(),
  apiFetchLoggedDays: vi.fn(),
  apiDeleteFoodLogEntry: vi.fn(),
  apiRestoreFoodLogEntry: vi.fn(),
  push: vi.fn(),
  nav: { query: '' },
}))
vi.mock('@/lib/api/foodLog', () => ({
  apiFetchDailyLog, apiFetchLoggedDays, apiCreateFoodLogEntry: vi.fn(), apiDeleteFoodLogEntry, apiRestoreFoodLogEntry,
}))
vi.mock('@/lib/api/foods', () => ({ apiFetchFoods: vi.fn().mockResolvedValue([]) }))
vi.mock('@/hooks/useMediaQuery', () => ({ useIsMobile: () => false }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  usePathname: () => '/log',
  useSearchParams: () => new URLSearchParams(nav.query),
}))
// The dialog is covered by its own tests; here only the day it is told to log to matters.
vi.mock('./LogFoodDialog', () => ({
  default: ({ visible, logDate }: { visible: boolean; logDate?: string }) =>
    visible ? <div data-testid="dialog" data-log-date={logDate ?? ''} /> : null,
}))

// Today is Thu, Dec 3 2026 (local).
const TODAY = '2026-12-03'

function entry(id: number, logDate: string, calories = 100): FoodLogEntry {
  return {
    id, sourceType: 'food', foodId: id, food: { id, name: `Food ${id}` } as FoodLogEntry['food'],
    productId: null, product: null, nutritionStatus: 'complete',
    amount: 1, unit: 'g', calories, protein: 5, carbs: 10, fat: 3, fiber: 1,
    logDate, dateAdded: new Date(2026, 11, 1, 8, id), mealSlot: 'Breakfast',
  }
}

function dayOf(logDate: string, entries: FoodLogEntry[]) {
  return { logDate, entries, total: { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 } }
}

function mount() {
  return render(<Log mealSlots={['Breakfast']} />)
}

describe('Daily Log date navigation', () => {
  beforeEach(() => {
    resetFoodLogStore()
    push.mockReset()
    nav.query = ''
    apiFetchDailyLog.mockReset()
    apiFetchDailyLog.mockImplementation(async (d: string) => dayOf(d, []))
    apiFetchLoggedDays.mockReset()
    apiFetchLoggedDays.mockResolvedValue([])
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 3, 12, 0, 0))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('loads today when the URL has no date', async () => {
    mount()
    await waitFor(() => expect(apiFetchDailyLog).toHaveBeenCalledWith(TODAY))
    expect(screen.queryByRole('button', { name: /back to today/i })).toBeNull()
  })

  it('loads the day named in ?date= and labels it explicitly', async () => {
    nav.query = 'date=2026-12-01'
    mount()
    await waitFor(() => expect(apiFetchDailyLog).toHaveBeenCalledWith('2026-12-01'))
    expect(apiFetchDailyLog).not.toHaveBeenCalledWith(TODAY)
    expect(screen.getByRole('button', { name: /^Tue, Dec 1$/ })).toBeTruthy()
  })

  it.each(['2026-13-40', 'garbage', '2026-02-30', ''])('falls back to today for the invalid date %j', async (bad) => {
    nav.query = `date=${bad}`
    mount()
    await waitFor(() => expect(apiFetchDailyLog).toHaveBeenCalledWith(TODAY))
  })

  it('the arrows move one day back and forward in the URL, with no limit past today', async () => {
    mount()
    await waitFor(() => expect(apiFetchDailyLog).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: /previous day/i }))
    expect(push).toHaveBeenLastCalledWith('/log?date=2026-12-02')
    fireEvent.click(screen.getByRole('button', { name: /next day/i }))
    expect(push).toHaveBeenLastCalledWith('/log?date=2026-12-04')
  })

  it('steps across a month boundary', async () => {
    nav.query = 'date=2026-12-01'
    mount()
    await waitFor(() => expect(apiFetchDailyLog).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: /previous day/i }))
    expect(push).toHaveBeenLastCalledWith('/log?date=2026-11-30')
  })

  it('shows "Back to today" only off today, and it returns to /log', async () => {
    nav.query = 'date=2026-12-05'
    mount()
    await waitFor(() => expect(apiFetchDailyLog).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: /back to today/i }))
    expect(push).toHaveBeenLastCalledWith('/log')
  })

  it('does not label a future day as planned', async () => {
    nav.query = 'date=2026-12-05'
    apiFetchDailyLog.mockImplementation(async (d: string) => dayOf(d, [entry(1, d)]))
    mount()
    await screen.findByText('Food 1')
    expect(screen.queryByText(/planned/i)).toBeNull()
  })

  it('the log buttons name the viewed day and hand it to the dialog', async () => {
    nav.query = 'date=2026-12-01'
    mount()
    await waitFor(() => expect(apiFetchDailyLog).toHaveBeenCalled())
    fireEvent.click(await screen.findByRole('button', { name: '+ Log food to Tue, Dec 1' }))
    expect(screen.getByTestId('dialog').getAttribute('data-log-date')).toBe('2026-12-01')
  })

  it('recomputes the total for the viewed day', async () => {
    nav.query = 'date=2026-12-01'
    apiFetchDailyLog.mockImplementation(async (d: string) => dayOf(d, [entry(1, d, 300), entry(2, d, 450)]))
    mount()
    await screen.findByText('Food 1')
    expect(within(screen.getByLabelText(/total/i)).getByText('750')).toBeTruthy()
  })

  it('deleting on a past day works and Undo puts the entry back on that day', async () => {
    nav.query = 'date=2026-12-01'
    const e = entry(1, '2026-12-01')
    apiFetchDailyLog.mockImplementation(async (d: string) => dayOf(d, [e]))
    apiDeleteFoodLogEntry.mockResolvedValue(undefined)
    apiRestoreFoodLogEntry.mockResolvedValue(e)
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Food 1' }))
    await waitFor(() => expect(screen.queryByText('Food 1')).toBeNull())
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    expect(await screen.findByText('Food 1')).toBeTruthy()
  })

  it('Undo does not re-insert an entry that belongs to a different day than the one shown', async () => {
    nav.query = 'date=2026-12-01'
    const e = entry(1, '2026-12-01')
    apiFetchDailyLog.mockImplementation(async (d: string) => dayOf(d, [e]))
    apiDeleteFoodLogEntry.mockResolvedValue(undefined)
    apiRestoreFoodLogEntry.mockResolvedValue({ ...e, logDate: '2026-11-30' })
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Food 1' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(apiRestoreFoodLogEntry).toHaveBeenCalled())
    expect(screen.queryByText('Food 1')).toBeNull()
  })
})

describe('Daily Log calendar', () => {
  beforeEach(() => {
    resetFoodLogStore()
    push.mockReset()
    nav.query = 'date=2026-12-01'
    apiFetchDailyLog.mockReset()
    apiFetchDailyLog.mockImplementation(async (d: string) => dayOf(d, []))
    apiFetchLoggedDays.mockReset()
    apiFetchLoggedDays.mockResolvedValue(['2026-12-10'])
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 3, 12, 0, 0))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  async function openCalendar() {
    mount()
    await waitFor(() => expect(apiFetchDailyLog).toHaveBeenCalled())
    expect(document.querySelector('.p-datepicker')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^Tue, Dec 1$/ }))
    await waitFor(() => expect(document.querySelector('.p-datepicker')).not.toBeNull())
  }

  it('opens an inline calendar from the date label and loads that month\'s logged days', async () => {
    await openCalendar()
    await waitFor(() => expect(apiFetchLoggedDays).toHaveBeenCalledWith('2026-12-01', '2026-12-31'))
  })

  it('marks days that have entries with a dot, and no others', async () => {
    await openCalendar()
    await waitFor(() => expect(document.querySelectorAll('.daily-log-cal-dot').length).toBe(1))
    const dotted = document.querySelector('.daily-log-cal-dot')!.closest('td')!
    expect(dotted.textContent).toContain('10')
  })

  it('picking a day goes to that day in the URL', async () => {
    await openCalendar()
    const cell = Array.from(document.querySelectorAll('.p-datepicker-calendar td:not(.p-datepicker-other-month) span'))
      .find((s) => s.textContent?.startsWith('15'))!
    fireEvent.click(cell)
    expect(push).toHaveBeenLastCalledWith('/log?date=2026-12-15')
  })

  it('picking a day returns focus to the date label', async () => {
    await openCalendar()
    const cell = Array.from(document.querySelectorAll('.p-datepicker-calendar td:not(.p-datepicker-other-month) span'))
      .find((s) => s.textContent?.startsWith('15'))!
    fireEvent.click(cell)
    expect(document.querySelector('.p-datepicker')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Tue, Dec 1$/ }))
  })

  it('fetches the new month when the calendar month changes', async () => {
    await openCalendar()
    fireEvent.click(document.querySelector('.p-datepicker-next')!)
    await waitFor(() => expect(apiFetchLoggedDays).toHaveBeenCalledWith('2027-01-01', '2027-01-31'))
  })

  // Weekday column (Sunday first) of the 1st of the shown month, to prove the grid matches the header.
  function firstOfMonthColumn() {
    const cell = document.querySelector('.p-datepicker-calendar td:not(.p-datepicker-other-month)')!
    return Array.from(cell.parentElement!.children).indexOf(cell)
  }
  const header = () => `${document.querySelector('.p-datepicker-month')!.textContent} ${document.querySelector('.p-datepicker-year')!.textContent}`
  const next = () => fireEvent.click(document.querySelector('.p-datepicker-next')!)
  const prev = () => fireEvent.click(document.querySelector('.p-datepicker-prev')!)

  it('keeps the header year, the grid and the fetch in step going forward over a year boundary', async () => {
    await openCalendar()
    next()
    await waitFor(() => expect(apiFetchLoggedDays).toHaveBeenLastCalledWith('2027-01-01', '2027-01-31'))
    expect(header()).toBe('January 2027')
    expect(firstOfMonthColumn()).toBe(5) // Fri, Jan 1 2027
    prev()
    await waitFor(() => expect(apiFetchLoggedDays).toHaveBeenLastCalledWith('2026-12-01', '2026-12-31'))
    expect(header()).toBe('December 2026')
    expect(firstOfMonthColumn()).toBe(2) // Tue, Dec 1 2026
  })

  it('keeps them in step paging back through a whole year and across its boundary', async () => {
    await openCalendar()
    for (let i = 0; i < 12; i++) prev()
    await waitFor(() => expect(apiFetchLoggedDays).toHaveBeenLastCalledWith('2025-12-01', '2025-12-31'))
    expect(header()).toBe('December 2025')
    expect(firstOfMonthColumn()).toBe(1) // Mon, Dec 1 2025
    next()
    await waitFor(() => expect(apiFetchLoggedDays).toHaveBeenLastCalledWith('2026-01-01', '2026-01-31'))
    expect(header()).toBe('January 2026')
    expect(firstOfMonthColumn()).toBe(4) // Thu, Jan 1 2026
  })

  it('shows the calendar as a panel the date label controls', async () => {
    await openCalendar()
    const label = screen.getByRole('button', { name: /^Tue, Dec 1$/ })
    const panel = document.getElementById(label.getAttribute('aria-controls')!)
    expect(panel).not.toBeNull()
    expect(panel!.querySelector('.p-datepicker')).not.toBeNull()
  })

  it('Escape closes the calendar and returns focus to the date label', async () => {
    await openCalendar()
    fireEvent.keyDown(document.querySelector('.p-datepicker')!, { key: 'Escape' })
    expect(document.querySelector('.p-datepicker')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Tue, Dec 1$/ }))
  })

  it('a click outside closes the calendar, a click inside does not', async () => {
    await openCalendar()
    fireEvent.pointerDown(document.querySelector('.p-datepicker-title')!)
    expect(document.querySelector('.p-datepicker')).not.toBeNull()
    fireEvent.pointerDown(document.body)
    expect(document.querySelector('.p-datepicker')).toBeNull()
  })
})
