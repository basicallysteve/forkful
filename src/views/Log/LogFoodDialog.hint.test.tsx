import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import LogFoodDialog from './LogFoodDialog'

const { apiSearchLoggables } = vi.hoisted(() => ({ apiSearchLoggables: vi.fn() }))
vi.mock('@/lib/api/foodLog', () => ({ apiCreateFoodLogEntry: vi.fn(), apiSearchLoggables }))

function open() {
  return <LogFoodDialog visible mealSlot={null} mealSlots={[]} onHide={() => {}} onLogged={() => {}} />
}

function type(value: string) {
  fireEvent.change(screen.getByRole('textbox'), { target: { value } })
}

beforeEach(() => {
  apiSearchLoggables.mockReset()
  apiSearchLoggables.mockResolvedValue({ foods: [], products: [] })
})

describe('LogFoodDialog short-query hint (#554)', () => {
  it('shows "Type to search" for 1 and 2 characters, linked to the input, and not otherwise', async () => {
    render(open())
    const input = screen.getByRole('textbox')
    expect(screen.queryByText('Type to search')).toBeNull()
    expect(input.getAttribute('aria-describedby')).toBeNull()

    type('m')
    const hint = screen.getByText('Type to search')
    expect(hint.textContent).toBe('Type to search')
    expect(hint.getAttribute('role')).not.toBe('alert')
    expect(hint.id).not.toBe('')
    expect(input.getAttribute('aria-describedby')).toBe(hint.id)

    type('mi')
    expect(screen.getByText('Type to search')).toBeTruthy()

    type(' m ')
    expect(screen.getByText('Type to search')).toBeTruthy()

    type('mil')
    expect(screen.queryByText('Type to search')).toBeNull()
    expect(input.getAttribute('aria-describedby')).toBeNull()

    type('')
    expect(screen.queryByText('Type to search')).toBeNull()
    await waitFor(() => expect(apiSearchLoggables).toHaveBeenCalled())
  })

  it('still lists the pantry matches the server returns for a short query', async () => {
    apiSearchLoggables.mockResolvedValue({
      foods: [{ id: 1, name: 'Milk', calories: 1, protein: 1, carbs: 1, fat: 1, fiber: 0, servingSize: 1, servingUnit: 'cup', measurements: [{ unit: 'cup' }], inPantry: true }],
      products: [],
    })
    render(open())
    type('mi')
    expect(await screen.findByText('Milk')).toBeTruthy()
    expect(screen.getByText('Type to search')).toBeTruthy()
  })
})
