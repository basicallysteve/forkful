import { create } from 'zustand'
import type { Recipe } from '../types/Recipe'

type RecipeStore = {
  recipes: Recipe[],
  setRecipes: (recipes: Recipe[]) => void,
  addRecipe: (recipe: Recipe) => void,
  updateRecipe: (updatedRecipe: Recipe) => void,
  deleteRecipe: (id: number) => void,
}

export const useRecipeStore = create<RecipeStore>((set) => ({
  recipes: [],
    setRecipes: (recipes: Recipe[]) => set({ recipes }),
    addRecipe: (recipe: Recipe) => set(state => ({ recipes: [...state.recipes, recipe] })),
    updateRecipe: (updatedRecipe: Recipe) => set(state => ({
        recipes: state.recipes.map(recipe =>
            recipe.id === updatedRecipe.id ? updatedRecipe : recipe
        )
    })),
    deleteRecipe: (id: number) => set(state => ({
        recipes: state.recipes.filter(recipe => recipe.id !== id)
    })),
}))

export const resetRecipeStore = () => {
  useRecipeStore.setState({ recipes: [] })
}
    
