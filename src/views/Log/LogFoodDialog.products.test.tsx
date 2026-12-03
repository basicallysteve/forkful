import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import LogFoodDialog from './LogFoodDialog'
import type { Food } from '@/types/Food'
import type { Product } from '@/types/Product'

const { apiCreateFoodLogEntry, apiFetchFoods, apiFetchProducts } = vi.hoisted(() => ({
  apiCreateFoodLogEntry: vi.fn(),
  apiFetchFoods: vi.fn(),
  apiFetchProducts: vi.fn(),
}))
vi.mock('@/lib/api/foodLog', () => ({ apiCreateFoodLogEntry }))
vi.mock('@/lib/api/foods', () => ({ apiFetchFoods }))
vi.mock('@/lib/api/products', () => ({ apiFetchProducts }))

const yogurtFood: Food = {
  id: 1,
  name: 'Greek yogurt',
  calories: 59,
  protein: 10,
  carbs: 4,
  fat: 0,
  fiber: 0,
  servingSize: 100,
  servingUnit: 'g',
  measurements: [{ unit: 'g' }],
}

const yogurtProduct: Product = {
  id: 90,
  name: 'Greek yogurt, Fage 0%',
  calories: 90,
  protein: 18,
  carbs: 5,
  fat: 0,
  fiber: 0,
  servingSize: 170,
  servingUnit: 'g',
  measurements: [{ unit: 'tub' }],
}

function open(seedFoods: Food[] = []) {
  render(<LogFoodDialog visible mealSlot="Lunch" mealSlots={['Lunch']} seedFoods={seedFoods} onHide={() => {}} onLogged={() => {}} />)
}

function search(q: string) {
  fireEvent.change(screen.getByLabelText('Search foods'), { target: { value: q } })
}

beforeEach(() => {
  apiCreateFoodLogEntry.mockReset()
  apiFetchFoods.mockReset().mockResolvedValue([])
  apiFetchProducts.mockReset().mockResolvedValue([])
})

describe('LogFoodDialog Products group', () => {
  it('shows a Products header below Foods when both match', async () => {
    apiFetchFoods.mockResolvedValue([yogurtFood])
    apiFetchProducts.mockResolvedValue([yogurtProduct])
    open()
    search('greek yogurt')
    const productsHeader = await screen.findByText('Products', {}, { timeout: 2000 })
    const foodsHeader = screen.getByText('Foods')
    expect(foodsHeader.compareDocumentPosition(productsHeader) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(apiFetchProducts).toHaveBeenCalledWith({ search: 'greek yogurt' })
    expect(screen.getByText('Greek yogurt, Fage 0%')).toBeTruthy()
  })

  it('shows only the Products group, with no Foods header, when only products match', async () => {
    apiFetchProducts.mockResolvedValue([yogurtProduct])
    open()
    search('fage')
    await screen.findByText('Products', {}, { timeout: 2000 })
    expect(screen.queryByText('Foods')).toBeNull()
    expect(screen.queryByText(/No foods found/i)).toBeNull()
  })

  it('offers only the product measurements and logs it as a product', async () => {
    apiFetchProducts.mockResolvedValue([yogurtProduct])
    apiCreateFoodLogEntry.mockResolvedValue({ id: 5, product: yogurtProduct })
    open()
    search('fage')
    fireEvent.click(await screen.findByText('Greek yogurt, Fage 0%', {}, { timeout: 2000 }))
    fireEvent.click(document.body.querySelector('.p-dropdown') as HTMLElement)
    const labels = (await screen.findAllByRole('option')).map((o) => o.textContent)
    expect(labels).toContain('tub')
    // The serving unit (g) is not a Measurement of this product, so grams is not offered.
    expect(labels).not.toContain('grams')
    fireEvent.click(screen.getByRole('button', { name: /log to lunch/i }))
    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalled())
    expect(apiCreateFoodLogEntry).toHaveBeenCalledWith(
      expect.objectContaining({ sourceType: 'product', productId: 90, unit: 'tub', amount: 1 }),
    )
    expect(apiCreateFoodLogEntry.mock.calls[0][0].foodId).toBeUndefined()
  })

  it('keeps Foods and shows a Products error with Retry when only the product search fails', async () => {
    apiFetchFoods.mockResolvedValue([yogurtFood])
    apiFetchProducts.mockRejectedValueOnce(new Error('boom'))
    open()
    search('greek yogurt')
    const alert = await screen.findByRole('alert', {}, { timeout: 2000 })
    expect(alert.textContent).toMatch(/could not search products/i)
    expect(screen.getByText('Greek yogurt')).toBeTruthy()

    apiFetchProducts.mockResolvedValueOnce([yogurtProduct])
    fireEvent.click(within(alert).getByRole('button', { name: /retry/i }))
    expect(await screen.findByText('Greek yogurt, Fage 0%')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('does not search products for an empty query', async () => {
    open([yogurtFood])
    await screen.findByText('Greek yogurt')
    expect(apiFetchProducts).not.toHaveBeenCalled()
    expect(screen.queryByText('Products')).toBeNull()
  })
})
