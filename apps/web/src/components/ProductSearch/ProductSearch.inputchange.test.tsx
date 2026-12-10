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
vi.mock('@/components/BarcodeScanner/BarcodeScanner', () => ({
  default: () => <div data-testid="scanner" />,
}))

import { apiFetchProducts } from '@forkful/core/lib/api/products'

const oats = {
  id: 1,
  name: 'Abc Oats',
  slug: 'abc-oats',
  calories: 1,
  protein: 1,
  carbs: 1,
  fat: 1,
  fiber: 1,
  servingSize: 1,
  servingUnit: 'g',
  measurements: [{ unit: 'g' }],
}

describe('ProductSearch onInputChange (#461)', () => {
  beforeEach(() => {
    vi.mocked(apiFetchProducts).mockReset()
    vi.mocked(apiFetchProducts).mockResolvedValue([oats])
  })

  it('reports each edit of the input text', async () => {
    const onInputChange = vi.fn()
    const user = userEvent.setup()
    render(<ProductSearch value="" onChange={vi.fn()} onInputChange={onInputChange} />)
    await user.type(screen.getByRole('combobox'), 'ab')
    expect(onInputChange).toHaveBeenLastCalledWith('ab')
  })

  it('reports clearing the input as an empty string', async () => {
    const onInputChange = vi.fn()
    const user = userEvent.setup()
    render(<ProductSearch value="" onChange={vi.fn()} onInputChange={onInputChange} />)
    const input = screen.getByRole('combobox')
    await user.type(input, 'ab')
    await user.clear(input)
    expect(onInputChange).toHaveBeenLastCalledWith('')
  })

  it('does not report the text change caused by selecting a product', async () => {
    const onInputChange = vi.fn()
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<ProductSearch value="" onChange={onChange} onInputChange={onInputChange} />)
    await user.type(screen.getByRole('combobox'), 'abc')
    await user.click(await screen.findByText('Abc Oats'))
    expect(onChange).toHaveBeenCalledWith(oats)
    expect(onInputChange).not.toHaveBeenCalledWith('Abc Oats')
  })

  it('still works without onInputChange', async () => {
    const user = userEvent.setup()
    render(<ProductSearch value="" onChange={vi.fn()} />)
    await user.type(screen.getByRole('combobox'), 'ab')
    expect(screen.getByRole('combobox')).toHaveValue('ab')
  })
})
