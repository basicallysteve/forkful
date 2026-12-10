import { describe, expect, it } from 'vitest'
import type { Recipe } from '@forkful/core/types/Recipe'
import {
  buildRecipeJsonLd,
  buildRecipeMetadata,
  htmlToPlainText,
  isoDuration,
  isRecipeIndexable,
} from '@/lib/recipeSeo'
import { serializeJsonLd } from '@/lib/seo'

const food = { id: 1, name: 'Flour' } as never

const recipe: Recipe = {
  id: 1,
  shortId: 'abc123',
  name: 'Lemon Cake',
  description: '<p>A <strong>zesty</strong> cake &amp; glaze.</p>',
  isPublic: true,
  nutritionComplete: true,
  date_published: new Date('2026-05-01T12:00:00Z'),
  prepTime: 15,
  cookTime: 45,
  totalTime: 60,
  serves: 8,
  cuisineType: 'French',
  dietaryTags: ['Vegetarian'],
  ingredients: [
    { food, quantity: 2, calories: 400, servingUnit: 'cup' },
    { food: { id: 2, name: 'Sugar' } as never, quantity: 1, calories: 400, servingUnit: 'cup' },
  ],
  steps: [
    { id: 1, recipeId: 1, position: 1, title: 'Mix', content: '<p>Mix the dry stuff.</p>' },
    { id: 2, recipeId: 1, position: 2, title: null, content: '<p>Bake at 350.</p>' },
  ],
}

describe('htmlToPlainText', () => {
  it('strips tags and decodes common entities', () => {
    expect(htmlToPlainText('<p>A <strong>zesty</strong> cake &amp; glaze.</p>')).toBe('A zesty cake & glaze.')
  })
  it('leaves no angle brackets behind nested tag tricks', () => {
    expect(htmlToPlainText('<scr<script>ipt>x</scr</script>ipt>')).not.toMatch(/[<>]/)
  })
})

describe('isoDuration', () => {
  it('formats minutes as ISO 8601', () => {
    expect(isoDuration(45)).toBe('PT45M')
    expect(isoDuration(90)).toBe('PT1H30M')
    expect(isoDuration(120)).toBe('PT2H')
  })
  it('returns undefined for missing or non-positive times', () => {
    expect(isoDuration(null)).toBeUndefined()
    expect(isoDuration(0)).toBeUndefined()
  })
})

describe('isRecipeIndexable', () => {
  it('is true only for public and published recipes', () => {
    expect(isRecipeIndexable(recipe)).toBe(true)
    expect(isRecipeIndexable({ ...recipe, isPublic: false })).toBe(false)
    expect(isRecipeIndexable({ ...recipe, date_published: null })).toBe(false)
  })
})

describe('buildRecipeMetadata', () => {
  it('sets title, plain-text description, canonical, og and twitter', () => {
    const m = buildRecipeMetadata(recipe)
    expect(m.title).toBe('Lemon Cake')
    expect(m.description).toBe('A zesty cake & glaze.')
    expect(String(m.alternates?.canonical)).toMatch(/^https?:\/\/[^/]+\/recipes\/abc123\/lemon-cake$/)
    expect(m.openGraph).toMatchObject({ type: 'article', title: 'Lemon Cake', description: 'A zesty cake & glaze.' })
    const og = m.openGraph?.images as { url: string }[]
    expect(og[0].url).toMatch(/^https?:\/\/[^/]+\/opengraph-image$/)
    expect(m.twitter).toMatchObject({ card: 'summary_large_image', title: 'Lemon Cake' })
    expect(m.robots).toBeUndefined()
  })
  it('truncates a long description and falls back when empty', () => {
    const long = buildRecipeMetadata({ ...recipe, description: `<p>${'word '.repeat(100)}</p>` })
    expect((long.description as string).length).toBeLessThanOrEqual(160)
    expect(buildRecipeMetadata({ ...recipe, description: '' }).description).toBeTruthy()
  })
  it('marks private and unpublished recipes noindex', () => {
    expect(buildRecipeMetadata({ ...recipe, isPublic: false }).robots).toMatchObject({ index: false })
    expect(buildRecipeMetadata({ ...recipe, date_published: null }).robots).toMatchObject({ index: false })
  })
})

describe('buildRecipeJsonLd', () => {
  const opts = { gated: false, authorName: 'steve', aggregate: { averageRating: 4.5, reviewCount: 2 } }

  it('builds a full Recipe for a crawler / ungated viewer', () => {
    const ld = buildRecipeJsonLd(recipe, opts)!
    expect(ld).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'Recipe',
      name: 'Lemon Cake',
      description: 'A zesty cake & glaze.',
      author: { '@type': 'Person', name: 'steve' },
      datePublished: '2026-05-01T12:00:00.000Z',
      prepTime: 'PT15M',
      cookTime: 'PT45M',
      totalTime: 'PT1H',
      recipeYield: '8 servings',
      recipeCuisine: 'French',
      recipeIngredient: ['2 cup Flour', '1 cup Sugar'],
      nutrition: { '@type': 'NutritionInformation', calories: '100 calories' },
      aggregateRating: { '@type': 'AggregateRating', ratingValue: 4.5, reviewCount: 2 },
    })
    expect(ld.recipeInstructions).toEqual([
      { '@type': 'HowToStep', name: 'Mix', text: 'Mix the dry stuff.' },
      { '@type': 'HowToStep', text: 'Bake at 350.' },
    ])
    expect(ld.url).toMatch(/\/recipes\/abc123\/lemon-cake$/)
  })

  it('omits aggregateRating when there are no reviews', () => {
    const ld = buildRecipeJsonLd(recipe, { ...opts, aggregate: { averageRating: 0, reviewCount: 0 } })!
    expect(ld).not.toHaveProperty('aggregateRating')
  })

  it('never includes ingredients, steps or nutrition when gated, even if the recipe carries them', () => {
    const ld = buildRecipeJsonLd(recipe, { ...opts, gated: true })!
    expect(ld).not.toHaveProperty('recipeIngredient')
    expect(ld).not.toHaveProperty('recipeInstructions')
    expect(ld).not.toHaveProperty('nutrition')
    expect(JSON.stringify(ld)).not.toContain('Flour')
    expect(JSON.stringify(ld)).not.toContain('Bake at 350')
    expect(ld.name).toBe('Lemon Cake')
  })

  it('returns null for private and unpublished recipes', () => {
    expect(buildRecipeJsonLd({ ...recipe, isPublic: false }, opts)).toBeNull()
    expect(buildRecipeJsonLd({ ...recipe, date_published: null }, opts)).toBeNull()
  })

  it('serializes with < escaped so content cannot close the script tag', () => {
    const ld = buildRecipeJsonLd({ ...recipe, name: 'Evil </script><b>' }, opts)!
    expect(serializeJsonLd(ld)).not.toContain('</script>')
    expect(serializeJsonLd(ld)).toContain('\\u003c')
  })
})
