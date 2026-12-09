import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import type { Recipe } from '@forkful/core/types/Recipe'

const mocks = vi.hoisted(() => ({
  getRecipeByShortId: vi.fn(),
  getRecipeSummaryByShortId: vi.fn(),
  getSessionUser: vi.fn(),
  gatedHeader: { value: null as string | null },
}))

vi.mock('@/lib/recipes', () => ({
  getRecipeByShortId: mocks.getRecipeByShortId,
  getRecipeSummaryByShortId: mocks.getRecipeSummaryByShortId,
  isSaved: vi.fn().mockResolvedValue(false),
}))
vi.mock('@/lib/auth', () => ({ getSessionUser: mocks.getSessionUser }))
vi.mock('@/lib/reviews', () => ({
  getReviewAggregate: vi.fn().mockResolvedValue({ averageRating: 4, reviewCount: 3 }),
}))
vi.mock('@/lib/users', () => ({ getUser: vi.fn().mockResolvedValue({ username: 'steve' }) }))
vi.mock('next/headers', () => ({
  headers: async () => ({ get: (k: string) => (k === 'x-recipe-gated' ? mocks.gatedHeader.value : null) }),
}))
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND')
  },
  permanentRedirect: vi.fn(),
}))
vi.mock('@/views/Recipe/Index', () => ({ default: () => null }))
vi.mock('@/components/RecipeViewBeacon/RecipeViewBeacon', () => ({ default: () => null }))

import RecipePage, { generateMetadata } from './page'

const full: Recipe = {
  id: 1,
  shortId: 'abc123',
  name: 'Lemon Cake',
  description: '<p>Zesty.</p>',
  isPublic: true,
  nutritionComplete: true,
  userId: 7,
  date_published: new Date('2026-05-01T00:00:00Z'),
  ingredients: [{ food: { id: 1, name: 'Flour' } as never, quantity: 2, calories: 100, servingUnit: 'cup' }],
  steps: [{ id: 1, recipeId: 1, position: 1, content: '<p>Bake.</p>' }],
}
const summary: Recipe = { ...full, ingredients: [], steps: [], ingredientCount: 1 }

const params = { params: Promise.resolve({ id: 'abc123', slug: 'lemon-cake' }) }

async function renderLd() {
  const { container } = render(await RecipePage(params))
  const script = container.querySelector('script[type="application/ld+json"]')
  return script ? JSON.parse(script.textContent!) : null
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.gatedHeader.value = null
  mocks.getSessionUser.mockResolvedValue(null)
  mocks.getRecipeByShortId.mockResolvedValue(full)
  mocks.getRecipeSummaryByShortId.mockResolvedValue(summary)
})

describe('recipe page JSON-LD', () => {
  it('gives an ungated visitor or crawler the full recipe', async () => {
    const ld = await renderLd()
    expect(ld['@type']).toBe('Recipe')
    expect(ld.recipeIngredient).toEqual(['2 cup Flour'])
    expect(ld.recipeInstructions).toHaveLength(1)
    expect(ld.aggregateRating).toMatchObject({ ratingValue: 4, reviewCount: 3 })
  })

  it('withholds ingredients and steps from a gated Anonymous Visitor', async () => {
    mocks.gatedHeader.value = '1'
    const ld = await renderLd()
    expect(mocks.getRecipeSummaryByShortId).toHaveBeenCalled()
    expect(ld['@type']).toBe('Recipe')
    expect(ld).not.toHaveProperty('recipeIngredient')
    expect(ld).not.toHaveProperty('recipeInstructions')
  })

  it('ignores a forged gated header for a logged-in user and gives the full recipe', async () => {
    mocks.gatedHeader.value = '1'
    mocks.getSessionUser.mockResolvedValue({ userId: 9, username: 'viewer' })
    const ld = await renderLd()
    expect(mocks.getRecipeByShortId).toHaveBeenCalled()
    expect(mocks.getRecipeSummaryByShortId).not.toHaveBeenCalled()
    expect(ld.recipeIngredient).toEqual(['2 cup Flour'])
    expect(ld.recipeInstructions).toHaveLength(1)
  })

  it('omits JSON-LD for an unpublished or private recipe', async () => {
    mocks.getRecipeByShortId.mockResolvedValue({ ...full, date_published: null })
    expect(await renderLd()).toBeNull()
  })
})

describe('recipe generateMetadata', () => {
  it('returns recipe metadata for a public published recipe', async () => {
    const m = await generateMetadata(params)
    expect(m.title).toBe('Lemon Cake')
    expect(m.robots).toBeUndefined()
  })

  it('returns noindex for an unpublished recipe', async () => {
    mocks.getRecipeByShortId.mockResolvedValue({ ...full, date_published: null })
    expect((await generateMetadata(params)).robots).toMatchObject({ index: false })
  })

  it('returns empty metadata for a missing recipe', async () => {
    mocks.getRecipeByShortId.mockResolvedValue(null)
    expect(await generateMetadata(params)).toEqual({})
  })
})
