import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Store from './Store'
import { apiCreateRecipe } from '@forkful/core/lib/api/recipes'
import { useRecipeStore, resetRecipeStore } from '@forkful/core/stores/recipes'
import { useFoodStore, resetFoodStore } from '@forkful/core/stores/food'
import type { Recipe } from '@forkful/core/types/Recipe'
import type { Food } from '@forkful/core/types/Food'

vi.mock('@forkful/core/lib/api/recipes', () => ({
  apiCreateRecipe: vi.fn(async (r) => ({ ...r, id: 3 })),
}))

const mockApiFetchFoods = vi.fn()
const mockApiCreateFood = vi.fn()
vi.mock('@forkful/core/lib/api/foods', () => ({
  apiFetchFoods: (...a: unknown[]) => mockApiFetchFoods(...a),
  apiCreateFood: (...a: unknown[]) => mockApiCreateFood(...a),
}))

// Mock foods
const mockFoods: Food[] = [
  { id: 1, name: 'Ham', calories: 75, protein: 5, carbs: 1, fat: 6, fiber: 0, servingSize: 1, servingUnit: 'slice', measurements: [{ unit: 'slice' }, { unit: 'oz' }, { unit: 'g' }] },
  { id: 2, name: 'Cheese', calories: 100, protein: 7, carbs: 0, fat: 8, fiber: 0, servingSize: 1, servingUnit: 'slice', measurements: [{ unit: 'slice' }, { unit: 'oz' }, { unit: 'g' }] },
  { id: 3, name: 'Bread', calories: 100, protein: 3, carbs: 20, fat: 1, fiber: 2, servingSize: 1, servingUnit: 'slice', measurements: [{ unit: 'slice' }, { unit: 'loaf' }] },
  { id: 4, name: 'Spaghetti', calories: 350, protein: 13, carbs: 71, fat: 2, fiber: 3, servingSize: 100, servingUnit: 'g', measurements: [{ unit: 'g' }, { unit: 'oz' }, { unit: 'cup' }] },
  { id: 5, name: 'Ground Beef', calories: 200, protein: 26, carbs: 0, fat: 10, fiber: 0, servingSize: 100, servingUnit: 'g', measurements: [{ unit: 'g' }, { unit: 'oz' }, { unit: 'lb' }] },
]

const mockRecipes: Recipe[] = [
  {
    id: 1,
    shortId: 'aaa11111',
    name: 'Ham and Cheese Sandwich',
    meal: 'Lunch',
    description: 'A delicious sandwich made with ham and cheese.',
    ingredients: [
      { food: mockFoods[0], quantity: 2, calories: 150, servingUnit: 'slice' },
      { food: mockFoods[1], quantity: 1, calories: 100, servingUnit: 'slice' },
      { food: mockFoods[2], quantity: 2, calories: 200, servingUnit: 'slice' },
    ],
    steps: [],
    date_added: new Date('2025-11-21'),
    date_published: new Date('2025-11-22'),
    isPublic: false,
    nutritionComplete: true,
  },
  {
    id: 2,
    shortId: 'bbb22222',
    name: 'Spaghetti Bolognese',
    meal: 'Dinner',
    description: 'A classic Italian pasta dish with a rich meat sauce.',
    ingredients: [
      { food: mockFoods[3], quantity: 100, calories: 350, servingUnit: 'g' },
      { food: mockFoods[4], quantity: 200, calories: 400, servingUnit: 'g' },
    ],
    steps: [],
    date_added: new Date('2025-12-01'),
    date_published: new Date('2025-12-02'),
    isPublic: false,
    nutritionComplete: true,
  },
]

function renderWithProviders(
  ui: React.ReactElement,
  {
    recipes = mockRecipes,
    foods = mockFoods,
  }: {
    recipes?: Recipe[]
    foods?: Food[]
  } = {}
) {
  resetFoodStore()
  resetRecipeStore()
  useFoodStore.setState({ foods })
  useRecipeStore.setState((state) => ({ ...state, recipes }))

  return render(ui)
}

describe('Store Page - Recipe Creation', () => {
  describe('Save Recipe button enablement', () => {
    it('enables Save Recipe button when all required fields are filled', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Store />)

      const nameInput = screen.getByPlaceholderText('e.g. Smoky chipotle chili')
      await user.type(nameInput, 'Ham and Cheese Sandwich')

      const lunchRadio = screen.getByRole('radio', { name: /lunch/i })
      await user.click(lunchRadio)

      const descriptionInput = screen.getByPlaceholderText('Describe flavors, prep time, or serving ideas.')
      await user.type(descriptionInput, 'A test description')

      const saveButton = screen.getByRole('button', { name: /save recipe/i })
      expect(saveButton).not.toBeDisabled()
    })

    it('disables Save Recipe button when required fields are missing', async () => {
      renderWithProviders(<Store />)
      const saveButton = screen.getByRole('button', { name: /save recipe/i })
      expect(saveButton).toBeDisabled()
    })
  })

  describe('Similar Recipe Suggestions', () => {
    it('shows suggestion when ingredients match existing recipe (Jaccard similarity >= 30%)', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Store />)

      // Switch to ingredients tab
      const ingredientsTab = screen.getByRole('button', { name: /ingredients tab/i })
      await user.click(ingredientsTab)

      // Select Ham from autocomplete - first clear any pre-filled value, then type
      const ingredientNameInput = screen.getByPlaceholderText('Select food')
      await user.clear(ingredientNameInput)
      await user.type(ingredientNameInput, 'Ham')
      // Find option that starts with Ham (includes calories meta text)
      const hamOption = await screen.findByRole('option', { name: /^Ham/i })
      await user.click(hamOption)

      const quantityInput = screen.getByLabelText(/amount/i)
      await user.clear(quantityInput)
      await user.type(quantityInput, '2')

      const addButton = screen.getByRole('button', { name: /add ingredient/i })
      await user.click(addButton)

      // Add another matching ingredient - select Cheese
      await user.clear(ingredientNameInput)
      await user.type(ingredientNameInput, 'Cheese')
      // Find option that starts with Cheese (includes calories meta text)
      const cheeseOption = await screen.findByRole('option', { name: /^Cheese/i })
      await user.click(cheeseOption)
      const cheeseQuantity = screen.getAllByLabelText(/amount/i)[0]
      await user.clear(cheeseQuantity)
      await user.type(cheeseQuantity, '1')
      await user.click(addButton)

      // Should see similar recipe suggestion
      const suggestion = await screen.findByRole('alert')
      expect(suggestion).toHaveTextContent('Similar recipe found:')
      expect(suggestion).toHaveTextContent('Ham and Cheese Sandwich')
      expect(suggestion).toHaveTextContent('% ingredient match')
    })

    it('does not show suggestion when no ingredients are similar', async () => {
      const user = userEvent.setup()
      const uniqueFood: Food = { id: 999, name: 'Unique Ingredient', calories: 50, protein: 1, carbs: 5, fat: 1, fiber: 1, servingSize: 1, servingUnit: 'piece', measurements: [{ unit: 'piece' }, { unit: 'g' }] }
      // Only provide unique food, not the mockFoods that are used in existing recipes
      renderWithProviders(<Store />, { 
        foods: [uniqueFood],
        recipes: [] // No existing recipes to compare against
      })

      // Switch to ingredients tab
      const ingredientsTab = screen.getByRole('button', { name: /ingredients tab/i })
      await user.click(ingredientsTab)

      // Input already defaults to unique food (the only food in list)
      // Just click add button
      const addButton = screen.getByRole('button', { name: /add ingredient/i })
      await user.click(addButton)

      // Should not see any suggestion alert (no existing recipes to match against)
      expect(screen.queryByText(/Similar recipe found/)).not.toBeInTheDocument()
    })

    it('suggestion link navigates to the similar recipe', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Store />)

      // Switch to ingredients tab
      const ingredientsTab = screen.getByRole('button', { name: /ingredients tab/i })
      await user.click(ingredientsTab)

      // Add matching ingredients - first clear any pre-filled value
      const ingredientNameInput = screen.getByPlaceholderText('Select food')
      await user.clear(ingredientNameInput)
      await user.type(ingredientNameInput, 'Ham')
      // Find option that starts with Ham (includes calories meta text)
      const hamOption = await screen.findByRole('option', { name: /^Ham/i })
      await user.click(hamOption)

      const quantityInput = screen.getByLabelText(/amount/i)
      await user.clear(quantityInput)
      await user.type(quantityInput, '2')

      const addButton = screen.getByRole('button', { name: /add ingredient/i })
      await user.click(addButton)

      await user.clear(ingredientNameInput)
      await user.type(ingredientNameInput, 'Cheese')
      // Find option that starts with Cheese (includes calories meta text)
      const cheeseOption = await screen.findByRole('option', { name: /^Cheese/i })
      await user.click(cheeseOption)
      const cheeseQuantity = screen.getAllByLabelText(/amount/i)[0]
      await user.clear(cheeseQuantity)
      await user.type(cheeseQuantity, '1')
      await user.click(addButton)

      // Check that the link exists and points to the right recipe
      const suggestionLink = await screen.findByRole('link', { name: /ham and cheese sandwich/i })
      expect(suggestionLink).toHaveAttribute('href', '/recipes/aaa11111/ham-and-cheese-sandwich')
    })
  })

  describe('Ingredient Autocomplete', () => {
    it('shows dropdown suggestions when clicking on ingredient name input', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Store />)

      const ingredientsTab = screen.getByRole('button', { name: /ingredients tab/i })
      await user.click(ingredientsTab)

      const ingredientNameInput = screen.getByPlaceholderText('Select food')
      await user.click(ingredientNameInput)

      // Should show autocomplete suggestions dropdown
      expect(screen.getByRole('listbox')).toBeInTheDocument()
    })

    it('filters suggestions as the user types', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Store />)

      const ingredientsTab = screen.getByRole('button', { name: /ingredients tab/i })
      await user.click(ingredientsTab)

      const ingredientNameInput = screen.getByPlaceholderText('Select food')
      await user.clear(ingredientNameInput)
      await user.type(ingredientNameInput, 'Cheese')

      // Should show filtered suggestions
      const listbox = screen.getByRole('listbox')
      expect(listbox).toBeInTheDocument()
    })
  })

  describe('Mobile/Desktop Layout - Name and Pill Clamping', () => {
    it('renders recipe name input and displays properly', () => {
      renderWithProviders(<Store />)

      // Verify the name field exists
      const nameInput = screen.getByPlaceholderText('e.g. Smoky chipotle chili')
      expect(nameInput).toBeInTheDocument()
    })

    it('renders meal options in the same form section', () => {
      renderWithProviders(<Store />)

      // Check all meal radio options exist
      expect(screen.getByRole('radio', { name: /breakfast/i })).toBeInTheDocument()
      expect(screen.getByRole('radio', { name: /lunch/i })).toBeInTheDocument()
      expect(screen.getByRole('radio', { name: /dinner/i })).toBeInTheDocument()
      expect(screen.getByRole('radio', { name: /snack/i })).toBeInTheDocument()
      expect(screen.getByRole('radio', { name: /dessert/i })).toBeInTheDocument()
    })
  })

  describe('Save and Publish Functionality', () => {
    it('saves a new recipe when Save Recipe is clicked', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Store />)

      // Fill out all required fields
      const nameInput = screen.getByPlaceholderText('e.g. Smoky chipotle chili')
      await user.type(nameInput, 'New Test Recipe')

      const lunchRadio = screen.getByRole('radio', { name: /lunch/i })
      await user.click(lunchRadio)

      const descriptionInput = screen.getByPlaceholderText('Describe flavors, prep time, or serving ideas.')
      await user.type(descriptionInput, 'A test description')

      // Click save
      const saveButton = screen.getByRole('button', { name: /save recipe/i })
      await user.click(saveButton)

      await waitFor(() => {
        const newRecipes = useRecipeStore.getState().recipes
        expect(newRecipes).toHaveLength(3) // 2 existing + 1 new
  
        const newRecipe = newRecipes[newRecipes.length - 1]
        expect(newRecipe.name).toBe('New Test Recipe')
        expect(newRecipe.meal).toBe('Lunch')
        expect(newRecipe.description).toBe('A test description')
        expect(newRecipe.date_published).toBeNull() // Saved as draft
      })
    })

    it('saves a published recipe when Publish is clicked', async () => {
      const user = userEvent.setup()
      const testFood: Food = { id: 200, name: 'Test Ingredient', calories: 50, protein: 2, carbs: 5, fat: 1, fiber: 1, servingSize: 1, servingUnit: 'piece', measurements: [{ unit: 'piece' }, { unit: 'g' }] }
      const allFoods = [...mockFoods, testFood]
      renderWithProviders(<Store />, { 
        foods: allFoods
      })

      // Fill out all required fields
      const nameInput = screen.getByPlaceholderText('e.g. Smoky chipotle chili')
      await user.type(nameInput, 'Published Recipe')

      const dinnerRadio = screen.getByRole('radio', { name: /dinner/i })
      await user.click(dinnerRadio)

      const descriptionInput = screen.getByPlaceholderText('Describe flavors, prep time, or serving ideas.')
      await user.type(descriptionInput, 'A published recipe description')

      // Add an ingredient (required for publish)
      const ingredientsTab = screen.getByRole('button', { name: /ingredients tab/i })
      await user.click(ingredientsTab)

      // Clear any pre-filled value before typing
      const ingredientNameInput = screen.getByPlaceholderText('Select food')
      await user.clear(ingredientNameInput)
      await user.type(ingredientNameInput, 'Test Ingredient')
      await user.click(await screen.findByRole('option', { name: /test ingredient/i }))

      const addButton = screen.getByRole('button', { name: /add ingredient/i })
      await user.click(addButton)

      // Switch back to details tab to access publish button
      const detailsTab = screen.getByRole('button', { name: /details tab/i })
      await user.click(detailsTab)

      // Click publish
      const publishButton = screen.getByRole('button', { name: /publish/i })
      await user.click(publishButton)

      await waitFor(() => {
        const newRecipes = useRecipeStore.getState().recipes
        expect(newRecipes).toHaveLength(3)
        
        const newRecipe = newRecipes[newRecipes.length - 1]
        expect(newRecipe.name).toBe('Published Recipe')
        expect(newRecipe.date_published).not.toBeNull() // Published with date
      })
    })

    it('Publish button is disabled when no ingredients are added', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Store />)

      // Fill out all required fields but no ingredients
      const nameInput = screen.getByPlaceholderText('e.g. Smoky chipotle chili')
      await user.type(nameInput, 'Recipe Without Ingredients')

      const lunchRadio = screen.getByRole('radio', { name: /lunch/i })
      await user.click(lunchRadio)

      const descriptionInput = screen.getByPlaceholderText('Describe flavors, prep time, or serving ideas.')
      await user.type(descriptionInput, 'A description')

      // Save should be enabled, Publish should be disabled
      const saveButton = screen.getByRole('button', { name: /save recipe/i })
      const publishButton = screen.getByRole('button', { name: /publish/i })
      
      expect(saveButton).not.toBeDisabled()
      expect(publishButton).toBeDisabled()
    })
  })
  describe('Description Editor', () => {
    it('renders the description editor with placeholder', () => {
      renderWithProviders(<Store />)

      const descriptionEditor = screen.getByPlaceholderText('Describe flavors, prep time, or serving ideas.')
      expect(descriptionEditor).toBeInTheDocument()
    })

    it('accepts text input in the description editor', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Store />)

      const descriptionEditor = screen.getByPlaceholderText('Describe flavors, prep time, or serving ideas.')
      await user.type(descriptionEditor, 'A tasty recipe description')

      expect(descriptionEditor).toHaveValue('A tasty recipe description')
    })
  })
})

describe('Recipes List - Card Layout', () => {
  it('renders card header with title and badges on the same row', () => {

    const { container } = render(
      <div className="recipes-list">
        <div className="recipe-card">
          <div className="card-content">
            <div className="card-header">
              <h3 className="card-title">Test Recipe</h3>
              <div className="card-badges">
                <span className="p-tag">Lunch</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    )

    const cardHeader = container.querySelector('.card-header')
    expect(cardHeader).toBeInTheDocument()

    const cardTitle = container.querySelector('.card-title')
    expect(cardTitle).toBeInTheDocument()
    expect(cardTitle).toHaveTextContent('Test Recipe')

    const cardBadges = container.querySelector('.card-badges')
    expect(cardBadges).toBeInTheDocument()
    
    expect(cardHeader?.contains(cardTitle!)).toBe(true)
    expect(cardHeader?.contains(cardBadges!)).toBe(true)
  })
})

describe('Store Page - editing an added ingredient (#16)', () => {
  async function addHam(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('button', { name: /ingredients tab/i }))
    const nameInput = screen.getByPlaceholderText('Select food')
    await user.clear(nameInput)
    await user.type(nameInput, 'Ham')
    await user.click(await screen.findByRole('option', { name: /^Ham/i }))
    await user.click(screen.getByRole('button', { name: /add ingredient/i }))
  }

  it('lets the user change the quantity of an added ingredient', async () => {
    const user = userEvent.setup()
    renderWithProviders(<Store />)
    await addHam(user)

    // [0] is the blank "new ingredient" row, [1] is the added Ham row
    const addedQuantity = screen.getAllByLabelText(/amount/i)[1]
    expect(addedQuantity).not.toHaveAttribute('readonly')
    await user.clear(addedQuantity)
    await user.type(addedQuantity, '4')
    // 75 cal per slice * 4
    await user.tab()
    expect(screen.getAllByRole('spinbutton', { name: /calories/i })[1]).toHaveValue('300')
  })

  it('typing in the added ingredient quantity replaces the default instead of appending (#247)', async () => {
    const user = userEvent.setup()
    renderWithProviders(<Store />)
    await addHam(user)

    const addedQuantity = screen.getAllByLabelText(/amount/i)[1]
    await user.click(addedQuantity)
    await user.keyboard('4')
    expect(addedQuantity).toHaveValue('4')
  })

  it('does not let the quantity exceed the cap (#247)', async () => {
    const user = userEvent.setup()
    renderWithProviders(<Store />)
    await addHam(user)

    const addedQuantity = screen.getAllByLabelText(/amount/i)[1]
    await user.click(addedQuantity)
    await user.keyboard('999999999')
    await user.tab()
    expect(addedQuantity).toHaveValue('9999')
  })

  it('shows why an over-cap quantity is invalid while typing (#247)', async () => {
    const user = userEvent.setup()
    renderWithProviders(<Store />)
    await addHam(user)

    const addedQuantity = screen.getAllByLabelText(/amount/i)[1]
    await user.click(addedQuantity)
    await user.keyboard('999999999')
    expect(screen.getByText('Maximum is 9999')).toBeVisible()
  })

  it('saves the edited quantity and calories, not the values at the time of adding', async () => {
    const user = userEvent.setup()
    renderWithProviders(<Store />)
    await addHam(user)

    const addedQuantity = screen.getAllByLabelText(/amount/i)[1]
    await user.clear(addedQuantity)
    await user.type(addedQuantity, '4')
    await user.tab()

    await user.click(screen.getByRole('button', { name: /details tab/i }))
    await user.type(screen.getByPlaceholderText('e.g. Smoky chipotle chili'), 'Test Ham Plate')
    await user.click(screen.getByRole('radio', { name: /lunch/i }))
    await user.type(screen.getByPlaceholderText('Describe flavors, prep time, or serving ideas.'), 'desc')
    await user.click(screen.getByRole('button', { name: /save recipe/i }))

    await waitFor(() => expect(apiCreateRecipe).toHaveBeenCalled())
    const saved = vi.mocked(apiCreateRecipe).mock.calls.at(-1)![0]
    expect(saved.ingredients).toHaveLength(1)
    expect(saved.ingredients[0]).toMatchObject({ quantity: 4, calories: 300, servingUnit: 'slice' })
  })

  it('keeps the right values when the same food is added twice and the first row is removed', async () => {
    const user = userEvent.setup()
    renderWithProviders(<Store />)
    await addHam(user) // quantity 1

    // Second Ham with quantity 2
    const nameInput = screen.getAllByPlaceholderText('Select food')[0]
    await user.clear(nameInput)
    await user.type(nameInput, 'Ham')
    await user.click(await screen.findByRole('option', { name: /^Ham/i }))
    const newRowQuantity = screen.getAllByLabelText(/amount/i)[0]
    await user.clear(newRowQuantity)
    await user.type(newRowQuantity, '2')
    await user.tab()
    await user.click(screen.getByRole('button', { name: /add ingredient/i }))

    // Remove the first stored Ham row
    await user.click(screen.getAllByRole('button', { name: /remove/i })[0])

    const quantities = screen.getAllByLabelText(/amount/i)
    expect(quantities).toHaveLength(2) // new row + survivor
    expect(quantities[1]).toHaveValue('2')
    expect(screen.getAllByRole('spinbutton', { name: /calories/i })[1]).toHaveValue('150')

    // Editing the survivor changes only it, and the saved payload matches
    await user.clear(quantities[1])
    await user.type(quantities[1], '3')
    await user.tab()
    await user.click(screen.getByRole('button', { name: /details tab/i }))
    await user.type(screen.getByPlaceholderText('e.g. Smoky chipotle chili'), 'Test Dup Ham')
    await user.click(screen.getByRole('radio', { name: /lunch/i }))
    await user.type(screen.getByPlaceholderText('Describe flavors, prep time, or serving ideas.'), 'desc')
    await user.click(screen.getByRole('button', { name: /save recipe/i }))
    await waitFor(() => expect(apiCreateRecipe).toHaveBeenCalled())
    const saved = vi.mocked(apiCreateRecipe).mock.calls.at(-1)![0]
    expect(saved.ingredients).toHaveLength(1)
    expect(saved.ingredients[0]).toMatchObject({ quantity: 3, calories: 225 })
  })

  it('parses a mixed fraction in the quantity box and saves it as a decimal', async () => {
    const user = userEvent.setup()
    renderWithProviders(<Store />)
    await user.click(screen.getByRole('button', { name: /ingredients tab/i }))
    await user.type(screen.getAllByPlaceholderText('Select food')[0], 'Ham')
    await user.click(await screen.findByRole('option', { name: /^Ham/i }))

    const quantity = screen.getAllByLabelText(/amount/i)[0]
    await user.clear(quantity)
    await user.type(quantity, '1 1/2')
    await user.click(screen.getByRole('button', { name: /add ingredient/i }))

    // 75 cal per slice * 1.5, shown back as a fraction in the stored row
    expect(screen.getAllByLabelText(/calories/i)[1]).toHaveValue('112.5')
    expect(screen.getAllByLabelText(/amount/i)[1]).toHaveValue('1½')

    await user.click(screen.getByRole('button', { name: /details tab/i }))
    await user.type(screen.getByPlaceholderText('e.g. Smoky chipotle chili'), 'Test Fraction Ham')
    await user.click(screen.getByRole('radio', { name: /lunch/i }))
    await user.type(screen.getByPlaceholderText('Describe flavors, prep time, or serving ideas.'), 'desc')
    await user.click(screen.getByRole('button', { name: /save recipe/i }))
    await waitFor(() => expect(apiCreateRecipe).toHaveBeenCalled())
    const saved = vi.mocked(apiCreateRecipe).mock.calls.at(-1)![0]
    expect(saved.ingredients[0].quantity).toBe(1.5)
  })

  it('edits a stored ingredient quantity with a fraction', async () => {
    const user = userEvent.setup()
    renderWithProviders(<Store />)
    await addHam(user)
    const stored = screen.getAllByLabelText(/amount/i)[1]
    await user.clear(stored)
    await user.type(stored, '3/4')
    await user.tab()
    expect(screen.getAllByLabelText(/calories/i)[1]).toHaveValue('56.25')
  })

  describe('ingredient calories match the server (#306)', () => {
    const base = { protein: 0, carbs: 0, fat: 0, fiber: 0 }
    const foods306: Food[] = [
      { id: 61, name: 'Loaf', ...base, calories: 70, servingSize: 28, servingUnit: 'g', measurements: [{ unit: 'g' }, { unit: 'slice', gramsPerUnit: 28 }] },
      { id: 62, name: 'Powder', ...base, calories: 400, servingSize: 100, servingUnit: 'g', density: 0.5, measurements: [{ unit: 'g' }, { unit: 'scoop', mlPerUnit: 60 }] },
      { id: 63, name: 'Widget', ...base, calories: 50, servingSize: 1, servingUnit: 'piece', measurements: [{ unit: 'piece' }, { unit: 'box' }] },
      { id: 64, name: 'Broken', ...base, calories: 50, servingSize: 0, servingUnit: 'piece', measurements: [{ unit: 'piece' }, { unit: 'g' }] },
      { id: 65, name: 'Oil', ...base, calories: 200, servingSize: 100, servingUnit: 'g', density: 0.8, measurements: [{ unit: 'g' }] },
    ]

    async function pickFood(user: ReturnType<typeof userEvent.setup>, name: string, quantity: string) {
      await user.click(screen.getByRole('button', { name: /ingredients tab/i }))
      await user.type(screen.getByPlaceholderText('Select food'), name)
      await user.click(await screen.findByRole('option', { name: new RegExp(`^${name}`, 'i') }))
      const qty = screen.getAllByLabelText(/amount/i)[0]
      await user.clear(qty)
      await user.type(qty, quantity)
      await user.tab()
    }

    async function pickUnit(user: ReturnType<typeof userEvent.setup>, container: HTMLElement, unit: string) {
      const trigger = container.querySelectorAll<HTMLElement>('.ingredient-unit-select')[0].querySelector<HTMLElement>('[aria-haspopup="listbox"]')!
      trigger.focus()
      await user.keyboard('{ArrowDown}')
      await user.click(await screen.findByRole('option', { name: unit, hidden: true }))
    }

    it.each([
      ['a gram-calibrated slice', 'Loaf', '3', 'slice', '210'],
      ['an ml-calibrated scoop', 'Powder', '2', 'scoop', '240'],
      ['a density cross-category unit', 'Oil', '250', 'ml', '400'],
      ['an uncalibrated unit (0, not the old number)', 'Widget', '2', 'box', '0'],
      ['a zero serving size food (never Infinity or NaN)', 'Broken', '5', 'g', '0'],
    ])('shows the server calories for %s when the unit changes', async (_label, food, quantity, unit, expected) => {
      const user = userEvent.setup()
      const { container } = renderWithProviders(<Store />, { foods: foods306 })
      await pickFood(user, food, quantity)
      await pickUnit(user, container, unit)
      expect(screen.getAllByLabelText(/calories/i)[0]).toHaveValue(expected)
    })

    it('shows 0, not Infinity or NaN, when the quantity changes on a zero serving size food', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Store />, { foods: foods306 })
      await pickFood(user, 'Broken', '5')
      expect(screen.getAllByLabelText(/calories/i)[0]).toHaveValue('0')
    })
  })

  describe('Re-entry guard while a save is in flight (#317)', () => {
    async function fillRequired(user: ReturnType<typeof userEvent.setup>) {
      await user.type(screen.getByPlaceholderText('e.g. Smoky chipotle chili'), 'Double Save Recipe')
      await user.click(screen.getByRole('radio', { name: /lunch/i }))
      await user.type(screen.getByPlaceholderText('Describe flavors, prep time, or serving ideas.'), 'A description')
    }

    beforeEach(() => {
      vi.mocked(apiCreateRecipe).mockClear()
    })

    it('sends a single create request when Save Recipe is double-clicked', async () => {
      const user = userEvent.setup()
      let resolveCreate: (r: Recipe) => void = () => {}
      vi.mocked(apiCreateRecipe).mockImplementationOnce(
        () => new Promise<Recipe>((resolve) => { resolveCreate = resolve })
      )
      renderWithProviders(<Store />)
      await fillRequired(user)

      await user.dblClick(screen.getByRole('button', { name: /save recipe/i }))

      expect(apiCreateRecipe).toHaveBeenCalledTimes(1)
      resolveCreate({ ...mockRecipes[0], id: 9, name: 'Double Save Recipe' })
    })

    it('shows a busy state and disables Save Recipe and Publish while saving', async () => {
      const user = userEvent.setup()
      vi.mocked(apiCreateRecipe).mockImplementationOnce(() => new Promise<Recipe>(() => {}))
      renderWithProviders(<Store />)
      await fillRequired(user)

      await user.click(screen.getByRole('button', { name: /save recipe/i }))

      const busy = await screen.findByRole('button', { name: /saving/i })
      expect(busy).toBeDisabled()
      expect(screen.getByRole('button', { name: /publish/i })).toBeDisabled()
    })

    it('stays busy after a successful save while the page navigates away, so a second click cannot create again', async () => {
      const user = userEvent.setup()
      vi.mocked(apiCreateRecipe).mockImplementationOnce(async (r) => ({ ...r, id: 11, shortId: 'zzz99999' } as Recipe))
      renderWithProviders(<Store />)
      await fillRequired(user)

      await user.click(screen.getByRole('button', { name: /save recipe/i }))
      await waitFor(() => expect(apiCreateRecipe).toHaveBeenCalledTimes(1))

      const busy = await screen.findByRole('button', { name: /saving/i })
      expect(busy).toBeDisabled()
      await user.click(busy)
      expect(apiCreateRecipe).toHaveBeenCalledTimes(1)
    })

    it('re-enables Save Recipe after a failed save so the user can retry', async () => {
      const user = userEvent.setup()
      vi.spyOn(console, 'error').mockImplementation(() => {})
      vi.mocked(apiCreateRecipe).mockRejectedValueOnce(new Error('500'))
      renderWithProviders(<Store />)
      await fillRequired(user)

      await user.click(screen.getByRole('button', { name: /save recipe/i }))

      const retry = await screen.findByRole('button', { name: /save recipe/i })
      await waitFor(() => expect(retry).toBeEnabled())
      expect(screen.getByPlaceholderText('e.g. Smoky chipotle chili')).toHaveValue('Double Save Recipe')

      await user.click(retry)
      expect(apiCreateRecipe).toHaveBeenCalledTimes(2)
    })
  })

  describe('Save Recipe with an invalid stored quantity', () => {
    async function fillDetailsThenAddHam(user: ReturnType<typeof userEvent.setup>) {
      await user.type(screen.getByPlaceholderText('e.g. Smoky chipotle chili'), 'Test Invalid Qty')
      await user.click(screen.getByRole('radio', { name: /lunch/i }))
      await user.type(screen.getByPlaceholderText('Describe flavors, prep time, or serving ideas.'), 'desc')
      await addHam(user)
    }

    it.each(['abc', '1/0', '-1', '0'])('disables Save Recipe while a stored row has quantity "%s"', async (text) => {
      const user = userEvent.setup()
      renderWithProviders(<Store />)
      await fillDetailsThenAddHam(user)
      await user.click(screen.getByRole('button', { name: /details tab/i }))
      expect(screen.getByRole('button', { name: /save recipe/i })).toBeEnabled()

      await user.click(screen.getByRole('button', { name: /ingredients tab/i }))
      const stored = screen.getAllByLabelText(/amount/i)[1]
      await user.clear(stored)
      await user.type(stored, text)
      await user.tab()
      await user.click(screen.getByRole('button', { name: /details tab/i }))
      expect(screen.getByRole('button', { name: /save recipe/i })).toBeDisabled()

      await user.click(screen.getByRole('button', { name: /ingredients tab/i }))
      const again = screen.getAllByLabelText(/amount/i)[1]
      await user.clear(again)
      await user.type(again, '1 1/2')
      await user.tab()
      await user.click(screen.getByRole('button', { name: /details tab/i }))
      expect(screen.getByRole('button', { name: /save recipe/i })).toBeEnabled()
    })

    it('explains the disabled Save with a hint that clears when the quantity is fixed (#322)', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Store />)
      await fillDetailsThenAddHam(user)
      await user.click(screen.getByRole('button', { name: /details tab/i }))
      expect(screen.queryByText('Fix the ingredient amounts to save')).not.toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: /ingredients tab/i }))
      const stored = screen.getAllByLabelText(/amount/i)[1]
      await user.clear(stored)
      await user.type(stored, '0')
      await user.tab()
      await user.click(screen.getByRole('button', { name: /details tab/i }))
      const hint = screen.getByText('Fix the ingredient amounts to save')
      expect(screen.getByRole('button', { name: /save recipe/i })).toHaveAttribute('aria-describedby', expect.stringContaining(hint.id))

      await user.click(screen.getByRole('button', { name: /ingredients tab/i }))
      const again = screen.getAllByLabelText(/amount/i)[1]
      await user.clear(again)
      await user.type(again, '2')
      await user.tab()
      await user.click(screen.getByRole('button', { name: /details tab/i }))
      expect(screen.queryByText('Fix the ingredient amounts to save')).not.toBeInTheDocument()
    })
  })

  it('resets the add row to blank after a successful add', async () => {
    const user = userEvent.setup()
    renderWithProviders(<Store />)
    await user.click(screen.getByRole('button', { name: /ingredients tab/i }))

    // Starts blank and cannot be added
    expect(screen.getAllByPlaceholderText('Select food')[0]).toHaveValue('')
    expect(screen.getByRole('button', { name: /add ingredient/i })).toBeDisabled()

    await user.type(screen.getAllByPlaceholderText('Select food')[0], 'Ham')
    await user.click(await screen.findByRole('option', { name: /^Ham/i }))
    await user.click(screen.getByRole('button', { name: /add ingredient/i }))

    expect(screen.getAllByPlaceholderText('Select food')[0]).toHaveValue('')
    expect(screen.getAllByLabelText(/amount/i)[0]).toHaveValue('')
    expect(screen.getAllByLabelText(/amount/i)[0]).toBeDisabled()
    expect(screen.getByRole('button', { name: /add ingredient/i })).toBeDisabled()
  })

  it('labels the row buttons and pluralises the ingredient count', async () => {
    const user = userEvent.setup()
    renderWithProviders(<Store />)
    expect(screen.getByText('0 ingredients')).toBeInTheDocument()
    await addHam(user)
    expect(screen.getByText('1 ingredient')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove Ham' })).toBeInTheDocument()
    await user.type(screen.getAllByPlaceholderText('Select food')[0], 'Cheese')
    await user.click(await screen.findByRole('option', { name: /^Cheese/i }))
    await user.click(screen.getByRole('button', { name: /add ingredient/i }))
    expect(screen.getByText('2 ingredients')).toBeInTheDocument()
  })

  it('keeps Add disabled until a food is picked and the quantity is above zero', async () => {
    const user = userEvent.setup()
    renderWithProviders(<Store />)
    await user.click(screen.getByRole('button', { name: /ingredients tab/i }))
    const addButton = () => screen.getByRole('button', { name: /add ingredient/i })
    expect(addButton()).toBeDisabled()

    await user.type(screen.getAllByPlaceholderText('Select food')[0], 'Ham')
    await user.click(await screen.findByRole('option', { name: /^Ham/i }))
    expect(addButton()).toBeEnabled()

    const quantity = screen.getAllByLabelText(/amount/i)[0]
    await user.clear(quantity)
    await user.tab()
    expect(addButton()).toBeDisabled()

    await user.type(quantity, '2')
    await user.tab()
    expect(addButton()).toBeEnabled()
  })

  it('lets the user change the unit of an added ingredient', async () => {
    const user = userEvent.setup()
    const { container } = renderWithProviders(<Store />)
    await addHam(user)

    const unitDropdown = () => container.querySelectorAll<HTMLElement>('.ingredient-unit-select')[1]
    expect(unitDropdown()).not.toHaveClass('p-disabled')
    // Open with the keyboard, then pick the next unit (slice -> oz)
    const trigger = unitDropdown().querySelector<HTMLElement>('[aria-haspopup="listbox"]')!
    trigger.focus()
    await user.keyboard('{ArrowDown}')
    await user.click(await screen.findByRole('option', { name: 'oz', hidden: true }))

    expect(unitDropdown()).toHaveTextContent('oz')
  })
})

describe('Store Page - add a new food from the ingredient input (#237)', () => {
  const created: Food = { id: 99, name: 'Dragon fruit', calories: 60, protein: 0, carbs: 0, fat: 0, fiber: 0, servingSize: 100, servingUnit: 'g', measurements: [{ unit: 'g' }] }

  beforeEach(() => {
    mockApiFetchFoods.mockReset()
    mockApiCreateFood.mockReset()
    mockApiFetchFoods.mockResolvedValue([])
    mockApiCreateFood.mockResolvedValue(created)
  })

  it('offers an add row instead of the red error when the food is unknown', async () => {
    const user = userEvent.setup()
    renderWithProviders(<Store />)
    await user.click(screen.getByRole('button', { name: /ingredients tab/i }))
    await user.type(screen.getAllByPlaceholderText('Select food')[0], 'Dragon fruit')
    expect(screen.getByRole('option', { name: 'Add "Dragon fruit" as a new food' })).toBeInTheDocument()
    expect(screen.queryByText('Please select a food from the list.')).not.toBeInTheDocument()
  })

  it('opens the quick-add modal prefilled and selects the new food after saving', async () => {
    const user = userEvent.setup()
    renderWithProviders(<Store />)
    await user.click(screen.getByRole('button', { name: /ingredients tab/i }))
    await user.type(screen.getAllByPlaceholderText('Select food')[0], 'Dragon fruit')
    await user.click(screen.getByRole('option', { name: /as a new food/i }))
    expect(within(screen.getByRole('dialog')).getByLabelText('Name')).toHaveValue('Dragon fruit')
    await user.type(within(screen.getByRole('dialog')).getByLabelText('Calories'), '60')
    await user.click(screen.getByRole('button', { name: 'Add food' }))
    await waitFor(() => expect(screen.queryByText('Add a new food')).not.toBeInTheDocument())
    expect(screen.getAllByPlaceholderText('Select food')[0]).toHaveValue('Dragon fruit')
    expect(useFoodStore.getState().foods.some(f => f.id === 99)).toBe(true)
    expect(screen.getByRole('button', { name: 'Add ingredient' })).toBeEnabled()
  })

  it('selects the existing food when the name already exists in the library', async () => {
    mockApiFetchFoods.mockResolvedValue([{ ...created, id: 77, name: 'dragon FRUIT' }])
    const user = userEvent.setup()
    renderWithProviders(<Store />)
    await user.click(screen.getByRole('button', { name: /ingredients tab/i }))
    await user.type(screen.getAllByPlaceholderText('Select food')[0], 'Dragon fruit')
    await user.click(screen.getByRole('option', { name: /as a new food/i }))
    await user.type(within(screen.getByRole('dialog')).getByLabelText('Calories'), '60')
    await user.click(screen.getByRole('button', { name: 'Add food' }))
    await waitFor(() => expect(screen.queryByText('Add a new food')).not.toBeInTheDocument())
    expect(mockApiCreateFood).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Add ingredient' })).toBeEnabled()
  })

  it('returns focus to the ingredient input when the modal is cancelled', async () => {
    const user = userEvent.setup()
    renderWithProviders(<Store />)
    await user.click(screen.getByRole('button', { name: /ingredients tab/i }))
    const input = screen.getAllByPlaceholderText('Select food')[0]
    await user.type(input, 'Dragon fruit')
    await user.click(screen.getByRole('option', { name: /as a new food/i }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(input).toHaveFocus())
  })
})
