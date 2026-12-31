import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useRef } from 'react'
import { Toast } from 'primereact/toast'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { useUsedUpToast } from './useUsedUpToast'
import { apiRestorePantryItem, apiFetchPantryItem } from '@forkful/core/lib/api/pantry'
import { apiDeleteFoodLogEntry } from '@forkful/core/lib/api/foodLog'

vi.mock('@forkful/core/lib/api/pantry', () => ({ apiRestorePantryItem: vi.fn(), apiFetchPantryItem: vi.fn() }))
vi.mock('@forkful/core/lib/api/foodLog', () => ({ apiDeleteFoodLogEntry: vi.fn() }))

type Cleared = { id: number; name: string; logEntryId?: number }[]
let items: Cleared = []

function Host({ onRestored, onEntryUndone }: { onRestored?: (id: number) => void; onEntryUndone?: (entryId: number) => void }) {
  const { usedUpToast, showUsedUp } = useUsedUpToast({ onRestored: (item) => onRestored?.(item.id), onEntryUndone })
  return <div><button type="button" onClick={() => showUsedUp(items)}>trigger</button>{usedUpToast}</div>
}

function show(next: Cleared) {
  items = next
  fireEvent.click(screen.getByRole('button', { name: 'trigger' }))
}

beforeEach(() => vi.clearAllMocks())

describe('useUsedUpToast', () => {
  it('names the item that was used up and offers Undo', async () => {
    render(<Host />)
    show([{ id: 1, name: 'Test Flour' }])
    expect(await screen.findByText('Test Flour used up, removed from pantry.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy()
  })

  it('shows one toast per cleared item', async () => {
    render(<Host />)
    show([{ id: 1, name: 'Test Flour' }, { id: 2, name: 'Test Sugar' }])
    expect(await screen.findByText('Test Flour used up, removed from pantry.')).toBeTruthy()
    expect(screen.getByText('Test Sugar used up, removed from pantry.')).toBeTruthy()
  })

  it('shows nothing for an empty list', () => {
    render(<Host />)
    show([])
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  })

  it('Undo restores the item and hands it back to the screen', async () => {
    (apiRestorePantryItem as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1 })
    const onRestored = vi.fn()
    render(<Host onRestored={onRestored} />)
    show([{ id: 1, name: 'Test Flour' }])
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(apiRestorePantryItem).toHaveBeenCalledWith(1))
    await waitFor(() => expect(onRestored).toHaveBeenCalledWith(1))
    // PrimeReact plays an exit transition before it unmounts the message.
    await waitFor(() => expect(screen.queryByText('Test Flour used up, removed from pantry.')).toBeNull())
  })

  it('a second click on Undo while the restore is in flight sends no second request', async () => {
    let resolve!: (v: unknown) => void
    ;(apiRestorePantryItem as ReturnType<typeof vi.fn>).mockReturnValue(new Promise((r) => { resolve = r }))
    render(<Host />)
    show([{ id: 1, name: 'Test Flour' }])
    const undo = await screen.findByRole('button', { name: 'Undo' })
    fireEvent.click(undo)
    fireEvent.click(undo)
    resolve({ id: 1 })
    await waitFor(() => expect(apiRestorePantryItem).toHaveBeenCalledTimes(1))
  })

  it('a 404 from restore (already restored) shows no error toast', async () => {
    (apiRestorePantryItem as ReturnType<typeof vi.fn>).mockRejectedValue(Object.assign(new Error('Not found'), { status: 404 }))
    render(<Host />)
    show([{ id: 1, name: 'Test Flour' }])
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(apiRestorePantryItem).toHaveBeenCalledTimes(1))
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByText(/Could not restore/)).toBeNull()
  })

  it('a real failure still shows the error toast', async () => {
    (apiRestorePantryItem as ReturnType<typeof vi.fn>).mockRejectedValue(Object.assign(new Error('boom'), { status: 500 }))
    render(<Host />)
    show([{ id: 1, name: 'Test Flour' }])
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    expect(await screen.findByText('Could not restore Test Flour')).toBeTruthy()
  })

  it("uses the screen's own Toast when given one, so messages stack in one container", async () => {
    function Shared() {
      const page = useRef<Toast>(null)
      const { usedUpToast, showUsedUp } = useUsedUpToast({ toast: page })
      return (
        <div>
          <Toast ref={page} position="bottom-right" />
          <button type="button" onClick={() => { page.current?.show({ severity: 'success', summary: 'Saved to pantry' }); showUsedUp([{ id: 1, name: 'Test Flour' }]) }}>both</button>
          {usedUpToast}
        </div>
      )
    }
    render(<Shared />)
    fireEvent.click(screen.getByRole('button', { name: 'both' }))
    expect(await screen.findByText('Test Flour used up, removed from pantry.')).toBeTruthy()
    expect(screen.getByText('Saved to pantry')).toBeTruthy()
    expect(document.querySelectorAll('.p-toast').length).toBe(1)
  })

  describe('an item used up by a log (#844): Undo undoes the whole log', () => {
    it('deletes the log entry, then shows the item again, instead of only restoring the removal', async () => {
      ;(apiDeleteFoodLogEntry as ReturnType<typeof vi.fn>).mockResolvedValue(undefined)
      ;(apiFetchPantryItem as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1 })
      const onRestored = vi.fn()
      const onEntryUndone = vi.fn()
      render(<Host onRestored={onRestored} onEntryUndone={onEntryUndone} />)
      show([{ id: 1, name: 'Test Flour', logEntryId: 42 }])
      fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
      await waitFor(() => expect(onRestored).toHaveBeenCalledWith(1))
      expect(apiDeleteFoodLogEntry).toHaveBeenCalledWith(42)
      expect(apiFetchPantryItem).toHaveBeenCalledWith(1)
      expect(apiRestorePantryItem).not.toHaveBeenCalled()
      expect(onEntryUndone).toHaveBeenCalledWith(42)
    })

    it('an item with no log entry (edited or emptied in the Pantry) still only restores the removal', async () => {
      ;(apiRestorePantryItem as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1 })
      render(<Host />)
      show([{ id: 1, name: 'Test Flour' }])
      fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
      await waitFor(() => expect(apiRestorePantryItem).toHaveBeenCalledWith(1))
      expect(apiDeleteFoodLogEntry).not.toHaveBeenCalled()
    })

    it('falls back to restoring the removal when the delete 404s and the item is still removed', async () => {
      ;(apiDeleteFoodLogEntry as ReturnType<typeof vi.fn>).mockRejectedValue(Object.assign(new Error('Not found'), { status: 404 }))
      ;(apiFetchPantryItem as ReturnType<typeof vi.fn>).mockResolvedValue(null)
      ;(apiRestorePantryItem as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1 })
      const onRestored = vi.fn()
      render(<Host onRestored={onRestored} />)
      show([{ id: 1, name: 'Test Flour', logEntryId: 42 }])
      fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
      await waitFor(() => expect(onRestored).toHaveBeenCalledWith(1))
      expect(apiRestorePantryItem).toHaveBeenCalledWith(1)
    })

    it('drops the entry as soon as the delete succeeds, even if the item re-fetch then fails', async () => {
      ;(apiDeleteFoodLogEntry as ReturnType<typeof vi.fn>).mockResolvedValue(undefined)
      ;(apiFetchPantryItem as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('boom'))
      const onEntryUndone = vi.fn()
      render(<Host onEntryUndone={onEntryUndone} />)
      show([{ id: 1, name: 'Test Flour', logEntryId: 42 }])
      fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
      await waitFor(() => expect(onEntryUndone).toHaveBeenCalledWith(42))
    })

    it('a second click on Undo sends no second delete', async () => {
      let resolve!: (v: unknown) => void
      ;(apiDeleteFoodLogEntry as ReturnType<typeof vi.fn>).mockReturnValue(new Promise((r) => { resolve = r }))
      ;(apiFetchPantryItem as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1 })
      render(<Host />)
      show([{ id: 1, name: 'Test Flour', logEntryId: 42 }])
      const undo = await screen.findByRole('button', { name: 'Undo' })
      fireEvent.click(undo)
      fireEvent.click(undo)
      resolve(undefined)
      await waitFor(() => expect(apiDeleteFoodLogEntry).toHaveBeenCalledTimes(1))
    })

    it('undo, use the same item up again (new log entry), undo again sends a second delete', async () => {
      ;(apiDeleteFoodLogEntry as ReturnType<typeof vi.fn>).mockResolvedValue(undefined)
      ;(apiFetchPantryItem as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1 })
      const onEntryUndone = vi.fn()
      render(<Host onEntryUndone={onEntryUndone} />)
      show([{ id: 1, name: 'Test Flour', logEntryId: 42 }])
      fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
      await waitFor(() => expect(onEntryUndone).toHaveBeenCalledWith(42))
      await waitFor(() => expect(screen.queryByText('Test Flour used up, removed from pantry.')).toBeNull())
      show([{ id: 1, name: 'Test Flour', logEntryId: 43 }])
      fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
      await waitFor(() => expect(apiDeleteFoodLogEntry).toHaveBeenCalledWith(43))
      expect(apiDeleteFoodLogEntry).toHaveBeenCalledTimes(2)
    })

    it('a failed delete shows the error toast and leaves the screen alone', async () => {
      ;(apiDeleteFoodLogEntry as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('boom'))
      const onRestored = vi.fn()
      const onEntryUndone = vi.fn()
      render(<Host onRestored={onRestored} onEntryUndone={onEntryUndone} />)
      show([{ id: 1, name: 'Test Flour', logEntryId: 42 }])
      fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
      expect(await screen.findByText('Could not restore Test Flour')).toBeTruthy()
      expect(onRestored).not.toHaveBeenCalled()
      expect(onEntryUndone).not.toHaveBeenCalled()
    })
  })
})
