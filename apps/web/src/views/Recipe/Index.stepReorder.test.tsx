import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Recipe from './Index'
import { resetRecipeStore } from '@forkful/core/stores/recipes'
import { resetFoodStore } from '@forkful/core/stores/food'
import { apiReorderRecipeSteps } from '@forkful/core/lib/api/recipes'
import type { Recipe as RecipeType } from '@forkful/core/types/Recipe'

vi.mock('@forkful/core/lib/api/recipes', () => ({
  apiUpdateRecipe: vi.fn(async (r) => r),
  apiReorderRecipeSteps: vi.fn(async () => undefined),
  apiUpdateRecipeStep: vi.fn(async () => undefined),
}))

// Quill does not run in jsdom; the step content editor is irrelevant here.
vi.mock('primereact/editor', () => ({ Editor: () => <div data-testid="editor" /> }))

const recipe: RecipeType = {
  id: 1,
  shortId: 'aaa11111',
  name: 'Test Stepped Soup',
  meal: 'Dinner',
  description: 'Soup.',
  ingredients: [],
  steps: [
    { id: 11, title: 'Chop', content: 'chop', order: 0 },
    { id: 12, title: 'Boil', content: 'boil', order: 1 },
    { id: 13, title: 'Serve', content: 'serve', order: 2 },
  ],
  date_added: new Date('2025-11-21'),
  date_published: new Date('2025-11-22'),
  isPublic: false,
  nutritionComplete: true,
} as unknown as RecipeType

const titles = () => screen.getAllByLabelText(/^Step \d+ title$/).map((el) => (el as HTMLInputElement).value)

describe('Recipe step reordering', () => {
  let rectSpy: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    resetRecipeStore()
    resetFoodStore()
    vi.mocked(apiReorderRecipeSteps).mockClear()
    vi.mocked(apiReorderRecipeSteps).mockResolvedValue(undefined)
    // jsdom has no layout; stack the step blocks so dnd-kit can tell which is above or below.
    rectSpy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const block = this.closest('.step-sortable')
      const index = block ? Array.from(block.parentElement!.querySelectorAll('.step-sortable')).indexOf(block) : 0
      const top = block ? index * 100 : 0
      return { x: 0, y: top, top, left: 0, right: 300, bottom: top + 80, width: 300, height: 80, toJSON: () => ({}) } as DOMRect
    })
  })
  afterEach(() => rectSpy.mockRestore())

  it('gives every step a keyboard-focusable drag handle with an accessible name', () => {
    render(<Recipe recipe={recipe} isEditing canEdit />)
    for (const n of [1, 2, 3]) {
      const handle = screen.getByRole('button', { name: `Reorder step ${n}` })
      expect(handle.tabIndex).toBeGreaterThanOrEqual(0)
    }
  })

  it('shows no drag handles outside edit mode', () => {
    render(<Recipe recipe={recipe} canEdit />)
    expect(screen.queryByRole('button', { name: /^Reorder step/ })).not.toBeInTheDocument()
  })

  it('reorders with the keyboard and calls the API once with the new id order', async () => {
    const user = userEvent.setup()
    render(<Recipe recipe={recipe} isEditing canEdit />)
    screen.getByRole('button', { name: 'Reorder step 1' }).focus()
    await user.keyboard(' ')
    await user.keyboard('{ArrowDown}')
    await user.keyboard(' ')
    await waitFor(() => expect(titles()).toEqual(['Boil', 'Chop', 'Serve']))
    expect(apiReorderRecipeSteps).toHaveBeenCalledTimes(1)
    expect(apiReorderRecipeSteps).toHaveBeenCalledWith('aaa11111', [12, 11, 13])
  })

  it('does not call the API when a keyboard drag is cancelled', async () => {
    const user = userEvent.setup()
    render(<Recipe recipe={recipe} isEditing canEdit />)
    screen.getByRole('button', { name: 'Reorder step 1' }).focus()
    await user.keyboard(' ')
    await user.keyboard('{ArrowDown}')
    await user.keyboard('{Escape}')
    expect(titles()).toEqual(['Chop', 'Boil', 'Serve'])
    expect(apiReorderRecipeSteps).not.toHaveBeenCalled()
  })

  it('rolls back the order and shows an error when the save fails', async () => {
    vi.mocked(apiReorderRecipeSteps).mockRejectedValueOnce(new Error('boom'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const user = userEvent.setup()
    render(<Recipe recipe={recipe} isEditing canEdit />)
    screen.getByRole('button', { name: 'Reorder step 3' }).focus()
    await user.keyboard(' ')
    await user.keyboard('{ArrowUp}')
    await user.keyboard(' ')
    await waitFor(() => expect(apiReorderRecipeSteps).toHaveBeenCalledWith('aaa11111', [11, 13, 12]))
    await waitFor(() => expect(titles()).toEqual(['Chop', 'Boil', 'Serve']))
    expect(await screen.findByText('Could not reorder steps')).toBeInTheDocument()
  })

  it('keeps the up and down buttons working', async () => {
    const user = userEvent.setup()
    render(<Recipe recipe={recipe} isEditing canEdit />)
    const second = screen.getAllByLabelText(/^Step \d+ title$/)[1].closest('.step-block') as HTMLElement
    await user.click(within(second).getByRole('button', { name: 'Move step down' }))
    await waitFor(() => expect(titles()).toEqual(['Chop', 'Serve', 'Boil']))
    expect(apiReorderRecipeSteps).toHaveBeenCalledTimes(1)
    expect(apiReorderRecipeSteps).toHaveBeenCalledWith('aaa11111', [11, 13, 12])
  })

  describe('overlapping saves', () => {
    const down = async (user: ReturnType<typeof userEvent.setup>, title: string) => {
      const block = screen.getByDisplayValue(title).closest('.step-block') as HTMLElement
      await user.click(within(block).getByRole('button', { name: 'Move step down' }))
    }

    it('sends saves one at a time, in order', async () => {
      let resolveFirst!: () => void
      vi.mocked(apiReorderRecipeSteps).mockImplementationOnce(() => new Promise<void>((r) => { resolveFirst = r }))
      const user = userEvent.setup()
      render(<Recipe recipe={recipe} isEditing canEdit />)
      await down(user, 'Chop')
      await down(user, 'Chop')
      expect(apiReorderRecipeSteps).toHaveBeenCalledTimes(1)
      resolveFirst()
      await waitFor(() => expect(apiReorderRecipeSteps).toHaveBeenCalledTimes(2))
      expect(apiReorderRecipeSteps).toHaveBeenLastCalledWith('aaa11111', [12, 13, 11])
    })

    it('keeps the later drop and in-flight title edits when the first save fails', async () => {
      let rejectFirst!: (e: Error) => void
      vi.mocked(apiReorderRecipeSteps).mockImplementationOnce(() => new Promise<void>((_, rej) => { rejectFirst = rej }))
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const user = userEvent.setup()
      render(<Recipe recipe={recipe} isEditing canEdit />)
      await down(user, 'Chop')
      await down(user, 'Chop')
      await user.type(screen.getByDisplayValue('Serve'), '!')
      rejectFirst(new Error('boom'))
      await waitFor(() => expect(apiReorderRecipeSteps).toHaveBeenCalledTimes(2))
      await waitFor(() => expect(titles()).toEqual(['Boil', 'Serve!', 'Chop']))
    })

    it('rolls back only the order, not title edits, when the last save fails', async () => {
      let rejectFirst!: (e: Error) => void
      vi.mocked(apiReorderRecipeSteps).mockImplementationOnce(() => new Promise<void>((_, rej) => { rejectFirst = rej }))
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const user = userEvent.setup()
      render(<Recipe recipe={recipe} isEditing canEdit />)
      await down(user, 'Chop')
      await user.type(screen.getByDisplayValue('Serve'), '!')
      rejectFirst(new Error('boom'))
      await waitFor(() => expect(titles()).toEqual(['Chop', 'Boil', 'Serve!']))
    })
  })
})
