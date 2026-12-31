import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderToString } from 'react-dom/server'
import Log from './Index'
import { resetFoodLogStore } from '@forkful/core/stores/foodLog'

vi.mock('@forkful/core/lib/api/foodLog', () => ({ apiFetchDailyLog: vi.fn(), apiFetchLoggedDays: vi.fn().mockResolvedValue([]), apiCreateFoodLogEntry: vi.fn(), apiSearchLoggables: vi.fn().mockResolvedValue({ pantry: [], foods: [], products: [] }), apiDeleteFoodLogEntry: vi.fn(), apiRestoreFoodLogEntry: vi.fn() }))
vi.mock('@/hooks/useMediaQuery', () => ({ useIsMobile: () => false }))

describe('Log totals space while the day loads (#846)', () => {
  beforeEach(() => resetFoodLogStore())

  it('lays out the five total cards hidden from view and assistive tech before the log loads', () => {
    const doc = new DOMParser().parseFromString(renderToString(<Log mealSlots={['Breakfast']} />), 'text/html')
    const pending = doc.querySelector('.daily-log-total-pending')
    expect(pending?.getAttribute('aria-hidden')).toBe('true')
    expect(pending?.querySelectorAll('.macro-stat')).toHaveLength(5)
  })
})
