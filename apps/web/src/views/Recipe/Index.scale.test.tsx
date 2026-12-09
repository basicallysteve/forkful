import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Recipe from './Index'
import { resetRecipeStore } from '@forkful/core/stores/recipes'
import { resetFoodStore } from '@forkful/core/stores/food'
import type { Recipe as RecipeType } from '@forkful/core/types/Recipe'
import type { Food } from '@forkful/core/types/Food'

vi.mock('@forkful/core/lib/api/recipes', () => ({
  apiUpdateRecipe: vi.fn(async (r) => r),
}))

const flour: Food = { id: 1, name: 'Flour', calories: 400, protein: 10, carbs: 80, fat: 1, fiber: 3, servingSize: 100, servingUnit: 'g', measurements: [{ unit: 'g' }, { unit: 'cup' }] }
const salt: Food = { id: 2, name: 'Salt', calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, servingSize: 1, servingUnit: 'g', measurements: [{ unit: 'g' }] }

const recipe: RecipeType = {
  id: 1,
  shortId: 'sss11111',
  name: 'Test Scaling Bread',
  meal: 'Lunch',
  description: 'd',
  serves: 4,
  ingredients: [
    { food: flour, quantity: 1, calories: 400, servingUnit: 'cup' },
    { food: flour, quantity: 100, calories: 400, servingUnit: 'g' },
    { food: salt, quantity: 0, calories: 0, servingUnit: 'g' },
  ],
  steps: [],
  isPublic: false,
  nutritionComplete: true,
}

function renderRecipe() {
  resetRecipeStore()
  resetFoodStore()
  return render(<Recipe recipe={recipe} foods={[flour, salt]} />)
}

function rows() {
  return screen.getAllByRole('listitem').map((r) => r.textContent ?? '')
}

function nutrition(label: string) {
  return screen.getByText(label, { selector: 'dt' }).closest('.nutrition-row')?.querySelector('dd')?.textContent
}

describe('Recipe scaling', () => {
  it('shows the stepper at the recipe servings with no scaled label', () => {
    renderRecipe()
    expect(screen.getByText('(recipe: 4)')).toBeTruthy()
    expect(screen.queryByText(/scaled/)).toBeNull()
  })

  it('scales amounts and shows the scaled label', async () => {
    renderRecipe()
    await userEvent.click(screen.getByRole('button', { name: 'Increase servings' }))
    await userEvent.click(screen.getByRole('button', { name: 'Increase servings' }))
    // 6 / 4 = ×1.5
    expect(screen.getByText('(scaled ×1.5)')).toBeTruthy()
    const text = rows()
    expect(text[0]).toContain('1½ cup')
    expect(text[1]).toContain('150 g')
  })

  it('leaves an amount-less item (to taste) unchanged', async () => {
    renderRecipe()
    await userEvent.click(screen.getByRole('button', { name: 'Increase servings' }))
    expect(rows()[2]).toContain('Salt')
    expect(rows()[2]).toContain('0 g')
  })

  it('scales total nutrition but keeps per serving the same', async () => {
    renderRecipe()
    // per serving by default: (400 + 400) / 4 = 200
    expect(nutrition('Calories')).toBe('200')
    await userEvent.click(screen.getByRole('button', { name: 'Increase servings' }))
    await userEvent.click(screen.getByRole('button', { name: 'Increase servings' }))
    expect(nutrition('Calories')).toBe('200')
    await userEvent.click(screen.getByRole('button', { name: 'Total' }))
    // 800 x 1.5
    expect(nutrition('Calories')).toBe('1200')
  })

  it('does not go below 1 serving', async () => {
    renderRecipe()
    const dec = screen.getByRole('button', { name: 'Decrease servings' }) as HTMLButtonElement
    for (let i = 0; i < 6; i++) await userEvent.click(dec)
    expect(dec.disabled).toBe(true)
    expect(screen.getByText('(scaled ×0.25)')).toBeTruthy()
  })

  it('Reset returns to the recipe amounts', async () => {
    renderRecipe()
    await userEvent.click(screen.getByRole('button', { name: 'Increase servings' }))
    await userEvent.click(screen.getByRole('button', { name: /Reset/ }))
    expect(screen.queryByText(/scaled/)).toBeNull()
    expect(rows()[0]).toContain('1 cup')
  })

  it('does not remember the scale after a remount', async () => {
    const first = renderRecipe()
    await userEvent.click(screen.getByRole('button', { name: 'Increase servings' }))
    expect(screen.getByText('(scaled ×1.25)')).toBeTruthy()
    first.unmount()
    renderRecipe()
    expect(screen.queryByText(/scaled/)).toBeNull()
    expect(within(screen.getByText('Serves', { selector: '.servings-scaler-label' }).parentElement as HTMLElement).getByText('4')).toBeTruthy()
  })

  it('resets the scale when a different recipe is shown', async () => {
    resetRecipeStore()
    resetFoodStore()
    const other: RecipeType = { ...recipe, id: 2, shortId: 'ttt22222', name: 'Test Other', serves: 2 }
    const view = render(<Recipe key={recipe.shortId} recipe={recipe} foods={[flour, salt]} />)
    await userEvent.click(screen.getByRole('button', { name: 'Increase servings' }))
    expect(screen.getByText('(scaled ×1.25)')).toBeTruthy()
    view.rerender(<Recipe key={other.shortId} recipe={other} foods={[flour, salt]} />)
    expect(screen.queryByText(/scaled/)).toBeNull()
    expect(screen.getByText('(recipe: 2)')).toBeTruthy()
  })
})
