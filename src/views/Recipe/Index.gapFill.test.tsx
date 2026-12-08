import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Recipe from './Index'
import type { Recipe as RecipeType } from '@/types/Recipe'

const { apiFill } = vi.hoisted(() => ({ apiFill: vi.fn() }))
vi.mock('@/lib/api/shoppingList', () => ({ apiFillPantryGapFromRecipe: apiFill }))

const recipe = {
  id: 1, shortId: 'gap11111', name: 'Test Pilaf', meal: 'Dinner', description: 'd', serves: 2,
  ingredients: [], steps: [], date_added: new Date('2025-11-21'), isPublic: false, nutritionComplete: true,
} as unknown as RecipeType

const needsCheck = {
  needsCheck: true as const,
  missingCount: 4,
  check: [
    { foodId: 1, name: 'Rice', amount: 0.5, unit: 'lb', fillLevel: 'almost_empty' },
    { foodId: 2, name: 'Olive Oil', amount: 2, unit: 'Tbs', fillLevel: 'partially_used' },
  ],
}

const addButton = () => screen.getByRole('button', { name: 'Add missing ingredients to your shopping list' })

async function openPrompt() {
  const user = userEvent.setup()
  render(<Recipe recipe={recipe} isLoggedIn />)
  await user.click(addButton())
  await screen.findByText('Check these pantry items:')
  return user
}

describe('Recipe page Gap-Fill Check (#613)', () => {
  beforeEach(() => apiFill.mockReset())

  it('adds directly, without a prompt, when nothing needs a check', async () => {
    apiFill.mockResolvedValueOnce({ items: [{ id: 1 }, { id: 2 }], skippedFullyStocked: 0 })
    const user = userEvent.setup()
    render(<Recipe recipe={recipe} isLoggedIn />)
    await user.click(addButton())
    await screen.findByText(/Added 2 missing ingredients/)
    expect(screen.queryByText('Check these pantry items:')).toBeNull()
    expect(apiFill).toHaveBeenCalledWith('gap11111')
  })

  it('Add selected sends include with the ticked ids and the toast counts the added lines', async () => {
    apiFill.mockResolvedValueOnce(needsCheck)
    const user = await openPrompt()
    apiFill.mockResolvedValueOnce({ items: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }], skippedFullyStocked: 0 })
    await user.click(screen.getByLabelText(/Rice/)) // untick Rice
    await user.click(screen.getByRole('button', { name: 'Add selected' }))
    await waitFor(() => expect(apiFill).toHaveBeenLastCalledWith('gap11111', [{ foodId: 2, unit: 'Tbs' }]))
    await screen.findByText(/Added 5 missing ingredients/)
    expect(screen.queryByText('Check these pantry items:')).toBeNull()
  })

  it('Skip sends an empty include', async () => {
    apiFill.mockResolvedValueOnce(needsCheck)
    const user = await openPrompt()
    apiFill.mockResolvedValueOnce({ items: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }], skippedFullyStocked: 0 })
    await user.click(screen.getByRole('button', { name: 'Skip' }))
    await waitFor(() => expect(apiFill).toHaveBeenLastCalledWith('gap11111', []))
    await screen.findByText(/Added 4 missing ingredients/)
  })

  it('Esc adds nothing and makes no second call', async () => {
    apiFill.mockResolvedValueOnce(needsCheck)
    const user = await openPrompt()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByText('Check these pantry items:')).toBeNull())
    expect(apiFill).toHaveBeenCalledTimes(1)
  })

  it('a failed second call shows the error toast and adds nothing', async () => {
    apiFill.mockResolvedValueOnce(needsCheck)
    const user = await openPrompt()
    apiFill.mockRejectedValueOnce(new Error('boom'))
    await user.click(screen.getByRole('button', { name: 'Add selected' }))
    await screen.findByText('Could not update shopping list')
    expect(screen.queryByText(/Added \d+ missing/)).toBeNull()
  })
})
