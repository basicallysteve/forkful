import { create } from 'zustand'
import type { Food } from '../types/Food'
import type { Recipe } from '../types/Recipe'

type FoodStore = {
    foods: Food[]
    setFoods: (foods: Food[]) => void
    addFood: (food: Food) => void
    updateFood: (updatedFood: Food) => void
    deleteFood: (id: number) => void,
    isFoodUsedInRecipe: (foodId: number, recipes: Recipe[]) => boolean
}

export const useFoodStore = create<FoodStore>((set) => ({
    foods: [],
    setFoods: (foods: Food[]) => set({ foods }),
    addFood: (food: Food) => set(state => ({ foods: [...state.foods, food] })),
    updateFood: (updatedFood: Food) => set(state => ({
        foods: state.foods.map(food =>
            food.id === updatedFood.id ? updatedFood : food
        )
    })),
    deleteFood: (id: number) => set(state => ({
        foods: state.foods.filter(food => food.id !== id)
    })),
    isFoodUsedInRecipe: (foodId: number, recipes: Recipe[]): boolean => {
        return recipes.some(recipe =>
            recipe.ingredients.some(
                ingredient => ingredient.food.id === foodId
            )
        )
    }
}))

export const resetFoodStore = () => {
  useFoodStore.setState({ foods: [] })
}
