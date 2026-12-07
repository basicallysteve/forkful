import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { useUsedUpToast } from './useUsedUpToast'
import { apiRestorePantryItem } from '@/lib/api/pantry'

vi.mock('@/lib/api/pantry', () => ({ apiRestorePantryItem: vi.fn() }))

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
})
