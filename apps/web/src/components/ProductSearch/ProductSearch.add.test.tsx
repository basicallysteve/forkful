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
  default: (props: { barcode?: string; initialName?: string }) => (
    <div data-testid="creation-modal" data-name={props.initialName ?? ''} data-barcode={props.barcode ?? ''} />
  ),
}))

import { apiFetchProducts } from '@forkful/core/lib/api/products'
import { apiSearchOpenFoodFacts } from '@forkful/core/lib/api/openFoodFacts'

const UNAVAILABLE = 'Online search is unavailable'
const ADD = 'Add "zed" as a new product'

function mockUsda(unavailable: boolean) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
    unavailable
      ? { ok: false, status: 503, json: async () => ({ unavailable: true, foods: [], products: [] }) }
      : { ok: true, status: 200, json: async () => ({ foods: [], products: [] }) },
  ))
}

async function search() {
  const user = userEvent.setup()
  render(<ProductSearch value="" onChange={vi.fn()} />)
  await user.type(screen.getByRole('combobox'), 'zed')
  return user
}

describe('ProductSearch add-new-product row', () => {
  beforeEach(() => {
    mockUseSession.mockReturnValue({ data: { user: { name: 'u' } }, status: 'authenticated' })
    vi.mocked(apiFetchProducts).mockReset().mockResolvedValue([])
    vi.mocked(apiSearchOpenFoodFacts).mockReset().mockResolvedValue([])
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('with the key missing and nothing found, shows the unavailable label alongside the add row', async () => {
    mockUsda(true)
    await search()
    expect(await screen.findByText(UNAVAILABLE)).toBeInTheDocument()
    expect(screen.getByText(ADD)).toBeInTheDocument()
  })

  it('with the key present and nothing found, shows the add row and no unavailable label', async () => {
    mockUsda(false)
    await search()
    expect(await screen.findByText(ADD)).toBeInTheDocument()
    expect(screen.queryByText(UNAVAILABLE)).not.toBeInTheDocument()
  })

  it('offers a scan-a-barcode row in the empty case that switches to the barcode tab', async () => {
    mockUsda(true)
    const user = await search()
    await user.click(await screen.findByText('Scan a barcode instead'))
    expect(await screen.findByTestId('scanner')).toBeInTheDocument()
  })

  it('opens the creation flow prefilled with the typed name and no barcode', async () => {
    mockUsda(false)
    const user = await search()
    await user.click(await screen.findByText(ADD))
    const modal = await screen.findByTestId('creation-modal')
    expect(modal).toHaveAttribute('data-name', 'zed')
    expect(modal).toHaveAttribute('data-barcode', '')
  })

  it('hides the add row when a library product has exactly that name', async () => {
    mockUsda(false)
    vi.mocked(apiFetchProducts).mockResolvedValue([{ id: 1, name: 'Zed', calories: 1, protein: 1, carbs: 1, fat: 1 }] as never)
    await search()
    expect(await screen.findByText('Zed')).toBeInTheDocument()
    expect(screen.queryByText(ADD)).not.toBeInTheDocument()
  })

  it('when signed out, shows no add row and no lone unavailable label', async () => {
    mockUseSession.mockReturnValue({ data: null, status: 'unauthenticated' })
    mockUsda(true)
    await search()
    await screen.findByText('No products found. Try scanning a barcode.')
    expect(screen.queryByText(ADD)).not.toBeInTheDocument()
    expect(screen.queryByText(UNAVAILABLE)).not.toBeInTheDocument()
  })
})
