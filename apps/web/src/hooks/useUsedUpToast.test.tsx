import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useRef } from 'react'
import { Toast } from 'primereact/toast'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { useUsedUpToast } from './useUsedUpToast'
import { apiRestorePantryItem } from '@forkful/core/lib/api/pantry'

vi.mock('@forkful/core/lib/api/pantry', () => ({ apiRestorePantryItem: vi.fn() }))

type Cleared = { id: number; name: string }[]
let items: Cleared = []

function Host({ onRestored }: { onRestored?: (id: number) => void }) {
  const { usedUpToast, showUsedUp } = useUsedUpToast({ onRestored: (item) => onRestored?.(item.id) })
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
})
