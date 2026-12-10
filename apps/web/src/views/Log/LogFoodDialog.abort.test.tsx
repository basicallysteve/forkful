import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import LogFoodDialog from './LogFoodDialog'

const { apiSearchLoggables } = vi.hoisted(() => ({ apiSearchLoggables: vi.fn() }))
vi.mock('@forkful/core/lib/api/foodLog', () => ({ apiCreateFoodLogEntry: vi.fn(), apiSearchLoggables }))

// Each call hangs until its signal aborts, then rejects like fetch does.
function hangingSearch(_q: string, signal?: AbortSignal) {
  return new Promise((_resolve, reject) => {
    signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
  })
}

function open(visible = true) {
  return <LogFoodDialog visible={visible} mealSlot={null} mealSlots={[]} onHide={() => {}} onLogged={() => {}} />
}

beforeEach(() => {
  apiSearchLoggables.mockReset()
  apiSearchLoggables.mockImplementation(hangingSearch)
})

describe('LogFoodDialog search cancellation (#554)', () => {
  it('aborts the previous search when the query changes, without showing the failure message', async () => {
    render(open())
    await waitFor(() => expect(apiSearchLoggables).toHaveBeenCalledTimes(1)) // empty query
    const firstSignal = apiSearchLoggables.mock.calls[0][1] as AbortSignal
    expect(firstSignal).toBeInstanceOf(AbortSignal)

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'fre' } })
    await waitFor(() => expect(apiSearchLoggables).toHaveBeenCalledTimes(2))
    expect(firstSignal.aborted).toBe(true)
    expect((apiSearchLoggables.mock.calls[1][1] as AbortSignal).aborted).toBe(false)
    expect(screen.queryByText('Could not search foods.')).toBeNull()
  })

  it('aborts an in-flight search when the dialog closes', async () => {
    const { rerender } = render(open())
    await waitFor(() => expect(apiSearchLoggables).toHaveBeenCalledTimes(1))
    const signal = apiSearchLoggables.mock.calls[0][1] as AbortSignal
    rerender(open(false))
    expect(signal.aborted).toBe(true)
  })

  it('aborts an in-flight search on unmount', async () => {
    const { unmount } = render(open())
    await waitFor(() => expect(apiSearchLoggables).toHaveBeenCalledTimes(1))
    const signal = apiSearchLoggables.mock.calls[0][1] as AbortSignal
    unmount()
    expect(signal.aborted).toBe(true)
  })

  it('still shows the failure message for a real (non-abort) error', async () => {
    apiSearchLoggables.mockRejectedValue(new Error('boom'))
    render(open())
    expect(await screen.findByText('Could not search foods.')).toBeTruthy()
  })
})
