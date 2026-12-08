import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import PrepareMealDialog from './PrepareMealDialog'
import type { Recipe } from '@/types/Recipe'
import type { IngredientMatch } from '@/types/PantryItem'

const { apiFetchIngredientPantryMatches } = vi.hoisted(() => ({ apiFetchIngredientPantryMatches: vi.fn() }))
vi.mock('@/lib/api/pantry', () => ({
  apiFetchIngredientPantryMatches,
  apiPrepareMeal: vi.fn(),
  apiFetchPantryItems: vi.fn().mockResolvedValue([]),
}))
vi.mock('@/lib/api/products', () => ({ apiLinkProductToFood: vi.fn() }))

const recipe = {
  id: 1, shortId: 'oil11111', name: 'Test Dressing', meal: 'Lunch', description: 'd', serves: 2,
  ingredients: [], steps: [], isPublic: false, nutritionComplete: true,
} as unknown as Recipe

function match(over: Partial<IngredientMatch['pantryMatches'][number]>): IngredientMatch {
  return {
    ingredientFoodId: 5, ingredientFoodName: 'Olive Oil', ingredientQuantity: 2, ingredientUnit: 'oz',
    pantryMatches: [{
      pantryItemId: 21, itemName: 'Olive Oil', currentSize: { size: 8, unit: 'oz' }, expirationDate: null,
      isExpiringSoon: false, canAutoConvert: true, suggestedDeductAmount: 2, ...over,
    }],
  }
}

async function openDeductions(m: IngredientMatch) {
  apiFetchIngredientPantryMatches.mockResolvedValue([m])
  render(<PrepareMealDialog recipe={recipe} visible onHide={() => {}} onCreated={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  return screen.findByText('Olive Oil', { selector: '.deduction-option-name' })
}

describe('PrepareMealDialog stock line (#609)', () => {
  beforeEach(() => apiFetchIngredientPantryMatches.mockReset())

  it('shows the level, not an amount, for a Fill Level option', async () => {
    const name = await openDeductions(match({ fillLevel: 'partially_used' }))
    const option = name.closest('label') as HTMLElement
    expect(within(option).getByText('Partially used')).toBeTruthy()
    expect(option.textContent).not.toContain('8.00 oz available')
  })

  it('still shows the amount for an Exact option', async () => {
    const name = await openDeductions(match({ fillLevel: null }))
    expect((name.closest('label') as HTMLElement).textContent).toContain('8.00 oz available')
  })
})
