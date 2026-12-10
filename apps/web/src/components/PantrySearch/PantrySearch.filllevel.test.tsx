import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PantrySearch from './PantrySearch'
import type { PantryItem } from '@forkful/core/types/PantryItem'

vi.mock('@forkful/core/lib/api/pantry', () => ({ apiFetchPantryItems: vi.fn() }))
import { apiFetchPantryItems } from '@forkful/core/lib/api/pantry'

function item(over: Partial<PantryItem>): PantryItem {
  return {
    id: 1, sourceType: 'food', food: { id: 1, name: 'Olive Oil' }, currentSize: { size: 8, unit: 'oz' },
    expirationDate: null, ...over,
  } as unknown as PantryItem
}

async function search(items: PantryItem[]) {
  vi.mocked(apiFetchPantryItems).mockResolvedValue(items)
  const user = userEvent.setup()
  render(<PantrySearch onSelect={vi.fn()} />)
  await user.type(screen.getByRole('combobox'), 'oil')
  await waitFor(() => expect(screen.getByText('Olive Oil')).toBeTruthy())
}

describe('PantrySearch row meta (#609)', () => {
  beforeEach(() => vi.mocked(apiFetchPantryItems).mockReset())

  it('shows the level, not the estimated size, for a Fill Level item', async () => {
    await search([item({ fillLevel: 'partially_used' })])
    expect(screen.getByText('Partially used')).toBeTruthy()
    expect(screen.queryByText(/8 oz/)).toBeNull()
  })

  it('shows the size for an Exact item', async () => {
    await search([item({ fillLevel: null })])
    expect(screen.getByText('8 oz')).toBeTruthy()
  })
})
