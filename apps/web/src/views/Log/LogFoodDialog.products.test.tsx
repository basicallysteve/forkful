import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react'
import LogFoodDialog from './LogFoodDialog'
import type { Food } from '@forkful/core/types/Food'
import type { Product } from '@forkful/core/types/Product'

const { apiCreateFoodLogEntry, apiSearchLoggables } = vi.hoisted(() => ({
  apiCreateFoodLogEntry: vi.fn(),
  apiSearchLoggables: vi.fn(),
}))
vi.mock('@forkful/core/lib/api/foodLog', () => ({ apiCreateFoodLogEntry, apiSearchLoggables }))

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

function open() {
  render(<LogFoodDialog visible mealSlot="Lunch" mealSlots={['Lunch']} onHide={() => {}} onLogged={() => {}} />)
}

function search(q: string) {
  fireEvent.change(screen.getByLabelText('Search foods'), { target: { value: q } })
}

function results(foods: Food[] = [], products: Product[] = []) {
  return { pantry: [], foods, products }
}

beforeEach(() => {
  // jsdom has no scrollIntoView; the unit Dropdown's onShow calls it, sometimes after the test has finished.
  Element.prototype.scrollIntoView = vi.fn()
  apiCreateFoodLogEntry.mockReset()
  apiSearchLoggables.mockReset().mockResolvedValue(results())
})

describe('LogFoodDialog Products group', () => {
  it('shows a Products header below Foods when both match', async () => {
    apiSearchLoggables.mockResolvedValue(results([yogurtFood], [yogurtProduct]))
    open()
    search('greek yogurt')
    const productsHeader = await screen.findByText('Products', {}, { timeout: 2000 })
    const foodsHeader = screen.getByText('Foods')
    expect(foodsHeader.compareDocumentPosition(productsHeader) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('Greek yogurt, Fage 0%')).toBeTruthy()
  })

  it('makes one search request per query, for foods and products together', async () => {
    apiSearchLoggables.mockResolvedValue(results([yogurtFood], [yogurtProduct]))
    open()
    await waitFor(() => expect(apiSearchLoggables).toHaveBeenCalledWith('', expect.any(AbortSignal), 'Lunch'))
    apiSearchLoggables.mockClear()
    search('greek yogurt')
    await screen.findByText('Products', {}, { timeout: 2000 })
    expect(apiSearchLoggables).toHaveBeenCalledTimes(1)
    expect(apiSearchLoggables).toHaveBeenCalledWith('greek yogurt', expect.any(AbortSignal), 'Lunch')
  })

  it('groups each list with an accessible name from its header', async () => {
    apiSearchLoggables.mockResolvedValue(results([yogurtFood], [yogurtProduct]))
    open()
    search('greek yogurt')
    await screen.findByText('Products', {}, { timeout: 2000 })
    expect(within(screen.getByRole('group', { name: 'Foods' })).getByText('Greek yogurt')).toBeTruthy()
    expect(within(screen.getByRole('group', { name: 'Products' })).getByText('Greek yogurt, Fage 0%')).toBeTruthy()
  })

  it('shows only the Products group, with no Foods header, when only products match', async () => {
    apiSearchLoggables.mockResolvedValue(results([], [yogurtProduct]))
    open()
    search('fage')
    await screen.findByText('Products', {}, { timeout: 2000 })
    expect(screen.queryByText('Foods')).toBeNull()
    expect(screen.queryByText(/No foods found/i)).toBeNull()
  })

  it('offers only the product measurements and logs it as a product', async () => {
    apiSearchLoggables.mockResolvedValue(results([], [yogurtProduct]))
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

  it('shows one error with one Retry when the search fails, then recovers both groups', async () => {
    apiSearchLoggables.mockResolvedValueOnce(results())
    open()
    await waitFor(() => expect(apiSearchLoggables).toHaveBeenCalledTimes(1))
    apiSearchLoggables.mockRejectedValueOnce(new Error('boom'))
    search('greek yogurt')
    const alert = await screen.findByRole('alert', {}, { timeout: 2000 })
    expect(alert.textContent).toMatch(/could not search/i)
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: /retry/i })).toHaveLength(1)

    apiSearchLoggables.mockResolvedValueOnce(results([yogurtFood], [yogurtProduct]))
    fireEvent.click(within(alert).getByRole('button', { name: /retry/i }))
    expect(await screen.findByText('Greek yogurt, Fage 0%')).toBeTruthy()
    expect(screen.getByText('Greek yogurt')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('ignores a slow response for an earlier query', async () => {
    let resolveSlow: (v: ReturnType<typeof results>) => void = () => {}
    apiSearchLoggables.mockImplementation((q: string) =>
      q === 'gre' ? new Promise((r) => { resolveSlow = r }) : Promise.resolve(results([yogurtFood], [])),
    )
    open()
    search('gre')
    await waitFor(() => expect(apiSearchLoggables).toHaveBeenCalledWith('gre', expect.any(AbortSignal), 'Lunch'), { timeout: 2000 })
    search('greek')
    await screen.findByText('Greek yogurt', {}, { timeout: 2000 })
    resolveSlow(results([], [yogurtProduct]))
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByText('Greek yogurt, Fage 0%')).toBeNull()
  })

  it('keeps the server order in each group and shows no In pantry tag (#539)', async () => {
    const oats: Food = { ...yogurtFood, id: 2, name: 'Oats' }
    const bran: Food = { ...yogurtFood, id: 3, name: 'Bran' }
    const granola: Product = { ...yogurtProduct, id: 91, name: 'Granola' }
    apiSearchLoggables.mockResolvedValue(results([oats, bran], [granola, { ...yogurtProduct, id: 92, name: 'Muesli' }]))
    open()
    search('o')
    await screen.findByText('Products', {}, { timeout: 2000 })
    const foodNames = within(screen.getByRole('group', { name: 'Foods' })).getAllByRole('button').map((b) => b.textContent)
    expect(foodNames[0]).toContain('Oats')
    expect(foodNames[1]).toContain('Bran')
    expect(screen.queryByText('In pantry')).toBeNull()
  })

  it('shows nothing on open, with no message, when the pantry is empty', async () => {
    open()
    await waitFor(() => expect(apiSearchLoggables).toHaveBeenCalledWith('', expect.any(AbortSignal), 'Lunch'))
    await act(async () => {})
    expect(screen.queryByText(/No foods found/i)).toBeNull()
    expect(screen.queryByText('Foods')).toBeNull()
    expect(screen.queryByText('Products')).toBeNull()
  })

  it('shows the pantry rows, with products and foods in the same group, on open', async () => {
    apiSearchLoggables.mockResolvedValue({
      pantry: [
        { pantryItemId: 1, name: yogurtFood.name, food: yogurtFood, product: null, amountLeft: 200, unit: 'g', expirationDate: null, frozen: false },
        { pantryItemId: 2, name: yogurtProduct.name, food: null, product: yogurtProduct, amountLeft: 1, unit: 'tub', expirationDate: null, frozen: false },
      ],
      foods: [],
      products: [],
    })
    open()
    expect(await screen.findByRole('group', { name: 'In your pantry' })).toBeTruthy()
    expect(screen.getByText('Greek yogurt')).toBeTruthy()
    expect(screen.getByText('Greek yogurt, Fage 0%')).toBeTruthy()
    expect(apiSearchLoggables).toHaveBeenCalledWith('', expect.any(AbortSignal), 'Lunch')
  })
})
