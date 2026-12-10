import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react'
import EditLogEntryDialog from './EditLogEntryDialog'
import { ApiError } from '@forkful/core/lib/api/errors'
import type { Food } from '@forkful/core/types/Food'
import type { FoodLogEntry } from '@forkful/core/types/FoodLogEntry'
import type { PantryItem } from '@forkful/core/types/PantryItem'

const { apiUpdateFoodLogEntry, apiFetchPantryItem, apiFetchPantryItems } = vi.hoisted(() => ({
  apiUpdateFoodLogEntry: vi.fn(),
  apiFetchPantryItem: vi.fn(),
  apiFetchPantryItems: vi.fn(),
}))
vi.mock('@forkful/core/lib/api/foodLog', () => ({ apiUpdateFoodLogEntry }))
vi.mock('@forkful/core/lib/api/pantry', () => ({ apiFetchPantryItem, apiFetchPantryItems }))

// 100 kcal, 10 g protein, 20 g carbs, 1 g fat per 100 g.
const oats: Food = {
  id: 1, name: 'Rolled oats', calories: 100, protein: 10, carbs: 20, fat: 1, fiber: 2,
  servingSize: 100, servingUnit: 'g', measurements: [{ unit: 'g' }, { unit: 'kg' }],
}

function entry(over: Partial<FoodLogEntry> = {}): FoodLogEntry {
  return {
    id: 5, sourceType: 'food', foodId: 1, food: oats, productId: null, product: null, nameSnapshot: 'Rolled oats',
    nutritionStatus: 'complete', amount: 200, unit: 'g', calories: 200, protein: 20, carbs: 40, fat: 2, fiber: 4,
    logDate: '2026-12-08', mealSlot: 'Breakfast', pantryItemId: null, dateAdded: new Date(2026, 11, 8, 8), ...over,
  }
}

function pantryItem(size: number, over: Partial<PantryItem> = {}): PantryItem {
  return { id: 9, currentSize: { size, unit: 'g' }, fillLevel: null, ...over } as PantryItem
}

const onHide = vi.fn()
const onSaved = vi.fn()
const onDelete = vi.fn()

function open(e: FoodLogEntry | null = entry()) {
  return render(<EditLogEntryDialog entry={e} mealSlots={['Breakfast', 'Lunch']} onHide={onHide} onSaved={onSaved} onDelete={onDelete} />)
}

const setAmount = (value: string) => fireEvent.change(screen.getByLabelText('Amount'), { target: { value } })
const review = () => fireEvent.click(screen.getByRole('button', { name: 'Review changes' }))

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  onHide.mockReset()
  onSaved.mockReset()
  onDelete.mockReset()
  apiUpdateFoodLogEntry.mockReset().mockImplementation(async (id: number, data: object) => ({ ...entry(), ...data, id, clearedPantryItems: [], levelChanges: [] }))
  apiFetchPantryItem.mockReset().mockResolvedValue(null)
  apiFetchPantryItems.mockReset().mockResolvedValue([])
})

describe('EditLogEntryDialog step 1', () => {
  it('renders nothing without an entry', () => {
    open(null)
    expect(screen.queryByText('Edit log entry')).toBeNull()
  })

  it('shows the food, what was logged, the editable fields and the actions', () => {
    open()
    expect(screen.getByText('Edit log entry')).toBeTruthy()
    expect(screen.getByText('Rolled oats')).toBeTruthy()
    expect(screen.getByText('Logged Tue, Dec 8 · Breakfast')).toBeTruthy()
    expect(screen.getByText('To change the food itself, delete this entry and log it again.')).toBeTruthy()
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('200')
    expect((screen.getByLabelText('Log date') as HTMLInputElement).value).toBe('2026-12-08')
    for (const name of ['Cancel', 'Review changes', 'Delete']) expect(screen.getByRole('button', { name })).toBeTruthy()
  })

  it('names the pantry in the subline for an entry taken from it', () => {
    open(entry({ pantryItemId: 9 }))
    expect(screen.getByText('Logged Tue, Dec 8 · Breakfast · took 200 g from Pantry')).toBeTruthy()
  })

  it('keeps Review changes off until something changes', () => {
    open()
    expect((screen.getByRole('button', { name: 'Review changes' }) as HTMLButtonElement).disabled).toBe(true)
    setAmount('250')
    expect((screen.getByRole('button', { name: 'Review changes' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it.each([['zero', '0'], ['negative', '-2'], ['empty', ''], ['non-numeric', 'abc'], ['over the maximum', '2000000']])(
    'keeps Review changes off for an amount that is %s',
    (_name, value) => {
      open()
      setAmount(value)
      expect((screen.getByRole('button', { name: 'Review changes' }) as HTMLButtonElement).disabled).toBe(true)
    },
  )

  it('shows the hint for zero and keeps Review changes off even when the date also changed', () => {
    open()
    fireEvent.change(screen.getByLabelText('Log date'), { target: { value: '2026-12-09' } })
    setAmount('0')
    expect(screen.getByText('Must be above 0')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Review changes' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('puts focus on the Amount field when the dialog opens', async () => {
    open()
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Amount')))
  })

  it('Cancel closes without saving', () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onHide).toHaveBeenCalled()
    expect(apiUpdateFoodLogEntry).not.toHaveBeenCalled()
  })

  it('Delete hands the entry to the screen', () => {
    const e = entry()
    open(e)
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(onDelete).toHaveBeenCalledWith(e)
  })
})

describe('EditLogEntryDialog saves slot and date without a confirm step', () => {
  it('saves a changed date straight away, sending only that field', async () => {
    open()
    fireEvent.change(screen.getByLabelText('Log date'), { target: { value: '2026-12-09' } })
    review()
    await waitFor(() => expect(apiUpdateFoodLogEntry).toHaveBeenCalledWith(5, { logDate: '2026-12-09' }))
    expect(screen.queryByText('Update this entry?')).toBeNull()
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    expect(onHide).toHaveBeenCalled()
  })
})

describe('EditLogEntryDialog confirm step', () => {
  it('shows before and after macros from the food\'s current nutrition when the amount changes', async () => {
    open()
    setAmount('300')
    review()
    expect(await screen.findByText('Update this entry?')).toBeTruthy()
    expect(screen.getByText('Rolled oats · 200 g → 300 g')).toBeTruthy()
    expect(screen.getByText('New macros use the food\'s current nutrition.')).toBeTruthy()
    const calories = screen.getByRole('row', { name: /Calories/ })
    expect(within(calories).getByText('200')).toBeTruthy()
    expect(within(calories).getByText('300')).toBeTruthy()
    const protein = screen.getByRole('row', { name: /Protein/ })
    expect(within(protein).getByText('20 g')).toBeTruthy()
    expect(within(protein).getByText('30 g')).toBeTruthy()
    expect(apiUpdateFoodLogEntry).not.toHaveBeenCalled()
  })

  it('Back returns to the edit step and changes nothing', async () => {
    open()
    setAmount('300')
    review()
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }))
    expect(screen.getByText('Edit log entry')).toBeTruthy()
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('300')
    expect(apiUpdateFoodLogEntry).not.toHaveBeenCalled()
  })

  it('Save changes sends the new amount and reports the saved entry', async () => {
    open()
    setAmount('300')
    review()
    fireEvent.click(await screen.findByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(apiUpdateFoodLogEntry).toHaveBeenCalledWith(5, { amount: 300 }))
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    expect(onSaved.mock.calls[0][0].amount).toBe(300)
    expect(onHide).toHaveBeenCalled()
  })

  it('stays open with an error when the save fails', async () => {
    apiUpdateFoodLogEntry.mockRejectedValue(new Error('boom'))
    open()
    setAmount('300')
    review()
    fireEvent.click(await screen.findByRole('button', { name: 'Save changes' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Could not save this change.')
    expect(onSaved).not.toHaveBeenCalled()
    expect(onHide).not.toHaveBeenCalled()
  })
})

describe('EditLogEntryDialog pantry', () => {
  const taken = () => entry({ pantryItemId: 9 })

  async function toConfirm(amount: string) {
    setAmount(amount)
    // Review waits for the pantry read to settle, so the option never pops in late.
    await waitFor(() => expect((screen.getByRole('button', { name: 'Review changes' }) as HTMLButtonElement).disabled).toBe(false))
    review()
    await screen.findByText('Update this entry?')
  }

  it('offers "Also update pantry", ticked, with what will be taken', async () => {
    apiFetchPantryItems.mockResolvedValue([pantryItem(450)])
    open(taken())
    await toConfirm('300')
    const box = await screen.findByRole('checkbox', { name: /Also update pantry/ })
    expect((box as HTMLInputElement).checked).toBe(true)
    expect(screen.getByText('Take 100 g more Rolled oats (Pantry: 450 g → 350 g)')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(apiUpdateFoodLogEntry).toHaveBeenCalledWith(5, { amount: 300, updatePantry: true }))
  })

  it('says how much goes back when the amount is lowered', async () => {
    apiFetchPantryItems.mockResolvedValue([pantryItem(450)])
    open(taken())
    await toConfirm('100')
    await screen.findByRole('checkbox', { name: /Also update pantry/ })
    expect(screen.getByText('Put 100 g back (Pantry: 450 g → 550 g)')).toBeTruthy()
  })

  it('leaves the pantry out of the save when unticked', async () => {
    apiFetchPantryItems.mockResolvedValue([pantryItem(450)])
    open(taken())
    await toConfirm('300')
    fireEvent.click(await screen.findByRole('checkbox', { name: /Also update pantry/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(apiUpdateFoodLogEntry).toHaveBeenCalledWith(5, { amount: 300, updatePantry: false }))
  })

  it('takes what is left and warns when the pantry is short', async () => {
    apiFetchPantryItems.mockResolvedValue([pantryItem(40)])
    open(taken())
    await toConfirm('300')
    await screen.findByRole('checkbox', { name: /Also update pantry/ })
    expect(screen.getByText('Take the 40 g that\'s left (Pantry: 40 g → 0 g)')).toBeTruthy()
    expect(screen.getByText('Only 40 g was in the pantry, so 60 g won\'t come out of it.')).toBeTruthy()
  })

  it('says so, with no checkbox, when the pantry item is gone', async () => {
    apiFetchPantryItems.mockResolvedValue([])
    open(taken())
    await toConfirm('300')
    expect(await screen.findByText('This pantry item no longer exists, so nothing in the pantry changes.')).toBeTruthy()
    expect(screen.queryByRole('checkbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(apiUpdateFoodLogEntry).toHaveBeenCalledTimes(1))
    expect(apiUpdateFoodLogEntry.mock.calls[0][1].updatePantry).toBeFalsy()
  })

  it('shows a note instead of a checkbox for a Fill Level item', async () => {
    apiFetchPantryItems.mockResolvedValue([pantryItem(500, { fillLevel: 'full' })])
    open(taken())
    await toConfirm('300')
    expect(await screen.findByText('This pantry item tracks how full it is, so nothing in the pantry changes.')).toBeTruthy()
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('looks the pantry item up in the list, once, so a deleted item does not make a failing request', async () => {
    apiFetchPantryItems.mockResolvedValue([pantryItem(450)])
    open(taken())
    await toConfirm('300')
    expect(apiFetchPantryItems).toHaveBeenCalledTimes(1)
    expect(apiFetchPantryItem).not.toHaveBeenCalled()
  })

  it('keeps Review changes off until the pantry read settles', async () => {
    let resolve: (items: PantryItem[]) => void = () => {}
    apiFetchPantryItems.mockReturnValue(new Promise<PantryItem[]>((r) => { resolve = r }))
    open(taken())
    setAmount('300')
    expect((screen.getByRole('button', { name: 'Review changes' }) as HTMLButtonElement).disabled).toBe(true)
    resolve([pantryItem(450)])
    await waitFor(() => expect((screen.getByRole('button', { name: 'Review changes' }) as HTMLButtonElement).disabled).toBe(false))
    review()
    expect(await screen.findByRole('checkbox', { name: /Also update pantry/ })).toBeTruthy()
  })

  it('says the pantry could not be checked when the read fails, and leaves the pantry out of the save', async () => {
    apiFetchPantryItems.mockRejectedValue(new Error('boom'))
    open(taken())
    await toConfirm('300')
    expect(await screen.findByText("We couldn't check the pantry, so nothing in the pantry changes.")).toBeTruthy()
    expect(screen.queryByRole('checkbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(apiUpdateFoodLogEntry).toHaveBeenCalledTimes(1))
    expect(apiUpdateFoodLogEntry.mock.calls[0][1]).toEqual({ amount: 300 })
  })

  describe('Try again after a failed pantry read', () => {
    const FAILED = "We couldn't check the pantry, so nothing in the pantry changes."
    const tryAgain = () => screen.getByRole('button', { name: 'Try again' }) as HTMLButtonElement
    const saveBtn = () => screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement

    async function failedConfirm() {
      apiFetchPantryItems.mockReset().mockRejectedValueOnce(new Error('boom'))
      open(taken())
      await toConfirm('300')
      await screen.findByText(FAILED)
    }

    it('offers a Try again button next to the failure note', async () => {
      await failedConfirm()
      expect(tryAgain().type).toBe('button')
    })

    it('re-reads the pantry once on click, shows "Checking the pantry…" and keeps Save changes off while it is pending', async () => {
      await failedConfirm()
      let resolve: (items: PantryItem[]) => void = () => {}
      apiFetchPantryItems.mockReturnValue(new Promise<PantryItem[]>((r) => { resolve = r }))
      fireEvent.click(tryAgain())
      expect(apiFetchPantryItems).toHaveBeenCalledTimes(2)
      expect(screen.getByText('Checking the pantry…')).toBeTruthy()
      expect(screen.queryByText(FAILED)).toBeNull()
      expect(saveBtn().disabled).toBe(true)
      resolve([pantryItem(450)])
      await screen.findByRole('checkbox', { name: /Also update pantry/ })
      expect(saveBtn().disabled).toBe(false)
    })

    it('replaces the message with the pantry checkbox when the reload succeeds', async () => {
      await failedConfirm()
      apiFetchPantryItems.mockResolvedValue([pantryItem(450)])
      fireEvent.click(tryAgain())
      expect(await screen.findByRole('checkbox', { name: /Also update pantry/ })).toBeTruthy()
      expect(screen.queryByText(FAILED)).toBeNull()
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    })

    it('shows the failure message and Try again again when the reload fails too', async () => {
      await failedConfirm()
      apiFetchPantryItems.mockRejectedValue(new Error('still down'))
      fireEvent.click(tryAgain())
      expect(await screen.findByText(FAILED)).toBeTruthy()
      expect(tryAgain()).toBeTruthy()
      expect(apiFetchPantryItems).toHaveBeenCalledTimes(2)
    })

    it('keeps one status region, empty when idle, whose text becomes "Checking the pantry…" so it is announced', async () => {
      await failedConfirm()
      const region = screen.getByRole('status')
      expect(region.textContent).toBe('')
      let resolve: (items: PantryItem[]) => void = () => {}
      apiFetchPantryItems.mockReturnValue(new Promise<PantryItem[]>((r) => { resolve = r }))
      fireEvent.click(tryAgain())
      expect(screen.getByRole('status')).toBe(region)
      expect(region.textContent).toBe('Checking the pantry…')
      resolve([pantryItem(450)])
      await screen.findByRole('checkbox', { name: /Also update pantry/ })
      expect(screen.getByRole('status')).toBe(region)
      expect(region.textContent).toBe('')
    })

    it('moves focus to the status region while reloading, then to the checkbox when it appears', async () => {
      await failedConfirm()
      let resolve: (items: PantryItem[]) => void = () => {}
      apiFetchPantryItems.mockReturnValue(new Promise<PantryItem[]>((r) => { resolve = r }))
      fireEvent.click(tryAgain())
      expect(document.activeElement).toBe(screen.getByRole('status'))
      resolve([pantryItem(450)])
      const box = await screen.findByRole('checkbox', { name: /Also update pantry/ })
      await waitFor(() => expect(document.activeElement).toBe(box))
    })

    it('puts focus back on Try again when the reload fails again', async () => {
      await failedConfirm()
      apiFetchPantryItems.mockRejectedValue(new Error('still down'))
      fireEvent.click(tryAgain())
      await screen.findByText(FAILED)
      await waitFor(() => expect(document.activeElement).toBe(tryAgain()))
    })
  })

  it('shows no pantry option, and does not read the pantry, for an entry that took nothing from it', async () => {
    open(entry())
    await toConfirm('300')
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(apiFetchPantryItems).not.toHaveBeenCalled()
  })
})

describe('EditLogEntryDialog save failures', () => {
  async function failSave(err: unknown) {
    apiUpdateFoodLogEntry.mockRejectedValue(err)
    open()
    setAmount('300')
    review()
    fireEvent.click(await screen.findByRole('button', { name: 'Save changes' }))
    return (await screen.findByRole('alert')).textContent
  }

  it('says to check the connection only for a network failure', async () => {
    expect(await failSave(new ApiError({ status: 0, kind: 'network', message: 'Failed to fetch' }))).toBe('Could not save. Check your connection and try again.')
  })

  it('shows the server message for a 400', async () => {
    expect(await failSave(new ApiError({ status: 400, kind: 'invalid', message: 'That amount is too large' }))).toBe('That amount is too large')
  })

  it('does not blame the connection for a server error or an unknown one', async () => {
    expect(await failSave(new ApiError({ status: 500, kind: 'server', message: 'boom' }))).toBe('Could not save this change.')
  })
})

describe('EditLogEntryDialog orphan', () => {
  it('disables amount and unit when the food was deleted, but slot, date and delete still work', async () => {
    open(entry({ food: null }))
    expect((screen.getByLabelText('Amount') as HTMLInputElement).disabled).toBe(true)
    expect(screen.getByText('Amount can\'t be changed because this food was deleted. Slot, date and delete still work.')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Log date'), { target: { value: '2026-12-09' } })
    review()
    await waitFor(() => expect(apiUpdateFoodLogEntry).toHaveBeenCalledWith(5, { logDate: '2026-12-09' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(onDelete).toHaveBeenCalled()
  })
})
