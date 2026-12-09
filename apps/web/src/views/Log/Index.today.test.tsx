import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import Log from './Index'
import { resetFoodLogStore } from '@forkful/core/stores/foodLog'

const { apiFetchDailyLog } = vi.hoisted(() => ({ apiFetchDailyLog: vi.fn() }))
vi.mock('@forkful/core/lib/api/foodLog', () => ({ apiFetchDailyLog, apiFetchLoggedDays: vi.fn().mockResolvedValue([]), apiCreateFoodLogEntry: vi.fn(), apiSearchLoggables: vi.fn().mockResolvedValue({ pantry: [], foods: [], products: [] }), apiDeleteFoodLogEntry: vi.fn(), apiRestoreFoodLogEntry: vi.fn() }))
vi.mock('@/hooks/useMediaQuery', () => ({ useIsMobile: () => false }))

const SLOTS = ['Breakfast', 'Brunch']
const emptyLog = (logDate: string) => ({ logDate, entries: [], total: { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 } })

describe('Log "today" and the server/client clock gap (#624, #553)', () => {
  beforeEach(() => {
    resetFoodLogStore()
    apiFetchDailyLog.mockReset()
    apiFetchDailyLog.mockImplementation((day: string) => Promise.resolve(emptyLog(day)))
    vi.useFakeTimers({ toFake: ['Date'] })
  })
  afterEach(() => vi.useRealTimers())

  it('first render is identical when the server is a day ahead of the client', () => {
    // Client: Dec 7, 8 PM local. Server (UTC on Vercel): already Dec 8.
    vi.setSystemTime(new Date(2026, 11, 7, 20, 0))
    const client = renderToString(<Log mealSlots={SLOTS} />)
    vi.setSystemTime(new Date(2026, 11, 8, 1, 0))
    const server = renderToString(<Log mealSlots={SLOTS} />)
    expect(server).toBe(client)
  })

  it('opens on the local today after mount and never requests the next day', async () => {
    vi.setSystemTime(new Date(2026, 11, 7, 23, 30))
    render(<Log mealSlots={SLOTS} />)
    expect(await screen.findByText('Nothing logged yet today.', { exact: false })).toBeTruthy()
    expect(apiFetchDailyLog).toHaveBeenCalledWith('2026-12-07')
    expect(apiFetchDailyLog).not.toHaveBeenCalledWith('2026-12-08')
  })

  it('reserves the date navigator space before today resolves, with no date text', () => {
    const html = renderToString(<Log mealSlots={SLOTS} />)
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const placeholder = doc.querySelector('.date-navigator-placeholder')
    expect(placeholder).not.toBeNull()
    expect(placeholder?.getAttribute('aria-hidden')).toBe('true')
    expect(placeholder?.textContent).toBe('')
  })
})
