import { describe, it, expect } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import Home from './index'
import type { Recipe } from '@forkful/core/types/Recipe'
import type { PantryItem } from '@forkful/core/types/PantryItem'

// #625: Home takes promises for its data so the page can stream. The LCP element (the hero or the
// "Welcome back" heading) must render without waiting for the queries.
const recipe: Recipe = {
  id: 1,
  shortId: 'aaa11111',
  name: 'Chocolate Milk',
  meal: 'Snack',
  description: 'Yummy chocolate milk!',
  ingredients: [],
  date_published: new Date('2025-01-01'),
  isPublic: true,
  nutritionComplete: true,
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => { resolve = r })
  return { promise, resolve }
}

describe('Home streams its data sections (#625)', () => {
  it('signed out: shows the hero while the recipes are pending, then the recipes', async () => {
    const recipes = deferred<Recipe[]>()
    await act(async () => { render(<Home isAuthenticated={false} recipes={recipes.promise} />) })

    expect(screen.getByText('Your kitchen, organised.')).toBeInTheDocument()
    expect(screen.queryByText('Chocolate Milk')).not.toBeInTheDocument()

    await act(async () => { recipes.resolve([recipe]) })
    expect(await screen.findByText('Chocolate Milk')).toBeInTheDocument()
    expect(screen.getByText('Most popular')).toBeInTheDocument()
  })

  it('signed in: shows the heading while the data is pending, then recipes and pantry', async () => {
    const recipes = deferred<Recipe[]>()
    const items = deferred<PantryItem[]>()
    await act(async () => { render(<Home isAuthenticated username="steve" recipes={recipes.promise} expiringItems={items.promise} />) })

    expect(screen.getByText('Welcome back, steve!')).toBeInTheDocument()
    expect(screen.queryByText('Chocolate Milk')).not.toBeInTheDocument()
    // The whole dashboard body streams as one block with nothing below it, so its arrival cannot
    // shift content (a fixed-height fallback per section did, #625 QA).
    expect(screen.queryByText('Recently saved recipes')).not.toBeInTheDocument()
    expect(screen.queryByText('Food log')).not.toBeInTheDocument()

    await act(async () => { recipes.resolve([recipe]); items.resolve([]) })
    expect(await screen.findByText('Chocolate Milk')).toBeInTheDocument()
    expect(screen.getByText('Nothing expiring in the next 7 days.')).toBeInTheDocument()
  })
})
