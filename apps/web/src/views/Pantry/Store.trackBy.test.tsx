import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PantryStore from './Store'
import { usePantryStore, resetPantryStore } from '@forkful/core/stores/pantry'
import { useFoodStore, resetFoodStore } from '@forkful/core/stores/food'
import type { PantryItem } from '@forkful/core/types/PantryItem'
import type { Food } from '@forkful/core/types/Food'

vi.mock('@forkful/core/lib/api/pantry', () => ({
  apiCreatePantryItem: vi.fn(),
  apiUpdatePantryItemWithCleared: vi.fn(),
}))
vi.mock('@forkful/core/lib/api/foods', () => ({ apiFetchFoods: vi.fn() }))
vi.mock('@/components/FoodSearch/FoodSearch', () => ({
  default: ({ onChange, localFoods }: { onChange: (f: Food) => void; localFoods: Food[] }) => (
    <div>
      {localFoods.map((food) => (
        <button key={food.id} type="button" role="option" aria-label={food.name} onClick={() => onChange(food)}>{food.name}</button>
      ))}
    </div>
  ),
}))
vi.mock('@/components/ProductSearch/ProductSearch', () => ({ default: () => <div /> }))

import { apiCreatePantryItem, apiUpdatePantryItemWithCleared } from '@forkful/core/lib/api/pantry'
import { apiFetchFoods } from '@forkful/core/lib/api/foods'

const chicken: Food = {
  id: 1, name: 'Chicken Breast', calories: 165, protein: 31, carbs: 0, fat: 3.6, fiber: 0,
  servingSize: 100, servingUnit: 'oz', measurements: [{ unit: 'oz' }, { unit: 'g' }],
}

function item(overrides: Partial<PantryItem> = {}): PantryItem {
  return {
    id: 1, sourceType: 'food', food: chicken,
    originalSize: { size: 16, unit: 'oz' }, currentSize: { size: 16, unit: 'oz' },
    expirationDate: null, addedDate: new Date(), status: 'good', frozenDate: null,
    ...overrides,
  }
}

function setup(existingItem?: PantryItem) {
  resetPantryStore()
  resetFoodStore()
  useFoodStore.setState({ foods: [chicken] })
  usePantryStore.setState({ items: existingItem ? [existingItem] : [] })
  vi.mocked(apiFetchFoods).mockResolvedValue([chicken])
  return render(<PantryStore existingItem={existingItem} />)
}

describe('Pantry form Track by switch (#607)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('defaults to Exact on a new item and shows Current Size', () => {
    setup()
    expect(screen.getByRole('button', { name: 'Exact' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('group', { name: 'Current Size' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Partially used' })).not.toBeInTheDocument()
  })

  it('Fill level hides Current Size and shows the 4-jar picker (no Empty when adding)', async () => {
    const user = userEvent.setup()
    setup()
    await user.click(screen.getByRole('button', { name: 'Fill level' }))
    expect(screen.queryByRole('group', { name: 'Current Size' })).not.toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Original Size' })).toBeInTheDocument()
    for (const name of ['Full', 'Partially used', 'Almost empty']) {
      expect(screen.getByRole('radio', { name })).toBeInTheDocument()
    }
    expect(screen.getByRole('radiogroup', { name: 'Level' })).toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: 'Empty' })).not.toBeInTheDocument()
  })

  it('editing a Fill Level item shows the Empty jar', async () => {
    setup(item({ fillLevel: 'partially_used', currentSize: { size: 8, unit: 'oz' } }))
    expect(screen.getAllByRole('radio').map((r) => r.getAttribute('aria-label'))).toEqual(['Empty', 'Almost empty', 'Partially used', 'Full'])
  })

  it('adding a Food by Fill level, 16 oz, Partially used saves current 8 and the level', async () => {
    const user = userEvent.setup()
    vi.mocked(apiCreatePantryItem).mockResolvedValue(item({ fillLevel: 'partially_used', currentSize: { size: 8, unit: 'oz' } }))
    setup()
    await user.click(screen.getByRole('option', { name: /chicken breast/i }))
    const original = screen.getByLabelText(/original size\s*\*/i)
    await user.clear(original)
    await user.type(original, '16')
    await user.click(screen.getByRole('button', { name: 'Fill level' }))
    await user.click(screen.getByRole('radio', { name: 'Partially used' }))
    await user.click(screen.getByRole('button', { name: /add item/i }))
    expect(apiCreatePantryItem).toHaveBeenCalledWith(expect.objectContaining({
      originalSizeAmount: 16, originalSizeUnit: 'oz', currentSizeAmount: 8, currentSizeUnit: 'oz', fillLevel: 'partially_used',
    }))
    await waitFor(() => expect(usePantryStore.getState().items[0].fillLevel).toBe('partially_used'))
  })

  it('an untouched item switched to Fill level starts at Full', async () => {
    const user = userEvent.setup()
    setup()
    await user.click(screen.getByRole('button', { name: 'Fill level' }))
    expect(screen.getByRole('radio', { name: 'Full' })).toHaveAttribute('aria-checked', 'true')
  })

  it('Fill level with no original size shows an inline error and does not save', async () => {
    const user = userEvent.setup()
    setup()
    await user.click(screen.getByRole('option', { name: /chicken breast/i }))
    await user.clear(screen.getByLabelText(/original size\s*\*/i))
    await user.click(screen.getByRole('button', { name: 'Fill level' }))
    expect(screen.getByText('Enter the original size to track by fill level.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /add item/i }))
    expect(apiCreatePantryItem).not.toHaveBeenCalled()
  })

  it('editing from Fill level to Exact prefills the amount with 8.00; saving 6 gives Exact 6', async () => {
    const user = userEvent.setup()
    const existing = item({ fillLevel: 'partially_used', currentSize: { size: 8, unit: 'oz' } })
    vi.mocked(apiUpdatePantryItemWithCleared).mockResolvedValue({ item: item({ currentSize: { size: 6, unit: 'oz' } }), clearedPantryItems: [] })
    setup(existing)
    expect(screen.getByRole('button', { name: 'Fill level' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('radio', { name: 'Partially used' })).toHaveAttribute('aria-checked', 'true')
    await user.click(screen.getByRole('button', { name: 'Exact' }))
    const current = screen.getByLabelText(/current size\s*\*/i)
    expect(current).toHaveValue('8')
    await user.clear(current)
    await user.type(current, '6')
    await user.click(screen.getByRole('button', { name: /update item/i }))
    expect(apiUpdatePantryItemWithCleared).toHaveBeenCalledWith(1, expect.objectContaining({ fillLevel: null, currentSizeAmount: 6, currentSizeUnit: 'oz' }))
  })

  it('editing an Exact item to Fill level suggests the level, keeps the amount and saves the level', async () => {
    const user = userEvent.setup()
    const existing = item({ currentSize: { size: 12, unit: 'oz' } })
    vi.mocked(apiUpdatePantryItemWithCleared).mockResolvedValue({ item: item({ fillLevel: 'partially_used' }), clearedPantryItems: [] })
    setup(existing)
    await user.click(screen.getByRole('button', { name: 'Fill level' }))
    expect(screen.getByRole('radio', { name: 'Partially used' })).toHaveAttribute('aria-checked', 'true')
    await user.click(screen.getByRole('radio', { name: 'Almost empty' }))
    await user.click(screen.getByRole('button', { name: /update item/i }))
    expect(apiUpdatePantryItemWithCleared).toHaveBeenCalledWith(1, expect.objectContaining({ fillLevel: 'almost_empty', currentSizeAmount: 12, currentSizeUnit: 'oz' }))
  })

  it('an Exact item with its Current Size cleared, switched to Fill level, sends no amount (the level sets it)', async () => {
    const user = userEvent.setup()
    vi.mocked(apiUpdatePantryItemWithCleared).mockResolvedValue({ item: item({ fillLevel: 'full' }), clearedPantryItems: [] })
    setup(item())
    await user.clear(screen.getByLabelText(/current size\s*\*/i))
    await user.click(screen.getByRole('button', { name: 'Fill level' }))
    await user.click(screen.getByRole('button', { name: /update item/i }))
    const sent = vi.mocked(apiUpdatePantryItemWithCleared).mock.calls[0][1]
    expect(sent.fillLevel).toBeDefined()
    expect(sent).toMatchObject({ currentSizeUnit: 'oz' })
    expect(sent.currentSizeAmount).toBeUndefined()
  })

  it('an Exact item with Current Size above Original, switched to Fill level, sends no amount', async () => {
    const user = userEvent.setup()
    vi.mocked(apiUpdatePantryItemWithCleared).mockResolvedValue({ item: item({ fillLevel: 'full' }), clearedPantryItems: [] })
    setup(item())
    const current = screen.getByLabelText(/current size\s*\*/i)
    await user.clear(current)
    await user.type(current, '20')
    await user.click(screen.getByRole('button', { name: 'Fill level' }))
    await user.click(screen.getByRole('button', { name: /update item/i }))
    const sent = vi.mocked(apiUpdatePantryItemWithCleared).mock.calls[0][1]
    expect(sent.fillLevel).toBeDefined()
    expect(sent.currentSizeAmount).toBeUndefined()
  })

  it('saving an unchanged Fill level item sends no level, so uses already counted are kept', async () => {
    const user = userEvent.setup()
    const existing = item({ fillLevel: 'partially_used', currentSize: { size: 5, unit: 'oz' } })
    vi.mocked(apiUpdatePantryItemWithCleared).mockResolvedValue({ item: existing, clearedPantryItems: [] })
    setup(existing)
    await user.type(screen.getByLabelText(/expiration date/i), '2099-01-01')
    await user.click(screen.getByRole('button', { name: /update item/i }))
    const sent = vi.mocked(apiUpdatePantryItemWithCleared).mock.calls[0][1]
    expect(sent).not.toHaveProperty('fillLevel')
    expect(sent).not.toHaveProperty('currentSizeAmount')
  })

  it('the Prepared Meal edit form has no switch', () => {
    const meal = item({ sourceType: 'recipe', food: undefined, recipeNameSnapshot: 'Chili', originalSize: { size: 4, unit: 'serving' }, currentSize: { size: 4, unit: 'serving' } })
    setup(meal)
    expect(screen.queryByRole('button', { name: 'Fill level' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Exact' })).not.toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Current Size' })).toBeInTheDocument()
  })
})
