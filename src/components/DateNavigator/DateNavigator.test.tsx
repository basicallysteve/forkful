import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import DateNavigator from './DateNavigator'

// Today is Thu, Dec 3 2026 (local); the viewed day is Tue, Dec 1.
const markedDays = vi.fn<(from: string, to: string) => Promise<string[]>>()
const onChange = vi.fn()

function mount(props: Partial<React.ComponentProps<typeof DateNavigator>> = {}) {
  return render(<DateNavigator value="2026-12-01" onChange={onChange} markedDays={markedDays} {...props} />)
}

describe('DateNavigator', () => {
  beforeEach(() => {
    onChange.mockReset()
    markedDays.mockReset()
    markedDays.mockResolvedValue(['2026-12-10'])
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 3, 12, 0, 0))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  async function openCalendar(props: Partial<React.ComponentProps<typeof DateNavigator>> = {}) {
    mount(props)
    expect(document.querySelector('.p-datepicker')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^Tue, Dec 1$/ }))
    await waitFor(() => expect(document.querySelector('.p-datepicker')).not.toBeNull())
  }

  it('the arrows ask for the previous and next day, across a month boundary', () => {
    mount()
    fireEvent.click(screen.getByRole('button', { name: /previous day/i }))
    expect(onChange).toHaveBeenLastCalledWith('2026-11-30')
    fireEvent.click(screen.getByRole('button', { name: /next day/i }))
    expect(onChange).toHaveBeenLastCalledWith('2026-12-02')
  })

  it('labels a day in the current year without the year', () => {
    mount({ value: '2026-12-31' })
    expect(screen.getByRole('button', { name: /^Thu, Dec 31$/ })).toBeTruthy()
  })

  it('adds the year to the label when the day is in another year', () => {
    const { unmount } = mount({ value: '2027-12-31' })
    expect(screen.getByRole('button', { name: /^Fri, Dec 31, 2027$/ })).toBeTruthy()
    unmount()
    mount({ value: '2025-01-01' })
    expect(screen.getByRole('button', { name: /^Wed, Jan 1, 2025$/ })).toBeTruthy()
  })

  it('has no limit on the next arrow without a maxDate, and stops at maxDate with one', () => {
    const { unmount } = mount({ value: '2026-12-05' })
    expect(screen.getByRole('button', { name: /next day/i })).not.toBeDisabled()
    unmount()
    mount({ value: '2026-12-03', maxDate: '2026-12-03' })
    expect(screen.getByRole('button', { name: /next day/i })).toBeDisabled()
  })

  it('opens an inline calendar from the date label and loads that month\'s marked days', async () => {
    await openCalendar()
    await waitFor(() => expect(markedDays).toHaveBeenCalledWith('2026-12-01', '2026-12-31'))
  })

  it('does not load marked days until the calendar opens', () => {
    mount()
    expect(markedDays).not.toHaveBeenCalled()
  })

  it('works without a markedDays loader (no dots)', async () => {
    await openCalendar({ markedDays: undefined })
    expect(document.querySelectorAll('.date-navigator-dot').length).toBe(0)
  })

  it('marks days the loader returns with a dot, and no others', async () => {
    await openCalendar()
    await waitFor(() => expect(document.querySelectorAll('.date-navigator-dot').length).toBe(1))
    const dotted = document.querySelector('.date-navigator-dot')!.closest('td')!
    expect(dotted.textContent).toContain('10')
  })

  it('valueMarked overrides the loader for the viewed day only', async () => {
    markedDays.mockResolvedValue(['2026-12-01', '2026-12-10'])
    await openCalendar({ valueMarked: false })
    await waitFor(() => expect(document.querySelectorAll('.date-navigator-dot').length).toBe(1))
    expect(document.querySelector('.date-navigator-dot')!.closest('td')!.textContent).toContain('10')
  })

  it('still opens the calendar when the loader fails', async () => {
    markedDays.mockRejectedValue(new Error('offline'))
    await openCalendar()
    await waitFor(() => expect(markedDays).toHaveBeenCalled())
    expect(document.querySelectorAll('.date-navigator-dot').length).toBe(0)
  })

  it('picking a day reports it', async () => {
    await openCalendar()
    const cell = Array.from(document.querySelectorAll('.p-datepicker-calendar td:not(.p-datepicker-other-month) span'))
      .find((s) => s.textContent?.startsWith('15'))!
    fireEvent.click(cell)
    expect(onChange).toHaveBeenLastCalledWith('2026-12-15')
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
    await waitFor(() => expect(markedDays).toHaveBeenCalledWith('2027-01-01', '2027-01-31'))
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
    await waitFor(() => expect(markedDays).toHaveBeenLastCalledWith('2027-01-01', '2027-01-31'))
    expect(header()).toBe('January 2027')
    expect(firstOfMonthColumn()).toBe(5) // Fri, Jan 1 2027
    prev()
    await waitFor(() => expect(markedDays).toHaveBeenLastCalledWith('2026-12-01', '2026-12-31'))
    expect(header()).toBe('December 2026')
    expect(firstOfMonthColumn()).toBe(2) // Tue, Dec 1 2026
  })

  it('keeps them in step paging back through a whole year and across its boundary', async () => {
    await openCalendar()
    for (let i = 0; i < 12; i++) prev()
    await waitFor(() => expect(markedDays).toHaveBeenLastCalledWith('2025-12-01', '2025-12-31'))
    expect(header()).toBe('December 2025')
    expect(firstOfMonthColumn()).toBe(1) // Mon, Dec 1 2025
    next()
    await waitFor(() => expect(markedDays).toHaveBeenLastCalledWith('2026-01-01', '2026-01-31'))
    expect(header()).toBe('January 2026')
    expect(firstOfMonthColumn()).toBe(4) // Thu, Jan 1 2026
  })

  it('shows the calendar as a panel the date label controls', async () => {
    await openCalendar()
    const label = screen.getByRole('button', { name: /^Tue, Dec 1$/ })
    expect(label.getAttribute('aria-expanded')).toBe('true')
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
