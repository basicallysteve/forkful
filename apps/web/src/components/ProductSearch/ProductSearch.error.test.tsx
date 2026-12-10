import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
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
vi.mock('@/components/BarcodeScanner/BarcodeScanner', () => ({
  default: () => <div data-testid="scanner" />,
}))

import { apiFetchProducts } from '@forkful/core/lib/api/products'

const ERROR = "Couldn't search products."

const oats = {
  id: 1, name: 'Abc Oats', slug: 'abc-oats', calories: 1, protein: 1, carbs: 1, fat: 1,
  fiber: 1, servingSize: 1, servingUnit: 'g', measurements: [{ unit: 'g' }],
}

describe('ProductSearch failed search (#579)', () => {
  beforeEach(() => {
    vi.mocked(apiFetchProducts).mockReset()
    vi.mocked(apiFetchProducts).mockRejectedValue(new Error('boom'))
  })

  it('shows the error with Try again and no add-new, scan or not-found prompts', async () => {
    const user = userEvent.setup()
    render(<ProductSearch value="" onChange={vi.fn()} />)
    await user.type(screen.getByRole('combobox'), 'oats')
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(ERROR))
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(screen.queryByText(/Add ".*" as a new product/)).not.toBeInTheDocument()
    expect(screen.queryByText('Not found?')).not.toBeInTheDocument()
    expect(screen.queryByText('Scan a barcode instead')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /scan a barcode/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/No products found/)).not.toBeInTheDocument()
  })

  it('Try again re-runs the search and shows results on success', async () => {
    const user = userEvent.setup()
    render(<ProductSearch value="" onChange={vi.fn()} />)
    await user.type(screen.getByRole('combobox'), 'oats')
    const retry = await screen.findByRole('button', { name: 'Try again' })
    const callsBefore = vi.mocked(apiFetchProducts).mock.calls.length
    vi.mocked(apiFetchProducts).mockResolvedValue([oats])
    await user.click(retry)
    await waitFor(() => expect(vi.mocked(apiFetchProducts).mock.calls.length).toBeGreaterThan(callsBefore))
    expect(apiFetchProducts).toHaveBeenLastCalledWith({ search: 'oats' })
    await screen.findByText('Abc Oats')
    expect(screen.queryByText(ERROR)).not.toBeInTheDocument()
  })
})
