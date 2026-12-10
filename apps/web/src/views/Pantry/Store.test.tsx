import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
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

vi.mock('@forkful/core/lib/api/foods', () => ({
  apiFetchFoods: vi.fn(),
}))

vi.mock('@/components/FoodSearch/FoodSearch', () => ({
  default: ({ onChange, value, placeholder, inputAriaLabel, localFoods }: {
    onChange: (f: Food) => void
    value: string
    placeholder?: string
    inputAriaLabel?: string
    localFoods: Food[]
  }) => (
    <div>
      <input aria-label={inputAriaLabel} placeholder={placeholder} value={value} readOnly />
      {localFoods.map(food => (
        <button key={food.id} type="button" role="option" aria-label={food.name} onClick={() => onChange(food)}>
          {food.name}
        </button>
      ))}
    </div>
  ),
}))

vi.mock('@/components/ProductSearch/ProductSearch', () => ({
  default: ({ onChange, onInputChange }: { value: string; onChange: (p: unknown) => void; onInputChange?: (v: string) => void; placeholder?: string; inputAriaLabel?: string }) => (
    <div data-testid="product-search">
      <input aria-label="Mock product text" onChange={(e) => onInputChange?.(e.target.value)} />
      <button type="button" onClick={() => onChange({ id: 99, name: 'Mock Product', calories: 200, protein: 10, carbs: 20, fat: 5, fiber: 0, servingSize: 100, servingUnit: 'g', measurements: [] })}>
        Select Mock Product
      </button>
    </div>
  ),
}))

import { apiCreatePantryItem, apiUpdatePantryItemWithCleared } from '@forkful/core/lib/api/pantry'
import { apiFetchFoods } from '@forkful/core/lib/api/foods'

const mockFoods: Food[] = [
  {
    id: 1,
    name: 'Chicken Breast',
    calories: 165,
    protein: 31,
    carbs: 0,
    fat: 3.6,
    fiber: 0,
    servingSize: 100,
    servingUnit: 'g',
    measurements: [{ unit: 'g' }, { unit: 'oz' }, { unit: 'slice' }],
  },
  {
    id: 2,
    name: 'Brown Rice',
    calories: 216,
    protein: 5,
    carbs: 45,
    fat: 1.8,
    fiber: 3.5,
    servingSize: 1,
    servingUnit: 'cup',
    measurements: [{ unit: 'cup' }, { unit: 'g' }],
  },
]

function renderWithProviders(
  ui: React.ReactElement,
  { items = [], foods = mockFoods }: { items?: PantryItem[]; foods?: Food[] } = {}
) {
  resetPantryStore()
  resetFoodStore()
  useFoodStore.setState({ foods })
  usePantryStore.setState({ items })
  vi.mocked(apiFetchFoods).mockResolvedValue(foods)
  return render(ui)
}

function createPantryItem(overrides: Partial<PantryItem> & { id: number; food: Food }): PantryItem {
  return {
    sourceType: 'food',
    originalSize: { size: 1, unit: 'oz' },
    currentSize: { size: 1, unit: 'oz' },
    expirationDate: new Date(),
    addedDate: new Date(),
    status: 'good',
    frozenDate: null,
    ...overrides,
  }
}

function makeMockItem(overrides: Partial<PantryItem> = {}): PantryItem {
  return createPantryItem({ id: 1, food: mockFoods[0], ...overrides })
}

describe('Pantry Store Page', () => {
  beforeEach(() => {
    resetPantryStore()
    resetFoodStore()
    vi.clearAllMocks()
  })

  describe('Add Mode', () => {
    it('renders page title for adding new item', () => {
      renderWithProviders(<PantryStore />)
      expect(screen.getByText('Add Pantry Item')).toBeInTheDocument()
    })

    it('renders all form fields', () => {
      const { container } = renderWithProviders(<PantryStore />)
      expect(screen.getByLabelText(/food item/i)).toBeInTheDocument()
      expect(screen.getByLabelText(/original size\s*\*/i)).toBeInTheDocument()
      expect(container.querySelector('#original-unit')).toBeInTheDocument()
      expect(screen.getByLabelText(/current size\s*\*/i)).toBeInTheDocument()
      expect(container.querySelector('#current-unit')).toBeInTheDocument()
      expect(screen.getByLabelText(/expiration date/i)).toBeInTheDocument()
    })

    it('add button is disabled when no food is selected', () => {
      renderWithProviders(<PantryStore />)
      expect(screen.getByRole('button', { name: /add item/i })).toBeDisabled()
    })

    it('calls apiCreatePantryItem and adds item to store on save', async () => {
      const user = userEvent.setup()
      const createdItem = makeMockItem({ originalSize: { size: 16, unit: 'oz' }, currentSize: { size: 8, unit: 'oz' } })
      vi.mocked(apiCreatePantryItem).mockResolvedValue(createdItem)

      renderWithProviders(<PantryStore />)

      await user.click(screen.getByRole('option', { name: /chicken breast/i }))

      const originalSizeInput = screen.getByLabelText(/original size\s*\*/i)
      await user.clear(originalSizeInput)
      await user.type(originalSizeInput, '16')

      const currentSizeInput = screen.getByLabelText(/current size\s*\*/i)
      await user.clear(currentSizeInput)
      await user.type(currentSizeInput, '8')

      await user.click(screen.getByRole('button', { name: /add item/i }))

      expect(apiCreatePantryItem).toHaveBeenCalledWith(expect.objectContaining({
        foodId: 1,
        originalSizeAmount: 16,
        currentSizeAmount: 8,
      }))
      await waitFor(() => expect(usePantryStore.getState().items).toHaveLength(1))
      expect(usePantryStore.getState().items[0].food?.name).toBe('Chicken Breast')
    })
  })

  describe('size box accessibility', () => {
    it('gives each size box a distinct group name', () => {
      renderWithProviders(<PantryStore />)
      expect(screen.getByRole('group', { name: 'Original Size' })).toBeInTheDocument()
      expect(screen.getByRole('group', { name: 'Current Size' })).toBeInTheDocument()
    })

    it('keeps the visible headings available to assistive tech', () => {
      renderWithProviders(<PantryStore />)
      expect(screen.getByText('Original Size').closest('[aria-hidden="true"]')).toBeNull()
      expect(screen.getByText('Current Size').closest('[aria-hidden="true"]')).toBeNull()
    })

    it('focuses the matching input when a heading is clicked', async () => {
      const user = userEvent.setup()
      renderWithProviders(<PantryStore />)
      await user.click(screen.getByText('Original Size'))
      expect(screen.getByLabelText(/original size\s*\*/i)).toHaveFocus()
      await user.click(screen.getByText('Current Size'))
      expect(screen.getByLabelText(/current size\s*\*/i)).toHaveFocus()
    })
  })

  describe('fraction amounts', () => {
    it('parses fractions in both size boxes and saves decimals', async () => {
      const user = userEvent.setup()
      vi.mocked(apiCreatePantryItem).mockResolvedValue(makeMockItem())
      renderWithProviders(<PantryStore />)
      await user.click(screen.getByRole('option', { name: /chicken breast/i }))

      const original = screen.getByLabelText(/original size\s*\*/i)
      await user.clear(original)
      await user.type(original, '2 1/2')
      const current = screen.getByLabelText(/current size\s*\*/i)
      await user.clear(current)
      await user.type(current, '1 1/2')

      await user.click(screen.getByRole('button', { name: /add item/i }))
      expect(apiCreatePantryItem).toHaveBeenCalledWith(expect.objectContaining({
        originalSizeAmount: 2.5,
        currentSizeAmount: 1.5,
      }))
    })

    it('keeps Current Size following Original Size until it is edited', async () => {
      const user = userEvent.setup()
      renderWithProviders(<PantryStore />)
      const original = screen.getByLabelText(/original size\s*\*/i)
      await user.clear(original)
      await user.type(original, '1/2')
      expect(screen.getByLabelText(/current size\s*\*/i)).toHaveValue('0.5')
    })

    it('still accepts sizes above 9999 (bulk bags in g, bottles in ml) (#247)', async () => {
      const user = userEvent.setup()
      renderWithProviders(<PantryStore />)
      const original = screen.getByLabelText(/original size\s*\*/i)
      await user.clear(original)
      await user.type(original, '20000')
      await user.tab()
      expect(original).toHaveValue('20000')
      expect(screen.getByLabelText(/current size\s*\*/i)).toHaveValue('20000')
    })

    it('disables save while an amount is not a valid number', async () => {
      const user = userEvent.setup()
      renderWithProviders(<PantryStore />)
      await user.click(screen.getByRole('option', { name: /chicken breast/i }))
      const current = screen.getByLabelText(/current size\s*\*/i)
      await user.clear(current)
      await user.type(current, 'abc')
      expect(screen.getByRole('button', { name: /add item/i })).toBeDisabled()
    })
  })

  describe('Edit Mode', () => {
    it('renders page title for editing item', () => {
      const existingItem = createPantryItem({
        id: 1,
        food: mockFoods[0],
        originalSize: { size: 3, unit: 'oz' },
        currentSize: { size: 2, unit: 'oz' },
        status: 'good',
      })
      renderWithProviders(<PantryStore existingItem={existingItem} />)
      expect(screen.getByText('Edit Pantry Item')).toBeInTheDocument()
    })

    it('pre-fills form with existing item data', () => {
      const existingItem = createPantryItem({
        id: 1,
        food: mockFoods[0],
        originalSize: { size: 3, unit: 'oz' },
        currentSize: { size: 2, unit: 'oz' },
        status: 'good',
      })
      renderWithProviders(<PantryStore existingItem={existingItem} />)

      expect(screen.getByPlaceholderText('Select a food item')).toHaveValue('Chicken Breast')
      expect((screen.getByLabelText(/original size\s*\*/i) as HTMLInputElement).value).toBe('3')
      expect((screen.getByLabelText(/current size\s*\*/i) as HTMLInputElement).value).toBe('2')
    })

    it('calls apiUpdatePantryItem and updates the store on save', async () => {
      const user = userEvent.setup()
      const existingItem = createPantryItem({
        id: 1,
        food: mockFoods[0],
        originalSize: { size: 3, unit: 'oz' },
        currentSize: { size: 2, unit: 'oz' },
        status: 'good',
      })
      const updatedItem = { ...existingItem, currentSize: { size: 1.5, unit: 'oz' } }
      vi.mocked(apiUpdatePantryItemWithCleared).mockResolvedValue({ item: updatedItem, clearedPantryItems: [] })

      renderWithProviders(<PantryStore existingItem={existingItem} />, { items: [existingItem] })

      const currentSizeInput = screen.getByLabelText(/current size\s*\*/i)
      await user.clear(currentSizeInput)
      await user.type(currentSizeInput, '1.5')

      await user.click(screen.getByRole('button', { name: /update item/i }))

      expect(apiUpdatePantryItemWithCleared).toHaveBeenCalledWith(1, expect.objectContaining({ currentSizeAmount: 1.5 }))
      await waitFor(() => expect(usePantryStore.getState().items[0].currentSize.size).toBe(1.5))
    })

    it('shows an item at size 0 as 0, not its original size', () => {
      const existingItem = createPantryItem({
        id: 1, food: mockFoods[0],
        originalSize: { size: 3, unit: 'oz' }, currentSize: { size: 0, unit: 'oz' }, status: 'good',
      })
      renderWithProviders(<PantryStore existingItem={existingItem} />, { items: [existingItem] })
      expect((screen.getByLabelText(/current size\s*\*/i) as HTMLInputElement).value).toBe('0')
    })

    it('saving another field of an item at 0 does not write its size, so it stays listed', async () => {
      const user = userEvent.setup()
      const existingItem = createPantryItem({
        id: 1, food: mockFoods[0],
        originalSize: { size: 3, unit: 'oz' }, currentSize: { size: 0, unit: 'oz' }, status: 'good',
      })
      vi.mocked(apiUpdatePantryItemWithCleared).mockResolvedValue({ item: existingItem, clearedPantryItems: [] })
      renderWithProviders(<PantryStore existingItem={existingItem} />, { items: [existingItem] })
      fireEvent.change(screen.getByLabelText(/expiration date/i), { target: { value: '2030-01-01' } })
      await user.click(screen.getByRole('button', { name: /update item/i }))
      await waitFor(() => expect(apiUpdatePantryItemWithCleared).toHaveBeenCalled())
      const sent = vi.mocked(apiUpdatePantryItemWithCleared).mock.calls[0][1]
      expect(sent).not.toHaveProperty('currentSizeAmount')
      expect(sent).toHaveProperty('expirationDate', '2030-01-01')
      expect(usePantryStore.getState().items).toHaveLength(1)
    })

    it('removes the item from the store and queues the used-up notice when the size is set to 0 (#555)', async () => {
      const user = userEvent.setup()
      const existingItem = createPantryItem({
        id: 1,
        food: mockFoods[0],
        originalSize: { size: 3, unit: 'oz' },
        currentSize: { size: 2, unit: 'oz' },
        status: 'good',
      })
      vi.mocked(apiUpdatePantryItemWithCleared).mockResolvedValue({
        item: { ...existingItem, currentSize: { size: 0, unit: 'oz' } },
        clearedPantryItems: [{ id: 1, name: 'Chicken Breast' }],
      })

      renderWithProviders(<PantryStore existingItem={existingItem} />, { items: [existingItem] })

      const currentSizeInput = screen.getByLabelText(/current size\s*\*/i)
      await user.clear(currentSizeInput)
      await user.type(currentSizeInput, '0')
      await user.click(screen.getByRole('button', { name: /update item/i }))

      await waitFor(() => expect(usePantryStore.getState().items).toHaveLength(0))
      expect(usePantryStore.getState().usedUpNotice).toEqual([{ id: 1, name: 'Chicken Breast' }])
    })
  })

  describe('Status Preview', () => {
    it('shows status preview when expiration date is selected', async () => {
      const user = userEvent.setup()
      renderWithProviders(<PantryStore />)

      const futureDate = new Date()
      futureDate.setDate(futureDate.getDate() + 30)
      const dateString = futureDate.toISOString().split('T')[0]

      await user.type(screen.getByLabelText(/expiration date/i), dateString)

      expect(screen.getByText(/status:/i)).toBeInTheDocument()
      expect(screen.getByText(/good/i)).toBeInTheDocument()
    })

    it('shows expiring-soon status for near expiration dates', async () => {
      const user = userEvent.setup()
      renderWithProviders(<PantryStore />)

      const soonDate = new Date()
      soonDate.setDate(soonDate.getDate() + 3)
      const dateString = soonDate.toISOString().split('T')[0]

      await user.type(screen.getByLabelText(/expiration date/i), dateString)

      expect(screen.getByText(/expiring-soon/i)).toBeInTheDocument()
    })
  })

  describe('Size Validation', () => {
    it('requires food item to be selected', () => {
      renderWithProviders(<PantryStore />)
      expect(screen.getByRole('button', { name: /add item/i })).toBeDisabled()
    })

    it('disables save button when current size exceeds original size for convertible units', async () => {
      const user = userEvent.setup()
      renderWithProviders(<PantryStore />)

      await user.click(screen.getByRole('option', { name: /chicken breast/i }))

      const originalSizeInput = screen.getByLabelText(/original size\s*\*/i)
      await user.clear(originalSizeInput)
      await user.type(originalSizeInput, '10')
      await user.tab()

      const currentSizeInput = screen.getByLabelText(/current size\s*\*/i)
      await user.clear(currentSizeInput)
      await user.type(currentSizeInput, '15')
      await user.tab()

      expect(screen.getByRole('button', { name: /add item/i })).toBeDisabled()
    })

    it('allows save when current size equals original size', async () => {
      const user = userEvent.setup()
      renderWithProviders(<PantryStore />)

      await user.click(screen.getByRole('option', { name: /chicken breast/i }))

      const originalSizeInput = screen.getByLabelText(/original size\s*\*/i)
      await user.clear(originalSizeInput)
      await user.type(originalSizeInput, '10')
      await user.tab()

      const currentSizeInput = screen.getByLabelText(/current size\s*\*/i)
      await user.clear(currentSizeInput)
      await user.type(currentSizeInput, '10')
      await user.tab()

      expect(screen.getByRole('button', { name: /add item/i })).not.toBeDisabled()
    })

    it('allows save when current size exceeds original size for non-convertible units', async () => {
      const user = userEvent.setup()
      renderWithProviders(<PantryStore />)

      await user.click(screen.getByRole('option', { name: /chicken breast/i }))

      const originalSizeInput = screen.getByLabelText(/original size\s*\*/i)
      await user.clear(originalSizeInput)
      await user.type(originalSizeInput, '10')
      await user.tab()

      // Change original unit to 'slice' (custom unit)
      const originalUnitDropdown = screen.getByRole('button', { name: /original size unit/i })
      await user.click(originalUnitDropdown)
      fireEvent.click(await screen.findByRole('option', { name: 'slice', hidden: true }))

      const currentSizeInput = screen.getByLabelText(/current size\s*\*/i)
      await user.clear(currentSizeInput)
      await user.type(currentSizeInput, '15')
      await user.tab()

      // Should be enabled because slice and oz are not convertible
      expect(screen.getByRole('button', { name: /add item/i })).not.toBeDisabled()
    })
  })

  describe('Source Mode Toggle', () => {
    it('shows "Generic food" and "Specific product" toggle buttons when adding', () => {
      renderWithProviders(<PantryStore />)
      expect(screen.getByRole('button', { name: /generic food/i })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /specific product/i })).toBeInTheDocument()
    })

    it('does not show source mode toggle when editing', () => {
      const existingItem = createPantryItem({ id: 1, food: mockFoods[0] })
      renderWithProviders(<PantryStore existingItem={existingItem} />)
      expect(screen.queryByRole('button', { name: /generic food/i })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /specific product/i })).not.toBeInTheDocument()
    })

    it('shows ProductSearch when "Specific product" tab is selected', async () => {
      const user = userEvent.setup()
      renderWithProviders(<PantryStore />)
      await user.click(screen.getByRole('button', { name: /specific product/i }))
      expect(screen.getByTestId('product-search')).toBeInTheDocument()
    })
  })

  describe('Stale product selection (#461)', () => {
    async function selectProduct() {
      const user = userEvent.setup()
      renderWithProviders(<PantryStore />)
      await user.click(screen.getByRole('button', { name: /specific product/i }))
      await user.click(screen.getByRole('button', { name: 'Select Mock Product' }))
      return user
    }

    it('enables Add Item once a product is selected', async () => {
      await selectProduct()
      expect(screen.getByRole('button', { name: 'Add Item' })).toBeEnabled()
    })

    it('disables Add Item when the search text is edited after selecting', async () => {
      const user = await selectProduct()
      await user.type(screen.getByLabelText('Mock product text'), 'x')
      expect(screen.getByRole('button', { name: 'Add Item' })).toBeDisabled()
    })

    it('disables Add Item when the search text is cleared after selecting', async () => {
      const user = await selectProduct()
      const input = screen.getByLabelText('Mock product text')
      await user.type(input, 'x')
      await user.clear(input)
      expect(screen.getByRole('button', { name: 'Add Item' })).toBeDisabled()
    })

    it('re-enables Add Item when the same product is selected again', async () => {
      const user = await selectProduct()
      await user.type(screen.getByLabelText('Mock product text'), 'x')
      await user.click(screen.getByRole('button', { name: 'Select Mock Product' }))
      expect(screen.getByRole('button', { name: 'Add Item' })).toBeEnabled()
    })
  })
})
