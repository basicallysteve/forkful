import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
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

import { apiFetchProducts } from '@forkful/core/lib/api/products'
import { apiSearchOpenFoodFacts } from '@forkful/core/lib/api/openFoodFacts'

const UNAVAILABLE = 'Online search is unavailable'
const offItem = { product_name: 'Zed Granola Bar' }
const usdaItem = { fdcId: 9, description: 'Zed Cereal' }

function mockUsda(res: { ok: boolean; status: number; body: unknown }) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: res.ok,
    status: res.status,
    json: async () => res.body,
  }))
}

async function search() {
  const user = userEvent.setup()
  render(<ProductSearch value="" onChange={vi.fn()} />)
  await user.type(screen.getByRole('combobox'), 'zed')
}

describe('ProductSearch USDA unavailable label', () => {
  beforeEach(() => {
    vi.mocked(apiFetchProducts).mockReset().mockResolvedValue([])
    vi.mocked(apiSearchOpenFoodFacts).mockReset().mockResolvedValue([offItem] as never)
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('labels the online group "Online search is unavailable" on a 503 unavailable response, keeping OFF items', async () => {
    mockUsda({ ok: false, status: 503, body: { unavailable: true, foods: [], products: [] } })
    await search()
    expect(await screen.findByText(UNAVAILABLE)).toBeInTheDocument()
    expect(screen.getByText('Zed Granola Bar')).toBeInTheDocument()
    expect(screen.queryByText('Online')).not.toBeInTheDocument()
  })

  it('still shows the label when nothing else came back', async () => {
    vi.mocked(apiSearchOpenFoodFacts).mockResolvedValue([])
    mockUsda({ ok: false, status: 503, body: { unavailable: true, foods: [], products: [] } })
    await search()
    expect(await screen.findByText(UNAVAILABLE)).toBeInTheDocument()
  })

  it('keeps the "Online" label and results on a normal response', async () => {
    mockUsda({ ok: true, status: 200, body: { foods: [], products: [usdaItem] } })
    await search()
    expect(await screen.findByText('Online')).toBeInTheDocument()
    expect(screen.getByText('Zed Cereal')).toBeInTheDocument()
    expect(screen.queryByText(UNAVAILABLE)).not.toBeInTheDocument()
  })

  it('stays silent on other non-OK responses (502)', async () => {
    mockUsda({ ok: false, status: 502, body: { error: 'USDA search failed' } })
    await search()
    expect(await screen.findByText('Online')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('Zed Granola Bar')).toBeInTheDocument())
    expect(screen.queryByText(UNAVAILABLE)).not.toBeInTheDocument()
  })
})
