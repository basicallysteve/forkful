import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import LogFoodDialog from './LogFoodDialog'
import type { Food } from '@forkful/core/types/Food'
import type { Product } from '@forkful/core/types/Product'
import type { LoggablePantryItem } from '@forkful/core/types/FoodLogEntry'

const { apiCreateFoodLogEntry, apiSearchLoggables } = vi.hoisted(() => ({
  apiCreateFoodLogEntry: vi.fn(),
  apiSearchLoggables: vi.fn(),
}))
vi.mock('@forkful/core/lib/api/foodLog', () => ({ apiCreateFoodLogEntry, apiSearchLoggables }))

const yogurt: Food = {
  id: 1, name: 'Yogurt', calories: 59, protein: 10, carbs: 4, fat: 0, fiber: 0,
  servingSize: 1, servingUnit: 'cup', measurements: [{ unit: 'cup' }, { unit: 'ml' }, { unit: 'g' }],
}
const oats: Food = {
  id: 2, name: 'Oats', calories: 380, protein: 13, carbs: 66, fat: 7, fiber: 10,
  servingSize: 1, servingUnit: 'cup', measurements: [{ unit: 'cup' }],
}
const granola: Product = {
  id: 90, name: 'Granola bar', calories: 120, protein: 3, carbs: 20, fat: 4, fiber: 2,
  servingSize: 1, servingUnit: 'bar', measurements: [{ unit: 'bar' }],
}

function row(over: Partial<LoggablePantryItem> & { pantryItemId: number }): LoggablePantryItem {
  return { name: 'Yogurt', food: yogurt, product: null, amountLeft: 2, unit: 'cup', expirationDate: null, frozen: false, ...over }
}

function answer(pantry: LoggablePantryItem[], foods: Food[] = [], products: Product[] = []) {
  apiSearchLoggables.mockResolvedValue({ pantry, foods, products })
}

function open() {
  render(<LogFoodDialog visible mealSlot="Lunch" mealSlots={['Lunch']} logDate="2026-12-04" onHide={() => {}} onLogged={() => {}} />)
}

function search(q: string) {
  fireEvent.change(screen.getByLabelText('Search foods'), { target: { value: q } })
}

beforeEach(() => {
  // jsdom has no scrollIntoView; the unit Dropdown's onShow calls it.
  Element.prototype.scrollIntoView = vi.fn()
  apiCreateFoodLogEntry.mockReset().mockResolvedValue({ id: 1 })
  apiSearchLoggables.mockReset()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 4, 12, 0, 0))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('LogFoodDialog In your pantry group', () => {
  it('lists the pantry rows first, above Foods and Products, with what is left', async () => {
    answer([row({ pantryItemId: 10 })], [oats], [granola])
    open()
    search('o')
    const pantryGroup = await screen.findByRole('group', { name: 'In your pantry' }, { timeout: 2000 })
    expect(within(pantryGroup).getByText('Yogurt')).toBeTruthy()
    expect(within(pantryGroup).getByText('2 cups left')).toBeTruthy()
    const foodsGroup = screen.getByRole('group', { name: 'Foods' })
    const productsGroup = screen.getByRole('group', { name: 'Products' })
    expect(pantryGroup.compareDocumentPosition(foodsGroup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(pantryGroup.compareDocumentPosition(productsGroup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('shows the expiry note for each row: days left, expired, or Frozen', async () => {
    answer([
      row({ pantryItemId: 1, name: 'Soon', expirationDate: '2026-12-07T00:00:00.000Z' }),
      row({ pantryItemId: 2, name: 'Old', expirationDate: '2026-12-01T00:00:00.000Z' }),
      row({ pantryItemId: 3, name: 'Ice', expirationDate: '2026-12-01T00:00:00.000Z', frozen: true }),
      row({ pantryItemId: 4, name: 'Plain' }),
    ])
    open()
    const group = await screen.findByRole('group', { name: 'In your pantry' })
    expect(within(group).getByText('expires in 3 days')).toBeTruthy()
    expect(within(group).getByText('Expired 3 days ago')).toBeTruthy()
    expect(within(group).getByText('Frozen')).toBeTruthy()
    expect(within(group).getAllByRole('button')).toHaveLength(4)
  })

  it('shows no In pantry tag on any row', async () => {
    answer([row({ pantryItemId: 10 })], [oats], [granola])
    open()
    await screen.findByRole('group', { name: 'In your pantry' })
    expect(screen.queryByText('In pantry')).toBeNull()
  })

  it('has no group when the pantry rows are empty', async () => {
    answer([], [oats])
    open()
    search('oat')
    await screen.findByText('Oats', {}, { timeout: 2000 })
    expect(screen.queryByRole('group', { name: 'In your pantry' })).toBeNull()
  })
})

describe('LogFoodDialog Take from pantry', () => {
  async function pickYogurt() {
    answer([row({ pantryItemId: 10 })], [oats])
    open()
    fireEvent.click(await screen.findByText('Yogurt'))
  }

  it('is ticked when picked from the pantry group, with what is left in the label', async () => {
    await pickYogurt()
    const box = screen.getByRole('checkbox', { name: 'Take from pantry: Yogurt, 2 cups left' }) as HTMLInputElement
    expect(box.checked).toBe(true)
  })

  it('names the level, not an amount, for a Fill Level item (#609)', async () => {
    answer([row({ pantryItemId: 11, name: 'Olive Oil', unit: 'oz', amountLeft: 8, fillLevel: 'partially_used' })], [oats])
    open()
    const group = await screen.findByRole('group', { name: 'In your pantry' })
    expect(within(group).getByText('Partially used')).toBeTruthy()
    expect(within(group).queryByText('8 oz left')).toBeNull()
    fireEvent.click(within(group).getByText('Olive Oil'))
    expect(screen.getByRole('checkbox', { name: 'Take from pantry: Olive Oil, Partially used' })).toBeTruthy()
  })

  it('names the level on a Suggested row that has Fill Level stock (#609)', async () => {
    const pantry = row({ pantryItemId: 12, name: 'Olive Oil', unit: 'oz', amountLeft: 8, fillLevel: 'almost_empty' })
    apiSearchLoggables.mockResolvedValue({
      suggested: [{
        name: 'Olive Oil', food: yogurt, product: null, lastAmount: 1, lastUnit: 'oz', lastLogDate: '2026-12-03',
        pantry, pantryTotal: 8,
      }],
      pantry: [], foods: [], products: [],
    })
    open()
    expect(await screen.findByText('Almost empty')).toBeTruthy()
    expect(screen.queryByText('8 oz in pantry')).toBeNull()
  })

  it('sends pantryItemId when ticked', async () => {
    await pickYogurt()
    fireEvent.click(screen.getByRole('button', { name: 'Log to Lunch' }))
    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalled())
    expect(apiCreateFoodLogEntry).toHaveBeenCalledWith({
      foodId: 1, pantryItemId: 10, amount: 1, unit: 'cup', logDate: '2026-12-04', mealSlot: 'Lunch',
    })
  })

  it('leaves pantryItemId out when unticked', async () => {
    await pickYogurt()
    fireEvent.click(screen.getByRole('checkbox', { name: /Take from pantry/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Log to Lunch' }))
    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalled())
    expect(apiCreateFoodLogEntry.mock.calls[0][0]).not.toHaveProperty('pantryItemId')
  })

  it('is not offered for a Food picked from the Foods group', async () => {
    answer([row({ pantryItemId: 10 })], [oats])
    open()
    search('oa')
    fireEvent.click(await screen.findByText('Oats', {}, { timeout: 2000 }))
    expect(screen.queryByRole('checkbox', { name: /Take from pantry/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Log to Lunch' }))
    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalled())
    expect(apiCreateFoodLogEntry.mock.calls[0][0]).not.toHaveProperty('pantryItemId')
  })

  it('works for a pantry Product, sending productId and pantryItemId', async () => {
    answer([row({ pantryItemId: 11, name: 'Granola bar', food: null, product: granola, amountLeft: 3, unit: 'bar' })])
    open()
    fireEvent.click(await screen.findByText('Granola bar'))
    expect(screen.getByRole('checkbox', { name: 'Take from pantry: Granola bar, 3 bars left' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Log to Lunch' }))
    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalled())
    expect(apiCreateFoodLogEntry).toHaveBeenCalledWith(expect.objectContaining({ sourceType: 'product', productId: 90, pantryItemId: 11, unit: 'bar' }))
  })

  it('offers the pantry unit family while ticked, and the food own units once unticked', async () => {
    await pickYogurt()
    const dropdown = document.body.querySelector('.p-dropdown') as HTMLElement
    fireEvent.click(dropdown)
    const options = () => Array.from(document.body.querySelectorAll('.p-dropdown-item')).map((el) => el.textContent)
    await waitFor(() => expect(options().length).toBeGreaterThan(0))
    // The pantry unit's whole volume family; grams need a Density this Food does not have.
    expect(options()).toEqual(['cups', 'milliliters', 'liters', 'tablespoons', 'teaspoons', 'fluid ounces', 'gallons', 'quarts', 'pints'])
    fireEvent.click(dropdown)

    fireEvent.click(screen.getByRole('checkbox', { name: /Take from pantry/ }))
    fireEvent.click(document.body.querySelector('.p-dropdown') as HTMLElement)
    await waitFor(() => expect(options()).toContain('grams'))
  })

  it('keeps the dialog and its values, and shows an error, when saving fails', async () => {
    apiCreateFoodLogEntry.mockRejectedValue(new Error('offline'))
    await pickYogurt()
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '1.5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Log to Lunch' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/could not log/i)
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('1.5')
    expect((screen.getByRole('checkbox', { name: /Take from pantry/ }) as HTMLInputElement).checked).toBe(true)
  })
})

describe('LogFoodDialog Take from pantry units (round 2)', () => {
  const pork: Food = {
    id: 5, name: 'Pork Shoulder', calories: 250, protein: 20, carbs: 0, fat: 18, fiber: 0,
    servingSize: 100, servingUnit: 'g', measurements: [{ unit: 'g' }],
  }
  const unitOptions = () => Array.from(document.body.querySelectorAll('.p-dropdown-item')).map((el) => el.textContent)
  const unitLabel = () => (document.body.querySelector('.p-dropdown-label') as HTMLElement).textContent

  async function pick(food: Food, unit: string) {
    answer([row({ pantryItemId: 20, name: food.name, food, amountLeft: 6, unit })])
    open()
    fireEvent.click(await screen.findByText(food.name))
  }

  it('defaults to the pantry unit and offers its whole mass family on a grams-only food', async () => {
    await pick(pork, 'lb')
    expect(unitLabel()).toBe('pounds')
    fireEvent.click(document.body.querySelector('.p-dropdown') as HTMLElement)
    await waitFor(() => expect(unitOptions().length).toBeGreaterThan(0))
    expect([...unitOptions()].sort()).toEqual(['grams', 'kilograms', 'milligrams', 'ounces', 'pounds'])
  })

  it('offers the volume family for a volume pantry item', async () => {
    const stock: Food = { ...pork, servingUnit: 'cup', measurements: [{ unit: 'cup' }] }
    await pick(stock, 'ml')
    expect(unitLabel()).toBe('milliliters')
    fireEvent.click(document.body.querySelector('.p-dropdown') as HTMLElement)
    await waitFor(() => expect(unitOptions().length).toBeGreaterThan(0))
    expect([...unitOptions()].sort()).toEqual(['cups', 'fluid ounces', 'gallons', 'liters', 'milliliters', 'pints', 'quarts', 'tablespoons', 'teaspoons'])
  })

  it('also offers a food unit with a weight that converts to the pantry unit', async () => {
    const powder: Food = { ...pork, measurements: [{ unit: 'g' }, { unit: 'scoop', gramsPerUnit: 30 }, { unit: 'slice' }] }
    await pick(powder, 'lb')
    fireEvent.click(document.body.querySelector('.p-dropdown') as HTMLElement)
    await waitFor(() => expect(unitOptions().length).toBeGreaterThan(0))
    expect(unitOptions()).toContain('scoops')
    expect(unitOptions()).not.toContain('slices')
  })

  it('sends the pantry unit by default', async () => {
    await pick(pork, 'lb')
    fireEvent.click(screen.getByRole('button', { name: 'Log to Lunch' }))
    await waitFor(() => expect(apiCreateFoodLogEntry).toHaveBeenCalled())
    expect(apiCreateFoodLogEntry).toHaveBeenCalledWith(expect.objectContaining({ pantryItemId: 20, unit: 'lb' }))
  })

  it('restores the food units when unticked, and the pantry unit when ticked again', async () => {
    await pick(pork, 'lb')
    const box = screen.getByRole('checkbox', { name: /Take from pantry/ })
    fireEvent.click(box)
    expect(unitLabel()).toBe('grams')
    fireEvent.click(document.body.querySelector('.p-dropdown') as HTMLElement)
    await waitFor(() => expect(unitOptions()).toEqual(['grams']))
    fireEvent.click(document.body.querySelector('.p-dropdown') as HTMLElement)
    fireEvent.click(box)
    expect(unitLabel()).toBe('pounds')
  })
})

describe('LogFoodDialog dropdown lists', () => {
  it('open outside the dialog, so the dialog does not grow, for both the Unit and Meal slot lists', async () => {
    answer([row({ pantryItemId: 10 })])
    open()
    fireEvent.click(await screen.findByText('Yogurt'))
    for (const trigger of Array.from(document.body.querySelectorAll('.p-dropdown'))) {
      fireEvent.click(trigger)
      await waitFor(() => expect(document.body.querySelector('.p-dropdown-panel')).toBeTruthy())
      expect(document.body.querySelector('.p-dialog .p-dropdown-panel')).toBeNull()
      fireEvent.click(trigger)
      await waitFor(() => expect(document.body.querySelector('.p-dropdown-panel')).toBeNull())
    }
  })
})
