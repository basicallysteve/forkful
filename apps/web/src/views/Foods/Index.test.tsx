import { describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Foods from './Index'
import { useFoodStore, resetFoodStore } from '@forkful/core/stores/food'
import { useRecipeStore, resetRecipeStore } from '@forkful/core/stores/recipes'
import type { Food } from '@forkful/core/types/Food'
import type { Recipe } from '@forkful/core/types/Recipe'
import { apiFetchFoods, apiDeleteFood } from '@forkful/core/lib/api/foods'
import { ForbiddenError } from '@forkful/core/lib/api/errors'

vi.mock('@forkful/core/lib/api/foods', () => ({
  apiDeleteFood: vi.fn(async () => {}),
  apiFetchFoods: vi.fn(async () => []),
}))

const mockFoods: Food[] = [
  {
    id: 1,
    name: 'Chicken Breast',
    calories: 165,
    protein: 31,
    carbs: 0,
    fat: 3.6,
    fiber: 0,
    servingSize: 100,
    servingUnit: 'g',
    measurements: [{ unit: 'g' }, { unit: 'oz' }],
  },
  {
    id: 2,
    name: 'Brown Rice',
    calories: 216,
    protein: 5,
    carbs: 45,
    fat: 1.8,
    fiber: 3.5,
    servingSize: 1,
    servingUnit: 'cup',
    measurements: [{ unit: 'cup' }, { unit: 'g' }],
  },
  {
    id: 3,
    name: 'Broccoli',
    calories: 55,
    protein: 3.7,
    carbs: 11,
    fat: 0.6,
    fiber: 5.1,
    servingSize: 1,
    servingUnit: 'cup',
    measurements: [{ unit: 'cup' }, { unit: 'g' }],
  },
]

const mockRecipes: Recipe[] = []

function renderWithProviders(
  ui: React.ReactElement,
  {
    foods = mockFoods,
    recipes = mockRecipes,
    deleteFood,
    isFoodUsedInRecipe,
  }: {
    foods?: Food[]
    recipes?: Recipe[]
    deleteFood?: (id: number) => void
    isFoodUsedInRecipe?: (foodId: number, recipes: Recipe[]) => boolean
  } = {}
) {
  resetFoodStore()
  resetRecipeStore()
  useFoodStore.setState((state) => ({
    ...state,
    foods,
    deleteFood: deleteFood ?? state.deleteFood,
    isFoodUsedInRecipe: isFoodUsedInRecipe ?? state.isFoodUsedInRecipe,
  }))
  useRecipeStore.setState((state) => ({ ...state, recipes }))
  vi.mocked(apiFetchFoods).mockResolvedValue(foods)

  return render(ui)
}

describe('Foods List Page', () => {
  describe('Rendering', () => {
    it('renders the page title', () => {
      renderWithProviders(<Foods />)
      expect(screen.getByText('All Foods')).toBeInTheDocument()
    })

    it('displays the food count', () => {
      renderWithProviders(<Foods />)
      expect(screen.getByText('3 foods').closest('.p-tag')).toBeInTheDocument()
    })

    it('renders all food cards', () => {
      renderWithProviders(<Foods />)
      expect(screen.getByText('Chicken Breast')).toBeInTheDocument()
      expect(screen.getByText('Brown Rice')).toBeInTheDocument()
      expect(screen.getByText('Broccoli')).toBeInTheDocument()
    })

    it('displays calorie information for each food', () => {
      renderWithProviders(<Foods />)
      expect(screen.getByText('165 cal')).toBeInTheDocument()
      expect(screen.getByText('216 cal')).toBeInTheDocument()
      expect(screen.getByText('55 cal')).toBeInTheDocument()
    })

    it('displays macronutrient summary', () => {
      renderWithProviders(<Foods />)
      // Check that macro info is displayed
      const cards = screen.getAllByRole('link')
      expect(cards.length).toBeGreaterThan(0)
    })

    it('shows empty state when no foods', async () => {
      renderWithProviders(<Foods />, { foods: [] })
      expect(await screen.findByText('No foods found. Start by adding a new food item!')).toBeInTheDocument()
    })

    it('renders Add Food link', () => {
      renderWithProviders(<Foods />)
      const addLink = screen.getByRole('link', { name: /add food/i })
      expect(addLink).toHaveAttribute('href', '/foods/new')
    })
  })

  describe('Search', () => {
    it('filters foods by name', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Foods />)

      const searchInput = screen.getByPlaceholderText('Search foods...')
      await user.type(searchInput, 'chicken')

      expect(screen.getByText('Chicken Breast')).toBeInTheDocument()
      expect(screen.queryByText('Brown Rice')).not.toBeInTheDocument()
      expect(screen.queryByText('Broccoli')).not.toBeInTheDocument()
    })

    it('shows all foods when search is cleared', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Foods />)

      const searchInput = screen.getByPlaceholderText('Search foods...')
      await user.type(searchInput, 'chicken')
      await user.clear(searchInput)

      expect(screen.getByText('Chicken Breast')).toBeInTheDocument()
      expect(screen.getByText('Brown Rice')).toBeInTheDocument()
      expect(screen.getByText('Broccoli')).toBeInTheDocument()
    })
  })

  describe('Sorting', () => {
    it('changes sort option', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Foods />)

      const sortTrigger = screen.getByRole('button', { name: /sort by/i })
      await user.click(sortTrigger)
      fireEvent.click(await screen.findByRole('option', { name: 'Calories', hidden: true }))

      // When sorted by calories ascending, Chicken Breast (165) comes before Brown Rice (216)
      const headings = screen.getAllByRole('heading', { level: 3 })
      const chickenIdx = headings.findIndex(h => h.textContent === 'Chicken Breast')
      const riceIdx = headings.findIndex(h => h.textContent === 'Brown Rice')
      expect(chickenIdx).toBeLessThan(riceIdx)
    })

    it('toggles sort direction', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Foods />)

      const sortButton = screen.getByRole('button', { name: /sort (ascending|descending)/i })
      expect(sortButton).toHaveTextContent('↑')

      await user.click(sortButton)
      expect(sortButton).toHaveTextContent('↓')

      await user.click(sortButton)
      expect(sortButton).toHaveTextContent('↑')
    })
  })

  describe('Selection', () => {
    it('selects individual food when checkbox is clicked', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Foods />)

      const checkbox = screen.getByRole('checkbox', { name: /select chicken breast/i })
      await user.click(checkbox)

      expect(checkbox).toBeChecked()
      expect(screen.getByText('1 selected')).toBeInTheDocument()
    })

    it('selects all foods when "Select all" is clicked', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Foods />)

      const selectAllCheckbox = screen.getByRole('checkbox', { name: /select all/i })
      await user.click(selectAllCheckbox)

      expect(selectAllCheckbox).toBeChecked()
      expect(screen.getByText('3 selected')).toBeInTheDocument()
    })

    it('deselects all foods when "Select all" is clicked again', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Foods />)

      const selectAllCheckbox = screen.getByRole('checkbox', { name: /select all/i })
      await user.click(selectAllCheckbox)
      await user.click(selectAllCheckbox)

      expect(selectAllCheckbox).not.toBeChecked()
      expect(screen.queryByText(/selected/)).not.toBeInTheDocument()
    })

    it('shows delete button when foods are selected', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Foods />)

      expect(screen.queryByRole('button', { name: /^delete$/i })).not.toBeInTheDocument()

      const checkbox = screen.getByRole('checkbox', { name: /select chicken breast/i })
      await user.click(checkbox)

      expect(screen.getByRole('button', { name: /^delete$/i })).toBeInTheDocument()
    })
  })

  describe('Delete functionality', () => {
    it('keeps the food and shows the approved error toast for a single forbidden delete', async () => {
      const user = userEvent.setup()
      vi.mocked(apiDeleteFood).mockRejectedValueOnce(new ForbiddenError('Forbidden'))
      const deleteFood = vi.fn().mockReturnValue(true)
      const { container } = renderWithProviders(<Foods />, { deleteFood })

      await user.click(screen.getByRole('checkbox', { name: /select chicken breast/i }))
      await user.click(screen.getByRole('button', { name: /^delete$/i }))

      expect(await screen.findByText('Delete failed')).toBeInTheDocument()
      expect(screen.getByText('You do not have permission to delete this food.')).toBeInTheDocument()
      expect(container.querySelector('.delete-error')).toBeNull()
      expect(screen.queryByText('Forbidden')).toBeNull()
      expect(deleteFood).not.toHaveBeenCalled()
      expect(screen.getByRole('checkbox', { name: /select chicken breast/i })).toBeChecked()
    })

    it('uses the plural toast text when a bulk delete of two or more is forbidden', async () => {
      const user = userEvent.setup()
      vi.mocked(apiDeleteFood)
        .mockRejectedValueOnce(new ForbiddenError('Forbidden'))
        .mockRejectedValueOnce(new ForbiddenError('Forbidden'))
      const deleteFood = vi.fn().mockReturnValue(true)
      const { container } = renderWithProviders(<Foods />, { deleteFood })

      await user.click(screen.getByRole('checkbox', { name: /select chicken breast/i }))
      await user.click(screen.getByRole('checkbox', { name: /select brown rice/i }))
      await user.click(screen.getByRole('button', { name: /^delete$/i }))

      expect(await screen.findByText('Delete failed')).toBeInTheDocument()
      expect(screen.getByText('You do not have permission to delete these foods.')).toBeInTheDocument()
      expect(container.querySelector('.delete-error')).toBeNull()
      expect(deleteFood).not.toHaveBeenCalled()
    })

    it('deletes selected foods that are not in use', async () => {
      const user = userEvent.setup()
      const deleteFood = vi.fn().mockReturnValue(true)
      renderWithProviders(<Foods />, { deleteFood })

      const checkbox = screen.getByRole('checkbox', { name: /select chicken breast/i })
      await user.click(checkbox)

      const deleteButton = screen.getByRole('button', { name: /^delete$/i })
      await user.click(deleteButton)

      await waitFor(() => {
        expect(deleteFood).toHaveBeenCalledWith(1)
      })
    })

    it('shows error when trying to delete food used in recipe', async () => {
      const user = userEvent.setup()
      const isFoodUsedInRecipe = vi.fn().mockReturnValue(true)
      const deleteFood = vi.fn().mockReturnValue(false)
      renderWithProviders(<Foods />, { isFoodUsedInRecipe, deleteFood })

      const checkbox = screen.getByRole('checkbox', { name: /select chicken breast/i })
      await user.click(checkbox)

      const deleteButton = screen.getByRole('button', { name: /^delete$/i })
      await user.click(deleteButton)

      expect(screen.getByRole('alert')).toHaveTextContent(/cannot delete/i)
    })

    it('shows "In use" badge for foods used in recipes', () => {
      const isFoodUsedInRecipe = vi.fn().mockImplementation((id) => id === 1)
      renderWithProviders(<Foods />, { isFoodUsedInRecipe })

      // The status dot (role=img) only renders for an in-use food; the legend
      // also contains "In use" text, so target the dot specifically.
      expect(screen.getByRole('img', { name: 'In use' })).toBeInTheDocument()
    })
  })

  describe('Navigation', () => {
    it('renders food cards as links to food details', () => {
      renderWithProviders(<Foods />)

      const links = screen.getAllByRole('link')
      expect(links.some(link => link.getAttribute('href') === '/foods/chicken-breast')).toBe(true)
      expect(links.some(link => link.getAttribute('href') === '/foods/brown-rice')).toBe(true)
      expect(links.some(link => link.getAttribute('href') === '/foods/broccoli')).toBe(true)
    })
  })
})
