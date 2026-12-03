import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import LogFoodDialog from './LogFoodDialog'
import type { Food } from '@/types/Food'

const { apiCreateFoodLogEntry, apiFetchFoods } = vi.hoisted(() => ({ apiCreateFoodLogEntry: vi.fn(), apiFetchFoods: vi.fn() }))
vi.mock('@/lib/api/foodLog', () => ({ apiCreateFoodLogEntry }))
vi.mock('@/lib/api/foods', () => ({ apiFetchFoods }))

const bread: Food = {
  id: 7, name: 'Bread', calories: 100, protein: 3, carbs: 20, fat: 1, fiber: 1,
  servingSize: 1, servingUnit: 'slice', measurements: [{ unit: 'slice' }],
}

describe('LogFoodDialog logging to the viewed day', () => {
  beforeEach(() => {
    apiCreateFoodLogEntry.mockReset()
    apiCreateFoodLogEntry.mockResolvedValue({ id: 1 })
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 3, 12, 0, 0))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  function open(logDate?: string) {
    render(
      <LogFoodDialog visible mealSlot="Lunch" mealSlots={['Lunch']} seedFoods={[bread]} logDate={logDate} onHide={() => {}} onLogged={() => {}} />,
    )
  }

  it('files the entry under the day it was given, not today', async () => {
    open('2026-12-01')
    fireEvent.click(await screen.findByText('Bread'))
    fireEvent.click(screen.getByRole('button', { name: 'Log to Lunch' }))
    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalled())
    expect(apiCreateFoodLogEntry.mock.calls[0][0].logDate).toBe('2026-12-01')
  })

  it('has no date field', async () => {
    open('2026-12-01')
    await screen.findByText('Bread')
    expect(document.querySelector('input[type="date"]')).toBeNull()
  })
})
