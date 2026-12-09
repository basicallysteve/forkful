import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import LevelCheckDialog from './LevelCheckDialog'
import type { FillLevelChange, PantryItem } from '@/types/PantryItem'

const { apiUpdatePantryItem } = vi.hoisted(() => ({ apiUpdatePantryItem: vi.fn() }))
vi.mock('@/lib/api/pantry', () => ({ apiUpdatePantryItem }))

const oil: FillLevelChange = { pantryItemId: 1, name: 'Olive Oil', from: 'partially_used', to: 'partially_used', needsCheck: true }
const cheese: FillLevelChange = { pantryItemId: 2, name: 'Parmesan', from: 'partially_used', to: 'almost_empty', needsCheck: true }
const basil: FillLevelChange = { pantryItemId: 3, name: 'Basil', from: 'full', to: 'partially_used', needsCheck: false }

function setup(changes: FillLevelChange[]) {
  const onClose = vi.fn()
  const onSaved = vi.fn()
  render(<LevelCheckDialog changes={changes} onClose={onClose} onSaved={onSaved} />)
  return { onClose, onSaved }
}

beforeEach(() => {
  apiUpdatePantryItem.mockReset().mockResolvedValue({} as PantryItem)
})

describe('LevelCheckDialog (#610)', () => {
  it('renders nothing when there are no level changes', () => {
    setup([])
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows a picker preset to the suggestion for needsCheck rows, and a plain line for Full rows', () => {
    setup([oil, cheese, basil])
    expect(screen.getByRole('dialog', { name: "Check what's left" })).toBeTruthy()
    expect((screen.getByLabelText('Level of Olive Oil') as HTMLSelectElement).value).toBe('partially_used')
    expect((screen.getByLabelText('Level of Parmesan') as HTMLSelectElement).value).toBe('almost_empty')
    expect(screen.queryByLabelText('Level of Basil')).toBeNull()
    expect(screen.getByText('Full → Partially used')).toBeTruthy()
  })

  it('Skip keeps the suggestions: it closes without saving anything', async () => {
    const { onClose } = setup([oil, cheese])
    await userEvent.click(screen.getByRole('button', { name: 'Skip' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(apiUpdatePantryItem).not.toHaveBeenCalled()
  })

  it('Esc acts like Skip', async () => {
    const { onClose } = setup([oil])
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(apiUpdatePantryItem).not.toHaveBeenCalled()
  })

  it('saves only the rows whose level was changed', async () => {
    const { onClose, onSaved } = setup([oil, cheese, basil])
    await userEvent.selectOptions(screen.getByLabelText('Level of Olive Oil'), 'almost_empty')
    await userEvent.click(screen.getByRole('button', { name: 'Save levels' }))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(apiUpdatePantryItem).toHaveBeenCalledTimes(1)
    expect(apiUpdatePantryItem).toHaveBeenCalledWith(1, { fillLevel: 'almost_empty' })
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('closes without a request when Save levels is pressed with nothing changed', async () => {
    const { onClose } = setup([oil])
    await userEvent.click(screen.getByRole('button', { name: 'Save levels' }))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(apiUpdatePantryItem).not.toHaveBeenCalled()
  })

  it('shows an error and keeps the dialog open when a save fails', async () => {
    apiUpdatePantryItem.mockRejectedValue(new Error('offline'))
    const { onClose, onSaved } = setup([oil])
    await userEvent.selectOptions(screen.getByLabelText('Level of Olive Oil'), 'almost_empty')
    await userEvent.click(screen.getByRole('button', { name: 'Save levels' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Could not save')
    expect(onClose).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: "Check what's left" })).toBeTruthy()
  })

  it('does not re-send rows that already saved when a retry follows a partial failure', async () => {
    let failParmesan = true
    apiUpdatePantryItem.mockImplementation(async (id: number) => {
      if (id === 2 && failParmesan) throw new Error('offline')
      return {} as PantryItem
    })
    const { onClose } = setup([oil, cheese])
    await userEvent.selectOptions(screen.getByLabelText('Level of Olive Oil'), 'almost_empty')
    await userEvent.selectOptions(screen.getByLabelText('Level of Parmesan'), 'partially_used')
    await userEvent.click(screen.getByRole('button', { name: 'Save levels' }))
    await screen.findByRole('alert')
    failParmesan = false
    await userEvent.click(screen.getByRole('button', { name: 'Save levels' }))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    const sentIds = apiUpdatePantryItem.mock.calls.map((c) => c[0])
    expect(sentIds.filter((id) => id === 1)).toHaveLength(1)
    expect(sentIds.filter((id) => id === 2)).toHaveLength(2)
  })
})
