import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import Log from './Index'
import { resetFoodLogStore } from '@forkful/core/stores/foodLog'

const { apiFetchDailyLog } = vi.hoisted(() => ({ apiFetchDailyLog: vi.fn() }))
vi.mock('@forkful/core/lib/api/foodLog', () => ({ apiFetchDailyLog, apiFetchLoggedDays: vi.fn().mockResolvedValue([]), apiCreateFoodLogEntry: vi.fn(), apiSearchLoggables: vi.fn().mockResolvedValue({ pantry: [], foods: [], products: [] }), apiDeleteFoodLogEntry: vi.fn(), apiRestoreFoodLogEntry: vi.fn() }))
vi.mock('@/hooks/useMediaQuery', () => ({ useIsMobile: () => false }))

const emptyLog = (logDate: string) => ({ logDate, entries: [], total: { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 } })
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html')

describe('Log loading skeletons (#846)', () => {
  beforeEach(() => {
    resetFoodLogStore()
    apiFetchDailyLog.mockReset()
    apiFetchDailyLog.mockImplementation((day: string) => Promise.resolve(emptyLog(day)))
  })

  it('shows a totals skeleton, hidden from assistive tech, while loading', () => {
    const doc = parse(renderToString(<Log mealSlots={['Breakfast']} />))
    const pending = doc.querySelector('.daily-log-total-pending')
    expect(pending?.getAttribute('aria-hidden')).toBe('true')
    expect(pending?.querySelectorAll('.p-skeleton').length).toBeGreaterThan(0)
  })

  it('keeps nothing focusable inside the loading totals', () => {
    const doc = parse(renderToString(<Log mealSlots={['Breakfast']} />))
    const pending = doc.querySelector('.daily-log-total-pending')
    // Inert content can't be focused or clicked, so keyboard users never land on a control that does nothing.
    expect(pending?.hasAttribute('inert')).toBe(true)
  })

  it('replaces the loading sentence with a meals skeleton and a screen-reader status', () => {
    const doc = parse(renderToString(<Log mealSlots={['Breakfast']} />))
    const loading = doc.querySelector('.daily-log-empty--loading')
    expect(loading?.getAttribute('role')).toBe('status')
    expect(loading?.textContent).toContain('Loading')
    expect(loading?.querySelector('.p-skeleton')).not.toBeNull()
    expect(doc.querySelector('.daily-log-empty:not(.daily-log-empty--loading)')).toBeNull()
  })

  it('drops both skeletons once the day has loaded', async () => {
    const { container } = render(<Log mealSlots={['Breakfast']} />)
    expect(await screen.findByText('Nothing logged yet today.', { exact: false })).toBeTruthy()
    expect(container.querySelector('.p-skeleton')).toBeNull()
    expect(container.querySelector('.daily-log-total-pending')).toBeNull()
  })

  it('shows the error and the meal slots, no skeleton, when the load fails', async () => {
    apiFetchDailyLog.mockRejectedValue(new Error('boom'))
    const { container } = render(<Log mealSlots={['Breakfast']} />)
    expect(await screen.findByText('Could not load', { exact: false })).toBeTruthy()
    expect(container.querySelector('.p-skeleton')).toBeNull()
    expect(screen.getByText('Breakfast')).toBeTruthy()
  })
})
