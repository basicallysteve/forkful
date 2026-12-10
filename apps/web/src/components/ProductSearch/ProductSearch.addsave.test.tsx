import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ProductSearch from './ProductSearch'

const mockUseSession = vi.fn()
vi.mock('next-auth/react', () => ({
  useSession: () => mockUseSession(),
}))
vi.mock('@forkful/core/lib/api/products', () => ({
  apiFetchProducts: vi.fn(),
  apiFetchProductByBarcode: vi.fn(),
  apiCreateProduct: vi.fn(),
  apiLinkProductToFood: vi.fn(),
}))
vi.mock('@forkful/core/lib/api/openFoodFacts', () => ({
  apiSearchOpenFoodFacts: vi.fn(),
  mapOFFProductToProduct: vi.fn(() => ({ calories: 1, protein: 1, carbs: 1, fat: 1 })),
}))
vi.mock('@forkful/core/lib/api/usda', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@forkful/core/lib/api/usda')>()),
  mapUSDABrandedToProduct: vi.fn(() => ({ calories: 2, protein: 2, carbs: 2, fat: 2 })),
  importUSDABrandedProduct: vi.fn(),
}))
vi.mock('@/components/BarcodeScanner/BarcodeScanner', () => ({
  default: () => <div data-testid="scanner" />,
}))
vi.mock('@/components/BarcodeCreationModal/BarcodeCreationModal', () => ({
  default: (props: { onCreated: (p: unknown) => void; onHide: () => void }) => (
    <div data-testid="creation-modal">
      <button onClick={() => props.onCreated({ id: 9, name: 'zed' })}>mock save</button>
      <button onClick={() => props.onHide()}>mock cancel</button>
    </div>
  ),
}))

import { apiFetchProducts } from '@forkful/core/lib/api/products'
import { apiSearchOpenFoodFacts } from '@forkful/core/lib/api/openFoodFacts'

const HINT = /No products found/

async function openModal(onChange = vi.fn()) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
    { ok: false, status: 503, json: async () => ({ unavailable: true, foods: [], products: [] }) },
  ))
  const user = userEvent.setup()
  render(<ProductSearch value="" onChange={onChange} />)
  await user.type(screen.getByRole('combobox'), 'zed')
  expect(await screen.findByText(HINT)).toBeInTheDocument()
  await user.click(await screen.findByText('Add "zed" as a new product'))
  expect(await screen.findByTestId('creation-modal')).toBeInTheDocument()
  return user
}

describe('ProductSearch add then save', () => {
  beforeEach(() => {
    mockUseSession.mockReturnValue({ data: { user: { name: 'u' } }, status: 'authenticated' })
    vi.mocked(apiFetchProducts).mockReset().mockResolvedValue([])
    vi.mocked(apiSearchOpenFoodFacts).mockReset().mockResolvedValue([])
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('selects the created product and hides the "No products found" hint after save', async () => {
    const onChange = vi.fn()
    const user = await openModal(onChange)
    await user.click(screen.getByText('mock save'))
    expect(onChange).toHaveBeenCalledWith({ id: 9, name: 'zed' })
    expect(screen.queryByTestId('creation-modal')).not.toBeInTheDocument()
    expect(screen.queryByText(HINT)).not.toBeInTheDocument()
  })

  it('keeps the hint after cancel, since nothing was selected', async () => {
    const onChange = vi.fn()
    const user = await openModal(onChange)
    await user.click(screen.getByText('mock cancel'))
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.queryByTestId('creation-modal')).not.toBeInTheDocument()
    expect(screen.getByText(HINT)).toBeInTheDocument()
  })
})
