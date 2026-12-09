import { describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { cloneElement } from 'react'
import Recipe from './Index'
import { useRecipeStore, resetRecipeStore } from '@forkful/core/stores/recipes'
import { useFoodStore, resetFoodStore } from '@forkful/core/stores/food'
import type { Recipe as RecipeType } from '@forkful/core/types/Recipe'
import type { Food } from '@forkful/core/types/Food'
import { apiUpdateRecipe } from '@forkful/core/lib/api/recipes'
import { ForbiddenError, UnauthorizedError } from '@forkful/core/lib/api/errors'

vi.mock('@forkful/core/lib/api/recipes', () => ({
  apiUpdateRecipe: vi.fn(async (r) => r),
}))

// Mock foods
const mockFoods: Food[] = [
  { id: 1, name: 'Ham', calories: 75, protein: 5, carbs: 1, fat: 6, fiber: 0, servingSize: 1, servingUnit: 'slice', measurements: [{ unit: 'slice' }, { unit: 'oz' }, { unit: 'g' }] },
  { id: 2, name: 'Cheese', calories: 100, protein: 7, carbs: 0, fat: 8, fiber: 0, servingSize: 1, servingUnit: 'slice', measurements: [{ unit: 'slice' }, { unit: 'oz' }, { unit: 'g' }] },
  { id: 3, name: 'Bread', calories: 100, protein: 3, carbs: 20, fat: 1, fiber: 2, servingSize: 1, servingUnit: 'slice', measurements: [{ unit: 'slice' }, { unit: 'loaf' }] },
  { id: 4, name: 'Spaghetti', calories: 350, protein: 13, carbs: 71, fat: 2, fiber: 3, servingSize: 100, servingUnit: 'g', measurements: [{ unit: 'g' }, { unit: 'oz' }, { unit: 'cup' }] },
  { id: 5, name: 'Tomato', calories: 20, protein: 1, carbs: 4, fat: 0, fiber: 1, servingSize: 1, servingUnit: 'piece', measurements: [{ unit: 'piece' }, { unit: 'g' }] },
]

const mockRecipe: RecipeType = {
  id: 1,
  shortId: 'aaa11111',
  name: 'Ham and Cheese Sandwich',
  meal: 'Lunch',
  description: 'A delicious sandwich made with ham and cheese.',
  ingredients: [
    { food: mockFoods[0], quantity: 2, calories: 150, servingUnit: 'slice' },
    { food: mockFoods[1], quantity: 1, calories: 100, servingUnit: 'slice' },
  ],
  steps: [],
  date_added: new Date('2025-11-21'),
  date_published: new Date('2025-11-22'),
  isPublic: false,
  nutritionComplete: true,
}

const mockRecipes: RecipeType[] = [
  mockRecipe,
  {
    id: 2,
    shortId: 'bbb22222',
    name: 'Spaghetti Bolognese',
    meal: 'Dinner',
    description: 'A classic Italian pasta dish.',
    ingredients: [
      { food: mockFoods[3], quantity: 100, calories: 350, servingUnit: 'g' },
    ],
    steps: [],
    date_added: new Date('2025-12-01'),
    date_published: new Date('2025-12-02'),
    isPublic: false,
    nutritionComplete: true,
  },
]

function renderWithStores(
  ui: React.ReactElement,
  {
    recipes = mockRecipes,
    foods = mockFoods,
  }: {
    recipes?: RecipeType[]
    foods?: Food[]
  } = {}
) {
  resetRecipeStore()
  resetFoodStore()
  useRecipeStore.setState((state) => ({ ...state, recipes }))
  useFoodStore.setState((state) => ({ ...state, foods }))

  const existingFoods = (ui.props as { foods?: Food[] }).foods
  const uiWithProps = cloneElement(ui as React.ReactElement<{ foods?: Food[] }>, { foods: existingFoods ?? foods })
  return render(uiWithProps)
}

describe('Recipe View Page', () => {
  describe('Viewing Recipe', () => {
    it('renders the recipe name', () => {
      renderWithStores(<Recipe recipe={mockRecipe} />)
      expect(screen.getByRole('heading', { name: 'Ham and Cheese Sandwich' })).toBeInTheDocument()
    })

    it('renders the recipe description', () => {
      renderWithStores(<Recipe recipe={mockRecipe} />)
      expect(screen.getByText('A delicious sandwich made with ham and cheese.')).toBeInTheDocument()
    })

    it('renders HTML description safely in view mode', () => {
      const htmlRecipe = { ...mockRecipe, description: '<p>Rich <strong>bolognese</strong> sauce.</p>' }
      const { container } = renderWithStores(<Recipe recipe={htmlRecipe} />)
      const descriptionEl = container.querySelector('.recipe-description')
      expect(descriptionEl).not.toBeNull()
      expect(descriptionEl?.querySelector('strong')).not.toBeNull()
      expect(descriptionEl?.textContent).toContain('bolognese')
    })

    it('displays meal category', () => {
      renderWithStores(<Recipe recipe={mockRecipe} />)
      expect(screen.getByText('Lunch')).toBeInTheDocument()
    })

    it('renders a source attribution link for an imported recipe', () => {
      const imported = { ...mockRecipe, sourceUrl: 'https://cooking.example.com/r/1', sourceName: 'Example Cooking' }
      renderWithStores(<Recipe recipe={imported} />)
      const link = screen.getByRole('link', { name: /example cooking/i })
      expect(link).toHaveAttribute('href', 'https://cooking.example.com/r/1')
      expect(link).toHaveAttribute('target', '_blank')
      expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'))
    })

    it('falls back to the hostname when the imported recipe has no source name', () => {
      const imported = { ...mockRecipe, sourceUrl: 'https://www.example.com/r/1', sourceName: null }
      renderWithStores(<Recipe recipe={imported} />)
      expect(screen.getByRole('link', { name: /example\.com/i })).toBeInTheDocument()
    })

    it('shows no source attribution for a non-imported recipe', () => {
      renderWithStores(<Recipe recipe={mockRecipe} />)
      expect(screen.queryByText(/^Source:/)).not.toBeInTheDocument()
    })

    it('displays ingredient count', () => {
      renderWithStores(<Recipe recipe={mockRecipe} />)
      expect(screen.getByText('2 ingredients')).toBeInTheDocument()
    })

    it('displays all ingredients in the table', () => {
      renderWithStores(<Recipe recipe={mockRecipe} />)
      expect(screen.getByText('Ham')).toBeInTheDocument()
      expect(screen.getByText('Cheese')).toBeInTheDocument()
    })

    it('displays ingredient quantities', () => {
      renderWithStores(<Recipe recipe={mockRecipe} />)
      expect(screen.getByText('2 slice')).toBeInTheDocument()
      expect(screen.getByText('1 slice')).toBeInTheDocument()
    })

    it('displays total calories', () => {
      renderWithStores(<Recipe recipe={mockRecipe} />)
      expect(screen.getByText('250 calories')).toBeInTheDocument()
    })

    it('renders back link to all recipes', () => {
      renderWithStores(<Recipe recipe={mockRecipe} />)
      const backLink = screen.getByRole('link', { name: /all recipes/i })
      expect(backLink).toHaveAttribute('href', '/recipes')
    })

    it('displays Edit button in view mode', () => {
      renderWithStores(<Recipe recipe={mockRecipe} />)
      expect(screen.getByRole('button', { name: /edit/i })).toBeInTheDocument()
    })

    it('displays Copy Recipe button in view mode', () => {
      renderWithStores(<Recipe recipe={mockRecipe} />)
      expect(screen.getByRole('button', { name: /copy recipe/i })).toBeInTheDocument()
    })
  })

  describe('Editing Recipe', () => {
    it('enters edit mode when isEditing prop is true', () => {
      renderWithStores(<Recipe recipe={mockRecipe} isEditing={true} />)
      expect(screen.getByRole('textbox', { name: /recipe name/i })).toBeInTheDocument()
    })

    it('enters edit mode when Edit button is clicked', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)

      await user.click(screen.getByRole('button', { name: /edit/i }))

      expect(screen.getByRole('textbox', { name: /recipe name/i })).toBeInTheDocument()
    })

    it('displays name input with current recipe name in edit mode', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)

      await user.click(screen.getByRole('button', { name: /edit/i }))

      const nameInput = screen.getByRole('textbox', { name: /recipe name/i })
      expect(nameInput).toHaveValue('Ham and Cheese Sandwich')
    })

    it('displays description textarea in edit mode', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)

      await user.click(screen.getByRole('button', { name: /edit/i }))

      const descriptionInput = screen.getByRole('textbox', { name: /recipe description/i })
      expect(descriptionInput).toHaveValue('A delicious sandwich made with ham and cheese.')
    })

    it('displays meal select in edit mode', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)

      await user.click(screen.getByRole('button', { name: /edit/i }))

      const mealSelect = screen.getByRole('combobox', { name: /meal type/i })
      expect(mealSelect).toHaveValue('Lunch')
    })

    it('displays Save and Cancel buttons in edit mode', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)

      await user.click(screen.getByRole('button', { name: /edit/i }))

      expect(screen.getByRole('button', { name: /save/i })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /cancel/i })).toBeInTheDocument()
    })

    it('allows editing recipe name', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)

      await user.click(screen.getByRole('button', { name: /edit/i }))

      const nameInput = screen.getByRole('textbox', { name: /recipe name/i })
      await user.clear(nameInput)
      await user.type(nameInput, 'Turkey Sandwich')

      expect(nameInput).toHaveValue('Turkey Sandwich')
    })

    it('allows editing recipe description', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)

      await user.click(screen.getByRole('button', { name: /edit/i }))

      const descriptionInput = screen.getByRole('textbox', { name: /recipe description/i })
      await user.clear(descriptionInput)
      await user.type(descriptionInput, 'A new description')

      expect(descriptionInput).toHaveValue('A new description')
    })

    it('allows changing meal type', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)

      await user.click(screen.getByRole('button', { name: /edit/i }))

      const mealSelect = screen.getByRole('combobox', { name: /meal type/i })
      await user.clear(mealSelect)
      await user.type(mealSelect, 'Dinner')

      expect(mealSelect).toHaveValue('Dinner')
    })

    it('displays autocomplete with food options when editing ingredient', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)

      await user.click(screen.getByRole('button', { name: /edit/i }))

      // The autocomplete should be visible and contain the food name
      const ingredientInput = screen.getByLabelText('Ingredient 1 name')
      expect(ingredientInput).toHaveValue('Ham')
      
      // Click to open suggestions
      await user.click(ingredientInput)
      
      // Should show autocomplete suggestions
      expect(screen.getByRole('listbox')).toBeInTheDocument()
    })

    it('allows editing ingredient quantity', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)

      await user.click(screen.getByRole('button', { name: /edit/i }))

      const quantityInputs = screen.getAllByRole('spinbutton', { name: /ingredient \d+ quantity/i })
      await user.clear(quantityInputs[0])
      await user.type(quantityInputs[0], '5')

      expect(quantityInputs[0]).toHaveValue('5')
    })

    it('explains a disabled Save when an ingredient quantity is invalid, and clears it when fixed (#322)', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)
      await user.click(screen.getByRole('button', { name: /edit/i }))
      expect(screen.queryByText('Fix the ingredient amounts to save')).not.toBeInTheDocument()

      const qty = screen.getAllByRole('spinbutton', { name: /ingredient \d+ quantity/i })[0]
      await user.clear(qty)
      await user.type(qty, '0')
      await user.tab()

      const save = screen.getByRole('button', { name: /^save$/i })
      expect(save).toBeDisabled()
      const hint = screen.getByText('Fix the ingredient amounts to save')
      expect(save).toHaveAttribute('aria-describedby', expect.stringContaining(hint.id))

      const fixed = screen.getAllByRole('spinbutton', { name: /ingredient \d+ quantity/i })[0]
      await user.clear(fixed)
      await user.type(fixed, '2')
      await user.tab()
      expect(screen.queryByText('Fix the ingredient amounts to save')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: /^save$/i })).toBeEnabled()
    })

    it('typing over a quantity replaces it instead of appending (#247)', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)
      await user.click(screen.getByRole('button', { name: /edit/i }))

      const qty = screen.getAllByRole('spinbutton', { name: /ingredient \d+ quantity/i })[0]
      await user.click(qty)
      await user.keyboard('4')

      expect(qty).toHaveValue('4')
      expect(screen.getByText('400 calories')).toBeInTheDocument()
    })

    it('accepts fractions in the quantity box like the new-recipe editor (#247)', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)
      await user.click(screen.getByRole('button', { name: /edit/i }))

      const qty = screen.getAllByRole('spinbutton', { name: /ingredient \d+ quantity/i })[0]
      await user.click(qty)
      await user.keyboard('1/2')

      // Ham 0.5 * 75 = 38 (rounded) + Cheese 100
      expect(screen.getByText('138 calories')).toBeInTheDocument()
    })

    it('does not accept a huge quantity: calories never balloon (#247)', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)
      await user.click(screen.getByRole('button', { name: /edit/i }))

      const qty = screen.getAllByRole('spinbutton', { name: /ingredient \d+ quantity/i })[0]
      await user.click(qty)
      await user.keyboard('999999999')
      expect(qty).toHaveAttribute('aria-invalid', 'true')
      expect(screen.queryByText(/\d{2},\d{3},\d{3}/)).not.toBeInTheDocument()
      await user.tab()
      expect(qty).toHaveValue('9999')
      expect(screen.queryByText(/\d{2},\d{3},\d{3}/)).not.toBeInTheDocument()
    })

    it('does not save an invalid (zero or blank) quantity (#247)', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)
      await user.click(screen.getByRole('button', { name: /edit/i }))

      const qty = screen.getAllByRole('spinbutton', { name: /ingredient \d+ quantity/i })[0]
      const save = screen.getByRole('button', { name: /^save$/i })
      expect(save).toBeEnabled()
      await user.click(qty)
      await user.keyboard('0')
      expect(save).toBeDisabled()
      await user.clear(qty)
      expect(save).toBeDisabled()
      await user.keyboard('3')
      expect(save).toBeEnabled()
    })

    it('shows why an over-cap quantity is invalid while typing (#247)', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)
      await user.click(screen.getByRole('button', { name: /edit/i }))

      const qty = screen.getAllByRole('spinbutton', { name: /ingredient \d+ quantity/i })[0]
      await user.click(qty)
      await user.keyboard('999999999')
      expect(screen.getByText('Maximum is 9999')).toBeVisible()
    })

    it('a blank quantity stays blank and counts as 0 calories (#247)', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)
      await user.click(screen.getByRole('button', { name: /edit/i }))

      const qty = screen.getAllByRole('spinbutton', { name: /ingredient \d+ quantity/i })[0]
      await user.clear(qty)
      expect(qty).toHaveValue('')
      expect(screen.getByText('100 calories')).toBeInTheDocument()
    })

    it('updates calories when quantity changes for existing ingredient', async () => {
      const user = userEvent.setup()
      // Provide existing ingredients with per-unit calories (75 calories per unit for Ham)
      renderWithStores(<Recipe recipe={mockRecipe} />)

      await user.click(screen.getByRole('button', { name: /edit/i }))

      // Initial calories should be 250 (150 + 100)
      expect(screen.getByText('250 calories')).toBeInTheDocument()

      // Change Ham quantity from 2 to 4
      const quantityInputs = screen.getAllByRole('spinbutton', { name: /ingredient \d+ quantity/i })
      await user.clear(quantityInputs[0])
      await user.type(quantityInputs[0], '4')

      // Calories should update: Ham (4 * 75 = 300) + Cheese (100) = 400
      expect(screen.getByText('400 calories')).toBeInTheDocument()
    })

    describe('ingredient calories match the server (#306)', () => {
      const base = { protein: 0, carbs: 0, fat: 0, fiber: 0 }
      const cases: { name: string; food: Food; unit: string; typed: string; expected: string }[] = [
        { name: 'grams', food: { id: 20, name: 'Pasta', ...base, calories: 350, servingSize: 100, servingUnit: 'g', measurements: [{ unit: 'g' }] }, unit: 'g', typed: '200', expected: '700 calories' },
        { name: 'ounces', food: { id: 21, name: 'Pasta', ...base, calories: 350, servingSize: 100, servingUnit: 'g', measurements: [{ unit: 'g' }] }, unit: 'oz', typed: '4', expected: '397 calories' },
        { name: 'a gram-calibrated slice', food: { id: 22, name: 'Loaf', ...base, calories: 70, servingSize: 28, servingUnit: 'g', measurements: [{ unit: 'g' }, { unit: 'slice', gramsPerUnit: 28 }] }, unit: 'slice', typed: '3', expected: '210 calories' },
        { name: 'an ml-calibrated scoop', food: { id: 23, name: 'Powder', ...base, calories: 400, servingSize: 100, servingUnit: 'g', density: 0.5, measurements: [{ unit: 'g' }, { unit: 'scoop', mlPerUnit: 60 }] }, unit: 'scoop', typed: '2', expected: '240 calories' },
        { name: 'a density cross-category unit', food: { id: 24, name: 'Oil', ...base, calories: 200, servingSize: 100, servingUnit: 'g', density: 0.8, measurements: [{ unit: 'g' }] }, unit: 'ml', typed: '250', expected: '400 calories' },
        { name: 'an uncalibrated unit (0, per the glossary)', food: { id: 25, name: 'Widget', ...base, calories: 50, servingSize: 1, servingUnit: 'piece', measurements: [{ unit: 'piece' }, { unit: 'box' }] }, unit: 'box', typed: '2', expected: '0 calories' },
        { name: 'a food with a zero serving size (never Infinity or NaN)', food: { id: 26, name: 'Broken', ...base, calories: 50, servingSize: 0, servingUnit: 'g', measurements: [{ unit: 'g' }] }, unit: 'g', typed: '5', expected: '0 calories' },
      ]

      it.each(cases)('shows the server calories for $name after a quantity edit', async ({ food, unit, typed, expected }) => {
        const user = userEvent.setup()
        const recipe: RecipeType = { ...mockRecipe, ingredients: [{ food, quantity: 1, calories: 999, servingUnit: unit }] }
        renderWithStores(<Recipe recipe={recipe} />, { recipes: [recipe], foods: [food] })
        await user.click(screen.getByRole('button', { name: /edit/i }))

        const qty = screen.getByRole('spinbutton', { name: /ingredient 1 quantity/i })
        await user.clear(qty)
        await user.type(qty, typed)

        expect(screen.getByText(expected)).toBeInTheDocument()
        expect(screen.queryByText(/Infinity|NaN/)).not.toBeInTheDocument()
      })
    })

    it('saves changes when Save button is clicked', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)

      await user.click(screen.getByRole('button', { name: /edit/i }))

      const nameInput = screen.getByRole('textbox', { name: /recipe name/i })
      await user.clear(nameInput)
      await user.type(nameInput, 'Updated Sandwich')

      await user.click(screen.getByRole('button', { name: /save/i }))

      await waitFor(() => {
        const updatedRecipes = useRecipeStore.getState().recipes
        expect(updatedRecipes.find(r => r.id === 1)?.name).toBe('Updated Sandwich')
      })
    })

    it('exits edit mode after saving', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)

      await user.click(screen.getByRole('button', { name: /edit/i }))
      await user.click(screen.getByRole('button', { name: /save/i }))

      await waitFor(() => {
        expect(screen.queryByRole('textbox', { name: /recipe name/i })).not.toBeInTheDocument()
      })
      expect(screen.getByRole('button', { name: /edit/i })).toBeInTheDocument()
    })

    it('cancels changes when Cancel button is clicked', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)

      await user.click(screen.getByRole('button', { name: /edit/i }))

      const nameInput = screen.getByRole('textbox', { name: /recipe name/i })
      await user.clear(nameInput)
      await user.type(nameInput, 'Changed Name')

      await user.click(screen.getByRole('button', { name: /cancel/i }))

      expect(screen.getByRole('heading', { name: 'Ham and Cheese Sandwich' })).toBeInTheDocument()
    })

    it('exits edit mode after cancelling', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)

      await user.click(screen.getByRole('button', { name: /edit/i }))
      await user.click(screen.getByRole('button', { name: /cancel/i }))

      expect(screen.queryByRole('textbox', { name: /recipe name/i })).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: /edit/i })).toBeInTheDocument()
    })
  })

  describe('Managing Ingredients', () => {
    it('displays Remove button for each ingredient in edit mode', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)

      await user.click(screen.getByRole('button', { name: /edit/i }))

      expect(screen.getByRole('button', { name: /remove ham/i })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /remove cheese/i })).toBeInTheDocument()
    })

    it('removes ingredient when Remove button is clicked', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)

      await user.click(screen.getByRole('button', { name: /edit/i }))
      await user.click(screen.getByRole('button', { name: /remove ham/i }))

      // After removing Ham, only Cheese should remain
      expect(screen.queryByLabelText('Ingredient 1 name')).toHaveValue('Cheese')
      expect(screen.queryByLabelText('Ingredient 2 name')).not.toBeInTheDocument()
    })

    it('displays Add Ingredient button in edit mode', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)

      await user.click(screen.getByRole('button', { name: /edit/i }))

      expect(screen.getByRole('button', { name: /add ingredient/i })).toBeInTheDocument()
    })

    it('adds an existing ingredient and updates calories', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)

      await user.click(screen.getByRole('button', { name: /edit/i }))

      // Add ingredient - defaults to first food (Ham with 75 cal)
      await user.click(screen.getByRole('button', { name: /add ingredient/i }))
      
      // Should now have 3 ingredients
      expect(screen.getByLabelText('Ingredient 3 name')).toBeInTheDocument()
      
      // New ingredient starts empty (0 cal) — user picks food via FoodSearch
      expect(await screen.findByText('250 calories')).toBeInTheDocument()

      // Save the recipe
      await user.click(screen.getByRole('button', { name: /save/i }))
      
      await waitFor(() => {
        const updatedRecipes = useRecipeStore.getState().recipes
        const updatedRecipe = updatedRecipes.find(r => r.id === mockRecipe.id)
        expect(updatedRecipe?.ingredients).toHaveLength(3)
      })
    })

    it('adds an ingredient row even when the local food catalog is empty', async () => {
      const user = userEvent.setup()
      // The catalog now loads lazily, so edit mode can begin before any local foods are present.
      // FoodSearch is server-backed, so the row can still be added and populated.
      renderWithStores(<Recipe recipe={mockRecipe} />, { foods: [] })

      await user.click(screen.getByRole('button', { name: /edit/i }))
      await user.click(screen.getByRole('button', { name: /add ingredient/i }))

      expect(await screen.findByLabelText('Ingredient 3 name')).toBeInTheDocument()
    })

    it('does not stack a second empty row while an unpicked placeholder exists', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)

      await user.click(screen.getByRole('button', { name: /edit/i }))
      await user.click(screen.getByRole('button', { name: /add ingredient/i }))
      expect(await screen.findByLabelText('Ingredient 3 name')).toBeInTheDocument()

      // The row is still an unpicked placeholder (food id 0), so a second add is a no-op.
      await user.click(screen.getByRole('button', { name: /add ingredient/i }))
      expect(screen.queryByLabelText('Ingredient 4 name')).not.toBeInTheDocument()
    })
  })

  describe('Copy Recipe Functionality', () => {
    it('displays Copy Recipe button', () => {
      renderWithStores(<Recipe recipe={mockRecipe} />)
      expect(screen.getByRole('button', { name: /copy recipe/i })).toBeInTheDocument()
    })

    it('logs message when Copy Recipe button is clicked (placeholder)', async () => {
      const user = userEvent.setup()
      const consoleSpy = vi.spyOn(console, 'log')
      renderWithStores(<Recipe recipe={mockRecipe} />)

      await user.click(screen.getByRole('button', { name: /copy recipe/i }))

      expect(consoleSpy).toHaveBeenCalledWith('Copy recipe clicked:', 'Ham and Cheese Sandwich')
      consoleSpy.mockRestore()
    })
  })

  describe('canEdit Prop', () => {
    it('hides Edit button when canEdit is false', () => {
      renderWithStores(<Recipe recipe={mockRecipe} canEdit={false} />)
      expect(screen.queryByRole('button', { name: /edit/i })).not.toBeInTheDocument()
    })

    it('shows Edit button when canEdit is true (default)', () => {
      renderWithStores(<Recipe recipe={mockRecipe} />)
      expect(screen.getByRole('button', { name: /edit/i })).toBeInTheDocument()
    })

    it('does not enter edit mode with isEditing=true when canEdit is false', () => {
      renderWithStores(<Recipe recipe={mockRecipe} isEditing={true} canEdit={false} />)
      expect(screen.queryByRole('textbox', { name: /recipe name/i })).not.toBeInTheDocument()
    })

    it('still shows Copy Recipe button when canEdit is false', () => {
      renderWithStores(<Recipe recipe={mockRecipe} canEdit={false} />)
      expect(screen.getByRole('button', { name: /copy recipe/i })).toBeInTheDocument()
    })
  })

  describe('Published Date Display', () => {
    it('displays published date text for published recipes', () => {
      renderWithStores(<Recipe recipe={mockRecipe} />)
      expect(screen.getByText(/published/i)).toBeInTheDocument()
    })

    it('displays Unpublished for recipes without date_published', () => {
      const unpublishedRecipe = { ...mockRecipe, date_published: null }
      renderWithStores(<Recipe recipe={unpublishedRecipe} />)
      expect(screen.getByText('Unpublished')).toBeInTheDocument()
    })
  })

  describe('Publishing / Unpublishing', () => {
    it('publishes the recipe and sets date_published when Publish is clicked', async () => {
      const user = userEvent.setup()
      const unpublishedRecipe = { ...mockRecipe, date_published: null }

      renderWithStores(<Recipe recipe={unpublishedRecipe} />)

      await user.click(screen.getByRole('button', { name: /publish/i }))

      await waitFor(() => {
        const updatedRecipes = useRecipeStore.getState().recipes
        const updatedRecipe = updatedRecipes.find(r => r.id === unpublishedRecipe.id)
        expect(updatedRecipe?.date_published).toBeInstanceOf(Date)
      })
    })

    it('unpublishes the recipe when Unpublish is clicked', async () => {
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)

      await user.click(screen.getByRole('button', { name: /unpublish/i }))

      await waitFor(() => {
        const updatedRecipes = useRecipeStore.getState().recipes
        const updatedRecipe = updatedRecipes.find(r => r.id === mockRecipe.id)
        expect(updatedRecipe?.date_published).toBeNull()
      })
    })
  })

  describe('Error handling', () => {
    async function failSave(err: unknown) {
      vi.mocked(apiUpdateRecipe).mockRejectedValueOnce(err)
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)
      await user.click(screen.getByRole('button', { name: /edit/i }))
      await user.click(screen.getByRole('button', { name: /save/i }))
      await screen.findByText('Could not save changes')
    }

    it('shows a connection message and keeps edit mode on network failure', async () => {
      await failSave(new TypeError('Failed to fetch'))
      expect(screen.getByText(/check your connection and try again/i)).toBeInTheDocument()
      expect(screen.queryByText(/permission/i)).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: /save/i })).toBeInTheDocument()
    })

    it('shows a sign-in message on 401', async () => {
      await failSave(new UnauthorizedError())
      expect(screen.getByText(/sign in/i)).toBeInTheDocument()
      expect(screen.queryByText(/permission/i)).not.toBeInTheDocument()
    })

    it('shows the permission message only on 403', async () => {
      await failSave(new ForbiddenError())
      expect(screen.getByText(/permission/i)).toBeInTheDocument()
    })

    it('shows a retry message on 5xx', async () => {
      await failSave(Object.assign(new Error('Failed to update recipe'), { status: 500 }))
      expect(screen.getByText(/check your connection and try again/i)).toBeInTheDocument()
      expect(screen.queryByText(/permission/i)).not.toBeInTheDocument()
    })

    it('does not claim a permission problem when publish fails on the network', async () => {
      vi.mocked(apiUpdateRecipe).mockRejectedValueOnce(new TypeError('Failed to fetch'))
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={{ ...mockRecipe, date_published: null }} />)
      await user.click(screen.getByRole('button', { name: /publish/i }))
      await screen.findByText('Could not publish recipe')
      expect(screen.queryByText(/permission/i)).not.toBeInTheDocument()
    })

    it('shows an error toast when save fails', async () => {
      vi.mocked(apiUpdateRecipe).mockRejectedValueOnce(new Error('Forbidden'))
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)

      await user.click(screen.getByRole('button', { name: /edit/i }))
      await user.click(screen.getByRole('button', { name: /save/i }))

      expect(await screen.findByText('Could not save changes')).toBeInTheDocument()
    })

    it('shows an error toast and rolls back when publish fails', async () => {
      vi.mocked(apiUpdateRecipe).mockRejectedValueOnce(new Error('Forbidden'))
      const user = userEvent.setup()
      const unpublishedRecipe = { ...mockRecipe, date_published: null }
      renderWithStores(<Recipe recipe={unpublishedRecipe} />)

      await user.click(screen.getByRole('button', { name: /publish/i }))

      expect(await screen.findByText('Could not publish recipe')).toBeInTheDocument()
      await waitFor(() => {
        expect(useRecipeStore.getState().recipes.find(r => r.id === mockRecipe.id)?.date_published).toBeNull()
      })
    })

    it('shows an error toast and rolls back when unpublish fails', async () => {
      vi.mocked(apiUpdateRecipe).mockRejectedValueOnce(new Error('Forbidden'))
      const user = userEvent.setup()
      renderWithStores(<Recipe recipe={mockRecipe} />)

      await user.click(screen.getByRole('button', { name: /unpublish/i }))

      expect(await screen.findByText('Could not unpublish recipe')).toBeInTheDocument()
      await waitFor(() => {
        expect(useRecipeStore.getState().recipes.find(r => r.id === mockRecipe.id)?.date_published).toBeInstanceOf(Date)
      })
    })

    it('shows an error toast and rolls back when visibility toggle fails', async () => {
      vi.mocked(apiUpdateRecipe).mockRejectedValueOnce(new Error('Forbidden'))
      const user = userEvent.setup()
      const publicRecipe = { ...mockRecipe, isPublic: true, nutritionComplete: true }
      renderWithStores(<Recipe recipe={publicRecipe} canEdit={true} />)

      await user.click(screen.getByRole('button', { name: /make private/i }))

      expect(await screen.findByText('Could not change visibility')).toBeInTheDocument()
      await waitFor(() => {
        expect(useRecipeStore.getState().recipes.find(r => r.id === mockRecipe.id)?.isPublic).toBe(true)
      })
    })
  })

  describe('Signup Wall (gated)', () => {
    // A summary-only Recipe as produced by getRecipeSummaryByShortId: ingredients
    // and steps withheld (empty), with ingredientCount kept for the summary header.
    const gatedRecipe: RecipeType = {
      id: 3,
      shortId: 'ccc33333',
      name: 'Korean Beef Bowls',
      meal: 'Dinner',
      description: 'A savoury weeknight favourite.',
      ingredients: [],
      ingredientCount: 8,
      steps: [],
      isPublic: true,
      nutritionComplete: true,
    }

    it('renders the summary and the Signup Wall CTAs', () => {
      renderWithStores(<Recipe recipe={gatedRecipe} gated isLoggedIn={false} />)
      expect(screen.getByText('Korean Beef Bowls')).toBeInTheDocument()
      expect(screen.getByText('Join the waitlist to see the full recipe')).toBeInTheDocument()
      expect(screen.queryByText('Create a free account to see the full recipe')).not.toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Join the waitlist' })).toBeInTheDocument()
      expect(screen.queryByRole('link', { name: 'Create a free account' })).not.toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Log in' })).toBeInTheDocument()
    })

    it('teases the withheld content without leaking exact counts', () => {
      renderWithStores(<Recipe recipe={gatedRecipe} gated isLoggedIn={false} />)
      expect(
        screen.getByText('Ingredients and steps unlock when your invite arrives.'),
      ).toBeInTheDocument()
      expect(screen.queryByText(/free once you sign up/i)).not.toBeInTheDocument()
    })

    it('does not render the Steps section when gated', () => {
      renderWithStores(<Recipe recipe={gatedRecipe} gated isLoggedIn={false} />)
      expect(screen.queryByRole('heading', { name: 'Steps' })).not.toBeInTheDocument()
    })

    it('links "Join the waitlist" to /waitlist', () => {
      renderWithStores(<Recipe recipe={gatedRecipe} gated isLoggedIn={false} />)
      expect(screen.getByRole('link', { name: 'Join the waitlist' })).toHaveAttribute('href', '/waitlist')
    })

    it('keeps the Log in link pointing back to the current recipe via callbackUrl', () => {
      renderWithStores(<Recipe recipe={gatedRecipe} gated isLoggedIn={false} />)
      expect(screen.getByRole('link', { name: 'Log in' })).toHaveAttribute('href', expect.stringContaining('callbackUrl='))
    })
  })

  describe('Nutrition totals (#439)', () => {
    const grams: Food = { id: 10, name: 'Test Grams', calories: 100, protein: 5, carbs: 10, fat: 3, fiber: 0, servingSize: 100, servingUnit: 'g', measurements: [] }
    const sliced: Food = { id: 11, name: 'Test Sliced', calories: 100, protein: 5, carbs: 10, fat: 3, fiber: 0, servingSize: 100, servingUnit: 'g', measurements: [{ unit: 'slice', gramsPerUnit: 10 }] }

    function nutritionValue(label: string) {
      const row = screen.getByText(label, { selector: 'dt' }).closest('.nutrition-row')
      return row?.querySelector('dd')?.textContent
    }

    it('scales macros by the ingredient unit, not the raw quantity (3 slice of 10 g is 30 g)', () => {
      const recipe: RecipeType = {
        ...mockRecipe,
        serves: null,
        ingredients: [
          { food: grams, quantity: 200, calories: 200, servingUnit: 'g' },
          { food: sliced, quantity: 3, calories: 30, servingUnit: 'slice' },
        ],
      }
      renderWithStores(<Recipe recipe={recipe} />, { foods: [grams, sliced] })
      // 200 g + 30 g of P5/C10/F3 per 100 g: protein 11.5, carbs 23, fat 6.9
      expect(nutritionValue('Protein')).toBe('12g')
      expect(nutritionValue('Carbs')).toBe('23g')
      expect(nutritionValue('Fat')).toBe('7g')
    })

    it('does not show 0g when a small-unit ingredient still carries macros (per serving)', () => {
      const recipe: RecipeType = {
        ...mockRecipe,
        serves: 2,
        ingredients: [{ food: sliced, quantity: 4, calories: 40, servingUnit: 'slice' }],
      }
      renderWithStores(<Recipe recipe={recipe} />, { foods: [grams, sliced] })
      // 40 g: protein 2, carbs 4, fat 1.2; per serving of 2: 1, 2, 0.6
      expect(nutritionValue('Protein')).toBe('1g')
      expect(nutritionValue('Carbs')).toBe('2g')
      expect(nutritionValue('Fat')).toBe('1g')
    })
  })
})
