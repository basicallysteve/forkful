import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ProductSearch from './ProductSearch'

vi.mock('@forkful/core/lib/api/products', () => ({
  apiFetchProducts: vi.fn(),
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
vi.mock('@/components/BarcodeScanner/BarcodeScanner', () => ({ default: () => <div /> }))

import { apiFetchProducts } from '@forkful/core/lib/api/products'

const milk = {
  id: 1, name: 'Whole Milk', slug: 'whole-milk', calories: 1, protein: 1, carbs: 1, fat: 1, fiber: 1,
  servingSize: 1, servingUnit: 'g', measurements: [{ unit: 'g' }],
}

beforeEach(() => vi.mocked(apiFetchProducts).mockReset())

describe('ProductSearch variants label (#574)', () => {
  it('shows "N variants" for a local product with more than one variant', async () => {
    vi.mocked(apiFetchProducts).mockResolvedValue([{ ...milk, variantCount: 5 }])
    render(<ProductSearch value="" onChange={vi.fn()} />)
    await userEvent.setup().type(screen.getByRole('combobox'), 'whole')
    await screen.findByText('Whole Milk')
    expect(screen.getByText('5 variants')).toBeInTheDocument()
  })

  it('caps the label at "10+ variants" above 10', async () => {
    vi.mocked(apiFetchProducts).mockResolvedValue([{ ...milk, variantCount: 11 }])
    render(<ProductSearch value="" onChange={vi.fn()} />)
    await userEvent.setup().type(screen.getByRole('combobox'), 'whole')
    await screen.findByText('Whole Milk')
    expect(screen.getByText('10+ variants')).toBeInTheDocument()
  })

  it('shows no label for a single variant', async () => {
    vi.mocked(apiFetchProducts).mockResolvedValue([{ ...milk, variantCount: 1 }])
    render(<ProductSearch value="" onChange={vi.fn()} />)
    await userEvent.setup().type(screen.getByRole('combobox'), 'whole')
    await screen.findByText('Whole Milk')
    expect(screen.queryByText(/variants/)).not.toBeInTheDocument()
  })
})
