import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Store from './Store'
import { resetRecipeStore } from '@forkful/core/stores/recipes'
import { resetFoodStore } from '@forkful/core/stores/food'

vi.mock('@forkful/core/lib/api/recipes', () => ({
  apiCreateRecipe: vi.fn(),
}))

vi.mock('@forkful/core/lib/api/foods', () => ({
  apiFetchFoods: vi.fn(async () => []),
  apiCreateFood: vi.fn(),
}))

const NAME_HINT = 'Add a name to save'
const MEAL_HINT = 'Choose a meal to save'
const DESCRIPTION_HINT = 'Add a description to save'

const NAME_PLACEHOLDER = 'e.g. Smoky chipotle chili'
const DESCRIPTION_PLACEHOLDER = 'Describe flavors, prep time, or serving ideas.'

describe('Recipe form: why is Save disabled?', () => {
  beforeEach(() => {
    resetFoodStore()
    resetRecipeStore()
  })

  it('does not shout at a brand-new empty form', () => {
    render(<Store />)
    expect(screen.queryByText(NAME_HINT)).not.toBeInTheDocument()
    expect(screen.queryByText(MEAL_HINT)).not.toBeInTheDocument()
    expect(screen.queryByText(DESCRIPTION_HINT)).not.toBeInTheDocument()
  })

  it('marks name, meal and description as required', () => {
    render(<Store />)
    expect(screen.getByPlaceholderText(NAME_PLACEHOLDER)).toBeRequired()
    expect(screen.getByRole('radiogroup', { name: /meal/i })).toHaveAttribute('aria-required', 'true')
    expect(screen.getByRole('group', { name: /description/i })).toBeInTheDocument()
    // Visually hidden text for screen readers next to each visible asterisk.
    expect(screen.getAllByText('(required)')).toHaveLength(3)
  })

  it('shows hints for the other two missing fields once the name is typed, linked via aria-describedby', async () => {
    const user = userEvent.setup()
    render(<Store />)
    await user.type(screen.getByPlaceholderText(NAME_PLACEHOLDER), 'Chili')

    expect(screen.queryByText(NAME_HINT)).not.toBeInTheDocument()
    const mealHint = screen.getByText(MEAL_HINT)
    const descriptionHint = screen.getByText(DESCRIPTION_HINT)
    expect(screen.getByRole('radiogroup', { name: /meal/i })).toHaveAttribute('aria-describedby', expect.stringContaining(mealHint.id))
    expect(screen.getByRole('group', { name: /description/i })).toHaveAttribute('aria-describedby', expect.stringContaining(descriptionHint.id))
    expect(screen.getByRole('button', { name: /save recipe/i })).toBeDisabled()
  })

  it('shows the name hint when the name is cleared again after editing', async () => {
    const user = userEvent.setup()
    render(<Store />)
    const name = screen.getByPlaceholderText(NAME_PLACEHOLDER)
    await user.type(name, 'Chili')
    await user.clear(name)
    const hint = screen.getByText(NAME_HINT)
    expect(name).toHaveAttribute('aria-describedby', expect.stringContaining(hint.id))
  })

  it('removes each hint as its field is filled and enables Save when all are filled', async () => {
    const user = userEvent.setup()
    render(<Store />)
    await user.type(screen.getByPlaceholderText(NAME_PLACEHOLDER), 'Chili')

    await user.click(screen.getByRole('radio', { name: /dinner/i }))
    expect(screen.queryByText(MEAL_HINT)).not.toBeInTheDocument()
    expect(screen.getByText(DESCRIPTION_HINT)).toBeInTheDocument()

    await user.type(screen.getByPlaceholderText(DESCRIPTION_PLACEHOLDER), 'Smoky and slow')
    expect(screen.queryByText(DESCRIPTION_HINT)).not.toBeInTheDocument()
    expect(screen.queryByText(NAME_HINT)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /save recipe/i })).not.toBeDisabled()
  })
})
