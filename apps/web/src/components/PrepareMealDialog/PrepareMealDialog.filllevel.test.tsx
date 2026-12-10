import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import PrepareMealDialog from './PrepareMealDialog'
import type { Recipe } from '@forkful/core/types/Recipe'
import type { IngredientMatch } from '@forkful/core/types/PantryItem'

const { apiFetchIngredientPantryMatches, apiPrepareMeal } = vi.hoisted(() => ({ apiFetchIngredientPantryMatches: vi.fn(), apiPrepareMeal: vi.fn() }))
vi.mock('@forkful/core/lib/api/pantry', () => ({
  apiFetchIngredientPantryMatches,
  apiPrepareMeal,
  apiFetchPantryItems: vi.fn().mockResolvedValue([]),
}))
vi.mock('@forkful/core/lib/api/products', () => ({ apiLinkProductToFood: vi.fn() }))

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

describe('PrepareMealDialog level only when units do not convert (#611)', () => {
  const jar = { ingredientUnit: 'Tbs', ingredientQuantity: 2 }
  const eachJar = (over: Partial<IngredientMatch['pantryMatches'][number]>) =>
    ({ ...match({ currentSize: { size: 1, unit: 'each' }, canAutoConvert: false, suggestedDeductAmount: null, ...over }), ...jar })

  beforeEach(() => { apiFetchIngredientPantryMatches.mockReset(); apiPrepareMeal.mockReset() })

  it('shows no amount box for a Fill Level item in each when the recipe line is in Tbs', async () => {
    await openDeductions(eachJar({ fillLevel: 'partially_used' }))
    expect(screen.queryByRole('spinbutton')).toBeNull()
    expect(screen.getByText(/set its level next/i)).toBeTruthy()
  })

  it('still shows the manual amount box for an Exact uncalibrated item', async () => {
    await openDeductions(eachJar({ fillLevel: null }))
    expect(screen.getByRole('spinbutton')).toBeTruthy()
  })

  it('sends the item as level-only, with no deduction amount', async () => {
    apiPrepareMeal.mockResolvedValue({ levelChanges: [], clearedPantryItems: [] })
    await openDeductions(eachJar({ fillLevel: 'full' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save to Pantry' }))
    await vi.waitFor(() => expect(apiPrepareMeal).toHaveBeenCalled())
    const req = apiPrepareMeal.mock.calls[0][0]
    expect(req.deductions).toEqual([])
    expect(req.levelOnlyPantryItemIds).toEqual([21])
  })
})
