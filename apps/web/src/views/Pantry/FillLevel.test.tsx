import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PantryList from './Index'
import { resetPantryStore } from '@forkful/core/stores/pantry'
import type { PantryItem } from '@forkful/core/types/PantryItem'
import type { Food } from '@forkful/core/types/Food'

vi.mock('@forkful/core/lib/api/pantry', () => ({
  apiFetchPantryItems: vi.fn(),
  apiDeletePantryItem: vi.fn(),
  apiDeletePantryItems: vi.fn(),
  apiUpdatePantryItem: vi.fn(),
  apiUpdatePantryItemWithCleared: vi.fn(),
  apiRestorePantryItem: vi.fn(),
}))
vi.mock('@forkful/core/lib/api/foodLog', () => ({ apiCreateFoodLogEntry: vi.fn(), apiSearchLoggables: vi.fn().mockResolvedValue({ pantry: [], foods: [], products: [] }) }))

import { apiFetchPantryItems, apiUpdatePantryItemWithCleared, apiRestorePantryItem } from '@forkful/core/lib/api/pantry'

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

// The inline jar row on the first card or table row for the item (#716).
async function levelRow(name = 'Olive Oil') {
  const [group] = await screen.findAllByRole('radiogroup', { name: `Fill level of ${name}` })
  return within(group)
}
async function pickLevel(user: ReturnType<typeof userEvent.setup>, level: string, name = 'Olive Oil') {
  await user.click((await levelRow(name)).getByRole('radio', { name: level }))
}
const currentLevel = (name = 'Olive Oil') =>
  screen.getAllByRole('radiogroup', { name: `Fill level of ${name}` })[0].querySelector('[aria-checked="true"]')?.getAttribute('aria-label')

describe('Pantry Fill Level jar row (#606, #716)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('a Fill Level row shows only the jars (no level text, no size); Exact rows keep their amounts (#716)', async () => {
    setup([levelItem, exactItem])
    const row = await levelRow()
    expect(row.getByRole('radio', { name: 'Partially used' })).toHaveAttribute('aria-checked', 'true')
    expect(row.queryByRole('radio', { name: 'Empty' })).not.toBeInTheDocument()
    expect(document.querySelector('.fill-level-name')).toBeNull()
    expect(screen.queryByText('Partially used', { selector: ':not([role="radio"])' })).not.toBeInTheDocument()
    expect(screen.queryByText(/16(\.00)? oz/)).not.toBeInTheDocument()
    expect(screen.getAllByText(/12\.00 each \/ 7\.00 each/).length).toBeGreaterThan(0)
    // Only the Exact item's card has a Size row.
    expect(screen.getAllByText('Size:')).toHaveLength(1)
    expect(screen.queryByRole('radiogroup', { name: /Fill level of Eggs/ })).not.toBeInTheDocument()
  })

  it('each jar has an accessible name and a matching hover title (#716)', async () => {
    setup([levelItem])
    const row = await levelRow()
    for (const name of ['Almost empty', 'Partially used', 'Full']) {
      expect(row.getByRole('radio', { name })).toHaveAttribute('title', name)
    }
  })

  it('the table header fits both kinds of row (#716)', async () => {
    setup([levelItem, exactItem])
    await levelRow()
    expect(screen.getByRole('columnheader', { name: 'Amount' })).toBeInTheDocument()
  })

  it('tapping the Almost empty jar updates the row and saves the level', async () => {
    const user = userEvent.setup()
    setup([levelItem])
    vi.mocked(apiUpdatePantryItemWithCleared).mockResolvedValue({ item: { ...levelItem, fillLevel: 'almost_empty', currentSize: { size: 2.4, unit: 'oz' } }, clearedPantryItems: [] })
    await pickLevel(user, 'Almost empty')
    expect(apiUpdatePantryItemWithCleared).toHaveBeenCalledWith(1, { fillLevel: 'almost_empty' })
    await waitFor(() => expect(currentLevel()).toBe('Almost empty'))
  })

  it('"Use it up" in the menu removes the row with an Undo toast, and Undo restores it', async () => {
    const user = userEvent.setup()
    setup([levelItem])
    vi.mocked(apiUpdatePantryItemWithCleared).mockResolvedValue({ item: levelItem, clearedPantryItems: [{ id: 1, name: 'Olive Oil' }] })
    vi.mocked(apiRestorePantryItem).mockResolvedValue(levelItem)
    await user.click((await screen.findAllByRole('button', { name: 'Level actions for Olive Oil' }))[0])
    await user.click(within(screen.getByRole('menu', { hidden: true })).getByText('Use it up'))
    expect(apiUpdatePantryItemWithCleared).toHaveBeenCalledWith(1, { fillLevel: 'empty' })
    expect(await screen.findByText('Olive Oil used up, removed from pantry.')).toBeInTheDocument()
    expect(screen.queryByRole('radiogroup', { name: /Fill level of Olive Oil/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(apiRestorePantryItem).toHaveBeenCalledWith(1)
    expect((await screen.findAllByRole('radiogroup', { name: /Fill level of Olive Oil/ })).length).toBeGreaterThan(0)
  })

  it('"Track by fill level" on an Exact 12/16 oz item makes it Partially used and keeps 12', async () => {
    const user = userEvent.setup()
    const exact = item({ id: 2, food: oil, originalSize: { size: 16, unit: 'oz' }, currentSize: { size: 12, unit: 'oz' }, fillLevel: null })
    setup([exact])
    vi.mocked(apiUpdatePantryItemWithCleared).mockResolvedValue({ item: { ...exact, fillLevel: 'partially_used' }, clearedPantryItems: [] })
    await user.click((await screen.findAllByRole('button', { name: 'Actions for Olive Oil' }))[0])
    await user.click(within(screen.getByRole('menu', { hidden: true })).getByText('Track by fill level'))
    expect(apiUpdatePantryItemWithCleared).toHaveBeenCalledWith(2, { fillLevel: 'partially_used', currentSizeAmount: 12 })
    await waitFor(() => expect(currentLevel()).toBe('Partially used'))
  })

  it('"Track by fill level" on an untouched Exact 16/16 oz item makes it Full and keeps 16 (#713)', async () => {
    const user = userEvent.setup()
    const exact = item({ id: 2, food: oil, originalSize: { size: 16, unit: 'oz' }, currentSize: { size: 16, unit: 'oz' }, fillLevel: null })
    setup([exact])
    vi.mocked(apiUpdatePantryItemWithCleared).mockResolvedValue({ item: { ...exact, fillLevel: 'full' }, clearedPantryItems: [] })
    await user.click((await screen.findAllByRole('button', { name: 'Actions for Olive Oil' }))[0])
    await user.click(within(screen.getByRole('menu', { hidden: true })).getByText('Track by fill level'))
    expect(apiUpdatePantryItemWithCleared).toHaveBeenCalledWith(2, { fillLevel: 'full', currentSizeAmount: 16 })
    await waitFor(() => expect(currentLevel()).toBe('Full'))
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

  it('the menu offers "Use it up" and no longer "Set level"', async () => {
    const user = userEvent.setup()
    setup([levelItem])
    await user.click((await screen.findAllByRole('button', { name: 'Actions for Olive Oil' }))[0])
    const menu = within(screen.getByRole('menu', { hidden: true }))
    expect(menu.getByText('Use it up')).toBeInTheDocument()
    expect(menu.queryByText('Set level')).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('a failed save reverts the jar row and shows an error toast', async () => {
    const user = userEvent.setup()
    setup([levelItem])
    vi.mocked(apiUpdatePantryItemWithCleared).mockRejectedValue(new Error('boom'))
    await pickLevel(user, 'Full')
    expect(await screen.findByText(/Could not change the level of Olive Oil/)).toBeInTheDocument()
    expect(currentLevel()).toBe('Partially used')
  })

  it('a Prepared Meal row has no jar row and no level menu entry', async () => {
    const user = userEvent.setup()
    setup([preparedMeal])
    await user.click((await screen.findAllByRole('button', { name: /^Actions for/ }))[0])
    const menu = within(screen.getByRole('menu', { hidden: true }))
    expect(menu.queryByText('Use it up')).not.toBeInTheDocument()
    expect(menu.queryByText('Track by fill level')).not.toBeInTheDocument()
    expect(screen.queryByRole('radiogroup', { name: /Fill level of/ })).not.toBeInTheDocument()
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

    it('the last pick wins: the second request is sent after the first and the row ends on it', async () => {
      const user = userEvent.setup()
      setup([levelItem])
      const first = deferred()
      const second = deferred()
      vi.mocked(apiUpdatePantryItemWithCleared).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
      await pickLevel(user, 'Almost empty')
      await pickLevel(user, 'Full')
      first.resolve(saved('almost_empty'))
      await waitFor(() => expect(apiUpdatePantryItemWithCleared).toHaveBeenCalledTimes(2))
      expect(vi.mocked(apiUpdatePantryItemWithCleared).mock.calls.map((c) => c[1])).toEqual([{ fillLevel: 'almost_empty' }, { fillLevel: 'full' }])
      expect(currentLevel()).toBe('Full')
      second.resolve(saved('full'))
      await waitFor(() => expect(currentLevel()).toBe('Full'))
    })

    it('a failed earlier pick does not undo a later one, and a failed last pick restores the last confirmed level', async () => {
      const user = userEvent.setup()
      setup([levelItem])
      const first = deferred()
      const second = deferred()
      vi.mocked(apiUpdatePantryItemWithCleared).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
      await pickLevel(user, 'Almost empty')
      await pickLevel(user, 'Full')
      first.reject(new Error('boom'))
      await waitFor(() => expect(apiUpdatePantryItemWithCleared).toHaveBeenCalledTimes(2))
      expect(currentLevel()).toBe('Full')
      second.reject(new Error('boom'))
      await waitFor(() => expect(currentLevel()).toBe('Partially used'))
    })
  })

  describe('wide-table level menu (round 2)', () => {
    async function openLevelMenu(user: ReturnType<typeof userEvent.setup>, name: string) {
      await screen.findAllByRole('button', { name: `Level actions for ${name}` })
      const table = document.querySelector<HTMLElement>('.pantry-table')!
      await user.click(within(table).getByRole('button', { name: `Level actions for ${name}`, hidden: true }))
      return within(screen.getByRole('menu', { hidden: true }))
    }

    it('the always-visible menu on a Fill Level row shows only "Use it up", not Log, Freeze, Edit or Delete', async () => {
      const user = userEvent.setup()
      setup([levelItem])
      const menu = await openLevelMenu(user, 'Olive Oil')
      expect(menu.getByText('Use it up')).toBeInTheDocument()
      for (const label of ['Log', 'Freeze', 'Thaw', 'Edit', 'Delete', 'Track by fill level']) expect(menu.queryByText(label)).not.toBeInTheDocument()
    })

    it('an Exact row gets only "Track by fill level"', async () => {
      const user = userEvent.setup()
      setup([exactItem])
      const menu = await openLevelMenu(user, 'Eggs')
      expect(menu.getByText('Track by fill level')).toBeInTheDocument()
      for (const label of ['Use it up', 'Log', 'Freeze', 'Edit', 'Delete']) expect(menu.queryByText(label)).not.toBeInTheDocument()
    })

    it('a Prepared Meal row gets no level menu', async () => {
      setup([preparedMeal])
      await screen.findAllByRole('button', { name: /^Actions for/ })
      expect(within(document.querySelector<HTMLElement>('.pantry-table')!).queryByRole('button', { name: /^Level actions for/, hidden: true })).not.toBeInTheDocument()
    })
  })
})
