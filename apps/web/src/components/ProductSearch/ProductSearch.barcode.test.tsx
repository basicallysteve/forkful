import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ProductSearch from './ProductSearch'
import type { Product } from '@forkful/core/types/Product'
import type { Food } from '@forkful/core/types/Food'

vi.mock('@forkful/core/lib/api/products', () => ({
  apiFetchProducts: vi.fn().mockResolvedValue([]),
  apiFetchProductByBarcode: vi.fn(),
  apiCreateProduct: vi.fn(),
  apiLinkProductToFood: vi.fn(),
}))

vi.mock('@forkful/core/lib/api/openFoodFacts', () => ({
  apiSearchOpenFoodFacts: vi.fn().mockResolvedValue([]),
  mapOFFProductToProduct: vi.fn(),
}))

vi.mock('@forkful/core/lib/api/usda', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@forkful/core/lib/api/usda')>()),
  mapUSDABrandedToProduct: vi.fn(),
  importUSDABrandedProduct: vi.fn(),
}))

vi.mock('@forkful/core/lib/api/foods', () => ({
  apiFetchFoods: vi.fn().mockResolvedValue([]),
}))

vi.mock('@forkful/core/stores/food', () => ({
  useFoodStore: vi.fn((selector: (s: { foods: Food[]; setFoods: () => void }) => unknown) =>
    selector({ foods: [], setFoods: vi.fn() })
  ),
}))

import { apiFetchProductByBarcode } from '@forkful/core/lib/api/products'

const mockProductWithFood: Product = {
  id: 1,
  name: 'Quaker Oats',
  slug: 'quaker-oats',
  barcode: '012345678905',
  parentFoodId: 10,
  calories: 150,
  protein: 5,
  carbs: 27,
  fat: 3,
  fiber: 2,
  servingSize: 40,
  servingUnit: 'g',
  measurements: [{ unit: 'g' }],
}

const mockProductWithoutFood: Product = {
  ...mockProductWithFood,
  id: 2,
  name: 'Generic Brand Oats',
  slug: 'generic-brand-oats',
  parentFoodId: undefined,
}

function renderProductSearch(onChange = vi.fn()) {
  render(<ProductSearch value="" onChange={onChange} placeholder="Search or scan" />)
}

async function switchToBarcodeTab() {
  const user = userEvent.setup()
  const barcodeTab = screen.getByTitle('Scan barcode')
  await user.click(barcodeTab)
  return user
}

describe('ProductSearch — barcode flow branching', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('when barcode lookup returns a product with parentFoodId', () => {
    it('calls onChange immediately without opening any modal', async () => {
      vi.mocked(apiFetchProductByBarcode).mockResolvedValue(mockProductWithFood)
      const onChange = vi.fn()
      renderProductSearch(onChange)
      const user = await switchToBarcodeTab()

      const input = screen.getByLabelText('Barcode number')
      await user.type(input, '012345678905')
      await user.click(screen.getByRole('button', { name: /look up/i }))

      await waitFor(() => expect(onChange).toHaveBeenCalledWith(mockProductWithFood))
      expect(screen.queryByText('Add new product')).not.toBeInTheDocument()
      expect(screen.queryByText('Confirm food type')).not.toBeInTheDocument()
    })
  })

  describe('when barcode lookup returns a product without parentFoodId', () => {
    it('opens LinkFoodModal instead of calling onChange', async () => {
      vi.mocked(apiFetchProductByBarcode).mockResolvedValue(mockProductWithoutFood)
      const onChange = vi.fn()
      renderProductSearch(onChange)
      const user = await switchToBarcodeTab()

      const input = screen.getByLabelText('Barcode number')
      await user.type(input, '012345678905')
      await user.click(screen.getByRole('button', { name: /look up/i }))

      await waitFor(() => expect(screen.getByText('Confirm food type')).toBeInTheDocument())
      expect(onChange).not.toHaveBeenCalled()
    })

    it('shows the product name in the LinkFoodModal', async () => {
      vi.mocked(apiFetchProductByBarcode).mockResolvedValue(mockProductWithoutFood)
      renderProductSearch()
      const user = await switchToBarcodeTab()

      const input = screen.getByLabelText('Barcode number')
      await user.type(input, '012345678905')
      await user.click(screen.getByRole('button', { name: /look up/i }))

      await waitFor(() => expect(screen.getByText('Generic Brand Oats')).toBeInTheDocument())
    })
  })

  describe('when barcode lookup returns null', () => {
    it('opens BarcodeCreationModal instead of calling onChange', async () => {
      vi.mocked(apiFetchProductByBarcode).mockResolvedValue(null)
      const onChange = vi.fn()
      renderProductSearch(onChange)
      const user = await switchToBarcodeTab()

      const input = screen.getByLabelText('Barcode number')
      await user.type(input, '000000000000')
      await user.click(screen.getByRole('button', { name: /look up/i }))

      await waitFor(() => expect(screen.getByText('Add new product')).toBeInTheDocument())
      expect(onChange).not.toHaveBeenCalled()
    })

    it('shows the scanned barcode in the BarcodeCreationModal', async () => {
      vi.mocked(apiFetchProductByBarcode).mockResolvedValue(null)
      renderProductSearch()
      const user = await switchToBarcodeTab()

      const input = screen.getByLabelText('Barcode number')
      await user.type(input, '000000000000')
      await user.click(screen.getByRole('button', { name: /look up/i }))

      await waitFor(() => expect(screen.getByText('000000000000')).toBeInTheDocument())
    })
  })

  describe('when barcode lookup fails (non-404 error)', () => {
    it('opens BarcodeCreationModal with the scanned barcode instead of a dead-end error', async () => {
      vi.mocked(apiFetchProductByBarcode).mockRejectedValue(new Error('Barcode lookup failed'))
      const onChange = vi.fn()
      renderProductSearch(onChange)
      const user = await switchToBarcodeTab()

      const input = screen.getByLabelText('Barcode number')
      await user.type(input, '000000000000')
      await user.click(screen.getByRole('button', { name: /look up/i }))

      await waitFor(() => expect(screen.getByText('Add new product')).toBeInTheDocument())
      expect(screen.getByText('000000000000')).toBeInTheDocument()
      expect(screen.queryByText(/barcode lookup failed/i)).not.toBeInTheDocument()
      expect(onChange).not.toHaveBeenCalled()
    })
  })
})
