import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PantryList from './Index'
import { resetPantryStore } from '@/stores/pantry'
import type { PantryItem } from '@/types/PantryItem'
import type { Food } from '@/types/Food'

vi.mock('@/lib/api/pantry', () => ({
  apiFetchPantryItems: vi.fn(),
  apiDeletePantryItem: vi.fn(),
  apiDeletePantryItems: vi.fn(),
  apiUpdatePantryItem: vi.fn(),
  apiUpdatePantryItemWithCleared: vi.fn(),
  apiRestorePantryItem: vi.fn(),
}))
vi.mock('@/lib/api/foodLog', () => ({ apiCreateFoodLogEntry: vi.fn(), apiSearchLoggables: vi.fn().mockResolvedValue({ pantry: [], foods: [], products: [] }) }))

import { apiFetchPantryItems, apiUpdatePantryItemWithCleared, apiRestorePantryItem } from '@/lib/api/pantry'

const oil: Food = {
  id: 1, name: 'Olive Oil', calories: 120, protein: 0, carbs: 0, fat: 14, fiber: 0,
  servingSize: 1, servingUnit: 'oz', measurements: [{ unit: 'oz' }],
}
const eggs: Food = { ...oil, id: 2, name: 'Eggs', servingUnit: 'each', measurements: [{ unit: 'each' }] }

function item(over: Partial<PantryItem> & { id: number }): PantryItem {
  return {
    sourceType: 'food', food: oil,
    originalSize: { size: 16, unit: 'oz' }, currentSize: { size: 8, unit: 'oz' },
    expirationDate: null, addedDate: new Date(), status: 'good', frozenDate: null, fillLevel: 'partially_used',
    ...over,
  }
}

const levelItem = item({ id: 1 })
const exactItem = item({ id: 2, food: eggs, originalSize: { size: 12, unit: 'each' }, currentSize: { size: 7, unit: 'each' }, fillLevel: null })
const preparedMeal = item({ id: 3, sourceType: 'recipe', food: undefined, recipeNameSnapshot: 'Chili', recipeShortId: null, fillLevel: null })

function setup(items: PantryItem[]) {
  resetPantryStore()
  vi.mocked(apiFetchPantryItems).mockResolvedValue(items)
  render(<PantryList />)
}

async function openPicker(user: ReturnType<typeof userEvent.setup>, name = 'Olive Oil') {
  const [badge] = await screen.findAllByRole('button', { name: new RegExp(`Fill level of ${name}`) })
  await user.click(badge)
  return within(await screen.findByRole('dialog'))
}

describe('Pantry Fill Level badge (#606)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows the package size and a level badge on a Fill Level row, and leaves Exact rows unchanged', async () => {
    setup([levelItem, exactItem])
    const [badge] = await screen.findAllByRole('button', { name: /Fill level of Olive Oil/ })
    expect(badge).toHaveTextContent('Partially used')
    expect(screen.getAllByText('16 oz').length).toBeGreaterThan(0)
    expect(screen.queryByText(/16\.00 oz/)).not.toBeInTheDocument()
    expect(screen.getAllByText(/12\.00 each \/ 7\.00 each/).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: /Fill level of Eggs/ })).not.toBeInTheDocument()
  })

  it('picking Almost empty updates the badge and saves the level', async () => {
    const user = userEvent.setup()
    setup([levelItem])
    vi.mocked(apiUpdatePantryItemWithCleared).mockResolvedValue({ item: { ...levelItem, fillLevel: 'almost_empty', currentSize: { size: 2.4, unit: 'oz' } }, clearedPantryItems: [] })
    const picker = await openPicker(user)
    await user.click(picker.getByRole('button', { name: 'Almost empty' }))
    expect(apiUpdatePantryItemWithCleared).toHaveBeenCalledWith(1, { fillLevel: 'almost_empty' })
    await waitFor(() => expect(screen.getAllByRole('button', { name: /Fill level of Olive Oil/ })[0]).toHaveTextContent('Almost empty'))
  })

  it('picking Empty removes the row with an Undo toast, and Undo restores it', async () => {
    const user = userEvent.setup()
    setup([levelItem])
    vi.mocked(apiUpdatePantryItemWithCleared).mockResolvedValue({ item: levelItem, clearedPantryItems: [{ id: 1, name: 'Olive Oil' }] })
    vi.mocked(apiRestorePantryItem).mockResolvedValue(levelItem)
    const picker = await openPicker(user)
    await user.click(picker.getByRole('button', { name: 'Empty' }))
    expect(apiUpdatePantryItemWithCleared).toHaveBeenCalledWith(1, { fillLevel: 'empty' })
    expect(await screen.findByText('Olive Oil used up, removed from pantry.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Fill level of Olive Oil/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(apiRestorePantryItem).toHaveBeenCalledWith(1)
    expect((await screen.findAllByRole('button', { name: /Fill level of Olive Oil/ })).length).toBeGreaterThan(0)
  })

  it('"Track by fill level" on an Exact 12/16 oz item makes it Partially used and keeps 12', async () => {
    const user = userEvent.setup()
    const exact = item({ id: 2, food: oil, originalSize: { size: 16, unit: 'oz' }, currentSize: { size: 12, unit: 'oz' }, fillLevel: null })
    setup([exact])
    vi.mocked(apiUpdatePantryItemWithCleared).mockResolvedValue({ item: { ...exact, fillLevel: 'partially_used' }, clearedPantryItems: [] })
    await user.click((await screen.findAllByRole('button', { name: 'Actions for Olive Oil' }))[0])
    await user.click(within(screen.getByRole('menu', { hidden: true })).getByText('Track by fill level'))
    expect(apiUpdatePantryItemWithCleared).toHaveBeenCalledWith(2, { fillLevel: 'partially_used', currentSizeAmount: 12 })
    await waitFor(() => expect(screen.getAllByRole('button', { name: /Fill level of Olive Oil/ })[0]).toHaveTextContent('Partially used'))
  })

  it('"Track by fill level" on an untouched Exact 16/16 oz item makes it Full and keeps 16 (#713)', async () => {
    const user = userEvent.setup()
    const exact = item({ id: 2, food: oil, originalSize: { size: 16, unit: 'oz' }, currentSize: { size: 16, unit: 'oz' }, fillLevel: null })
    setup([exact])
    vi.mocked(apiUpdatePantryItemWithCleared).mockResolvedValue({ item: { ...exact, fillLevel: 'full' }, clearedPantryItems: [] })
    await user.click((await screen.findAllByRole('button', { name: 'Actions for Olive Oil' }))[0])
    await user.click(within(screen.getByRole('menu', { hidden: true })).getByText('Track by fill level'))
    expect(apiUpdatePantryItemWithCleared).toHaveBeenCalledWith(2, { fillLevel: 'full', currentSizeAmount: 16 })
    await waitFor(() => expect(screen.getAllByRole('button', { name: /Fill level of Olive Oil/ })[0]).toHaveTextContent('Full'))
  })

  it('"Track by fill level" on 16 g left of a 16 oz item is not Full (#713)', async () => {
    const user = userEvent.setup()
    const exact = item({ id: 2, food: oil, originalSize: { size: 16, unit: 'oz' }, currentSize: { size: 16, unit: 'g' }, fillLevel: null })
    setup([exact])
    vi.mocked(apiUpdatePantryItemWithCleared).mockResolvedValue({ item: { ...exact, fillLevel: 'almost_empty' }, clearedPantryItems: [] })
    await user.click((await screen.findAllByRole('button', { name: 'Actions for Olive Oil' }))[0])
    await user.click(within(screen.getByRole('menu', { hidden: true })).getByText('Track by fill level'))
    expect(apiUpdatePantryItemWithCleared).toHaveBeenCalledWith(2, { fillLevel: 'almost_empty', currentSizeAmount: 16 })
  })

  it('"Set level" in the menu opens the picker', async () => {
    const user = userEvent.setup()
    setup([levelItem])
    await user.click((await screen.findAllByRole('button', { name: 'Actions for Olive Oil' }))[0])
    await user.click(within(screen.getByRole('menu', { hidden: true })).getByText('Set level'))
    const picker = within(await screen.findByRole('dialog'))
    for (const name of ['Full', 'Partially used', 'Almost empty', 'Empty']) expect(picker.getByRole('button', { name })).toBeInTheDocument()
  })

  it('a failed save reverts the badge and shows an error toast', async () => {
    const user = userEvent.setup()
    setup([levelItem])
    vi.mocked(apiUpdatePantryItemWithCleared).mockRejectedValue(new Error('boom'))
    const picker = await openPicker(user)
    await user.click(picker.getByRole('button', { name: 'Full' }))
    expect(await screen.findByText(/Could not change the level of Olive Oil/)).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /Fill level of Olive Oil/ })[0]).toHaveTextContent('Partially used')
  })

  it('a Prepared Meal row has no badge and no level menu entry', async () => {
    const user = userEvent.setup()
    setup([preparedMeal])
    await user.click((await screen.findAllByRole('button', { name: /^Actions for/ }))[0])
    const menu = within(screen.getByRole('menu', { hidden: true }))
    expect(menu.queryByText('Set level')).not.toBeInTheDocument()
    expect(menu.queryByText('Track by fill level')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Fill level of/ })).not.toBeInTheDocument()
  })

  describe('overlapping level changes (round 3)', () => {
    type Saved = Awaited<ReturnType<typeof apiUpdatePantryItemWithCleared>>
    const saved = (level: 'full' | 'almost_empty'): Saved => ({ item: { ...levelItem, fillLevel: level }, clearedPantryItems: [] })
    function deferred() {
      let resolve!: (v: Saved) => void
      let reject!: (e: Error) => void
      const promise = new Promise<Saved>((res, rej) => { resolve = res; reject = rej })
      return { promise, resolve, reject }
    }
    const badge = () => screen.getAllByRole('button', { name: /Fill level of Olive Oil/ })[0]

    it('the last pick wins: the second request is sent after the first and the badge ends on it', async () => {
      const user = userEvent.setup()
      setup([levelItem])
      const first = deferred()
      const second = deferred()
      vi.mocked(apiUpdatePantryItemWithCleared).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
      await user.click((await openPicker(user)).getByRole('button', { name: 'Almost empty' }))
      await user.click((await openPicker(user)).getByRole('button', { name: 'Full' }))
      first.resolve(saved('almost_empty'))
      await waitFor(() => expect(apiUpdatePantryItemWithCleared).toHaveBeenCalledTimes(2))
      expect(vi.mocked(apiUpdatePantryItemWithCleared).mock.calls.map((c) => c[1])).toEqual([{ fillLevel: 'almost_empty' }, { fillLevel: 'full' }])
      expect(badge()).toHaveTextContent('Full')
      second.resolve(saved('full'))
      await waitFor(() => expect(badge()).toHaveTextContent('Full'))
    })

    it('a failed earlier pick does not undo a later one, and a failed last pick restores the last confirmed level', async () => {
      const user = userEvent.setup()
      setup([levelItem])
      const first = deferred()
      const second = deferred()
      vi.mocked(apiUpdatePantryItemWithCleared).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
      await user.click((await openPicker(user)).getByRole('button', { name: 'Almost empty' }))
      await user.click((await openPicker(user)).getByRole('button', { name: 'Full' }))
      first.reject(new Error('boom'))
      await waitFor(() => expect(apiUpdatePantryItemWithCleared).toHaveBeenCalledTimes(2))
      expect(badge()).toHaveTextContent('Full')
      second.reject(new Error('boom'))
      await waitFor(() => expect(badge()).toHaveTextContent('Partially used'))
    })
  })

  describe('wide-table level menu and picker (round 2)', () => {
    async function openLevelMenu(user: ReturnType<typeof userEvent.setup>, name: string) {
      await screen.findAllByRole('button', { name: `Level actions for ${name}` })
      const table = document.querySelector<HTMLElement>('.pantry-table')!
      await user.click(within(table).getByRole('button', { name: `Level actions for ${name}`, hidden: true }))
      return within(screen.getByRole('menu', { hidden: true }))
    }

    it('the always-visible menu on a Fill Level row shows only "Set level", not Log, Freeze, Edit or Delete', async () => {
      const user = userEvent.setup()
      setup([levelItem])
      const menu = await openLevelMenu(user, 'Olive Oil')
      expect(menu.getByText('Set level')).toBeInTheDocument()
      for (const label of ['Log', 'Freeze', 'Thaw', 'Edit', 'Delete', 'Track by fill level']) expect(menu.queryByText(label)).not.toBeInTheDocument()
    })

    it('an Exact row gets only "Track by fill level"', async () => {
      const user = userEvent.setup()
      setup([exactItem])
      const menu = await openLevelMenu(user, 'Eggs')
      expect(menu.getByText('Track by fill level')).toBeInTheDocument()
      for (const label of ['Set level', 'Log', 'Freeze', 'Edit', 'Delete']) expect(menu.queryByText(label)).not.toBeInTheDocument()
    })

    it('a Prepared Meal row gets no level menu', async () => {
      setup([preparedMeal])
      await screen.findAllByRole('button', { name: /^Actions for/ })
      expect(within(document.querySelector<HTMLElement>('.pantry-table')!).queryByRole('button', { name: /^Level actions for/, hidden: true })).not.toBeInTheDocument()
    })

    it('the level picker has an accessible close button that closes it', async () => {
      const user = userEvent.setup()
      setup([levelItem])
      await openPicker(user)
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /close/i }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    })

    it('the picker close button renders the app modal close icon', async () => {
      const user = userEvent.setup()
      setup([levelItem])
      await openPicker(user)
      expect(document.querySelector('.fill-level-picker .p-dialog-header-icon .pi-times')).not.toBeNull()
    })
  })
})
